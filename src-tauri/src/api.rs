//! Client for https://api.deadlock-api.com. Every response is cached in memory, uncached
//! requests are limited to a few at a time, and a 429/503/504 with Retry-After blocks
//! that path until the time is up instead of retrying.

use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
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
    /// One lock per path being fetched: a second caller for the same path waits and then
    /// reads the cache instead of sending the same request again (main window and overlay
    /// ask for the same data at match start).
    in_flight: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    uncached: Semaphore,
    /// Where finished matches' metadata is kept between runs (`matchcache`).
    match_dir: Option<PathBuf>,
}

fn check_path(path_and_query: &str) -> Result<(), ApiError> {
    if !path_and_query.starts_with("/v1/") || path_and_query.contains("://") {
        return Err(ApiError::new(format!("path not allowed: {path_and_query}")));
    }
    Ok(())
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
            in_flight: Mutex::new(HashMap::new()),
            uncached: Semaphore::new(MAX_PARALLEL_UNCACHED),
            match_dir: None,
        }
    }

    /// Keeps finished matches' metadata in `dir`, so a match is downloaded only once.
    pub fn with_match_cache(mut self, dir: PathBuf) -> Self {
        self.match_dir = Some(dir);
        self
    }

    async fn match_from_disk(&self, path: &str) -> Option<Arc<serde_json::Value>> {
        let (dir, id) = (self.match_dir.clone()?, crate::matchcache::match_id_of(path)?);
        let body = tokio::task::spawn_blocking(move || crate::matchcache::load(&dir, id)).await.ok()??;
        let body = Arc::new(body);
        self.cache.lock().await.insert(
            path.to_string(),
            CacheEntry {
                stored: Instant::now(),
                ttl: ttl_for(path),
                body: body.clone(),
            },
        );
        Some(body)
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
        check_path(path_and_query)?;
        if let Some(body) = self.cached(path_and_query).await {
            return Ok(body);
        }
        if let Some(body) = self.match_from_disk(path_and_query).await {
            return Ok(body);
        }
        self.check_blocked(path_and_query).await?;

        let lock = self.in_flight.lock().await.entry(path_and_query.to_string()).or_default().clone();
        let _same_path = lock.lock().await;
        // Another caller may have filled the cache, or got the path blocked, meanwhile.
        if let Some(body) = self.cached(path_and_query).await {
            return Ok(body);
        }
        self.check_blocked(path_and_query).await?;
        let _permit = self.uncached.acquire().await.map_err(|_| ApiError::new("client closed"))?;
        let result = self.fetch_and_store(path_and_query, path_and_query).await;
        self.in_flight.lock().await.remove(path_and_query);
        result
    }

    /// GETs `path_and_query` past the cache and stores the answer under `store_as`, so
    /// later `get_json(store_as)` calls see it. For `force_refetch`-style requests.
    pub async fn get_json_fresh(&self, path_and_query: &str, store_as: &str) -> Result<Arc<serde_json::Value>, ApiError> {
        check_path(path_and_query)?;
        self.check_blocked(path_and_query).await?;
        let _permit = self.uncached.acquire().await.map_err(|_| ApiError::new("client closed"))?;
        self.fetch_and_store(path_and_query, store_as).await
    }

    async fn fetch_and_store(&self, path_and_query: &str, store_as: &str) -> Result<Arc<serde_json::Value>, ApiError> {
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
            return Err(self.fail(path_and_query, response, DEFAULT_BLOCK).await);
        }

        let body: serde_json::Value = response
            .json()
            .await
            .map_err(|error| ApiError::new(format!("invalid JSON: {error}")))?;
        let body = match (self.match_dir.clone(), crate::matchcache::match_id_of(store_as)) {
            (Some(dir), Some(id)) => {
                let trimmed = crate::matchcache::trim(&body);
                let saved = trimmed.clone();
                tauri::async_runtime::spawn_blocking(move || crate::matchcache::store(&dir, id, &saved));
                Arc::new(trimmed)
            }
            _ => Arc::new(body),
        };
        let mut cache = self.cache.lock().await;
        // Analytics URLs carry an hourly timestamp, so old entries are never asked for again.
        cache.retain(|_, entry| entry.stored.elapsed() < entry.ttl);
        cache.insert(
            store_as.to_string(),
            CacheEntry {
                stored: Instant::now(),
                ttl: ttl_for(store_as),
                body: body.clone(),
            },
        );
        Ok(body)
    }

    /// Turns a failed answer into an [`ApiError`]. A 429, 503 or 504 blocks `key` for the
    /// answer's Retry-After, or `default_wait` without one.
    pub async fn fail(&self, key: &str, response: reqwest::Response, default_wait: Duration) -> ApiError {
        let status = response.status().as_u16();
        let retry_after_s = retry_after(&response);
        if matches!(status, 429 | 503 | 504) {
            self.block(key, retry_after_s.map(Duration::from_secs).unwrap_or(default_wait)).await;
        }
        let message = response.text().await.unwrap_or_default();
        ApiError {
            status: Some(status),
            message: message.chars().take(300).collect(),
            retry_after_s,
        }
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
    } else if path.starts_with("/v1/info/") {
        MIN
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
