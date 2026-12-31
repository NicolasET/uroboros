#!/usr/bin/env node
// SessionStart hook (matcher "compact") for Uroboros. After the context of a
// session is compacted mid-run, it tells the session that owns the active
// run where its rules and its state live, so the orchestrator re-reads them
// and goes on with the resume check instead of working from a summary, in the
// run's language. After a run has closed it still speaks to that session: its
// report may be owed, and an error or a change the user brings about what the
// run built goes through the loop, a rule the compaction takes away. Emits
// nothing on ANY doubt: no marker, a stopped run, a closed prune, another
// session's run, unreadable input.

'use strict';

const path = require('path');
const { markerPath, readMarker, languageNote } = require('./run-marker');
const { reportOwed } = require('./close-check');

const pluginRoot = path.resolve(__dirname, '..');

function quiet() {
  process.exit(0);
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  raw += chunk;
});
process.stdin.on('end', () => {
  let input;
  try {
    input = JSON.parse(raw);
  } catch (_) {
    quiet();
    return;
  }
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : '';
  const sessionId = typeof input.session_id === 'string' ? input.session_id : '';
  if (!cwd || !sessionId || (input.source !== undefined && input.source !== 'compact')) {
    quiet();
    return;
  }

  let run;
  try {
    run = readMarker(cwd);
  } catch (_) {
    quiet();
    return;
  }
  if (!run || (run.status !== 'active' && run.status !== 'complete') || run.session_id !== sessionId) {
    quiet();
    return;
  }

  // A run writes `mode: "goal"` and a prune `mode: "prune"`. A marker with
  // another `mode` belongs to a run of spec-kit's pipeline, which left the
  // plugin in 1.0.0: there is nothing to resume. A marker without `mode`
  // predates 0.21.0 and is a run only if it carries the round fields.
  const isPrune = run.mode === 'prune';
  const isRun = run.mode === 'goal' || (run.mode === undefined && Object.prototype.hasOwnProperty.call(run, 'rounds_max'));
  const closed = run.status === 'complete';
  if ((!isRun && !isPrune) || (isPrune && closed)) {
    quiet();
    return;
  }
  // A closed run whose report is delivered has nothing to resume: what is left of it is what happens when the user comes back to it.
  const over = closed && !reportOwed(cwd, run);
  const dir = typeof run.dir === 'string' && run.dir ? run.dir : '';
  const stateFile = typeof run.state_file === 'string' && run.state_file ? run.state_file : dir ? `${dir}/loop-state.md` : '';
  if (!stateFile) {
    quiet();
    return;
  }

  const read = [
    path.join(pluginRoot, 'skills', isPrune ? 'prune' : 'run', 'SKILL.md'),
    path.join(pluginRoot, 'references', isPrune ? 'prune-protocol.md' : over ? 'implement-protocol.md' : 'resume-protocol.md'),
    path.resolve(cwd, stateFile),
    markerPath(cwd),
  ];

  // Worded as facts, as the hooks reference asks of SessionStart context.
  const name = run.feature || 'unknown';
  const files = read.join(', ');
  const additionalContext = over
    ? `Uroboros run "${name}" was closed in this session and its report delivered, and the session's context was just compacted. ` +
      `Nothing is left to resume. An error or a change the user brings about what that run built still goes through its loop: it ` +
      `reopens the run (implement protocol, After the run closes), is never edited by hand, and a session opened for it starts with ` +
      `/uroboros:run --part=. The rules and the state it goes on from are in these files: ${files}.`
    : isPrune
    ? `Uroboros prune "${name}" is active in this session, and the session's context was just compacted. ` +
      `The prune's rules and its state are on disk, in these files: ${files}. ` +
      `A compacted prune goes on from those files, read in full, starting at the prune protocol's Resume section — open dispatches, a mutation left in product code — and continues from the stage the state file records.`
    : `Uroboros run "${name}" is ${closed ? 'closed in this session with its report not delivered yet, so it is not over' : 'active in this session'}, and the session's context was just compacted. ` +
      `The run's rules and its state are on disk, in these files: ${files}. ` +
      `A compacted run goes on from those files, read in full, starting at the resume check (Phase −1 and the resume protocol) — open dispatches, stale results, base drift — and continues from the point the state file records.`;

  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: additionalContext + languageNote(cwd, run) } })
  );
  process.exit(0);
});
