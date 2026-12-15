// Muse (muse.ai, Meta's consumer agent) has no public usage API. Its Settings > Usage
// panel reads the weekly allowance through a Next.js server action named
// `fetchSubscriptionAction`, authenticated by the muse.ai web session. The user chose
// (2026-12-15) to let the widget keep its own muse.ai sign-in for this:
// - `open_muse_web_login` opens a muse.ai window; while it is open the widget copies the
//   muse.ai cookies into the macOS Keychain, so closing it after signing in saves them.
// - `fetch_subscription` (used by the muse-web plugin) calls that server action with the
//   saved cookies. The action id changes when Meta deploys, so it is found by scanning
//   muse.ai's JavaScript chunks and cached on disk until the server rejects it.
// Never log cookies, response bodies or the action id.

use regex_lite::Regex;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const ORIGIN: &str = "https://muse.ai/";
const CHUNK_BASE: &str = "https://muse.ai/_next/static/immutable/chunks/";
const KEYCHAIN_SERVICE: &str = "TokenUsageWidget-muse-web";
const KEYCHAIN_ACCOUNT: &str = "muse.ai";
const ACTION_NAME: &str = "fetchSubscriptionAction";
const LOGIN_WINDOW: &str = "muse-web-login";
const SAFARI_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15";
const MAX_CHUNKS: usize = 1500;
const MAX_DEPTH: usize = 6;
const WORKERS: usize = 16;

// ---------- Keychain ----------

fn keychain_read() -> Option<String> {
    let output = std::process::Command::new("security")
        .args(["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let value = String::from_utf8_lossy(&output.stdout).trim().to_string();
    (!value.is_empty()).then_some(value)
}

fn keychain_write(value: &str) -> Result<(), String> {
    let status = std::process::Command::new("security")
        .args(["add-generic-password", "-U", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w", value])
        .output()
        .map_err(|e| format!("security failed to start: {:?}", e.kind()))?
        .status;
    if status.success() { Ok(()) } else { Err(format!("security exited with {}", status)) }
}

// ---------- Login window ----------

pub(crate) fn cookie_header<'a>(pairs: impl IntoIterator<Item = (&'a str, &'a str)>) -> String {
    pairs
        .into_iter()
        .filter(|(name, value)| !name.is_empty() && !value.is_empty())
        .map(|(name, value)| format!("{name}={value}"))
        .collect::<Vec<_>>()
        .join("; ")
}

pub(crate) fn is_muse_domain(domain: Option<&str>) -> bool {
    let Some(domain) = domain else { return false };
    let domain = domain.trim_start_matches('.').to_ascii_lowercase();
    domain == "muse.ai" || domain.ends_with(".muse.ai")
}

#[tauri::command]
pub fn open_muse_web_login(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

    if let Some(window) = app.get_webview_window(LOGIN_WINDOW) {
        let _ = window.set_focus();
        return Ok(());
    }
    let url: tauri::Url = ORIGIN.parse().map_err(|_| "網址無效".to_string())?;
    let window = WebviewWindowBuilder::new(&app, LOGIN_WINDOW, WebviewUrl::External(url))
        .title("登入 Muse（登入完成後關閉此視窗）")
        .inner_size(1000.0, 760.0)
        .user_agent(SAFARI_UA)
        .build()
        .map_err(|e| {
            log::error!("open_muse_web_login: window failed: {}", e);
            "無法開啟登入視窗".to_string()
        })?;

    // Poll the cookies off the main thread while the window is open, and save the latest
    // set once it closes. Cookie reads go through the main thread and would block there.
    std::thread::spawn(move || {
        let mut latest = String::new();
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(30 * 60) {
            std::thread::sleep(Duration::from_secs(2));
            if app.get_webview_window(LOGIN_WINDOW).is_none() {
                break;
            }
            match window.cookies() {
                Ok(cookies) => {
                    latest = cookie_header(
                        cookies
                            .iter()
                            .filter(|c| is_muse_domain(c.domain()))
                            .map(|c| (c.name(), c.value())),
                    )
                }
                Err(e) => log::error!("open_muse_web_login: reading cookies failed: {}", e),
            }
        }
        let _ = window.close();
        if latest.is_empty() {
            log::error!("open_muse_web_login: window closed without muse.ai cookies");
            return;
        }
        match keychain_write(&latest) {
            Ok(()) => log::info!("open_muse_web_login: muse.ai session saved"),
            Err(e) => log::error!("open_muse_web_login: saving session failed: {}", e),
        }
    });
    Ok(())
}

// ---------- Action id discovery ----------

fn action_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"createServerReference\)\("([0-9a-f]{40,})",[^;]{0,200}?"fetchSubscriptionAction"\)"#).unwrap()
    })
}

