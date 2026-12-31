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

/** What a run that tried its tests on broken code writes: the state file's lines, and the closing record with its line for them. */
const TRIED = ['MUTATIONS: none — no test command'];
const tried = (tree) => [`CLOSE MUTATIONS: none on tree ${tree}`, ...whole(tree)];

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
function stop(root, session = SESSION, tasks = []) {
  const result = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ cwd: root, session_id: session, background_tasks: tasks }), encoding: 'utf8' });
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

test('a run whose rounds narrow the gate says before it closes whether its tests notice broken code', () => {
  const head = (...lines) => project({ record: tried, head: ['LANGUAGE: Spanish', '- **ROUND GATE:**', '  - `npm test` → `npx jest --findRelatedTests <files>`', ...lines] });
  const cases = [
    [[], /does not say whether the tests notice when the code is wrong/],
    [['### Mutations', '- to try: AC-1 — src/app.js:1 `a = 1` → `a = 2`', '### Notes'], /still has mutations "to try"/],
    [['### Mutations', 'on tree abc1234', '- noticed: AC-1 — src/app.js:1 `a = 1` → `a = 2`, test "asks to try again"', '- not tried: AC-2 — nothing to try it with', '### Notes', '- to try: another day']],
    [['MUTATIONS: none — no test command']],
  ];
  for (const [lines, problem] of cases) {
    const { root } = head(...lines);
    const { blocked, reason } = stop(root);
    assert.equal(blocked, Boolean(problem), lines.join('\n'));
    if (problem) assert.match(reason, problem);
    clean(root);
  }
  // The other cases of this file have neither a version nor a ROUND GATE: an earlier version's run is asked for nothing.
});

