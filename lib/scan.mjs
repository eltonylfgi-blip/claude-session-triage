import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const DEFAULTS = {
  projectsDir: path.join(os.homedir(), '.claude', 'projects'),
  quietHours: 4,          // idle >= this many hours -> counts as "abandoned", gets triaged
  recentDays: 10,         // idle longer than this (days) -> dropped entirely, too stale to matter
  decisionMaxHours: 72,   // a decision hint from a session idle longer than this is considered stale
};

const ROUTINE_TAG_RE = /<scheduled-task[^>]*\bname="([^"]+)"/;
const ROUTINE_PREFIX = '\u{1F916} routine: '; // 🤖 routine: <name>
const MARKER_RE = /^[ \t]*\u{1F4CD}/gmu; // 📍 at start of a line
const DECISION_LINE_RE = /(?:should i|which (?:one|option)|let me know|waiting for (?:your|you)|your call|you decide|please confirm|shall i|do you want)/i;

/** List session transcript files across all projects, skipping subagent transcripts. */
export function listSessionFiles(projectsDir) {
  const out = [];
  let projectDirs;
  try {
    projectDirs = fs.readdirSync(projectsDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of projectDirs) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(projectsDir, entry.name);
    let files;
    try {
      files = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const f of files) {
      if (!f.endsWith('.jsonl')) continue;
      if (f.startsWith('agent-')) continue; // subagent transcript, not a top-level chat
      out.push({ file: path.join(dir, f), sessionId: f.slice(0, -'.jsonl'.length), projectDirName: entry.name });
    }
  }
  return out;
}

function extractHumanTitle(content) {
  let txt = '';
  if (typeof content === 'string') {
    txt = content;
  } else if (Array.isArray(content)) {
    const block = content.find((b) => b && b.type === 'text');
    txt = (block && block.text) || '';
  }
  const routineMatch = ROUTINE_TAG_RE.exec(txt);
  if (routineMatch) return ROUTINE_PREFIX + routineMatch[1];
  txt = txt.replace(/<[^>]{1,400}>/g, ' ').replace(/\s+/g, ' ').trim();
  if (txt.length < 8 || /^caveat/i.test(txt)) return '';
  return txt.slice(0, 110);
}

export function isRoutine(title) {
  return (title || '').startsWith(ROUTINE_PREFIX);
}

/** One pass over a JSONL transcript: assistant turns (split at each genuine human message) + metadata. */
export function readTranscript(filePath) {
  const turns = [];
  let current = [];
  let title = '';
  let summary = '';
  let cwd = '';
  let lastTimestamp = '';
  let lastTimestampMs = -Infinity;

  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    return { turns: [], title: '', cwd: '', lastTimestamp: '' };
  }

  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!cwd && typeof obj.cwd === 'string') cwd = obj.cwd;
    if (typeof obj.timestamp === 'string') {
      const timestampMs = Date.parse(obj.timestamp);
      if (Number.isFinite(timestampMs) && timestampMs > lastTimestampMs) {
        lastTimestamp = obj.timestamp;
        lastTimestampMs = timestampMs;
      }
    }

    if (obj.type === 'summary' && typeof obj.summary === 'string') {
      summary = obj.summary;
      continue;
    }

    const content = obj.message && obj.message.content;

    if (obj.type === 'user') {
      const hasToolResult = Array.isArray(content) && content.some((b) => b && b.type === 'tool_result');
      if (!hasToolResult) {
        if (current.length) {
          turns.push(current.join('\n\n'));
          current = [];
        }
        if (!title) title = extractHumanTitle(content);
      }
      continue;
    }

    if (obj.type !== 'assistant') continue;
    const parts = [];
    if (typeof content === 'string') {
      parts.push(content);
    } else if (Array.isArray(content)) {
      for (const b of content) {
        if (b && b.type === 'text') parts.push(b.text || '');
      }
    }
    const joined = parts.join('').trim();
    if (joined) current.push(joined);
  }
  if (current.length) turns.push(current.join('\n\n'));

  return { turns, title: summary || title, cwd, lastTimestamp };
}