fn chunk_name_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[A-Za-z0-9_\-]{10,}\.js").unwrap())
}

pub(crate) fn find_action_id(script: &str) -> Option<String> {
    debug_assert!(action_regex().as_str().contains(ACTION_NAME));
    action_regex().captures(script).map(|c| c[1].to_string())
}

pub(crate) fn chunk_names(text: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    chunk_name_regex()
        .find_iter(text)
        .map(|m| m.as_str().to_string())
        .filter(|name| seen.insert(name.clone()))
        .collect()
}

fn discover_action_id(client: &reqwest::blocking::Client, cookie: &str, end: Instant) -> Result<String, &'static str> {
    let html = client
        .get(ORIGIN)
        .header("Cookie", cookie)
        .send()
        .and_then(|r| r.text())
        .map_err(|_| "network")?;
    if let Some(id) = find_action_id(&html) {
        return Ok(id);
    }
    let mut seen: HashSet<String> = HashSet::new();
    let mut level = chunk_names(&html);
    for _ in 0..MAX_DEPTH {
        level.retain(|name| seen.insert(name.clone()));
        if level.is_empty() || seen.len() > MAX_CHUNKS {
            break;
        }
        let queue = Mutex::new(level.clone());
        let found: Mutex<Option<String>> = Mutex::new(None);
        let next: Mutex<Vec<String>> = Mutex::new(Vec::new());
        std::thread::scope(|scope| {
            for _ in 0..WORKERS {
                scope.spawn(|| loop {
                    if Instant::now() >= end || found.lock().unwrap().is_some() {
                        return;
                    }
                    let Some(name) = queue.lock().unwrap().pop() else { return };
                    let Ok(body) = client.get(format!("{CHUNK_BASE}{name}")).send().and_then(|r| r.error_for_status()).and_then(|r| r.text()) else {
                        continue;
                    };
                    if let Some(id) = find_action_id(&body) {
                        *found.lock().unwrap() = Some(id);
                        return;
                    }
                    next.lock().unwrap().extend(chunk_names(&body));
                });
            }
        });
        if let Some(id) = found.into_inner().unwrap() {
            log::info!("muse-web: action id found after {} chunks", seen.len());
            return Ok(id);
        }
        if Instant::now() >= end {
            return Err("discovery_timed_out");
        }
        level = next.into_inner().unwrap();
    }
    Err("action_not_found")
}

// ---------- Subscription fetch ----------

fn cache_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("plugins_data").join("muse-web").join("action-id.txt")
}

fn cached_action_id(app_data_dir: &Path) -> Option<String> {
    let id = std::fs::read_to_string(cache_path(app_data_dir)).ok()?;
    let id = id.trim().to_string();
    (id.len() >= 40 && id.chars().all(|c| c.is_ascii_hexdigit())).then_some(id)
}

fn save_action_id(app_data_dir: &Path, id: &str) {
    let path = cache_path(app_data_dir);
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Err(e) = std::fs::write(&path, id) {
        log::error!("muse-web: caching action id failed: {:?}", e.kind());
    }
}

/// Reads the `1:` row of a React Server Components reply, where the action's result is.
pub(crate) fn parse_action_reply(body: &str) -> Option<serde_json::Value> {
    body.lines()
        .filter_map(|line| line.split_once(':'))
        .filter(|(row, _)| *row != "0")
        .filter_map(|(_, json)| serde_json::from_str::<serde_json::Value>(json).ok())
        .find(|value| value.get("subscription").is_some() || value.get("success").is_some())
}

