// What the Stop hook checks before a run closes (hooks/goal-gate.js). The
// orchestrator sets the marker to "complete" itself, and a prompt that asks for
// the gate, the review and the verification does not make them run. So the run's
// closing record states each one with the snapshot it ran on (loop protocol,
// Closing the run), and this check reads it: the three lines are there, the gate
// passed on the tree the review judged, and no file of the project was modified
// or deleted since the tree the verification used. Below them, the record says
// whether the Loop Report was delivered, which is where a run ends. Node standard
// library only.
//
// A run that last ran on a version earlier than 1.15.0 wrote no record and is
// not checked.
//
// It checks a record, not the work: it does not run the project's checks, and
// an orchestrator can still write lines that are not true. What it catches is a
// close with a step missing, and code changed after the last step that judged it.

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const TREE = '([0-9a-f]{7,64}|unavailable)';
const LINES = {
  review: new RegExp(`^CLOSE REVIEW: CLEAN on tree ${TREE}[ \\t]*$`, 'gm'),
  gate: new RegExp(`^CLOSE GATE: (?:green|no gate) on tree ${TREE}[ \\t]*$`, 'gm'),
  verification: new RegExp(`^CLOSE VERIFICATION: passed(?:, \\d+ scenarios? not verified,)? on tree ${TREE}[ \\t]*$`, 'gm'),
};

/** The state file's text, or null when it cannot be read. */
function readState(root, run) {
  const dir = typeof run.dir === 'string' && run.dir ? run.dir : '';
  const stateFile = typeof run.state_file === 'string' && run.state_file ? run.state_file : dir ? `${dir}/loop-state.md` : '';
  if (!stateFile) return null;
  try {
    return { stateFile, text: fs.readFileSync(path.resolve(root, stateFile), 'utf8').replace(/\r/g, '') };
  } catch (_) {
    return null;
  }
}

/**
 * Where the Loop Report of a closed run is, by its state file's text (loop protocol, Closing the run): 'pending' — not delivered
 * yet — 'waits for' — a part of the run is still working — or 'delivered'; the last line counts, since a reopened run writes
 * another. `JOINT REPORT: pending` is what earlier versions wrote for 'waits for'. '' without a line that reads as one of them.
 */
function reportState(stateText) {
  const lines = [...stateText.matchAll(/^(?:LOOP REPORT: (pending|waits for|delivered)|JOINT REPORT: (pending|done))\b/gm)];
  if (!lines.length) return '';
  const [, report, joint] = lines[lines.length - 1];
  return report || (joint === 'pending' ? 'waits for' : 'delivered');
}

/** Whether the run is closed and its report not delivered, so it is not over: 'pending', 'waits for', or '' when it is not so. */
function reportOwed(root, run) {
  const state = run.status === 'complete' ? readState(root, run) : null;
  const report = state ? reportState(state.text) : '';
  return report === 'delivered' ? '' : report;
}

/** The tree each step of the closing record names — the last record when a reopened run wrote several; null for a line that is missing. */
function closingRecord(stateText) {
  const record = {};
  for (const [step, line] of Object.entries(LINES)) {
    const found = [...stateText.replace(/\r/g, '').matchAll(line)];
    record[step] = found.length ? found[found.length - 1][1] : null;
  }
  return record;
}

// The first version whose runs write a closing record.
const FIRST_WITH_RECORD = [1, 15, 0];

/**
 * Whether the run last ran on a version that wrote no closing record: the last version on the state file's `UROBOROS:` line
 * (intake protocol) is earlier than FIRST_WITH_RECORD. Such a run closed as its own version asked, and a session resumed after
 * an update would otherwise be held back for lines nobody was asked to write. No line, or no version on it, is not such a run.
 */
function closedBeforeTheRecord(stateText) {
  const line = /^UROBOROS:(.*)$/m.exec(stateText.replace(/\r/g, ''));
  const versions = line ? line[1].match(/\d+\.\d+\.\d+/g) : null;
  if (!versions) return false;
  const last = versions[versions.length - 1].split('.').map(Number);
  for (let i = 0; i < 3; i++) if (last[i] !== FIRST_WITH_RECORD[i]) return last[i] < FIRST_WITH_RECORD[i];
  return false;
}

