// Opens Terminal running the official `claude` CLI so the user can renew the Claude Code sign-in
// that the Claude plugin reads. The widget never touches the credentials itself: Claude Code
// signs in and refreshes them through Anthropic's own flow.

#[cfg(target_os = "macos")]
fn launcher_script() -> &'static str {
    // Login shell so the user's PATH (Homebrew, ~/.local/bin, nvm) can find `claude`.
    "#!/bin/zsh -l\nclear\nif command -v claude >/dev/null 2>&1; then\n  exec claude\nelse\n  echo '找不到 claude 指令，請先安裝 Claude Code：https://code.claude.com/docs/en/setup'\nfi\n"
}

#[tauri::command]
pub fn open_claude_cli() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;

        let path = std::env::temp_dir().join(format!("tokenusagewidget-claude-{}.command", uuid::Uuid::new_v4()));
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o700)
            .open(&path)
            .map_err(|e| {
                log::error!("open_claude_cli: create launcher failed: {}", e);
                "無法建立啟動檔".to_string()
            })?;
        file.write_all(launcher_script().as_bytes()).map_err(|e| {
            log::error!("open_claude_cli: write launcher failed: {}", e);
            "無法建立啟動檔".to_string()
        })?;
        drop(file);

        let status = std::process::Command::new("/usr/bin/open")
            .args(["-a", "Terminal"])
            .arg(&path)
            .status()
            .map_err(|e| {
                log::error!("open_claude_cli: launch Terminal failed: {}", e);
                "無法開啟終端機".to_string()
            })?;
        if !status.success() {
            log::error!("open_claude_cli: open exited with {}", status);
            return Err("無法開啟終端機".into());
        }
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("請在終端機執行 claude".into())
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    #[test]
    fn launcher_runs_claude_in_login_shell() {
        let script = super::launcher_script();
        assert!(script.starts_with("#!/bin/zsh -l\n"));
        assert!(script.contains("exec claude\n"));
    }
}
