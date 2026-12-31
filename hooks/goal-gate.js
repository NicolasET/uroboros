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
// another type may never end. `stop_hook_active` bounds only what this hook says
// of a line it could not put back (below): the relaunch cap and CLOSE_BLOCKS
// bound the rest.
//
// A run the orchestrator marked "complete" is checked once before the session
// stops: its closing record must hold (hooks/close-check.js). A close that does
// not is held back, at most CLOSE_BLOCKS times, with what is missing; the hook
// then lets it go, and the last reason tells the orchestrator to say so to the
// user. A closed run whose Loop Report is still pending, or whose record does not
// say, is held back too, within the same count: a run ends when its report is
// delivered. One that waits for a part's session is not. A prune's close is not
// checked.
//
// A run or a prune that is over — "complete" and let go, or "stopped" — keeps
// nothing in the system's temporary folder: whatever its own folder there still
// holds is deleted (scripts/run-temp.js), in a process of its own so the stop
// never waits for it. The orchestrator is asked to do it at the close; this is
// for the close that did not.
//
// A line of the product a run broke on purpose to try its tests, and that an
// interrupted script left broken, is put back at every turn end of the session,
// whatever the run's state (scripts/mutate.js): it must never reach the user.
// What came of it is always said, also at a turn end that would be allowed: once
// the line is back its record is gone, and nobody could say it later.
//
// The reason it gives is English and names the run's language, so the
// relaunched orchestrator keeps writing to the user in it.

'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { markerPath: markerPathOf, readMarker, languageNote } = require('./run-marker');
const { closeProblems, recordKey, reportOwed, reportUnsaid } = require('./close-check');

function allow() {
  process.exit(0);
}

