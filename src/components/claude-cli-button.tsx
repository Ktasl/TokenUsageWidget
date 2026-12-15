import { useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { SquareTerminal } from "lucide-react"
import { Button } from "@/components/ui/button"

// The Claude plugin only reads the sign-in that the official `claude` CLI keeps up to date.
// The Claude desktop app does not renew it, so offer a one-click way to run the CLI.
export function needsClaudeCli(providerId: string | undefined, error: string | null | undefined) {
  return providerId === "claude" && Boolean(error) && /`claude`/.test(error ?? "")
}

export function ClaudeCliButton() {
  const [failure, setFailure] = useState<string | null>(null)

  const open = async () => {
    setFailure(null)
    try {
      await invoke("open_claude_cli")
    } catch (error) {
      console.error("open_claude_cli failed", error)
      setFailure(typeof error === "string" ? error : "無法開啟終端機")
    }
  }

  return (
    <div className="mb-2">
      <Button variant="outline" size="sm" onClick={() => void open()}>
        <SquareTerminal className="size-4" />
        在終端機開啟 Claude Code
      </Button>
      <p className="mt-1 text-xs text-muted-foreground">
        開啟後如顯示未登入，輸入 <code className="rounded bg-muted px-1 font-mono">/login</code>；完成後重新整理用量。
      </p>
      {failure && <p role="alert" className="mt-1 text-xs text-destructive">{failure}</p>}
    </div>
  )
}
