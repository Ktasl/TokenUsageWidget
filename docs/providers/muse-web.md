# Muse (muse.ai)

Tracks the weekly allowance of Meta's Muse agent on muse.ai, the same numbers as Settings > General > Usage on the website.

> Reverse-engineered, undocumented. Uses muse.ai's own web session and may break when Meta changes the site.

## Overview

- **Source:** muse.ai's `fetchSubscriptionAction` (a Next.js server action behind Settings > Usage)
- **Auth:** your muse.ai web sign-in, saved by the widget in the macOS Keychain (service `TokenUsageWidget-muse-web`)
- **Usage unit:** percent of the weekly allowance used
- **Reset period:** weekly, with the reset time from Muse
- **Plan:** the plan name Muse shows (for example the free plan)

## Setup

1. Enable the Muse plugin in settings.
2. The card says you are not signed in. Press **登入 Muse**.
3. Sign in to muse.ai in the window that opens. When you see your chats, close the window.
4. Refresh the card.

While the sign-in window is open, the widget copies only the muse.ai cookies and saves them when the window closes. It never sees your password. To remove the saved sign-in, delete `TokenUsageWidget-muse-web` in Keychain Access.

## What the card shows

| Line | Meaning |
|------|---------|
| Weekly | Share of the weekly allowance used, with its reset time |
| Extra tokens | Share of purchased or granted extra tokens used (only when you have some) |

## How it finds the data

The server action has an id that changes when Meta updates muse.ai. The widget finds it by scanning muse.ai's JavaScript files for `fetchSubscriptionAction`, saves it, and only scans again when muse.ai rejects the saved id. A scan downloads many script files (tens of MB), so the first refresh after a muse.ai update can take longer.

## Messages

| Message | What to do |
|---------|------------|
| Not signed in / sign-in expired | Press **登入 Muse** and sign in again. |
| Muse changed its website | The usage data could not be found. Try later; the plugin may need an update. |
| Request failed | Check your connection. |

This is separate from the [Muse Code](muse.md) card, which reads the Muse Code CLI subscription.
