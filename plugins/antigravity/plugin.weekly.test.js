import { beforeEach, describe, expect, it, vi } from "vitest"
import { makeCtx } from "../test-helpers.js"

const userStatus = {
  userStatus: {
    cascadeModelConfigData: {
      clientModelConfigs: [
        { label: "Gemini 3.1 Pro (High)", quotaInfo: { remainingFraction: 0.9, resetTime: "2026-02-08T09:10:56Z" } },
        { label: "Claude Sonnet 4.6 (Thinking)", quotaInfo: { remainingFraction: 1, resetTime: "2026-02-08T09:10:56Z" } },
      ],
    },
  },
}

function summary(groups) {
  return { response: { groups } }
}

const weeklySummary = summary([
  {
    displayName: "Gemini Models",
    buckets: [
      { bucketId: "gemini-5h", displayName: "Five Hour Limit", window: "5h", remainingFraction: 0.99, resetTime: "2026-02-08T09:10:56Z" },
      { bucketId: "gemini-weekly", displayName: "Weekly Limit", window: "weekly", remainingFraction: 0.97, resetTime: "2026-02-12T00:00:00Z" },
    ],
  },
  {
    displayName: "Claude and GPT models",
    buckets: [
      { bucketId: "claude-weekly", displayName: "Weekly Limit", window: "weekly", remainingFraction: 0.42, resetTime: "2026-02-13T00:00:00Z" },
    ],
  },
])

async function probeWith(summaryResponse, opts = {}) {
  delete globalThis.__openusage_plugin
  vi.resetModules()
  const ctx = makeCtx()
  ctx.host.sqlite.query.mockReturnValue("[]")
  ctx.host.ls.discover.mockImplementation((o) => {
    if (opts.agyOnly ? o.processName === "agy" : o.processName !== "agy") {
      return { pid: 1, csrf: "csrf", ports: [42001], extensionPort: null }
    }
    return null
  })
  const calls = []
  ctx.host.http.request.mockImplementation((req) => {
    const url = String(req.url)
    calls.push({ url, body: req.bodyText })
    if (url.includes("GetUnleashData")) return { status: 200, bodyText: "{}" }
    if (url.includes("GetUserStatus")) return { status: 200, bodyText: JSON.stringify(userStatus) }
    if (url.includes("RetrieveUserQuotaSummary")) {
      if (summaryResponse instanceof Error) throw summaryResponse
      if (typeof summaryResponse === "number") return { status: summaryResponse, bodyText: "" }
      return { status: 200, bodyText: JSON.stringify(summaryResponse) }
    }
    return { status: 500, bodyText: "" }
  })
  await import("./plugin.js")
  const result = globalThis.__openusage_plugin.probe(ctx)
  return { result, calls, ctx }
}

