function fmtAgo(hours) {
  if (hours < 1) return 'less than 1h ago';
  if (hours < 48) return `${Math.round(hours)}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function fmtWhen(date) {
  return date.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export function renderPanel({ idle, active, routines, generatedAt, config }) {
  const decisions = idle.filter((e) => e.decision);
  const L = [];

  L.push('# \u{1F9FA} Claude Code Session Triage');
  L.push('');
  L.push(
    `> Generated ${fmtWhen(generatedAt)} · idle threshold: ${config.quietHours}h · look-back window: ${config.recentDays}d · this machine only`
  );
  L.push('> Re-run any time: `npx github:eltonylfgi-blip/claude-session-triage` (or `/session-triage:panel` inside Claude Code).');
  L.push('');

  L.push(`## ✋ Pending decisions (${decisions.length})`);
  L.push('_Best-effort: a line ending in "?" or a decision-ish phrase, taken from the end of the last message._');
  if (decisions.length) {
    for (const e of decisions) {
      L.push(`- **${e.title || e.sessionId.slice(0, 8)}** → ${e.decision}  _(idle ${fmtAgo(e.hours)})_`);
    }
  } else {
    L.push('- (none detected)');
  }
  L.push('');

  L.push(`## \u{1F525} Active now (< ${config.quietHours}h idle) — not triaged yet`);
  if (active.length) {
    for (const a of active) {
      L.push(`- ${a.title || a.sessionId.slice(0, 8)} _(${a.project}, ${fmtAgo(a.hours)})_`);
    }
  } else {
    L.push('- (none)');
  }
  L.push('');

  L.push('## \u{1F916} Routines / scheduled tasks — auto-managed, never triaged');
  if (routines.size) {
    for (const [name, r] of [...routines.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      L.push(`- ${name} · ${r.count} session(s) in the last ${config.recentDays}d · latest ${fmtAgo(r.minHours)}`);
    }
  } else {
    L.push('- (none)');
  }
  L.push('');

  L.push(`## \u{1F9FA} Idle sessions (≥ ${config.quietHours}h idle) — safe to consider these dropped/parked`);
  if (!idle.length) {
    L.push(`- (nothing idle in the last ${config.recentDays} days)`);
  }
  for (const e of idle) {
    L.push('');
    L.push(`### ${e.title || '(untitled) ' + e.sessionId.slice(0, 8)}`);
    L.push(
      `- Project: **${e.project}** · idle: ${fmtAgo(e.hours)} · turns: ${e.turns} · state source: ${e.stateType}`
    );
    L.push(`- Resume: from that project's directory, run \`claude --resume ${e.sessionId}\``);
    for (const line of (e.state || '(empty)').split('\n')) {
      L.push('> ' + line);
    }
  }
  L.push('');
  return L.join('\n');
}
