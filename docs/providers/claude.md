# Claude Code

> Reverse-engineered, undocumented API. May change without notice.

## Overview

- **Protocol:** REST (plain JSON)
- **Base URL:** `https://api.anthropic.com`
- **Auth provider:** `platform.claude.com` (OAuth 2.0)
- **Beta header required:** `anthropic-beta: oauth-2025-04-20`
- **Utilization:** integer percentage (0-100)
- **Credits:** cents (divide by 100 for dollars)
- **Timestamps:** ISO 8601 (response), unix milliseconds (credentials file)

## Endpoints

### GET /api/oauth/usage

Returns rate limit windows and optional extra credits.

#### Headers

| Header | Required | Value |
|---|---|---|
| Authorization | yes | `Bearer <access_token>` |
| Accept | yes | `application/json` |
| Content-Type | yes | `application/json` |
| anthropic-beta | yes | `oauth-2025-04-20` |

#### Response

```jsonc
{
  "five_hour": {
    "utilization": 25,              // % used in 5h rolling window
    "resets_at": "2026-01-28T15:00:00Z"
  },
  "seven_day": {
    "utilization": 40,              // % used in 7-day window
    "resets_at": "2026-02-01T00:00:00Z"
  },
  "seven_day_opus": {               // separate weekly Opus limit (optional, plan-dependent)
    "utilization": 0,
    "resets_at": "2026-02-01T00:00:00Z"
  },
  "seven_day_omelette": {           // separate weekly Claude Design limit (optional, plan-dependent)
    "utilization": 0,
    "resets_at": "2026-02-01T00:00:00Z"
  },
  "limits": [                       // optional scoped limits; model names come from the response
    {
      "kind": "weekly_scoped",
      "percent": 18,                // % used in this model-scoped weekly window
      "resets_at": "2026-02-01T00:00:00Z",
      "scope": { "model": { "display_name": "Fable" } }
    }
  ],
  "extra_usage": {                  // on-demand overage credits (optional)
    "is_enabled": true,
    "used_credits": 500,            // cents spent
    "monthly_limit": 10000,         // cents cap (0 = unlimited)
    "currency": "USD"
  }
}
```

All windows are enforced simultaneously — hitting any limit throttles the user.
When `limits` contains a `weekly_scoped` row whose model name includes Fable, the plugin shows it as a separate weekly progress line. It does not infer a zero when the row is absent.

## Authentication

### Token Location

On macOS, OpenUsage reads Claude Code credentials from Keychain first. The default service name is:

```text
Claude Code-credentials
```

When `CLAUDE_CONFIG_DIR` is set, Claude Code may use a config-specific service name instead. OpenUsage checks this hashed name before the default service:

```text
Claude Code-credentials-<sha256(CLAUDE_CONFIG_DIR).slice(0, 8)>
```

Keychain values use the same JSON structure as the legacy credentials file:

```jsonc
{
  "claudeAiOauth": {
    "accessToken": "<jwt>",          // OAuth access token (Bearer)
    "refreshToken": "<token>",
    "expiresAt": 1738300000000,      // unix ms
    "scopes": ["..."],
    "subscriptionType": "pro",
    "rateLimitTier": "..."
  }
}
```

**Fallback:** `~/.claude/.credentials.json`. This file can be left behind by older Claude Code versions, so it is treated as a fallback when Keychain does not contain usable credentials.

### Token Refresh

The plugin never refreshes or rewrites Claude Code's login. It only reads the access token that Claude Code keeps up to date.

- Refresh tokens are single-use. If the plugin refreshed too, it would race with Claude Code, and the side that loses gets `invalid_grant`, after which Claude Code clears its saved login.
- Anthropic does not allow third-party apps to store or manage Claude.ai credentials ([Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)).

When the stored token has expired, or the usage endpoint answers 401/403, the card says the sign-in has expired and asks you to run `claude` in Terminal. The Claude desktop app keeps its own login and does not update the token this plugin reads.

On macOS the card then shows an "在終端機開啟 Claude Code" button. It opens Terminal and runs the official `claude` CLI in a login shell, so Claude Code can renew its own sign-in (type `/login` if it asks). The widget does not read or change anything during this step.