describe("antigravity weekly quota", () => {
  beforeEach(() => {
    delete globalThis.__openusage_plugin
    vi.resetModules()
  })

  it("adds Gemini and Claude weekly remaining from RetrieveUserQuotaSummary", async () => {
    const { result, calls } = await probeWith(weeklySummary)
    const gemini = result.lines.find((l) => l.label === "Gemini Weekly")
    const claude = result.lines.find((l) => l.label === "Claude Weekly")
    expect(gemini).toMatchObject({ type: "progress", used: 3, limit: 100, resetsAt: "2026-02-12T00:00:00Z", periodDurationMs: 7 * 24 * 60 * 60 * 1000 })
    expect(claude).toMatchObject({ type: "progress", used: 58, limit: 100, resetsAt: "2026-02-13T00:00:00Z" })
    // 5-hour model lines stay as before
    expect(result.lines.find((l) => l.label === "Gemini Pro")).toMatchObject({ type: "progress", used: 10 })
    const summaryCall = calls.find((c) => c.url.includes("RetrieveUserQuotaSummary"))
    expect(summaryCall.url).toBe("https://127.0.0.1:42001/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary")
    expect(JSON.parse(summaryCall.body)).toMatchObject({ metadata: { ideName: "antigravity" } })
  })

  it("reads weekly quota from the agy local server too", async () => {
    const { result } = await probeWith(weeklySummary, { agyOnly: true })
    expect(result.lines.find((l) => l.label === "Claude Weekly")).toMatchObject({ type: "progress", used: 58 })
  })

  it("ignores 5-hour buckets", async () => {
    const { result } = await probeWith(summary([
      { displayName: "Gemini Models", buckets: [{ window: "5h", remainingFraction: 0.5, resetTime: "2026-02-08T09:10:56Z" }] },
    ]))
    expect(result.lines.some((l) => l.label.endsWith("Weekly"))).toBe(false)
  })

  it("shows unknown quota text instead of a percentage when the weekly fraction is missing", async () => {
    const { result } = await probeWith(summary([
      { displayName: "Claude and GPT models", buckets: [{ window: "weekly", resetTime: "2026-02-13T00:00:00Z" }] },
    ]))
    expect(result.lines.find((l) => l.label === "Claude Weekly")).toMatchObject({ type: "text", value: "未提供有效額度" })
  })

  it.each([500, new Error("boom")])("keeps the 5-hour lines and logs when the summary call fails (%s)", async (failure) => {
    const { result, ctx } = await probeWith(failure)
    expect(result.lines.find((l) => l.label === "Gemini Pro")).toMatchObject({ type: "progress" })
    expect(result.lines.some((l) => l.label.endsWith("Weekly"))).toBe(false)
    expect(ctx.host.log.warn).toHaveBeenCalled()
  })
})

describe("antigravity Gemini 4 model pools", () => {
  it("puts Gemini 4 Neon/Carbon/Hydrogen and Orchestrator in the Gemini pool, not Claude", async () => {
    delete globalThis.__openusage_plugin
    vi.resetModules()
    const ctx = makeCtx()
    ctx.host.sqlite.query.mockReturnValue("[]")
    ctx.host.ls.discover.mockImplementation((o) => (o.processName === "agy" ? null : { pid: 1, csrf: "csrf", ports: [42001], extensionPort: null }))
    const configs = [
      { label: "Gemini 4 Neon (High)", quotaInfo: { remainingFraction: 0.5, resetTime: "2026-12-15T19:06:06Z" } },
      { label: "Gemini 4 Carbon (Low)", quotaInfo: { remainingFraction: 0.5, resetTime: "2026-12-15T19:06:06Z" } },
      { label: "Gemini 4 Hydrogen (XHigh)", quotaInfo: { remainingFraction: 0.5, resetTime: "2026-12-15T19:06:06Z" } },
      { label: "Orchestrator (Neon/Carbon/Argon)", quotaInfo: { remainingFraction: 0.5, resetTime: "2026-12-15T19:06:06Z" } },
      { label: "Claude Opus 5.5 (High)", quotaInfo: { remainingFraction: 1, resetTime: "2026-12-15T20:44:00Z" } },
    ]
    ctx.host.http.request.mockImplementation((req) => {
      const url = String(req.url)
      if (url.includes("GetUnleashData")) return { status: 200, bodyText: "{}" }
      if (url.includes("GetUserStatus")) return { status: 200, bodyText: JSON.stringify({ userStatus: { cascadeModelConfigData: { clientModelConfigs: configs } } }) }
      return { status: 500, bodyText: "" }
    })
    await import("./plugin.js")
    const { lines } = globalThis.__openusage_plugin.probe(ctx)
    expect(lines.map((l) => l.label)).toEqual(["Gemini Pro", "Claude"])
    expect(lines[0]).toMatchObject({ type: "progress", used: 50, resetsAt: "2026-12-15T19:06:06Z" })
    expect(lines[1]).toMatchObject({ type: "progress", used: 0, resetsAt: "2026-12-15T20:44:00Z" })
  })
})
