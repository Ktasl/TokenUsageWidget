import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const native = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock("@tauri-apps/api/core", () => ({ invoke: native.invoke }))

import { ClaudeCliButton, cliForError } from "@/components/claude-cli-button"

describe("cliForError", () => {
  it("only matches Claude errors that ask to run the claude CLI", () => {
    expect(cliForError("claude", "Claude Code sign-in has expired. Run `claude` in Terminal to renew it.")).toBe("claude")
    expect(cliForError("claude", "Not logged in. Run `claude` to authenticate.")).toBe("claude")
    expect(cliForError("claude", "Usage request failed. Check your connection.")).toBeNull()
    expect(cliForError("codex", "Run `claude` to authenticate.")).toBeNull()
    expect(cliForError("claude", null)).toBeNull()
  })

  it("only matches Muse errors that ask to run the muse CLI", () => {
    expect(cliForError("muse", "Muse Code is not signed in. Run `muse` and sign in.")).toBe("muse")
    expect(cliForError("muse", "No Muse Code subscription on this sign-in.")).toBeNull()
    expect(cliForError("claude", "Run `muse` and sign in.")).toBeNull()
  })

  it("offers the muse.ai sign-in for the Muse web card", () => {
    expect(cliForError("muse-web", "Muse sign-in expired. Press 登入 Muse to sign in again.")).toBe("muse-web")
    expect(cliForError("muse-web", "Muse usage request failed. Check your connection and try again.")).toBeNull()
  })
})

describe("ClaudeCliButton", () => {
  beforeEach(() => native.invoke.mockReset())

  it("opens the claude CLI when pressed", async () => {
    native.invoke.mockResolvedValue(undefined)
    render(<ClaudeCliButton />)
    fireEvent.click(screen.getByRole("button", { name: /在終端機開啟 Claude Code/ }))
    expect(native.invoke).toHaveBeenCalledWith("open_claude_cli")
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument())
  })

  it("opens the muse CLI for the Muse card", async () => {
    native.invoke.mockResolvedValue(undefined)
    render(<ClaudeCliButton provider="muse" />)
    fireEvent.click(screen.getByRole("button", { name: /在終端機開啟 Muse Code/ }))
    expect(native.invoke).toHaveBeenCalledWith("open_muse_cli")
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument())
  })

  it("opens the muse.ai sign-in window for the Muse web card", async () => {
    native.invoke.mockResolvedValue(undefined)
    render(<ClaudeCliButton provider="muse-web" />)
    fireEvent.click(screen.getByRole("button", { name: /登入 Muse/ }))
    expect(native.invoke).toHaveBeenCalledWith("open_muse_web_login")
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument())
  })

  it("shows the error when Terminal cannot be opened", async () => {
    native.invoke.mockRejectedValueOnce("無法開啟終端機")
    vi.spyOn(console, "error").mockImplementation(() => {})
    render(<ClaudeCliButton />)
    fireEvent.click(screen.getByRole("button", { name: /在終端機開啟 Claude Code/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("無法開啟終端機")
  })
})
