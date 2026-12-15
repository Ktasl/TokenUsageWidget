// Opens Terminal running a provider's official CLI so the user can renew the sign-in that
// the plugin reads (Claude Code for the Claude plugin, Muse Code for the Muse plugin). The
// widget never touches the credentials itself: each CLI signs in through its vendor's flow.

struct Cli {
    command: &'static str,
    missing_hint: &'static str,
}

const CLAUDE: Cli = Cli {
    command: "claude",
    missing_hint: "找不到 claude 指令，請先安裝 Claude Code：https://code.claude.com/docs/en/setup",
};

const MUSE: Cli = Cli {
    command: "muse",
    missing_hint: "找不到 muse 指令，請先安裝 Muse Code：https://dev.meta.ai/docs/muse-code/",
};

#[cfg(target_os = "macos")]
fn launcher_script(cli: &Cli) -> String {
    // Login shell so the user's PATH (Homebrew, ~/.local/bin, nvm) can find the CLI.
    format!(
        "#!/bin/zsh -l\nclear\nif command -v {cmd} >/dev/null 2>&1; then\n  exec {cmd}\nelse\n  echo '{hint}'\nfi\n",
        cmd = cli.command,
        hint = cli.missing_hint,
    )
}

#[tauri::command]
pub fn open_claude_cli() -> Result<(), String> {
    open_cli(&CLAUDE)
}

#[tauri::command]
pub fn open_muse_cli() -> Result<(), String> {
    open_cli(&MUSE)
}

fn open_cli(cli: &Cli) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;

        let path = std::env::temp_dir().join(format!("tokenusagewidget-{}-{}.command", cli.command, uuid::Uuid::new_v4()));
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o700)
            .open(&path)
            .map_err(|e| {
                log::error!("open_cli({}): create launcher failed: {}", cli.command, e);
                "無法建立啟動檔".to_string()
            })?;
        file.write_all(launcher_script(cli).as_bytes()).map_err(|e| {
            log::error!("open_cli({}): write launcher failed: {}", cli.command, e);
            "無法建立啟動檔".to_string()
        })?;
        drop(file);

        let status = std::process::Command::new("/usr/bin/open")
            .args(["-a", "Terminal"])
            .arg(&path)
            .status()
            .map_err(|e| {
                log::error!("open_cli({}): launch Terminal failed: {}", cli.command, e);
                "無法開啟終端機".to_string()
            })?;
        if !status.success() {
            log::error!("open_cli({}): open exited with {}", cli.command, status);
            return Err("無法開啟終端機".into());
        }
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err(format!("請在終端機執行 {}", cli.command))
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    #[test]
    fn launcher_runs_claude_in_login_shell() {
        let script = super::launcher_script(&super::CLAUDE);
        assert!(script.starts_with("#!/bin/zsh -l\n"));
        assert!(script.contains("exec claude\n"));
    }

    #[test]
    fn launcher_runs_muse_in_login_shell() {
        let script = super::launcher_script(&super::MUSE);
        assert!(script.starts_with("#!/bin/zsh -l\n"));
        assert!(script.contains("exec muse\n"));
        assert!(script.contains("dev.meta.ai"));
    }
}