test('a run whose version tries mutations closes only with their line, on the tree of its own last review', () => {
  const closes = (record, version = '1.22.0') => project({ record: (tree) => [...record(tree), 'LOOP REPORT: delivered'], head: [`UROBOROS: ${version}`, 'LANGUAGE: Spanish', ...(version === '1.21.0' ? [] : TRIED)] });
  const without = closes(whole);
  assert.match(stop(without.root).reason, /no CLOSE MUTATIONS line in this closing record/);
  // Closed, reopened and closed again: the first close's line does not stand for the second.
  const again = closes((tree) => [...tried(tree), 'LOOP REPORT: delivered', '', '## Closing record', ...whole(tree)]);
  assert.match(stop(again.root).reason, /no CLOSE MUTATIONS line in this closing record/);
  const right = closes(tried);
  assert.equal(stop(right.root).blocked, false);
  const old = closes(whole, '1.21.0');
  assert.equal(stop(old.root).blocked, false);
  // Tried before the last fix, which the review then saw.
  const { root, tree } = closes(tried);
  write(root, 'src/app.js', 'export const a = 2;\n');
  const later = snapshot(root);
  write(root, STATE, ['UROBOROS: 1.22.0', ...TRIED, '## Closing record', `CLOSE MUTATIONS: tried on tree ${tree}`, ...whole(later), 'LOOP REPORT: delivered', ''].join('\n'));
  assert.match(stop(root).reason, /the tree the mutations were tried on .* and the review's .* differ in src\/app\.js/);
  clean(without.root, again.root, right.root, old.root, root);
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

// ---------------------------------------------------------------- the Loop Report

const UNSAID = /has no LOOP REPORT line below its last CLOSE VERIFICATION \(check 1\/3\)/;
const reported = (value) => ({ record: (tree) => [...whole(tree), `LOOP REPORT: ${value}`] });

test('a closed run whose Loop Report is pending is held back until it is delivered', () => {
  const { root, tree } = project(reported('pending'));
  const first = stop(root);
  assert.equal(first.blocked, true);
  assert.match(first.reason, /LOOP REPORT: pending \(check 1\/3\)/);
  assert.match(first.reason, /If the report of this close is already in this conversation, only set the line/);
  assert.match(first.reason, /Spanish, the state file's LANGUAGE line/);
  assert.equal(first.marker.close_checked, `${tree}/${tree}/${tree}`);
  fs.writeFileSync(path.join(root, STATE), fs.readFileSync(path.join(root, STATE), 'utf8').replace('pending', 'delivered'));
  assert.equal(stop(root).blocked, false);
  clean(root);
});

test('a run that waits for a part is not held, and its report is asked for once the part is over', () => {
  const { root, tree } = project(reported('waits for fix-empty-export'));
  // The command that watches the parts is in flight: the record is checked all the same, on the tree the run closed on.
  const shell = [{ type: 'shell' }];
  const first = stop(root, SESSION, shell);
  assert.equal(first.blocked, false);
  assert.equal(first.marker.close_checked, `${tree}/${tree}/${tree}`);
  // The user worked on while the run waited: the record was checked when it closed, and only the report is owed now.
  write(root, 'src/app.js', 'export const a = 2;\n');
  fs.writeFileSync(path.join(root, STATE), fs.readFileSync(path.join(root, STATE), 'utf8').replace('waits for fix-empty-export', 'pending\r'));
  assert.equal(stop(root, SESSION, shell).blocked, false, 'nothing is asked for while something of the run is in flight');
  const { blocked, reason } = stop(root);
  assert.equal(blocked, true);
  assert.match(reason, /LOOP REPORT: pending/);
  assert.doesNotMatch(reason, /does not check out/);
  clean(root);
});

test('a record that does not hold comes before a report that is owed, and both share the three times', () => {
  const { root } = project({ record: () => ['LOOP REPORT: pending'] });
  assert.match(stop(root).reason, /no closing record line for: review, gate, verification/);
  stop(root);
  assert.match(stop(root).reason, /last time the close is held back/);
  assert.equal(stop(root).blocked, false);
  clean(root);
});

test('a closing record that does not say where the Loop Report is does not hold in a run that keeps ERRORS; an earlier version\'s does', () => {
  const now = project({ head: ['LANGUAGE: Spanish', 'ERRORS: none'] });
  assert.match(stop(now.root).reason, UNSAID);
  const heading = project({ head: ['LANGUAGE: Spanish', '## ERRORS', '- O1'] });
  assert.equal(stop(heading.root).blocked, true);
  const joint = project({ record: (tree) => [...whole(tree), 'JOINT REPORT: pending'] });
  assert.equal(stop(joint.root).blocked, false, 'that is how earlier versions said the run waits for its parts');
  clean(now.root, heading.root, joint.root);
});

test('a reopened run owes the report of its last close: the line of an earlier one, or of an earlier version, does not stand for it', () => {
  // Closed, reported and reopened: the second close forgets the line, and the first one's says "delivered".
  const again = (...lines) => (tree) => [...whole(tree), 'LOOP REPORT: delivered', '', '## Closing record', ...whole(tree), ...lines];
  const forgot = project({ record: again() });
  const { blocked, reason } = stop(forgot.root);
  assert.equal(blocked, true);
  assert.match(reason, UNSAID);
  assert.doesNotMatch(reason, /back to "active"/, 'nothing is run again for a line');
  const owed = project({ record: again('LOOP REPORT: pending') });
  assert.match(stop(owed.root).reason, /LOOP REPORT: pending/);
  const delivered = project({ record: again('LOOP REPORT: delivered') });
  assert.equal(stop(delivered.root).blocked, false);
  // A run an earlier version left waiting for its parts, wherever its line is, once this version writes its own.
  const resumed = project({ record: (tree) => [...whole(tree), 'LOOP REPORT: pending', 'JOINT REPORT: pending'] });
  assert.match(stop(resumed.root).reason, /LOOP REPORT: pending/);
  // The same run reopened here after its joint report: that line is of the first close.
  const joint = project({ head: ['UROBOROS: 1.21.0; resumed on 1.22.0 at round 4', ...TRIED], record: (tree) => [...whole(tree), 'JOINT REPORT: done', ...tried(tree)] });
  assert.match(stop(joint.root).reason, UNSAID);
  clean(forgot.root, owed.root, delivered.root, resumed.root, joint.root);
});

test('a run whose version says where its Loop Report is has to say it, with or without ERRORS; one of an earlier version does not', () => {
  const closes = (version) => project({ record: tried, head: [`UROBOROS: ${version}`, 'LANGUAGE: Spanish', ...TRIED] });
  for (const version of ['1.21.1', '1.22.0', '2.0.0', '1.20.0; resumed on 1.22.0 at round 2']) {
    const { root } = closes(version);
    assert.match(stop(root).reason, UNSAID, version);
    clean(root);
  }
  for (const version of ['1.15.0', '1.21.0', 'before 0.16.1; resumed on 1.21.0 at round 2']) {
    const { root } = closes(version);
    assert.equal(stop(root).blocked, false, version);
    clean(root);
  }
});

test('a worktree Claude Code keeps inside the project is not a change of the run', () => {
  const { root, tree } = project();
  git(root, ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'base']);
  git(root, ['worktree', 'add', '-q', '-b', 'fix-empty-export', '.claude/worktrees/fix-empty-export']);
  const inside = snapshot(root);
  assert.notEqual(inside, tree, 'git takes the worktree as an entry of the tree');
  write(root, STATE, ['## Closing record', ...whole(inside), ''].join('\n'));
  git(path.join(root, '.claude/worktrees/fix-empty-export'), ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'the part']);
  assert.equal(stop(root).blocked, false);
  clean(root);
});

// The commands the orchestrator takes a snapshot with, as the loop protocol writes them.
const protocol = fs.readFileSync(path.resolve(__dirname, '..', 'references', 'loop-protocol.md'), 'utf8');
const snapshotBlock = (/```\r?\n(idx=[\s\S]*?)```/.exec(protocol) || [])[1];
const bash = (cwd, script) => spawnSync('bash', ['-c', script], { cwd, encoding: 'utf8' });
const hasBash = bash(os.tmpdir(), 'git --version').status === 0;

test("the protocol's snapshot leaves out the worktree of a part, with work in it and ignored or not", { skip: !hasBash && 'no bash with git' }, () => {
  assert.ok(snapshotBlock, 'the loop protocol holds the snapshot commands');
  for (const ignored of [false, true]) {
    const { root } = project();
    if (ignored) write(root, '.gitignore', '.claude/worktrees/\n');
    git(root, ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'base']);
    git(root, ['worktree', 'add', '-q', '-b', 'fix-empty-export', '.claude/worktrees/fix-empty-export']);
    write(root, '.claude/worktrees/fix-empty-export/src/export.js', 'export const b = 1;\n');
    const before = git(root, ['status', '--porcelain']);
    const taken = bash(root, snapshotBlock);
    assert.equal(taken.status, 0, taken.stderr);
    const files = git(root, ['ls-tree', '-r', '--name-only', taken.stdout.trim()]).split('\n');
    assert.ok(files.includes('src/app.js'));
    assert.deepEqual(files.filter((file) => file.startsWith('.claude/')), [], `ignored: ${ignored}`);
    assert.equal(git(root, ['status', '--porcelain']), before);
    assert.ok(fs.existsSync(path.join(root, '.claude/worktrees/fix-empty-export/src/export.js')));
    clean(root);
  }
});

test("the protocol's comparisons leave the worktrees out: of a tree an earlier version took, and without snapshots", { skip: !hasBash && 'no bash with git' }, () => {
  const { root } = project();
  git(root, ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'base']);
  git(root, ['add', 'src']);
  git(root, ['worktree', 'add', '-q', '-b', 'fix-empty-export', '.claude/worktrees/fix-empty-export']);
  const before = snapshot(root);
  write(root, 'src/app.js', 'export const a = 2;\n');
  write(root, 'src/new.js', 'export const n = 1;\n');
  const now = bash(root, snapshotBlock).stdout.trim();
  assert.match(git(root, ['diff', '--name-status', before, now]), /^D\t\.claude\/worktrees\/fix-empty-export$/m, 'without the exclusion the worktree reads as deleted');
  // Every command between backticks that compares two recorded trees, or that stands in for a snapshot.
  const commands = [...protocol.matchAll(/`(git (?:diff|ls-files|status)\b[^`]*)`/g)].map((m) => m[1]);
  const compares = commands.filter((command) => /<[^>]+> <[^>]+>/.test(command));
  const stands = commands.filter((command) => !command.includes('<') && command.includes(' --'));
  assert.ok(compares.length >= 4 && stands.length >= 2, commands.join('\n'));
  for (const command of [...compares, ...stands]) {
    const { status, stdout, stderr } = bash(root, command.replace(/<[^>]+> <[^>]+>/, `${before} ${now}`));
    assert.equal(status, 0, `${command}: ${stderr}`);
    assert.doesNotMatch(stdout, /worktrees/, command);
    assert.match(stdout, /src\/(?:app|new)\.js/, command);
  }
  clean(root);
});
