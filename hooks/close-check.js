// What the Stop hook checks before a run closes (hooks/goal-gate.js). The
// orchestrator sets the marker to "complete" itself, and a prompt that asks for
// the gate, the review and the verification does not make them run. So the run's
// closing record states each one with the snapshot it ran on (loop protocol,
// Closing the run), and this check reads it: the three lines are there, the gate
// passed on the tree the review judged, and no file of the project was modified
// or deleted since the tree the verification used. A line of its own says that the
// tests were tried on broken code, on that same tree. Below them, the record says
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
 * yet — 'waits for' — a part of the run is still working — or 'delivered'. A reopened run writes a whole record again, so the
 * line counts only below the last `CLOSE VERIFICATION`: above it, it is the report of an earlier close. `JOINT REPORT` is what
 * earlier versions wrote for a run with parts, without saying where: it is read only where no `LOOP REPORT` was ever written,
 * and its place matters only once the run has closed twice. '' without a line that counts.
 */
function reportState(stateText) {
  const closes = [...stateText.matchAll(/^CLOSE VERIFICATION:/gm)].map((line) => line.index);
  const report = [...stateText.matchAll(/^LOOP REPORT: (pending|waits for|delivered)\b/gm)].pop();
  if (report) return closes.length && report.index < closes.pop() ? '' : report[1];
  const joint = [...stateText.matchAll(/^JOINT REPORT: (pending|done)\b/gm)].pop();
  if (!joint || (closes.length > 1 && joint.index < closes.pop())) return '';
  return joint[1] === 'pending' ? 'waits for' : 'delivered';
}

/**
 * Whether the run is closed and its report not delivered, so it is not over: 'pending', 'waits for', 'unsaid' — its record does
 * not say where the report is, and should (reportUnsaid) —, or '' when it is not so. A prune owes no Loop Report.
 */
function reportOwed(root, run) {
  const state = run.status === 'complete' && run.mode !== 'prune' ? readState(root, run) : null;
  const report = state ? reportState(state.text) : '';
  if (report === 'delivered') return '';
  return report || (state && reportUnsaid(root, run) ? 'unsaid' : '');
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

// A run closes as its own version asked: a session resumed after an update would otherwise be held back for lines nobody was
// asked to write. So: the first version whose runs write a closing record, the last one whose record says nothing of the Loop
// Report, and the last one that never broke the product to try its tests.
const FIRST_WITH_RECORD = [1, 15, 0];
const LAST_WITHOUT_REPORT = [1, 21, 0];
const LAST_WITHOUT_MUTATIONS = [1, 21, 0];

/** The version the run last ran on, as [major, minor, patch]: the last one on the state file's `UROBOROS:` line (intake protocol); null without one. */
function versionOf(stateText) {
  const line = /^UROBOROS:(.*)$/m.exec(stateText);
  const versions = line ? line[1].match(/\d+\.\d+\.\d+/g) : null;
  return versions ? versions.pop().split('.').map(Number) : null;
}

function earlier(version, than) {
  const i = version.findIndex((n, k) => n !== than[k]);
  return i >= 0 && version[i] < than[i];
}

/**
 * Whether a closed run does not say where its Loop Report is and should: its version writes the line, or the state file shows
 * that it does — it keeps `ERRORS`, or an earlier close wrote one.
 */
function reportUnsaid(root, run) {
  const state = run.status === 'complete' ? readState(root, run) : null;
  if (!state || reportState(state.text)) return false;
  const version = versionOf(state.text);
  return Boolean(version && earlier(LAST_WITHOUT_REPORT, version)) || /^(?:(?:#+ *)?ERRORS\b|LOOP REPORT:)/m.test(state.text);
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

/** What the state file records of its mutations: the text under its last `### Mutations`, '' for `MUTATIONS: none`, null when it says nothing. */
function mutations(stateText) {
  const sections = stateText.split(/^(?=\W*#+ )/m).filter((section) => /^\W*#+ Mutations\b/.test(section));
  if (sections.length) return sections[sections.length - 1];
  return /^\W*MUTATIONS:/m.test(stateText) ? '' : null;
}

/** The tree this close's `CLOSE MUTATIONS` line names; null when it has none. One above the `CLOSE VERIFICATION` of an earlier close is that close's. */
function mutationsTree(stateText) {
  const closes = [...stateText.matchAll(/^CLOSE VERIFICATION:/gm)].map((line) => line.index);
  const line = [...stateText.matchAll(new RegExp(`^CLOSE MUTATIONS: (?:tried|none) on tree ${TREE}[ \\t]*$`, 'gm'))].pop();
  return line && (closes.length < 2 || line.index > closes[closes.length - 2]) ? line[1] : null;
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
  const version = versionOf(stateText);
  if (version && earlier(version, FIRST_WITH_RECORD)) return [];
  const record = closingRecord(stateText);
  const missing = Object.keys(record).filter((step) => record[step] === null);
  if (missing.length) {
    return [`${stateFile} has no closing record line for: ${missing.join(', ')} (loop protocol, Closing the run, gives the lines and when each is true)`];
  }
  const problems = [];
  const sinceReview = changedBetween(root, record.review, record.gate);
  if (sinceReview && sinceReview.length) {
    problems.push(`the gate's tree (${record.gate}) and the review's (${record.review}) differ in ${named(sinceReview)}: the gate that counts is the one run on the tree the review returned CLEAN for`);
  }
  // An earlier version's run was never asked for mutations. Without a version, one that narrows its rounds' gate or records any was.
  const tried = mutations(stateText);
  if (version ? earlier(LAST_WITHOUT_MUTATIONS, version) || tried !== null : tried !== null || /^\W*ROUND GATE:/m.test(stateText)) {
    const triedOn = mutationsTree(stateText);
    const sinceTried = changedBetween(root, record.review, triedOn);
    if (tried === null) {
      problems.push(`${stateFile} does not say whether the tests notice when the code is wrong: it has neither "### Mutations" nor "MUTATIONS: none" (implement protocol, Mutations)`);
    } else if (/^[^\w\n]*to try:/m.test(tried)) {
      problems.push(`${stateFile} still has mutations "to try" (implement protocol, Mutations)`);
    } else if (triedOn === null) {
      problems.push(`${stateFile} has no CLOSE MUTATIONS line in this closing record (loop protocol, Closing the run)`);
    } else if (sinceTried && sinceTried.length) {
      problems.push(`the tree the mutations were tried on (${triedOn}) and the review's (${record.review}) differ in ${named(sinceTried)}: what tells that the tests notice is the mutations of the tree the review returned CLEAN for (implement protocol, Mutations)`);
    }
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

module.exports = { closingRecord, closeProblems, recordKey, reportState, reportOwed, reportUnsaid };
