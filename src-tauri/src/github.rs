//! Public GitHub profiles of the team and contributors, for the team dialog: name, avatar,
//! bio. Read without a token from api.github.com (60 requests per hour and IP), cached for
//! the session, and a rate limit answer (403/429) blocks further requests until it resets.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::Mutex;

const TTL: Duration = Duration::from_secs(6 * 60 * 60);
const DEFAULT_BLOCK: Duration = Duration::from_secs(15 * 60);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubUser {
    pub login: String,
    pub name: Option<String>,
    pub bio: Option<String>,
    #[serde(alias = "avatar_url")]
    pub avatar_url: String,
    #[serde(default, alias = "public_repos")]
    pub public_repos: u32,
    #[serde(default)]
    pub followers: u32,
}

#[derive(Default)]
pub struct Github {
    cache: Mutex<HashMap<String, (Instant, GithubUser)>>,
    blocked_until: Mutex<Option<Instant>>,
}

impl Github {
    /// The profile of `login`, which the caller has checked to be a GitHub user name.
    pub async fn user(&self, http: &reqwest::Client, login: &str) -> Result<GithubUser, String> {
        let key = login.to_ascii_lowercase();
        if let Some((stored, user)) = self.cache.lock().await.get(&key)
            && stored.elapsed() < TTL
        {
            return Ok(user.clone());
        }
        if self.blocked_until.lock().await.is_some_and(|until| Instant::now() < until) {
            return Err("GitHub rate limit, try again later".into());
        }
        let response = http
            .get(format!("https://api.github.com/users/{login}"))
            .header("Accept", "application/vnd.github+json")
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let status = response.status();
        if status == reqwest::StatusCode::FORBIDDEN || status == reqwest::StatusCode::TOO_MANY_REQUESTS {
            *self.blocked_until.lock().await = Some(Instant::now() + block_for(response.headers()));
            return Err("GitHub rate limit, try again later".into());
        }
        if !status.is_success() {
            return Err(format!("GitHub answered HTTP {}", status.as_u16()));
        }
        let mut user: GithubUser = response.json().await.map_err(|e| e.to_string())?;
        user.bio = user.bio.map(|b| b.trim().to_string()).filter(|b| !b.is_empty());
        user.name = user.name.map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
        self.cache.lock().await.insert(key, (Instant::now(), user.clone()));
        Ok(user)
    }
}

/// How long to wait after a rate limit answer: Retry-After, else until x-ratelimit-reset.
fn block_for(headers: &reqwest::header::HeaderMap) -> Duration {
    let number = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse::<u64>().ok());
    if let Some(seconds) = number("retry-after") {
        return Duration::from_secs(seconds.min(3600));
    }
    if let Some(reset) = number("x-ratelimit-reset") {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        return Duration::from_secs(reset.saturating_sub(now).clamp(1, 3600));
    }
    DEFAULT_BLOCK
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_github_user() {
        let user: GithubUser = serde_json::from_str(
            r#"{"login":"octo","name":null,"bio":"hi","avatar_url":"https://avatars.githubusercontent.com/u/1?v=4","public_repos":3,"followers":7,"id":1}"#,
        )
        .unwrap();
        assert_eq!(user.public_repos, 3);
        assert_eq!(user.avatar_url, "https://avatars.githubusercontent.com/u/1?v=4");
    }
}