/** Deletes the run's temporary folder when there is one, without waiting; on any doubt it does nothing. */
function removeRunTemp(cwd) {
  try {
    const script = path.join(__dirname, '..', 'scripts', 'run-temp.js');
    if (!fs.existsSync(require(script).runTemp(cwd).dir)) return;
    spawn(process.execPath, [script, 'close'], { cwd, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch (_) {
    // the folder stays; the project's next run or prune empties it before it uses it
  }
}

/**
 * Puts back a line of the product that scripts/mutate.js broke on purpose and did not live to put back. Returns what to tell the
 * orchestrator — `restored` when it was put back or is not there any more, `left` when it could not be —, both empty when there was nothing or on any doubt.
 */
function putBackMutation(cwd) {
  try {
    const { undo, SAID } = require(path.join(__dirname, '..', 'scripts', 'mutate.js'));
    const result = undo(cwd);
    const { state, file, original } = result;
    if (state === 'restored') return { restored: ` A mutation an interrupted command had left in ${file} was put back: if the run goes on, run the mutations again (implement protocol, Mutations).`, left: '' };
    if (state === 'gone') return { restored: ` ${SAID.gone(result)}.`, left: '' };
    if (state === 'left') return { restored: '', left: `${file} still holds a line a mutation broke on purpose, and it could not be put back: put it right by hand from ${original}, then run scripts/mutate.js with "done" (implement protocol, Mutations)` };
  } catch (_) {
    // the record stays; a resume tries again
  }
  return { restored: '', left: '' };
}

/**
 * Lets the session stop, unless there is something to say of a line that was broken on purpose: then the turn goes on for that
 * alone. A line that could not be put back is said once per turn (`again`: this hook already made the turn go on), since it
 * stays so until somebody edits the file.
 */
function letGo(cwd, run, mutation, again) {
  const said = mutation.restored || (mutation.left && !again ? ` ${mutation.left}.` : '');
  if (said) {
    const reason = `Uroboros run "${run.feature || 'unknown'}" had broken a line of the product on purpose, to test its tests, and was interrupted.${said} Tell the user in one line; nothing else of the run changes, and the turn can end.`;
    process.stdout.write(JSON.stringify({ decision: 'block', reason: reason + languageNote(cwd, run) }));
  }
  allow();
}

const WAIT_TYPES = new Set(['subagent', 'shell']);

// What `rounds_max: null` counts as (see below).
const NULL_CAP = 6;

// How many times a close whose record does not check out is held back.
const CLOSE_BLOCKS = 3;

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
  let again = false; // this turn already goes on because of a Stop hook
  try {
    const input = JSON.parse(raw);
    if (typeof input.cwd === 'string' && input.cwd) cwd = input.cwd;
    if (typeof input.session_id === 'string') sessionId = input.session_id;
    if (Array.isArray(input.background_tasks)) backgroundTasks = input.background_tasks;
    again = input.stop_hook_active === true;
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

  if (!run || (run.status !== 'active' && run.status !== 'complete')) {
    if (run && run.status === 'stopped' && sessionId && run.session_id === sessionId) {
      removeRunTemp(cwd);
      letGo(cwd, run, putBackMutation(cwd), again);
      return;
    }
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

  const mutation = putBackMutation(cwd);

  // A subagent or a background command in flight will wake the session when
  // it ends: allow the stop without spending a relaunch. A closed run that
  // waits for a part has its record checked first, while the tree is still the
  // one it closed on; its report is asked for once nothing is in flight.
  const waiting = Boolean(backgroundTasks) && backgroundTasks.some(isWait);
  if (waiting && run.status !== 'complete') {
    letGo(cwd, run, mutation, again);
    return;
  }

  if (run.status === 'complete') {
    // The close of a run: its record, checked once per closing record, and its
    // report, read at every turn end until it is delivered. Any doubt — a
    // prune, no state file, no git, a marker that cannot be written — allows it.
    // The run's temporary folder stays while something of the run still works:
    // the check of the parts together runs in it (parts protocol, P6).
    const over = () => {
      if (!waiting) removeRunTemp(cwd);
      letGo(cwd, run, mutation, again);
    };
    const key = isRun ? recordKey(cwd, run) : '';
    const blocks = Number.isFinite(run.close_blocks) ? run.close_blocks : 0;
    const checked = Boolean(key) && run.close_checked === key;
    const unsaid = isRun && !waiting && reportUnsaid(cwd, run);
    const owed = unsaid || (isRun && !waiting && reportOwed(cwd, run) === 'pending');
    if (!isRun || (checked && !owed) || blocks >= CLOSE_BLOCKS) {
      over();
      return;
    }
    const problems = checked ? [] : [...(isRun && mutation.left ? [mutation.left] : []), ...closeProblems(cwd, run)];
    if (problems.length || owed) run.close_blocks = blocks + 1;
    if (!problems.length && key) run.close_checked = key;
    try {
      fs.writeFileSync(markerPath, JSON.stringify(run, null, 2) + '\n');
    } catch (_) {
      letGo(cwd, run, mutation, again);
      return;
    }
    if (!problems.length && !owed) {
      over();
      return;
    }
    const count = `(check ${run.close_blocks}/${CLOSE_BLOCKS})`;
    const closeReason =
      (problems.length
        ? `Uroboros run "${run.feature || 'unknown'}" is marked "complete", but its closing record does not check out ` +
          `${count}: ${problems.join('; ')}. A run closes on what the gate, the review and the ` +
          `verification saw of the tree as it is now. Set the marker's status back to "active", run what is missing or stale ` +
          `(loop protocol, Stale results) and close again — or, if the run cannot get there, set "stopped" and report to the user. ` +
          `Never write a line of the record for a step that did not run with that result.`
        : `Uroboros run "${run.feature || 'unknown'}" is closed, but its state file ` +
          `${unsaid ? 'has no LOOP REPORT line below its last CLOSE VERIFICATION' : 'still says LOOP REPORT: pending'} ${count}, and a run ends ` +
          `when its Loop Report is delivered. Produce it (loop protocol, Closing the run; loop-report.md) and set the line to "delivered". If ` +
          `the report of this close is already in this conversation, only set the line; if a part's session is still working, set "waits for <slug>" ` +
          `(parts protocol, P5).`) +
      (run.close_blocks >= CLOSE_BLOCKS
        ? ` This is the last time the close is held back: if the run closes as it is, tell the user plainly what it closes without.`
        : '');
    process.stdout.write(JSON.stringify({ decision: 'block', reason: closeReason + mutation.restored + (mutation.left && !problems.length ? ` ${mutation.left}.` : '') + languageNote(cwd, run) }));
    process.exit(0);
    return;
  }

  // rounds_max caps the relaunches, and every marker has a cap. Missing or
  // invalid = 3. `null` is what an --auto run without --rounds wrote while it
  // had no round cap: it reads as NULL_CAP, the largest cap such a run gets
  // now (twice the size's 3), so no marker keeps a session alive without end.
  const max = Number.isFinite(run.rounds_max) ? run.rounds_max : run.rounds_max === null ? NULL_CAP : 3;
  const relaunches = Number.isFinite(run.relaunches) ? run.relaunches : 0;
  if (relaunches >= max) {
    letGo(cwd, run, mutation, again);
    return;
  }

  run.relaunches = relaunches + 1;
  try {
    fs.writeFileSync(markerPath, JSON.stringify(run, null, 2) + '\n');
  } catch (_) {
    // If the relaunch counter cannot be persisted, the cap cannot be
    // enforced — allow the stop rather than risk an unbounded loop.
    letGo(cwd, run, mutation, again);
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
      `(reviewer CLEAN with evidence + green gate + verification passed) write the closing ` +
      `record and set status "complete" in .uroboros/active-run.json (loop protocol, Closing the run); if you must stop (round cap ` +
      `exhausted, unrecoverable error), set status "stopped" and report to ` +
      `the user.`;
  process.stdout.write(JSON.stringify({ decision: 'block', reason: reason + mutation.restored + (mutation.left ? ` ${mutation.left}.` : '') + languageNote(cwd, run) }));
  process.exit(0);
});
