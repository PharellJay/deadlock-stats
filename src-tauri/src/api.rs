//! Client for https://api.deadlock-api.com. Every response is cached in memory, uncached
//! requests are limited to a few at a time, and a 429/503/504 with Retry-After blocks
//! that path until the time is up instead of retrying.

use serde::Serialize;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{Mutex, Semaphore};

pub const API_BASE: &str = "https://api.deadlock-api.com";
pub const API_KEY_ENV: &str = "DEADLOCK_API_KEY";
const MAX_PARALLEL_UNCACHED: usize = 4;
const DEFAULT_BLOCK: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiError {
    pub status: Option<u16>,
    pub message: String,
    pub retry_after_s: Option<u64>,
}

impl ApiError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            status: None,
            message: message.into(),
            retry_after_s: None,
        }
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self.status {
            Some(status) => write!(f, "HTTP {status}: {}", self.message),
            None => write!(f, "{}", self.message),
        }
    }
}

struct CacheEntry {
    stored: Instant,
    ttl: Duration,
    body: Arc<serde_json::Value>,
}

pub struct ApiClient {
    pub http: reqwest::Client,
    api_key: Option<String>,
    cache: Mutex<HashMap<String, CacheEntry>>,
    blocked_until: Mutex<HashMap<String, Instant>>,
    uncached: Semaphore,
}

impl ApiClient {
    pub fn from_env() -> Self {
        let api_key = std::env::var(API_KEY_ENV)
            .ok()
            .map(|key| key.trim().to_string())
            .filter(|key| !key.is_empty());
        Self {
            http: reqwest::Client::builder()
                .user_agent(concat!("deadlock-companion/", env!("CARGO_PKG_VERSION")))
                .connect_timeout(Duration::from_secs(10))
                .build()
                .expect("HTTP client"),
            api_key,
            cache: Mutex::new(HashMap::new()),
            blocked_until: Mutex::new(HashMap::new()),
            uncached: Semaphore::new(MAX_PARALLEL_UNCACHED),
        }
    }

    pub fn has_api_key(&self) -> bool {
        self.api_key.is_some()
    }

    pub fn request(&self, path_and_query: &str) -> reqwest::RequestBuilder {
        let mut request = self.http.get(format!("{API_BASE}{path_and_query}"));
        if let Some(key) = &self.api_key {
            request = request.header("X-API-KEY", key);
        }
        request
    }

    /// GET a JSON endpoint. Only `/v1/...` paths on the Deadlock API are allowed.
    pub async fn get_json(&self, path_and_query: &str) -> Result<Arc<serde_json::Value>, ApiError> {
        if !path_and_query.starts_with("/v1/") || path_and_query.contains("://") {
            return Err(ApiError::new(format!("path not allowed: {path_and_query}")));
        }
        let ttl = ttl_for(path_and_query);

        if let Some(body) = self.cached(path_and_query).await {
            return Ok(body);
        }
        self.check_blocked(path_and_query).await?;

        let _permit = self.uncached.acquire().await.map_err(|_| ApiError::new("client closed"))?;
        // Another caller may have filled the cache while this one waited.
        if let Some(body) = self.cached(path_and_query).await {
            return Ok(body);
        }

        self.fetch_and_store(path_and_query, path_and_query, ttl).await
    }

    /// GETs `path_and_query` past the cache and stores the answer under `store_as`, so
    /// later `get_json(store_as)` calls see it. For `force_refetch`-style requests.
    pub async fn get_json_fresh(&self, path_and_query: &str, store_as: &str) -> Result<Arc<serde_json::Value>, ApiError> {
        if !path_and_query.starts_with("/v1/") || path_and_query.contains("://") {
            return Err(ApiError::new(format!("path not allowed: {path_and_query}")));
        }
        self.check_blocked(path_and_query).await?;
        let _permit = self.uncached.acquire().await.map_err(|_| ApiError::new("client closed"))?;
        self.fetch_and_store(path_and_query, store_as, ttl_for(store_as)).await
    }

