// The Stop hook's check of a run's close (hooks/goal-gate.js, hooks/close-check.js):
// a run marked "complete" stops only when its closing record holds. Run with
// `node --test` from the repository root. Needs git. Node standard library only.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const HOOK = path.resolve(__dirname, '..', 'hooks', 'goal-gate.js');
const SESSION = 'session-1';
const STATE = '.uroboros/f/loop-state.md';

const git = (cwd, args, env = {}) => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};

/** A snapshot as the loop protocol takes one: every non-ignored file, no commit, an index of its own. */
function snapshot(root) {
  const index = path.join(root, '.git', 'uroboros-test.index');
  git(root, ['read-tree', '--empty'], { GIT_INDEX_FILE: index });
  git(root, ['add', '-A'], { GIT_INDEX_FILE: index });
  return git(root, ['write-tree'], { GIT_INDEX_FILE: index });
}

const write = (root, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};

const whole = (tree) => [`CLOSE REVIEW: CLEAN on tree ${tree}`, `CLOSE GATE: green on tree ${tree}`, `CLOSE VERIFICATION: passed on tree ${tree}`];

/** A git project with product files and a run of SESSION marked "complete"; `record(tree)` gives the state file's closing lines, `head` the lines above them. */
function project({ record = whole, marker = {}, repo = true, head = ['LANGUAGE: Spanish'] } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uroboros-close-'));
  if (repo) git(root, ['init', '-q']);
  write(root, 'src/app.js', 'export const a = 1;\n');
  write(root, 'src/app.test.js', 'test();\n');
  write(root, STATE, 'LANGUAGE: Spanish\n');
  const tree = repo ? snapshot(root) : 'abc1234';
  write(root, STATE, [...head, '', '## Closing record', ...record(tree), ''].join('\n'));
  const run = { mode: 'goal', feature: 'f', dir: '.uroboros/f', state_file: STATE, session_id: SESSION, status: 'complete', rounds_max: 3, relaunches: 0, ...marker };
  write(root, '.uroboros/active-run.json', JSON.stringify(run));
  return { root, tree };
}

/** Ends a turn in the project; returns whether the hook held the stop back, its reason, and the marker it left. */
function stop(root, session = SESSION) {
  const result = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ cwd: root, session_id: session, background_tasks: [] }), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const marker = JSON.parse(fs.readFileSync(path.join(root, '.uroboros', 'active-run.json'), 'utf8'));
  const out = result.stdout ? JSON.parse(result.stdout) : {};
  return { blocked: out.decision === 'block', reason: out.reason || '', marker };
}

const clean = (...roots) => roots.forEach((root) => fs.rmSync(root, { recursive: true, force: true }));

test('a close whose record holds is allowed, and checked once', () => {
  const { root, tree } = project();
  const first = stop(root);
  assert.equal(first.blocked, false);
  assert.equal(first.marker.close_checked, `${tree}/${tree}/${tree}`);
  // The session goes on after the report and the user edits a file: the record was already checked.
  write(root, 'src/app.js', 'export const a = 2;\n');
  assert.equal(stop(root).blocked, false);
  clean(root);
});

