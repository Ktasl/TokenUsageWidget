(function () {
  // Reads the Muse Code subscription allowance from `muse usage --json` (Muse 1.4.13+).
  // The CLI answers from the allowance it last saw, without a model call, so refreshing
  // never spends quota. The widget never reads or stores the Muse sign-in itself.
  const FIVE_HOURS_MS = 5 * 60 * 60 * 1000
  const WEEK_MS = 7 * 24 * 60 * 60 * 1000
  const LOGIN_HINT = "Muse Code is not signed in. Run `muse` and sign in."

  function finiteNumber(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : null
  }

  function clampPercent(value) {
    // An exhausted window reports past 100 (e.g. 104).
    return Math.max(0, Math.min(100, value))
  }

  function readWindow(raw) {
    if (!raw || typeof raw !== "object") return null
    const used = finiteNumber(raw.usedPercent)
    const resetsAtMs = finiteNumber(raw.resetsAtMs)
    if (used === null || used < 0 || resetsAtMs === null) return null
    return { used: clampPercent(used), resetsAt: new Date(resetsAtMs).toISOString() }
  }

  function runUsage(ctx) {
    const result = ctx.util.tryParseJson(ctx.host.muse.usageJson())
    if (!result || result.status === "not_installed") {
      throw "Muse Code CLI not found. Install it from dev.meta.ai, then run `muse` and sign in."
    }
    if (result.status !== "ok") {
      ctx.host.log.error("muse usage failed: " + String(result.reason))
      throw "Muse Code CLI could not run. Try again later."
    }
    return result
  }

  function probe(ctx) {
    const result = runUsage(ctx)
    const report = ctx.util.tryParseJson(result.stdout)
    if (!report || typeof report !== "object" || Array.isArray(report)) {
      ctx.host.log.error("muse usage exited " + String(result.exitCode) + " without a JSON report")
      if (result.exitCode !== 0) {
        throw "Muse Code could not report usage. Update to Muse 1.4.13 or later, or run `muse` and sign in."
      }
      throw "Muse Code usage response changed."
    }

    const allowance = report.allowance
    if (allowance === null || allowance === undefined) {
      if (report.reason === "no_allowance") throw "No Muse Code subscription on this sign-in."
      if (report.reason === "api_key") throw "Muse Code is using an API key. Sign in with your subscription to see quota: run `muse`, then /login."
      if (report.reason === "server_sent_no_usage") throw "No Muse Code quota reading yet. Use Muse Code once, then refresh."
      ctx.host.log.error("muse usage returned no allowance, reason=" + String(report.reason))
      throw LOGIN_HINT
    }

    const session = readWindow(allowance.window)
    const weekly = readWindow(allowance.weekly)
    if (!session || !weekly) {
      ctx.host.log.error("muse usage allowance missing window fields")
      throw "Muse Code usage response changed."
    }

    return {
      plan: null,
      lines: [
        ctx.line.progress({
          label: "Session",
          used: session.used,
          limit: 100,
          format: { kind: "percent" },
          resetsAt: session.resetsAt,
          periodDurationMs: FIVE_HOURS_MS,
        }),
        ctx.line.progress({
          label: "Weekly",
          used: weekly.used,
          limit: 100,
          format: { kind: "percent" },
          resetsAt: weekly.resetsAt,
          periodDurationMs: WEEK_MS,
        }),
      ],
    }
  }

  globalThis.__openusage_plugin = { id: "muse", probe }
})()
