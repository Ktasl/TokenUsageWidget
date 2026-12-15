import { beforeEach, describe, expect, it, vi } from "vitest"
import { makeCtx } from "../test-helpers.js"

const loadPlugin = async () => {
  await import("./plugin.js?test=" + Math.random())
  return globalThis.__openusage_plugin
}

function usageReport(overrides) {
  return Object.assign({
    schemaVersion: 1,
    allowance: {
      window: { usedPercent: 25, resetsAtMs: Date.parse("2026-02-02T03:00:00.000Z") },
      weekly: { usedPercent: 75, resetsAtMs: Date.parse("2026-02-06T00:00:00.000Z") },
      asOfMs: Date.parse("2026-02-01T23:55:00.000Z"),
    },
    reason: null,
    hint: null,
  }, overrides)
}

function answer(ctx, result) {
  ctx.host.muse = { usageJson: vi.fn(() => JSON.stringify(result)) }
}

function answerReport(ctx, report, exitCode = 0) {
  answer(ctx, { status: "ok", exitCode, stdout: JSON.stringify(report) })
}

describe("muse plugin", () => {
  let ctx
  beforeEach(() => {
    delete globalThis.__openusage_plugin
    ctx = makeCtx()
  })

  it("shows the 5-hour and weekly allowance with reset times", async () => {
    answerReport(ctx, usageReport())
    const plugin = await loadPlugin()
    const result = plugin.probe(ctx)
    expect(ctx.host.muse.usageJson).toHaveBeenCalledTimes(1)
    expect(result.lines).toEqual([
      expect.objectContaining({ type: "progress", label: "Session", used: 25, limit: 100, resetsAt: "2026-02-02T03:00:00.000Z", periodDurationMs: 5 * 3600 * 1000 }),
      expect.objectContaining({ type: "progress", label: "Weekly", used: 75, limit: 100, resetsAt: "2026-02-06T00:00:00.000Z", periodDurationMs: 7 * 24 * 3600 * 1000 }),
    ])
  })

  it("clamps an exhausted window that reports past 100", async () => {
    const report = usageReport()
    report.allowance.window.usedPercent = 104
    answerReport(ctx, report)
    const plugin = await loadPlugin()
    expect(plugin.probe(ctx).lines[0].used).toBe(100)
  })

  it("asks to install the CLI when muse is missing", async () => {
    answer(ctx, { status: "not_installed" })
    const plugin = await loadPlugin()
    expect(() => plugin.probe(ctx)).toThrow("Muse Code CLI not found. Install it from dev.meta.ai, then run `muse` and sign in.")
  })

  it("reports a CLI that could not run", async () => {
    answer(ctx, { status: "failed", reason: "timed_out" })
    const plugin = await loadPlugin()
    expect(() => plugin.probe(ctx)).toThrow("Muse Code CLI could not run. Try again later.")
    expect(ctx.host.log.error).toHaveBeenCalledWith("muse usage failed: timed_out")
  })

  it("explains each missing allowance reason", async () => {
    const cases = [
      ["no_allowance", "No Muse Code subscription on this sign-in."],
      ["server_sent_no_usage", "No Muse Code quota reading yet. Use Muse Code once, then refresh."],
      ["api_key", "Muse Code is using an API key. Sign in with your subscription to see quota: run `muse`, then /login."],
      ["something_new", "Muse Code is not signed in. Run `muse` and sign in."],
    ]
    const plugin = await loadPlugin()
    for (const [reason, message] of cases) {
      answerReport(ctx, { schemaVersion: 1, allowance: null, reason, hint: null }, 1)
      expect(() => plugin.probe(ctx)).toThrow(message)
    }
  })

  it("asks for a newer Muse or a sign-in when the CLI fails without JSON", async () => {
    answer(ctx, { status: "ok", exitCode: 2, stdout: "error: unknown command 'usage'" })
    const plugin = await loadPlugin()
    expect(() => plugin.probe(ctx)).toThrow("Muse Code could not report usage. Update to Muse 1.4.13 or later, or run `muse` and sign in.")
  })

  it("fails loudly when the allowance shape changes", async () => {
    answerReport(ctx, usageReport({ allowance: { window: { usedPercent: "25" }, weekly: {} } }))
    const plugin = await loadPlugin()
    expect(() => plugin.probe(ctx)).toThrow("Muse Code usage response changed.")
    expect(ctx.host.log.error).toHaveBeenCalled()
  })
})