test('a close with no closing record is held back, and says which lines are missing', () => {
  const { root } = project({ record: (tree) => [`CLOSE REVIEW: CLEAN on tree ${tree}`] });
  const { blocked, reason, marker } = stop(root);
  assert.equal(blocked, true);
  assert.match(reason, /no closing record line for: gate, verification/);
  assert.match(reason, /check 1\/3/);
  assert.match(reason, /Spanish, the state file's LANGUAGE line/);
  assert.equal(marker.close_blocks, 1);
  assert.equal(marker.status, 'complete');
  clean(root);
});

test('a run that last ran on a version with no closing record is not checked; one resumed on a later version is', () => {
  const none = () => [];
  const before = project({ record: none, head: ['UROBOROS: 1.13.0', 'LANGUAGE: Spanish'] });
  assert.equal(stop(before.root).blocked, false);
  const older = project({ record: none, head: ['UROBOROS: before 0.16.1; resumed on 1.14.0 at round 2'] });
  assert.equal(stop(older.root).blocked, false);
  const resumed = project({ record: none, head: ['UROBOROS: 1.13.0; resumed on 1.15.0 at round 2', 'LANGUAGE: Spanish'] });
  assert.equal(stop(resumed.root).blocked, true);
  const later = project({ record: none, head: ['UROBOROS: 2.0.0'] });
  assert.equal(stop(later.root).blocked, true);
  clean(before.root, older.root, resumed.root, later.root);
});

test('a line that claims another result is no line', () => {
  const { root } = project({ record: (tree) => [`CLOSE REVIEW: FINDINGS on tree ${tree}`, `CLOSE GATE: red on tree ${tree}`, `CLOSE VERIFICATION: 2 failed on tree ${tree}`] });
  assert.match(stop(root).reason, /no closing record line for: review, gate, verification/);
  clean(root);
});

test('a file modified or deleted after the verification holds the close back', () => {
  const edited = project();
  write(edited.root, 'src/app.js', 'export const a = 2;\n');
  const first = stop(edited.root);
  assert.equal(first.blocked, true);
  assert.match(first.reason, /modified or deleted after the tree the verification used .*src\/app\.js/);
  const deleted = project();
  fs.rmSync(path.join(deleted.root, 'src/app.test.js'));
  assert.match(stop(deleted.root).reason, /src\/app\.test\.js/);
  clean(edited.root, deleted.root);
});

test('what the run writes after the verification does not: its own files, and files the verification created', () => {
  const { root } = project();
  write(root, '.uroboros/project-notes.md', 'gate: npm test\n');
  fs.appendFileSync(path.join(root, STATE), '\nclosing notes\n');
  write(root, 'screenshots/after.txt', 'created by the verification\n');
  assert.equal(stop(root).blocked, false);
  clean(root);
});

test("a gate that passed on another tree than the review's holds the close back", () => {
  const { root, tree } = project();
  write(root, 'src/app.js', 'export const a = 2;\n');
  const later = snapshot(root);
  write(root, STATE, ['## Closing record', `CLOSE REVIEW: CLEAN on tree ${tree}`, `CLOSE GATE: green on tree ${later}`, `CLOSE VERIFICATION: passed on tree ${later}`, ''].join('\n'));
  const { blocked, reason } = stop(root);
  assert.equal(blocked, true);
  assert.match(reason, /the gate's tree .* and the review's .* differ in src\/app\.js/);
  clean(root);
});

test('a reopened run is read by its last record, and the other forms of the lines are accepted', () => {
  const { root, tree } = project();
  write(root, 'src/app.js', 'export const a = 2;\n');
  const later = snapshot(root);
  const again = ['', '## Closing record', `CLOSE REVIEW: CLEAN on tree ${later}`, `CLOSE GATE: no gate on tree ${later}`, `CLOSE VERIFICATION: passed, 2 scenarios not verified, on tree ${later}\r`, ''];
  fs.appendFileSync(path.join(root, STATE), again.join('\n'));
  const { blocked, marker } = stop(root);
  assert.equal(blocked, false);
  assert.equal(marker.close_checked, `${later}/${later}/${later}`);
  assert.notEqual(later, tree);
  clean(root);
});

test('the close is held back three times at most, and the third says it is the last', () => {
  const { root } = project({ record: () => [] });
  assert.doesNotMatch(stop(root).reason, /last time/);
  assert.doesNotMatch(stop(root).reason, /last time/);
  const third = stop(root);
  assert.match(third.reason, /check 3\/3/);
  assert.match(third.reason, /last time the close is held back/);
  const fourth = stop(root);
  assert.equal(fourth.blocked, false);
  assert.equal(fourth.marker.close_blocks, 3);
  clean(root);
});

test('on doubt the close goes on: no snapshots, no git, a tree git no longer has, no state file', () => {
  const unavailable = project({ record: () => whole('unavailable') });
  const noGit = project({ repo: false });
  const gone = project({ record: () => whole('1234567') });
  const noState = project();
  fs.rmSync(path.join(noState.root, STATE));
  for (const { root } of [unavailable, noGit, gone, noState]) assert.equal(stop(root).blocked, false);
  clean(unavailable.root, noGit.root, gone.root, noState.root);
});

test("only the run's own session is held, and a prune's close is not checked", () => {
  const other = project({ record: () => [] });
  assert.equal(stop(other.root, 'another').blocked, false);
  const prune = project({ record: () => [], marker: { mode: 'prune' } });
  assert.equal(stop(prune.root).blocked, false);
  const stopped = project({ record: () => [], marker: { status: 'stopped' } });
  assert.equal(stop(stopped.root).blocked, false);
  clean(other.root, prune.root, stopped.root);
});

test('an active run is still relaunched, and its reason names the closing record', () => {
  const { root } = project({ marker: { status: 'active' } });
  const { blocked, reason, marker } = stop(root);
  assert.equal(blocked, true);
  assert.match(reason, /relaunch 1\/3/);
  assert.match(reason, /write the closing record and set status "complete"/);
  assert.equal(marker.close_blocks, undefined);
  clean(root);
});

test("the check leaves the user's index and refs as they were", () => {
  const { root } = project();
  git(root, ['add', 'src/app.js']);
  const before = git(root, ['status', '--porcelain']);
  assert.equal(stop(root).blocked, false);
  assert.equal(git(root, ['status', '--porcelain']), before);
  assert.equal(git(root, ['for-each-ref']), '');
  clean(root);
});
