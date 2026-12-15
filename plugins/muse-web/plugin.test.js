import { beforeEach, describe, expect, it, vi } from "vitest"
import { makeCtx } from "../test-helpers.js"

const loadPlugin = async () => {
  await import("./plugin.js?test=" + Math.random())
  return globalThis.__openusage_plugin
}

// Shape seen from muse.ai's fetchSubscriptionAction on 2026-12-15 (free plan).
function subscription(overrides) {
  return Object.assign({
    subscriptionType: "FREE",
    tier: { tierId: "hatch_free", name: "Muse 免費版", tierCode: "HATCH_FREE", isPaid: false, rank: 0 },
    usage: { state: "METERED", percentUsed: 35, resetsAt: 1797469206, quotaStatus: "SUFFICIENT" },
    topupBalance: 280000000,
    topupTotal: 280000000,
  }, overrides)
}

function answer(ctx, result) {
  ctx.host.muse = { webSubscriptionJson: vi.fn(() => JSON.stringify(result)) }
}

describe("muse-web plugin", () => {
  let ctx
  beforeEach(() => {
    delete globalThis.__openusage_plugin
    ctx = makeCtx()
  })

  it("shows the weekly allowance, extra tokens and plan", async () => {
    answer(ctx, { status: "ok", reply: { success: true, subscription: subscription({ topupBalance: 210000000 }) } })
    const plugin = await loadPlugin()
    const result = plugin.probe(ctx)
    expect(result.plan).toBe("Muse 免費版")
    expect(result.lines).toEqual([
      expect.objectContaining({ type: "progress", label: "Weekly", used: 35, limit: 100, resetsAt: new Date(1797469206 * 1000).toISOString(), periodDurationMs: 7 * 24 * 3600 * 1000 }),
      expect.objectContaining({ type: "progress", label: "Extra tokens", used: 25, limit: 100 }),
    ])
  })

  it("leaves out extra tokens when the account has none", async () => {
    answer(ctx, { status: "ok", reply: { success: true, subscription: subscription({ topupTotal: 0, topupBalance: 0 }) } })
    const plugin = await loadPlugin()
    expect(plugin.probe(ctx).lines.map((line) => line.label)).toEqual(["Weekly"])
  })

  it("asks to sign in, or to sign in again after expiry", async () => {
    const plugin = await loadPlugin()
    answer(ctx, { status: "signed_out" })
    expect(() => plugin.probe(ctx)).toThrow("Not signed in to Muse. Press 登入 Muse to sign in.")
    answer(ctx, { status: "signed_out", expired: true })
    expect(() => plugin.probe(ctx)).toThrow("Muse sign-in expired. Press 登入 Muse to sign in again.")
  })

  it("explains when the website changed", async () => {
    answer(ctx, { status: "failed", reason: "action_not_found" })
    const plugin = await loadPlugin()
    expect(() => plugin.probe(ctx)).toThrow("Muse changed its website and the usage data could not be found. Try again later.")
    expect(ctx.host.log.error).toHaveBeenCalledWith("muse web usage failed: action_not_found")
  })

  it("fails loudly when the reply shape changes", async () => {
    const plugin = await loadPlugin()
    answer(ctx, { status: "ok", reply: { success: false } })
    expect(() => plugin.probe(ctx)).toThrow("Muse usage response changed.")
    answer(ctx, { status: "ok", reply: { success: true, subscription: subscription({ usage: { state: "UNMETERED" } }) } })
    expect(() => plugin.probe(ctx)).toThrow("Muse usage response changed.")
  })
})
