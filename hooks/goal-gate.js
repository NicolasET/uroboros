#!/usr/bin/env node
// Stop hook for a Uroboros run or prune. Replicates /goal semantics:
// while .uroboros/active-run.json records an active run owned by the
// stopping session, block the stop so the session relaunches and the
// orchestrator resumes from loop-state.md. Every other session in the repo
// stops normally. Allows the stop (exit 0, no output) on ANY doubt — this
// hook must never trap a session it cannot account for.
//
// A turn that ends while a subagent or a background command of the run is
// still working is a wait, not a stop: its completion wakes the session. The
// stop input lists what is in flight (`background_tasks`, each with a `type`),
// so that turn end is allowed and not counted as a relaunch. Only `subagent`
// and `shell` count: the orchestrator starts nothing else, and a task of
// another type may never end. `stop_hook_active` is not read: the relaunch
// cap below already bounds how often this hook blocks.
//
// The reason it gives is English and names the run's language, so the
// relaunched orchestrator keeps writing to the user in it.

'use strict';

const fs = require('fs');
const path = require('path');
const { markerPath: markerPathOf, readMarker, languageNote } = require('./run-marker');

function allow() {
  process.exit(0);
}

const WAIT_TYPES = new Set(['subagent', 'shell']);

// What `rounds_max: null` counts as (see below).
const NULL_CAP = 6;

function isWait(task) {
  return Boolean(task) && typeof task.type === 'string' && WAIT_TYPES.has(task.type.toLowerCase());
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  raw += chunk;
});
process.stdin.on('end', () => {
  let cwd = process.cwd();
  let sessionId = '';
  let backgroundTasks; // undefined: this Claude Code version does not report them
  try {
    const input = JSON.parse(raw);
    if (typeof input.cwd === 'string' && input.cwd) cwd = input.cwd;
    if (typeof input.session_id === 'string') sessionId = input.session_id;
    if (Array.isArray(input.background_tasks)) backgroundTasks = input.background_tasks;
  } catch (_) {
    // stdin was not JSON — fall back to process cwd; no session id means
    // the owner check below allows the stop
  }

  const markerPath = markerPathOf(cwd);
  let run;
  try {
    run = readMarker(cwd);
  } catch (_) {
    allow();
    return;
  }

  if (!run || run.status !== 'active') {
    allow();
    return;
  }

  // A run writes `mode: "goal"` and a prune `mode: "prune"`. A marker with
  // another `mode` belongs to a run of spec-kit's pipeline, which left the
  // plugin in 1.0.0 and is never kept alive. A marker without `mode` predates
  // 0.21.0 and is a run only if it carries the round fields.
  const isPrune = run.mode === 'prune';
  const isRun = run.mode === 'goal' || (run.mode === undefined && Object.prototype.hasOwnProperty.call(run, 'rounds_max'));
  if (!isRun && !isPrune) {
    allow();
    return;
  }

  // Only the session that owns the run is kept alive. A marker without a
  // session_id (written before 0.12.0) or left behind by a crashed run
  // never blocks another session.
  if (!sessionId || run.session_id !== sessionId) {
    allow();
    return;
  }

  // A subagent or a background command in flight will wake the session when
  // it ends: allow the stop without spending a relaunch.
  if (backgroundTasks && backgroundTasks.some(isWait)) {
    allow();
    return;
  }

  // rounds_max caps the relaunches, and every marker has a cap. Missing or
  // invalid = 3. `null` is what an --auto run without --rounds wrote while it
  // had no round cap: it reads as NULL_CAP, the largest cap such a run gets
  // now (twice the size's 3), so no marker keeps a session alive without end.
  const max = Number.isFinite(run.rounds_max) ? run.rounds_max : run.rounds_max === null ? NULL_CAP : 3;
  const relaunches = Number.isFinite(run.relaunches) ? run.relaunches : 0;
  if (relaunches >= max) {
    allow();
    return;
  }

  run.relaunches = relaunches + 1;
  try {
    fs.writeFileSync(markerPath, JSON.stringify(run, null, 2) + '\n');
  } catch (_) {
    // If the relaunch counter cannot be persisted, the cap cannot be
    // enforced — allow the stop rather than risk an unbounded loop.
    allow();
    return;
  }

  const dir = typeof run.dir === 'string' && run.dir ? run.dir : '.uroboros';
  const count = `relaunch ${run.relaunches}/${max}${backgroundTasks ? '; no subagent or background command is running' : ''}`;
  const reason = isPrune
    ? `Uroboros prune "${run.feature || 'unknown'}" is still active (${count}). Read ${dir}/loop-state.md and ` +
      `.uroboros/active-run.json, then resume the prune per the uroboros ` +
      `prune skill (skills/prune/SKILL.md; prune protocol, Resume). When the prune is done ` +
      `(checker CLEAN with evidence + green gate + only the approved tests changed) set status ` +
      `"complete" in .uroboros/active-run.json; if you must stop (fix rounds ` +
      `exhausted, unrecoverable error), set status "stopped" and report to ` +
      `the user.`
    : `Uroboros run "${run.feature || 'unknown'}" is still active ` +
      `(${count}). Read ${dir}/loop-state.md and ` +
      `.uroboros/active-run.json, then resume the run per the uroboros ` +
      `run skill (skills/run/SKILL.md, Phase −1). When the goal is met ` +
      `(reviewer CLEAN with evidence + green gate + verification passed) set status ` +
      `"complete" in .uroboros/active-run.json; if you must stop (round cap ` +
      `exhausted, unrecoverable error), set status "stopped" and report to ` +
      `the user.`;
  process.stdout.write(JSON.stringify({ decision: 'block', reason: reason + languageNote(cwd, run) }));
  process.exit(0);
});
