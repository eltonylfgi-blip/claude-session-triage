import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scan } from '../lib/scan.mjs';
import { renderPanel } from '../lib/report.mjs';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'session-triage-test-'));
const projectsDir = path.join(base, 'projects');
const proj = path.join(projectsDir, 'P-fake');
fs.mkdirSync(proj, { recursive: true });

function hoursAgo(h) {
  return new Date(Date.now() - h * 3_600_000).toISOString();
}

function jsonl(name, records, activityHours, mtimeHours = activityHours) {
  const p = path.join(proj, name);
  const activityTimestamp = hoursAgo(activityHours);
  const lines = records
    .map((r) => (r.type === 'user' || r.type === 'assistant' ? { ...r, timestamp: activityTimestamp } : r))
    .map((r) => JSON.stringify(r))
    .join('\n') + '\n';
  fs.writeFileSync(p, lines, 'utf8');
  const t = (Date.now() - mtimeHours * 3_600_000) / 1000;
  fs.utimesSync(p, t, t);
  return p;
}

function userMsg(text, cwd) {
  return { type: 'user', message: { role: 'user', content: [{ type: 'text', text }] }, cwd };
}
function asstMsg(text) {
  return { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } };
}

const wall = 'Long turn with lots of unrelated technical detail. '.repeat(20);

// 1) idle chat with a real 📍 marker + a decision-shaped question
jsonl(
  'aaa-marker.jsonl',
  [
    userMsg('set up the auth flow', 'C:\\fake\\proj-a'),
    asstMsg(wall + '\n\n📍 Status: auth flow is wired, tests pass.\nShould I use Google or GitHub for the OAuth provider?'),
  ],
  6
);

// 2) idle chat with NO marker at all (tail fallback must still work, zero setup)
jsonl('bbb-no-marker.jsonl', [userMsg('explain this quickly', 'C:\\fake\\proj-b'), asstMsg(wall + 'Done, nothing else pending here.')], 9);

// 3) active chat (not idle yet) — must be excluded from idle/decisions
jsonl('ccc-active.jsonl', [userMsg('give me logo ideas', 'C:\\fake\\proj-c'), asstMsg(wall + '📍 Status: waiting on your pick.')], 0.5);

// 4) a subagent transcript — must be ignored entirely
jsonl('agent-xyz.jsonl', [asstMsg(wall + '📍 Status: should not appear.')], 9);

// 5) a routine/scheduled-task session — must be grouped separately, never in idle/decisions
jsonl(
  'ddd-routine.jsonl',
  [userMsg('<scheduled-task name="nightly-build" file="x.md"> run it', 'C:\\fake\\proj-d'), asstMsg(wall + '📍 Status: should not count as pending.')],
  7
);

// 6) too old — outside the look-back window, must be dropped entirely
jsonl('eee-too-old.jsonl', [userMsg('ancient task', 'C:\\fake\\proj-e'), asstMsg(wall + '📍 Status: stale.')], 30 * 24);

// 7) a 📍 marker that's only a quoted/pasted example — must NOT count as real state
jsonl(
  'fff-quoted-example.jsonl',
  [
    userMsg('show me what the marker looks like', 'C:\\fake\\proj-f'),
    asstMsg(wall + 'Sure, like this:\n```\n📍 Status: fake example, not real state\n```\nHope that helps.'),
  ],
  8
);

// 8) transcript activity is old but Claude touched the file recently with untimestamped UI state.
// Recency must come from the newest valid internal timestamp, not filesystem mtime.
jsonl(
  'ggg-fake-recent-mtime.jsonl',
  [
    userMsg('track this abandoned session', 'C:\\fake\\proj-g'),
    asstMsg(wall + 'This session is genuinely idle even though its file was touched recently.'),
    { type: 'last-prompt', leafUuid: 'state-only-write-without-timestamp' },
  ],
  8,
  0.1
);

let failures = [];
let checks = 0;
function check(name, cond) {
  checks += 1;
  console.log(`  [${cond ? 'PASS' : 'FAIL'}] ${name}`);
  if (!cond) failures.push(name);
}

const result = scan({ projectsDir, quietHours: 4, recentDays: 10, decisionMaxHours: 72 });
const panel = renderPanel(result);

check('idle picks up exactly the 4 real idle+valid sessions', result.idle.length === 4);
check('marker session extracted via "marker" and its decision hint detected', result.idle.some((e) => e.stateType === 'marker' && /oauth provider/i.test(e.decision)));
check('no-marker session still triaged via tail fallback (zero setup works)', result.idle.some((e) => e.stateType === 'tail' && /nothing else pending/i.test(e.state)));
check('active (not yet idle) session excluded from idle list', !result.idle.some((e) => e.title && e.title.includes('logo ideas')));
check('active session shows up in the active list instead', result.active.some((a) => /logo ideas/i.test(a.title)));
check('subagent transcript ignored entirely', !result.idle.some((e) => /should not appear/i.test(e.state)) && result.idle.length + result.active.length === 5);
check('routine session grouped separately, not triaged as idle', result.routines.has('\u{1F916} routine: nightly-build') && !result.idle.some((e) => /should not count/i.test(e.state)));
check('too-old session dropped by the look-back window', !result.idle.some((e) => /stale/.test(e.state)));
check('quoted/fenced marker example not treated as real state', result.idle.some((e) => e.stateType === 'tail' && /Hope that helps/.test(e.state)));
const fakeRecent = result.idle.find((e) => e.sessionId === 'ggg-fake-recent-mtime');
check('untimestamped state write cannot make an 8h-idle session look active', fakeRecent && fakeRecent.hours >= 7.9 && fakeRecent.hours < 8.2);
check('panel renders all four sections', ['Pending decisions', 'Active now', 'Routines / scheduled', 'Idle sessions'].every((s) => panel.includes(s)));
check('panel surfaces the OAuth decision under Pending decisions', panel.split('## \u{1F525}')[0].includes('OAuth'));

fs.rmSync(base, { recursive: true, force: true });

console.log(`=== ${failures.length === 0 ? 'ALL GREEN' : 'FAILURES: ' + failures.join(', ')} (${checks - failures.length}/${checks}) ===`);
process.exit(failures.length === 0 ? 0 : 1);
