import { useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { SquareTerminal } from "lucide-react"
import { Button } from "@/components/ui/button"

// Some plugins only read a sign-in kept elsewhere: the official CLI for Claude Code and
// Muse Code, and the widget's own muse.ai window for Muse. Offer a one-click way to renew it.
const CLI_HELP = "開啟後如顯示未登入，輸入 /login；完成後重新整理用量。"
const CLIS = {
  claude: { command: "open_claude_cli", pattern: /`claude`/, label: "在終端機開啟 Claude Code", help: CLI_HELP },
  muse: { command: "open_muse_cli", pattern: /`muse`/, label: "在終端機開啟 Muse Code", help: CLI_HELP },
  "muse-web": { command: "open_muse_web_login", pattern: /登入 Muse/, label: "登入 Muse", help: "在跳出的視窗登入 muse.ai，看到聊天畫面後關閉視窗，再重新整理用量。" },
} as const

type CliProvider = keyof typeof CLIS

export function cliForError(providerId: string | undefined, error: string | null | undefined): CliProvider | null {
  if (!error || !providerId || !(providerId in CLIS)) return null
  const provider = providerId as CliProvider
  return CLIS[provider].pattern.test(error) ? provider : null
}

export function ClaudeCliButton({ provider = "claude" }: { provider?: CliProvider }) {
  const [failure, setFailure] = useState<string | null>(null)
  const cli = CLIS[provider]

  const open = async () => {
    setFailure(null)
    try {
      await invoke(cli.command)
    } catch (error) {
      console.error(`${cli.command} failed`, error)
      setFailure(typeof error === "string" ? error : "無法開啟終端機")
    }
  }

  return (
    <div className="mb-2">
      <Button variant="outline" size="sm" onClick={() => void open()}>
        <SquareTerminal className="size-4" />
        {cli.label}
      </Button>
      <p className="mt-1 text-xs text-muted-foreground">{cli.help}</p>
      {failure && <p role="alert" className="mt-1 text-xs text-destructive">{failure}</p>}
    </div>
  )
}
