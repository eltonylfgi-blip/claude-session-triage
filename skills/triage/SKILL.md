---
name: triage
description: Scan every local Claude Code session (across all projects on this machine), find the ones idle long enough to count as abandoned, extract what each was waiting on, and report a single triage panel. Use when the user asks "what did I leave open", "what's pending across my chats", "session triage", "what was I doing", or opens this after a break with several parallel Claude Code sessions.
---

# Session triage

Give the user a single, honest answer to "what's still open across all my Claude Code chats?" —
without them having to remember which window/project each one was in.

## Steps

1. Run the scanner:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/bin/cli.mjs"
   ```

   This writes `SESSION_TRIAGE.md` in the current directory and prints a one-line summary.

2. Read that file and report back in plain language, leading with the **Pending decisions** section
   (these are the sessions where the last message looked like it was waiting on the user). Then
   summarize idle sessions grouped by project, and mention routines/scheduled tasks only in passing
   (they're auto-managed, not something the user needs to act on).

3. If the user wants to resume one, give them the exact command from that session's entry
   (`claude --resume <sessionId>`, run from that project's own directory).

4. If `Idle sessions` is empty but the user swears they have abandoned chats, tell them the default
   idle threshold is 4h — pass `--quiet-hours 1` (via `node "${CLAUDE_PLUGIN_ROOT}/bin/cli.mjs" --quiet-hours 1`)
   to lower it, or `--recent-days` to widen the look-back window (default 10 days).

## Notes

- **Zero setup required.** Even sessions that never leave any special marker still get triaged (via
  a "tail" fallback — the last few hundred characters of the last message). Adding a short `📍` line
  at the end of a turn (e.g. "📍 waiting on: which auth provider to use") gives cleaner, more precise
  extraction, but it's optional.
- Scheduled/cron sessions (Claude Code's own `<scheduled-task>` sessions) are detected automatically
  and never show up as "pending decisions" — they manage themselves.
- Everything is local: it only reads `~/.claude/projects/**/*.jsonl` on this machine. No network
  calls, no data leaves the machine.
- This is NOT a memory/recall tool — it doesn't answer "what did we discuss last time" or let you
  search old conversations. It only tells you which of your CURRENT idle sessions still have
  something open, so nothing quietly falls through the cracks.
