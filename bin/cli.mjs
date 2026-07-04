#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { scan, DEFAULTS } from '../lib/scan.mjs';
import { renderPanel } from '../lib/report.mjs';

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--quiet-hours') opts.quietHours = Number(argv[++i]);
    else if (a === '--recent-days') opts.recentDays = Number(argv[++i]);
    else if (a === '--projects-dir') opts.projectsDir = argv[++i];
    else if (a === '--out') opts.out = argv[++i];
    else if (a === '--json') opts.json = true;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const result = scan(opts);

if (opts.json) {
  console.log(
    JSON.stringify(
      {
        generatedAt: result.generatedAt,
        idle: result.idle,
        active: result.active,
        routines: Object.fromEntries(result.routines),
      },
      null,
      2
    )
  );
  process.exit(0);
}

const panel = renderPanel(result);
const outPath = path.resolve(opts.out || 'SESSION_TRIAGE.md');
fs.writeFileSync(outPath, panel, 'utf8');

const decisions = result.idle.filter((e) => e.decision).length;
console.log(
  `session-triage: ${result.idle.length} idle session(s) triaged (${decisions} with a pending decision), ` +
    `${result.active.length} still active, ${result.routines.size} routine group(s). Written to ${outPath}`
);
if (!fs.existsSync(DEFAULTS.projectsDir) && !opts.projectsDir) {
  console.log(`note: default projects dir not found (${DEFAULTS.projectsDir}) — pass --projects-dir if yours lives elsewhere.`);
}
