(function () {
  // Reads the weekly allowance that muse.ai shows under Settings > Usage. The host calls
  // muse.ai's own subscription action with the web sign-in the user saved from the
  // widget's 登入 Muse window; this plugin never sees the cookies.
  const WEEK_MS = 7 * 24 * 60 * 60 * 1000
  const SIGN_IN_HINT = "Not signed in to Muse. Press 登入 Muse to sign in."
  const EXPIRED_HINT = "Muse sign-in expired. Press 登入 Muse to sign in again."
  const CHANGED = "Muse usage response changed."

  function finiteNumber(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : null
  }

  function clampPercent(value) {
    return Math.max(0, Math.min(100, value))
  }

  function readSubscription(ctx) {
    const result = ctx.util.tryParseJson(ctx.host.muse.webSubscriptionJson())
    if (!result) throw CHANGED
    if (result.status === "signed_out") throw result.expired ? EXPIRED_HINT : SIGN_IN_HINT
    if (result.status !== "ok") {
      ctx.host.log.error("muse web usage failed: " + String(result.reason))
      if (result.reason === "action_not_found" || result.reason === "action_rejected") {
        throw "Muse changed its website and the usage data could not be found. Try again later."
      }
      if (result.reason === "unsupported_platform") throw "Muse usage is only supported on macOS."
      throw "Muse usage request failed. Check your connection and try again."
    }
    const reply = result.reply
    if (!reply || reply.success !== true || !reply.subscription || typeof reply.subscription !== "object") {
      ctx.host.log.error("muse web usage reply had no subscription")
      throw CHANGED
    }
    return reply.subscription
  }

  function probe(ctx) {
    const subscription = readSubscription(ctx)
    const usage = subscription.usage || {}
    const percentUsed = finiteNumber(usage.percentUsed)
    const resetsAtSec = finiteNumber(usage.resetsAt)
    if (percentUsed === null || percentUsed < 0) {
      ctx.host.log.error("muse web usage missing percentUsed, state=" + String(usage.state))
      throw CHANGED
    }

    const lines = [
      ctx.line.progress({
        label: "Weekly",
        used: clampPercent(percentUsed),
        limit: 100,
        format: { kind: "percent" },
        resetsAt: resetsAtSec === null ? null : new Date(resetsAtSec * 1000).toISOString(),
        periodDurationMs: WEEK_MS,
      }),
    ]

    const topupTotal = finiteNumber(subscription.topupTotal)
    const topupBalance = finiteNumber(subscription.topupBalance)
    if (topupTotal !== null && topupTotal > 0 && topupBalance !== null) {
      lines.push(ctx.line.progress({
        label: "Extra tokens",
        used: clampPercent(((topupTotal - topupBalance) / topupTotal) * 100),
        limit: 100,
        format: { kind: "percent" },
      }))
    }

    const tier = subscription.tier
    const plan = tier && typeof tier.name === "string" && tier.name.trim() ? tier.name.trim() : null
    return { plan, lines }
  }

  globalThis.__openusage_plugin = { id: "muse-web", probe }
})()