function git(root, args, env = {}) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...env }, timeout: 120000 });
  return result.status === 0 ? result.stdout.trim() : null;
}

/** A snapshot of the working tree as the loop protocol takes one — a tree object, no commit, no ref, an index of its own; null when it cannot be taken. */
function snapshot(root) {
  const gitPath = (name) => {
    const found = git(root, ['rev-parse', '--git-path', name]);
    return found ? path.resolve(root, found) : null;
  };
  const index = gitPath('uroboros/close-check.index');
  if (!index) return null;
  const env = { GIT_INDEX_FILE: index };
  try {
    fs.mkdirSync(path.dirname(index), { recursive: true });
    fs.copyFileSync(gitPath('index'), index);
  } catch (_) {
    if (git(root, ['read-tree', '--empty'], env) === null) return null;
  }
  return git(root, ['add', '-A'], env) === null ? null : git(root, ['write-tree'], env);
}

/**
 * The files that differ between two trees outside `.uroboros/`, which the run itself keeps writing, and `.claude/worktrees/`, where
 * the worktrees of other sessions live — a part of this run among them: [{ status, file }]; null when a tree is unknown, was
 * pruned by git, or git cannot say.
 */
function changedBetween(root, from, to) {
  if (!from || !to || from === 'unavailable' || to === 'unavailable') return null;
  if (git(root, ['cat-file', '-e', `${from}^{tree}`]) === null || git(root, ['cat-file', '-e', `${to}^{tree}`]) === null) return null;
  const out = git(root, ['diff', '--name-status', '--no-renames', from, to, '--', '.', ':(exclude).uroboros', ':(exclude).claude/worktrees']);
  if (out === null) return null;
  return out.split('\n').filter(Boolean).map((line) => ({ status: line[0], file: line.slice(1).trim() }));
}

const named = (files) => files.slice(0, 5).map((f) => f.file).join(', ') + (files.length > 5 ? ` and ${files.length - 5} more` : '');

/**
 * What stands between this run and its close: a list of plain sentences, empty when the closing record checks out. Anything
 * the check cannot read — no state file, no git, a tree git no longer has — is no finding: on doubt the close goes on.
 */
function closeProblems(root, run) {
  const state = readState(root, run);
  if (!state) return [];
  const { stateFile, text: stateText } = state;
  if (closedBeforeTheRecord(stateText)) return [];
  const record = closingRecord(stateText);
  const missing = Object.keys(record).filter((step) => record[step] === null);
  // A state file with `ERRORS` comes from a version whose closing record says where the Loop Report is.
  if (!reportState(stateText) && /^(?:#+ *)?ERRORS\b/m.test(stateText)) missing.push('Loop Report');
  if (missing.length) {
    return [`${stateFile} has no closing record line for: ${missing.join(', ')} (loop protocol, Closing the run, gives the lines and when each is true)`];
  }
  const problems = [];
  const sinceReview = changedBetween(root, record.review, record.gate);
  if (sinceReview && sinceReview.length) {
    problems.push(`the gate's tree (${record.gate}) and the review's (${record.review}) differ in ${named(sinceReview)}: the gate that counts is the one run on the tree the review returned CLEAN for`);
  }
  const now = record.verification === 'unavailable' ? null : snapshot(root);
  const sinceVerification = (changedBetween(root, record.verification, now) || []).filter((f) => f.status !== 'A');
  if (sinceVerification.length) {
    problems.push(`these files were modified or deleted after the tree the verification used (${record.verification}): ${named(sinceVerification)} — no gate, review or verification has seen them as they are now`);
  }
  return problems;
}

/** What identifies a closing record, so a record already checked is not checked again at every later turn of the session. */
function recordKey(root, run) {
  const state = readState(root, run);
  const record = state ? closingRecord(state.text) : {};
  return state && Object.values(record).every(Boolean) ? Object.values(record).join('/') : '';
}

module.exports = { closingRecord, closeProblems, recordKey, reportState, reportOwed };
