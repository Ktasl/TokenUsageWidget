use super::{ccusage_enriched_path, ccusage_runner_available, CommandOutput, ProbeDeadline};
use rquickjs::{Ctx, Function, Object};
use std::ffi::OsStr;
use std::process::Command;
use std::time::Duration;

// Muse Code keeps no quota file and does not document where it stores its sign-in, so the
// plugin asks the official CLI instead. Only `muse usage --json` can run: it reports the
// allowance Muse last saw without a model call, so a refresh never spends quota.
// Never log the command output; it belongs to the user's account.
const USAGE_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_STDOUT: usize = 64 * 1024;

fn muse_candidates(home: Option<&std::path::Path>) -> Vec<String> {
    let mut candidates = Vec::new();
    if let Some(home) = home {
        candidates.push(home.join(".local/bin/muse").to_string_lossy().to_string());
    }
    candidates.extend(["/opt/homebrew/bin/muse", "/usr/local/bin/muse", "muse"].map(str::to_string));
    candidates
}

fn resolve_muse(enriched_path: Option<&OsStr>) -> Option<String> {
    muse_candidates(dirs::home_dir().as_deref())
        .into_iter()
        .find(|candidate| ccusage_runner_available(candidate, enriched_path))
}

fn run_usage(deadline: ProbeDeadline, plugin_id: &str) -> serde_json::Value {
    let enriched_path = ccusage_enriched_path();
    let Some(program) = resolve_muse(enriched_path.as_deref()) else {
        return serde_json::json!({ "status": "not_installed" });
    };
    let Some(timeout) = deadline.clamp_duration(USAGE_TIMEOUT) else {
        return serde_json::json!({ "status": "failed", "reason": "timed_out" });
    };
    let mut command = Command::new(&program);
    command.args(["usage", "--json"]);
    if let Some(path) = &enriched_path {
        command.env("PATH", path);
    }
    let command_deadline = ProbeDeadline::at(std::time::Instant::now() + timeout);
    match command.output_before(command_deadline) {
        Ok(output) if output.stdout.len() > MAX_STDOUT => {
            log::error!("[plugin:{}] muse usage output too large", plugin_id);
            serde_json::json!({ "status": "failed", "reason": "invalid_output" })
        }
        Ok(output) => serde_json::json!({
            "status": "ok",
            "exitCode": output.status.code(),
            "stdout": String::from_utf8_lossy(&output.stdout),
        }),
        Err(error) if error.kind() == std::io::ErrorKind::TimedOut => {
            log::error!("[plugin:{}] muse usage timed out", plugin_id);
            serde_json::json!({ "status": "failed", "reason": "timed_out" })
        }
        Err(error) => {
            log::error!("[plugin:{}] muse usage failed to start: {:?}", plugin_id, error.kind());
            serde_json::json!({ "status": "failed", "reason": "spawn_failed" })
        }
    }
}

pub(super) fn inject_muse<'js>(
    ctx: &Ctx<'js>,
    host: &Object<'js>,
    plugin_id: &str,
    app_data_dir: &std::path::Path,
    deadline: ProbeDeadline,
) -> rquickjs::Result<()> {
    let muse_obj = Object::new(ctx.clone())?;
    let pid = plugin_id.to_string();
    muse_obj.set(
        "usageJson",
        Function::new(ctx.clone(), move || -> String { run_usage(deadline, &pid).to_string() })?,
    )?;
    // The saved muse.ai web session is only handed to the Muse web plugin.
    if plugin_id == "muse-web" {
        let data_dir = app_data_dir.to_path_buf();
        muse_obj.set(
            "webSubscriptionJson",
            Function::new(ctx.clone(), move || -> String {
                let end = deadline.end_before(Duration::from_secs(25), Duration::from_secs(2));
                crate::muse_web::fetch_subscription(&data_dir, end).to_string()
            })?,
        )?;
    }
    host.set("muse", muse_obj)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn looks_in_local_bin_and_homebrew_before_path() {
        let home = std::path::Path::new("/Users/test");
        assert_eq!(
            muse_candidates(Some(home)),
            vec!["/Users/test/.local/bin/muse", "/opt/homebrew/bin/muse", "/usr/local/bin/muse", "muse"]
        );
    }

    #[test]
    fn expired_deadline_never_runs_muse() {
        let deadline = ProbeDeadline::at(std::time::Instant::now());
        let result = run_usage(deadline, "muse");
        // Either Muse is missing on this machine or the spent budget stops it before it starts.
        assert!(matches!(result["status"].as_str(), Some("not_installed") | Some("failed")));
        assert_ne!(result["status"], "ok");
    }
}