/** 📍 markers that aren't inside a ``` fence or quoted with a leading '>' — a pasted example, not real state. */
function realMarkers(text) {
  const out = [];
  let m;
  MARKER_RE.lastIndex = 0;
  while ((m = MARKER_RE.exec(text)) !== null) {
    const idx = m.index;
    const lineStart = text.lastIndexOf('\n', idx - 1) + 1;
    const prefix = text.slice(lineStart, idx);
    if (prefix.trimStart().startsWith('>')) continue;
    const fencesBefore = (text.slice(0, idx).match(/```/g) || []).length;
    if (fencesBefore % 2 === 1) continue;
    out.push(idx);
  }
  return out;
}

function findDecisionHint(text) {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (DECISION_LINE_RE.test(line) || /\?\s*$/.test(line.trim())) {
      const cleaned = line.replace(/^[\s*_>#-]+/, '').trim();
      if (cleaned.length >= 6) return cleaned.slice(0, 260);
    }
  }
  return '';
}

const MAX_STATE_CHARS = 1500;

/**
 * Best-effort extraction of "what's the state of this chat":
 * 1) last 📍 marker line found anywhere (a lightweight, adoptable convention), else
 * 2) the tail of the last assistant turn (works with ZERO setup, just weaker signal).
 */
export function extractState(turns) {
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    const markers = realMarkers(t);
    if (markers.length) {
      const seg = t.slice(markers[markers.length - 1]);
      const text = seg.length > MAX_STATE_CHARS ? seg.slice(0, MAX_STATE_CHARS) + ' […]' : seg;
      return { type: 'marker', text, decision: findDecisionHint(text) };
    }
  }
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i].trim();
    if (t.length >= 40) {
      const tail = t.slice(-500);
      return { type: 'tail', text: tail, decision: findDecisionHint(tail) };
    }
  }
  return { type: 'none', text: '', decision: '' };
}

function projectLabel(cwd, dirName) {
  if (cwd) {
    const base = path.basename(cwd.replace(/[\\/]+$/, ''));
    return base || cwd;
  }
  return dirName;
}

/**
 * Full scan: classify every local session as idle-and-triaged, still-active, or a routine/scheduled
 * session (auto-managed, never triaged — matches Claude Code's own <scheduled-task> convention).
 */
export function scan(opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const now = Date.now();
  const files = listSessionFiles(cfg.projectsDir);

  const idle = [];
  const active = [];
  const routines = new Map(); // name -> { count, minHours }

  for (const { file, sessionId, projectDirName } of files) {
    let mtimeMs;
    try {
      mtimeMs = fs.statSync(file).mtimeMs;
    } catch {
      continue;
    }
    const mtimeHours = Math.max(0, (now - mtimeMs) / 3_600_000);
    if (mtimeHours > cfg.recentDays * 24) continue;

    const { turns, title, cwd, lastTimestamp } = readTranscript(file);
    const transcriptTimestampMs = Date.parse(lastTimestamp);
    const activityMs = Number.isFinite(transcriptTimestampMs) ? transcriptTimestampMs : mtimeMs;
    const hours = Math.max(0, (now - activityMs) / 3_600_000);
    if (hours > cfg.recentDays * 24) continue;

    if (isRoutine(title)) {
      const prev = routines.get(title) || { count: 0, minHours: Infinity };
      routines.set(title, { count: prev.count + 1, minHours: Math.min(prev.minHours, hours) });
      continue;
    }
    if (!turns.length) continue;

    const project = projectLabel(cwd, projectDirName);

    if (hours < cfg.quietHours) {
      active.push({ sessionId, title, project, hours });
      continue;
    }

    const state = extractState(turns);
    if (state.type === 'none') continue;
    idle.push({
      sessionId,
      title,
      project,
      hours,
      turns: turns.length,
      lastActivity: lastTimestamp,
      stateType: state.type,
      state: state.text,
      decision: hours <= cfg.decisionMaxHours ? state.decision : '',
      file,
    });
  }

  idle.sort((a, b) => a.hours - b.hours); // most recently abandoned first
  active.sort((a, b) => a.hours - b.hours);

  return { idle, active, routines, generatedAt: new Date(now), config: cfg };
}