    async fn fetch_and_store(&self, path_and_query: &str, store_as: &str, ttl: Duration) -> Result<Arc<serde_json::Value>, ApiError> {
        let started = Instant::now();
        let response = self
            .request(path_and_query)
            .timeout(Duration::from_secs(45))
            .send()
            .await
            .map_err(|error| ApiError::new(format!("network: {error}")))?;
        let status = response.status();
        crate::log_line(format_args!(
            "[api] GET {} -> {} ({} ms)",
            path_and_query.split('?').next().unwrap_or(path_and_query),
            status.as_u16(),
            started.elapsed().as_millis()
        ));

        if !status.is_success() {
            let retry_after = retry_after(&response);
            if matches!(status.as_u16(), 429 | 503 | 504) {
                let wait = retry_after.map(Duration::from_secs).unwrap_or(DEFAULT_BLOCK);
                self.blocked_until
                    .lock()
                    .await
                    .insert(path_and_query.to_string(), Instant::now() + wait);
            }
            let message = response.text().await.unwrap_or_default();
            return Err(ApiError {
                status: Some(status.as_u16()),
                message: message.chars().take(300).collect(),
                retry_after_s: retry_after,
            });
        }

        let body: serde_json::Value = response
            .json()
            .await
            .map_err(|error| ApiError::new(format!("invalid JSON: {error}")))?;
        let body = Arc::new(body);
        self.cache.lock().await.insert(
            store_as.to_string(),
            CacheEntry {
                stored: Instant::now(),
                ttl,
                body: body.clone(),
            },
        );
        Ok(body)
    }

    async fn cached(&self, key: &str) -> Option<Arc<serde_json::Value>> {
        let cache = self.cache.lock().await;
        let entry = cache.get(key)?;
        (entry.stored.elapsed() < entry.ttl).then(|| entry.body.clone())
    }

    pub async fn check_blocked(&self, key: &str) -> Result<(), ApiError> {
        let mut blocked = self.blocked_until.lock().await;
        if let Some(until) = blocked.get(key).copied() {
            let now = Instant::now();
            if until > now {
                return Err(ApiError {
                    status: Some(429),
                    message: "waiting for Retry-After".into(),
                    retry_after_s: Some((until - now).as_secs().max(1)),
                });
            }
            blocked.remove(key);
        }
        Ok(())
    }

    pub async fn block(&self, key: &str, wait: Duration) {
        self.blocked_until
            .lock()
            .await
            .insert(key.to_string(), Instant::now() + wait);
    }
}

pub fn retry_after(response: &reqwest::Response) -> Option<u64> {
    response
        .headers()
        .get(reqwest::header::RETRY_AFTER)?
        .to_str()
        .ok()?
        .trim()
        .parse()
        .ok()
}

/// How long a response stays fresh. Analytics are cached server-side for an hour anyway.
pub fn ttl_for(path: &str) -> Duration {
    const MIN: u64 = 60;
    let secs = if path.starts_with("/v1/assets/") {
        24 * 60 * MIN
    } else if path.starts_with("/v1/analytics/") || path.starts_with("/v1/builds") {
        60 * MIN
    } else if path.starts_with("/v1/matches/active") {
        20
    } else if path.contains("/match-history") || path.contains("/rank") {
        5 * MIN
    } else {
        10 * MIN
    };
    Duration::from_secs(secs)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn assets_live_longer_than_player_data() {
        assert!(ttl_for("/v1/assets/heroes") > ttl_for("/v1/players/1/match-history"));
        assert!(ttl_for("/v1/analytics/hero-stats") > ttl_for("/v1/matches/active"));
    }

    #[tokio::test]
    async fn rejects_paths_outside_the_api() {
        let client = ApiClient::from_env();
        assert!(client.get_json("https://evil.example/v1/x").await.is_err());
        assert!(client.get_json("/v2/patches").await.is_err());
    }
}
