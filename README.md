# 🧺 claude-session-triage

![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg) ![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-5A45FF) ![Zero dependencies](https://img.shields.io/badge/dependencies-zero-brightgreen) ![No network calls](https://img.shields.io/badge/network%20calls-none-brightgreen) ![Tests: 12/12](https://img.shields.io/badge/tests-12%2F12-brightgreen)

**You have 15 Claude Code chats open across different projects. Three of them are waiting on you
to answer something. Which three?**

`claude-session-triage` scans every local Claude Code session on this machine, finds the ones
that have gone idle long enough to count as abandoned, extracts what each was waiting on, and
gives you one panel: **what's actually still open, ranked by what needs you.**

![claude-session-triage puts pending decisions first, followed by active work, routines, and idle sessions](assets/session-triage-preview.svg)

*Pending decisions rise to the top; active work and scheduled routines stay out of the way.*

```
$ npx github:eltonylfgi-blip/claude-session-triage

session-triage: 6 idle session(s) triaged (2 with a pending decision), 3 still active, 1 routine group.
Written to SESSION_TRIAGE.md
```

### What the panel looks like

```markdown
# 🧺 Claude Code Session Triage
> Generated 2026-07-06 21:40 UTC · idle threshold: 4h · look-back window: 10d · this machine only

## ✋ Pending decisions (2)
- **auth-flow refactor** → Should I use Google or GitHub for OAuth?  _(idle 26h ago)_
- **pricing page** → Ship the €9 tier now, or wait for annual billing?  _(idle 3d ago)_

## 🔥 Active now (< 4h idle) — not triaged yet
- data-pipeline fixes _(my-app, 1h ago)_

## 🤖 Routines / scheduled tasks — auto-managed, never triaged
## 🧺 Idle sessions (≥ 4h idle) — safe to consider these dropped/parked
…
```

*(Synthetic example; your panel is built from your own sessions and never leaves your machine.)*

## Why this and not "session memory"?

There are already several good tools that give Claude Code **persistent memory / recall** — they
answer *"what did we discuss last week"* by searching or replaying old transcripts on demand
(pull). This is a different tool solving a different problem: it doesn't search history, and it
doesn't answer questions about the past. It's a **push**, not a pull — it watches which sessions
have gone quiet *right now* and tells you which ones still have an open thread, without you having
to know to ask. If you already use a recall/memory tool, this is a natural companion, not a
replacement.

It's also not a live-session monitor (Claude Code's own **Agent View**, or tools like
`claude-sessions-monitor`) — those show you sessions that are currently *running*. This tool does
the opposite: it's archaeology on sessions that have gone **idle**, which is exactly the blind spot
those tools leave.

## What it does

1. Walks `~/.claude/projects/**/*.jsonl` — every session, every project, on this machine.
2. Classifies each one:
   - **Idle** (default: no activity for ≥4h) → triaged.
   - **Active** (< 4h) → left alone, listed separately.
   - **Routine** (a Claude Code scheduled-task/cron session) → auto-managed, grouped separately,
     never treated as "pending" — this is detected from Claude Code's own `<scheduled-task>`
     session marker, not a guess.
   - Subagent transcripts (`agent-*.jsonl`) are ignored entirely — they're not top-level chats.
   - Recency comes from the newest valid timestamp inside the transcript, not filesystem modification
     time, so untimestamped Claude state writes cannot make an abandoned session look active again.
3. For every idle session, extracts **what it was waiting on**:
   - If the session ends a turn with a `📍` line (a tiny, optional convention — see below), that's
     used directly.
   - If not, it falls back to the tail of the last message. **Zero setup required** — you get a
     useful panel on your very first run, before adopting any convention.
4. Best-effort flags a **pending decision** — a line ending in `?`, or an English decision-shaped
   phrase ("should I", "which one", "let me know", "your call", …) near the end of the extracted
   state. This is a heuristic, not a guarantee — read the panel, don't trust it blindly.
5. Writes `SESSION_TRIAGE.md` and prints a one-line summary. Nothing leaves your machine — no
   network calls, zero dependencies.

## Install

As a Claude Code plugin:

```
/plugin marketplace add eltonylfgi-blip/claude-session-triage
/plugin install session-triage@cc-session-triage
```

Then inside Claude Code: `/session-triage:panel` — or ask "what's pending across my chats".

From the terminal, no install needed (not on the npm registry yet, but `npx` can run straight from
GitHub):

```bash
npx github:eltonylfgi-blip/claude-session-triage
```

Options:

```bash
npx github:eltonylfgi-blip/claude-session-triage -- --quiet-hours 1     # lower the idle threshold (default 4h)
npx github:eltonylfgi-blip/claude-session-triage -- --recent-days 30    # widen the look-back window (default 10d)
npx github:eltonylfgi-blip/claude-session-triage -- --projects-dir /path/to/.claude/projects
npx github:eltonylfgi-blip/claude-session-triage -- --json             # machine-readable output instead of markdown
```

Or clone it and run directly: `git clone` + `node bin/cli.mjs [options]`.

## The optional `📍` convention

You don't need this — the tail fallback already works. But if you end a non-trivial turn with a
short status line, extraction gets much more precise:

```
📍 Status: auth flow is wired, tests pass. Should I use Google or GitHub for OAuth?
```

Anything after a line starting with `📍` (not inside a code fence, not quoted with `>`) is treated
as the session's current state.

## Honest limits

- Only sees sessions on **this machine** (`~/.claude` doesn't sync between computers).
- The decision-hint heuristic is **English-only** in v0.1 — it won't flag phrasing in other
  languages, though the tail/marker extraction itself is language-agnostic.
- It's a heuristic, not a validator — unlike a hook that blocks a turn from ending without a state
  summary, this tool never stops you from doing anything. It only reports on what it finds.

## Tests

```bash
npm test
```

12/12 checks, synthetic fixtures covering: marker extraction, zero-setup tail fallback, active vs.
idle classification, transcript-timestamp recency despite a fresh file modification time,
subagent-transcript exclusion, scheduled-task/routine exclusion, stale-session drop-off, and
quoted/fenced markers correctly ignored as non-real state.

## Part of a small suite

I run Claude Code heavily, across many parallel sessions, and publish the friction-removers that come out of that as small, local-first tools:

- **[usage-guard](https://github.com/eltonylfgi-blip/claude-code-usage-guard)** — in-session warnings before the 5-hour/weekly plan quota cuts you off.
- **[claude-session-triage](https://github.com/eltonylfgi-blip/claude-session-triage)** *(this repo)* — finds every idle Claude Code session across your projects and reports what each one was still waiting on.
- **[claude-usage-pacer](https://github.com/eltonylfgi-blip/claude-usage-pacer)** — a single-file local web app to pace your weekly quota so it lasts until the reset.

Same philosophy in all three: solve one real daily problem, keep it tiny, nothing leaves your machine.

## License

MIT
