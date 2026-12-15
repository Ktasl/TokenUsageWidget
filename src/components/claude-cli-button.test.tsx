import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const native = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock("@tauri-apps/api/core", () => ({ invoke: native.invoke }))

import { ClaudeCliButton, needsClaudeCli } from "@/components/claude-cli-button"

describe("needsClaudeCli", () => {
  it("only matches Claude errors that ask to run the claude CLI", () => {
    expect(needsClaudeCli("claude", "Claude Code sign-in has expired. Run `claude` in Terminal to renew it.")).toBe(true)
    expect(needsClaudeCli("claude", "Not logged in. Run `claude` to authenticate.")).toBe(true)
    expect(needsClaudeCli("claude", "Usage request failed. Check your connection.")).toBe(false)
    expect(needsClaudeCli("codex", "Run `claude` to authenticate.")).toBe(false)
    expect(needsClaudeCli("claude", null)).toBe(false)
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

  it("shows the error when Terminal cannot be opened", async () => {
    native.invoke.mockRejectedValueOnce("無法開啟終端機")
    vi.spyOn(console, "error").mockImplementation(() => {})
    render(<ClaudeCliButton />)
    fireEvent.click(screen.getByRole("button", { name: /在終端機開啟 Claude Code/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("無法開啟終端機")
  })
})
