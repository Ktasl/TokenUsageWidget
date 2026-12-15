# Muse Code

Tracks the Muse Code (Meta) subscription allowance: the 5-hour window and the weekly limit.

## Overview

- **Source:** the official Muse Code CLI, `muse usage --json` (Muse 1.4.13 or later)
- **Auth:** none in the widget. The CLI uses its own sign-in; the widget never reads or stores it.
- **Cost:** the command runs no model, so refreshing never spends quota.
- **Usage unit:** percent of each allowance used
- **Reset period:** 5 hours (Session) and weekly (Weekly)

## Setup

1. Install Muse Code from [dev.meta.ai](https://dev.meta.ai/docs/muse-code/).
2. Sign in with your subscription: run `muse` and choose browser sign-in (or `/login` inside a session).
3. Enable the Muse Code plugin in settings.

When the card says Muse Code is not signed in, press **在終端機開啟 Muse Code**. It opens Terminal running `muse`, where you sign in. Then refresh.

## What the card shows

| Line | Meaning |
|------|---------|
| Session | Share of the 5-hour window used, with its reset time |
| Weekly | Share of the weekly allowance used, with its reset time |

An exhausted window can report more than 100%; the card shows it as 100%.

## Messages

| Message | What to do |
|---------|------------|
| CLI not found | Install Muse Code. The widget looks in `~/.local/bin`, Homebrew and your PATH. |
| Not signed in | Run `muse` and sign in. |
| No subscription on this sign-in | Muse reports no plan allowance for this account. |
| Using an API key | Sign in with your subscription instead (`/login` in `muse`). |
| No quota reading yet | Muse has not seen an allowance yet. Use Muse Code once, then refresh. |
| Could not report usage | Update Muse to 1.4.13 or later. |

## Not supported

The Muse chat app and website (Meta One plans) have no known way to read remaining usage, so only the Muse Code subscription is tracked.