enum CallOutcome {
    Reply(serde_json::Value),
    StaleAction,
    SignedOut,
    Failed(&'static str),
}

fn call_action(client: &reqwest::blocking::Client, cookie: &str, id: &str) -> CallOutcome {
    let response = client
        .post(ORIGIN)
        .header("Cookie", cookie)
        .header("Next-Action", id)
        .header("Accept", "text/x-component")
        .header("Content-Type", "text/plain;charset=UTF-8")
        .body(r#"[{"includeAgreement":false}]"#)
        .send();
    let Ok(response) = response else { return CallOutcome::Failed("network") };
    let status = response.status().as_u16();
    if status == 401 || status == 403 || (300..400).contains(&status) {
        return CallOutcome::SignedOut;
    }
    if status == 404 || status == 409 {
        return CallOutcome::StaleAction;
    }
    if status != 200 {
        log::error!("muse-web: subscription call returned HTTP {}", status);
        return CallOutcome::Failed("http_error");
    }
    match response.text().ok().as_deref().and_then(parse_action_reply) {
        Some(reply) => CallOutcome::Reply(reply),
        None => CallOutcome::StaleAction,
    }
}

pub(crate) fn fetch_subscription(app_data_dir: &Path, end: Instant) -> serde_json::Value {
    use serde_json::json;
    if !cfg!(target_os = "macos") {
        return json!({ "status": "failed", "reason": "unsupported_platform" });
    }
    let Some(cookie) = keychain_read() else { return json!({ "status": "signed_out" }) };
    let Some(timeout) = end.checked_duration_since(Instant::now()) else {
        return json!({ "status": "failed", "reason": "timed_out" });
    };
    let mut builder = reqwest::blocking::Client::builder()
        .timeout(timeout.min(Duration::from_secs(10)))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(SAFARI_UA);
    if let Some(resolved) = crate::config::get_resolved_proxy() {
        builder = builder.proxy(resolved.proxy.clone());
    }
    let Ok(client) = builder.build() else { return json!({ "status": "failed", "reason": "client" }) };

    static MEMORY: Mutex<Option<String>> = Mutex::new(None);
    let mut id = MEMORY.lock().unwrap().clone().or_else(|| cached_action_id(app_data_dir));
    let mut discovered = false;
    for _ in 0..2 {
        let current = match id.take() {
            Some(current) => current,
            None => {
                discovered = true;
                match discover_action_id(&client, &cookie, end) {
                    Ok(found) => {
                        save_action_id(app_data_dir, &found);
                        found
                    }
                    Err(reason) => {
                        log::error!("muse-web: action discovery failed: {}", reason);
                        return json!({ "status": "failed", "reason": reason });
                    }
                }
            }
        };
        match call_action(&client, &cookie, &current) {
            CallOutcome::Reply(reply) => {
                *MEMORY.lock().unwrap() = Some(current);
                return json!({ "status": "ok", "reply": reply });
            }
            CallOutcome::SignedOut => return json!({ "status": "signed_out", "expired": true }),
            CallOutcome::Failed(reason) => return json!({ "status": "failed", "reason": reason }),
            CallOutcome::StaleAction if discovered => break,
            CallOutcome::StaleAction => {
                *MEMORY.lock().unwrap() = None;
                id = None;
            }
        }
    }
    log::error!("muse-web: subscription action rejected after discovery");
    json!({ "status": "failed", "reason": "action_rejected" })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_subscription_action_in_a_turbopack_chunk() {
        let id = "40b854".to_string() + &"a".repeat(36);
        let chunk = format!(
            r#"759319,e=>{{"use strict";var t=e.i(395551);let r=(0,t.createServerReference)("{id}",t.callServer,void 0,t.findSourceMapURL,"fetchSubscriptionAction");e.s(["f",0,r])}}"#
        );
        assert_eq!(find_action_id(&chunk), Some(id));
        let other = chunk.replace("fetchSubscriptionAction", "fetchOtherAction");
        assert_eq!(find_action_id(&other), None);
    }

    #[test]
    fn lists_chunk_names_once() {
        let text = r#"<script src="/_next/static/immutable/chunks/0mpo9d_ms5qz2.js"></script>"2eak5g4e-sryc.js","0mpo9d_ms5qz2.js","a.js""#;
        assert_eq!(chunk_names(text), vec!["0mpo9d_ms5qz2.js", "2eak5g4e-sryc.js"]);
    }

    #[test]
    fn reads_the_action_result_row() {
        let body = "0:{\"a\":\"$@1\",\"q\":\"\",\"i\":false}\n1:{\"success\":true,\"subscription\":{\"usage\":{\"percentUsed\":35}}}\n";
        let reply = parse_action_reply(body).unwrap();
        assert_eq!(reply["subscription"]["usage"]["percentUsed"], 35);
        assert!(parse_action_reply("0:{\"a\":\"$@1\"}\n1:{\"title\":\"x\"}\n").is_none());
    }

    #[test]
    fn keeps_only_muse_cookies() {
        assert!(is_muse_domain(Some("muse.ai")));
        assert!(is_muse_domain(Some(".muse.ai")));
        assert!(is_muse_domain(Some("www.muse.ai")));
        assert!(!is_muse_domain(Some("notmuse.ai")));
        assert!(!is_muse_domain(Some("facebook.com")));
        assert!(!is_muse_domain(None));
    }

    #[test]
    fn builds_a_cookie_header_without_empty_pairs() {
        assert_eq!(cookie_header([("c_user", "1"), ("", "x"), ("xs", "abc"), ("empty", "")]), "c_user=1; xs=abc");
    }
}
