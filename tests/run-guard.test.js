// The guard hook (hooks/run-guard.js): what it refuses while a run is active, and
// what it leaves alone. Run with `node --test` from the repository root. Node
// standard library only.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const HOOK = path.resolve(__dirname, '..', 'hooks', 'run-guard.js');
const OWNER = 'session-owner';

/** A project with a run: `marker` over an active run of OWNER (null: no marker), an optional intake draft, and the files named. */
function project({ marker = {}, intake = null, files = ['src/app.js', 'docs/readme.md'] } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uroboros-guard-'));
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  if (marker) {
    const run = { mode: 'goal', feature: 'f', dir: '.uroboros/f', state_file: '.uroboros/f/loop-state.md', session_id: OWNER, status: 'active', rounds_max: 3, ...marker };
    write('.uroboros/active-run.json', JSON.stringify(run));
    write(`${run.dir}/loop-state.md`, 'LANGUAGE: Spanish\n');
  }
  if (intake) write('.uroboros/intake.md', intake);
  files.forEach((rel) => write(rel, 'x\n'));
  return root;
}

/** Runs the hook on one tool call; returns the reason it refused with, or '' when it stayed silent. */
function guard(root, call, { session = OWNER, cwd = root, agent = null, startedIn = '' } = {}) {
  const input = { session_id: session, cwd, hook_event_name: 'PreToolUse', ...call, ...(agent ? { agent_id: 'a1', agent_type: agent } : {}) };
  const result = spawnSync(process.execPath, [HOOK], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: startedIn } });
  assert.equal(result.status, 0, result.stderr);
  if (!result.stdout) return '';
  const out = JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, 'PreToolUse');
  assert.equal(out.permissionDecision, 'deny');
  return out.permissionDecisionReason;
}

const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
/** A path as a Bash command carries it unquoted: forward slashes, since a backslash there is an escape. */
const sh = (file) => file.replace(/\\/g, '/');
/** The same path as Git Bash names it on Windows — `/c/Users/…` — and the path itself elsewhere. */
const driveless = (file) => (process.platform === 'win32' ? sh(file).replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`) : file);
const powershell = (command) => ({ tool_name: 'PowerShell', tool_input: { command } });
const edit = (root, rel) => ({ tool_name: 'Edit', tool_input: { file_path: path.join(root, rel), old_string: 'a', new_string: 'b' } });

const REFUSED = [
  'git commit -m "wip"',
  'git add -A && git commit -m x',
  'git -C . commit --amend --no-edit',
  'git -c user.name=x commit -m x',
  'cd src; git merge main',
  'git pull --rebase',
  'git rebase main',
  'git cherry-pick abc123',
  'git revert HEAD',
  'git reset --hard',
  'git reset --hard HEAD~1',
  'git reset HEAD~1',
  'git checkout -- src/app.js',
  'git checkout .',
  'git checkout src/app.js',
  'git checkout HEAD -- src/app.js',
  'git checkout -f main',
  'git switch --discard-changes main',
  'git restore src/app.js',
  'git restore --staged --worktree src/app.js',
  'git clean -fd',
  'git clean -fdx src',
  'git stash',
  'git stash push -u -m "before fix"',
  'git stash pop',
  'git stash drop',
  'npm test || git stash',
  'if ! npm test; then git checkout -- .; fi',
  'echo "$(git stash)"',
  'echo `git clean -fd`',
  "sh -c 'git reset --hard'",
  'bash -lc "cd src && git restore ."',
  "eval 'git stash'",
  'sudo git clean -fd',
  'timeout 30 git stash',
  'find . -name "*.orig" -exec git checkout -- {} \\;',
  'git ls-files -m | xargs git checkout --',
  'FOO=1 git commit -m x',
  '/usr/bin/git stash',
  'git status\ngit stash\n',
];

const ALLOWED = [
  'git status --porcelain',
  'git diff --stat',
  'git checkout -b goal/pause-listing',
  'git checkout goal/pause-listing',
  'git switch -c goal/pause-listing',
  'git worktree add -b part-a ../part-a',
  'git show abc123:src/app.js > src/app.js',
  'git log --name-only --format= HEAD..main',
  'git merge-base --is-ancestor abc HEAD',
  'git clean -n',
  'git clean -fdn',
  'git stash list',
  'git restore --staged src/app.js',
  'git rev-parse --git-path uroboros/run.diff',
  'idx="$(git rev-parse --git-path uroboros/snapshot.index)"; mkdir -p "$(dirname "$idx")"\ncp "$(git rev-parse --git-path index)" "$idx" 2>/dev/null || GIT_INDEX_FILE="$idx" git read-tree --empty\nGIT_INDEX_FILE="$idx" git add -A && GIT_INDEX_FILE="$idx" git write-tree',
  'git archive abc123 | tar -x -C /tmp/base',
  'git hash-object src/app.js',
  'npm test',
  'echo "never git commit here"',
  "grep -rn 'git stash' docs/",
  'cat > notes.md <<\'EOF\'\ngit commit -m "this is text in a file"\ngit stash\nEOF',
  'npm run commit-lint',
];

test('refuses the git commands that commit or discard work, in the session that owns the run', () => {
  const root = project();
  for (const command of REFUSED) assert.match(guard(root, bash(command)), /^Uroboros: "git .* was not run\./, command);
  fs.rmSync(root, { recursive: true, force: true });
});

test('leaves alone what a run runs, and text that only mentions git', () => {
  const root = project();
  for (const command of ALLOWED) assert.equal(guard(root, bash(command)), '', command);
  fs.rmSync(root, { recursive: true, force: true });
});

test('says why: a commit is the user\'s, a discard loses uncommitted work', () => {
  const root = project();
  assert.match(guard(root, bash('git commit -m x')), /never commits, merges, rebases or pulls/);
  assert.match(guard(root, bash('git stash')), /discard work that is not committed/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('names the run\'s language to the orchestrator, not to a subagent', () => {
  const root = project();
  assert.match(guard(root, bash('git stash')), /Spanish, the state file's LANGUAGE line/);
  assert.doesNotMatch(guard(root, bash('git stash'), { agent: 'uroboros:uroboros-implementer' }), /LANGUAGE/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('finds the run from a subfolder of the project', () => {
  const root = project();
  assert.notEqual(guard(root, bash('git stash'), { cwd: path.join(root, 'src') }), '');
  fs.rmSync(root, { recursive: true, force: true });
});

test('reads a PowerShell command: backslash paths, `;` between commands, git.exe', () => {
  const root = project();
  assert.notEqual(guard(root, powershell('Set-Location src; git.exe stash')), '');
  assert.notEqual(guard(root, powershell('git checkout src\\app.js')), '');
  assert.notEqual(guard(root, powershell('powershell -Command "git reset --hard"')), '');
  assert.equal(guard(root, powershell('git status; Get-ChildItem src\\')), '');
  fs.rmSync(root, { recursive: true, force: true });
});

test('acts in the plugin\'s own subagents whatever session id they carry', () => {
  const root = project();
  assert.notEqual(guard(root, bash('git stash'), { session: 'another', agent: 'uroboros-implementer' }), '');
  assert.notEqual(guard(root, bash('git stash'), { session: 'another', agent: 'uroboros:uroboros-verifier' }), '');
  assert.notEqual(guard(root, bash('git stash'), { agent: 'Explore' }), '');
  assert.equal(guard(root, bash('git stash'), { session: 'another', agent: 'Explore' }), '');
  fs.rmSync(root, { recursive: true, force: true });
});

test('follows cd and -C: a path is read where the command runs, and a repository outside the project is not the run\'s', () => {
  const root = project();
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'uroboros-scratch-'));
  assert.notEqual(guard(root, bash('cd src && git checkout app.js')), '');
  assert.notEqual(guard(root, bash('git -C src checkout app.js')), '');
  assert.equal(guard(root, bash('git checkout app.js')), '');
  assert.equal(guard(root, bash(`cd ${sh(scratch)} && git init -q && git commit -m x --allow-empty`)), '');
  assert.equal(guard(root, bash(`git -C ${sh(scratch)} stash`)), '');
  assert.notEqual(guard(root, bash(`cd ${sh(scratch)} && cd ${sh(root)} && git stash`)), '');
  assert.equal(guard(root, bash('git stash'), { cwd: scratch, startedIn: root }), '');
  assert.notEqual(guard(root, bash(`cd ${sh(root)} && git stash`), { cwd: scratch, startedIn: root }), '');
  for (const dir of [root, scratch]) fs.rmSync(dir, { recursive: true, force: true });
});

test('reads a path as the command\'s shell writes it: backslashes inside quotes, and the drive as Git Bash names it on Windows', () => {
  const root = project();
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'uroboros-scratch-'));
  // Inside double quotes a backslash before a letter is itself, so a quoted Windows path keeps its separators.
  assert.equal(guard(root, bash(`cd "${scratch}" && git commit -m x --allow-empty`)), '');
  assert.equal(guard(root, bash(`git -C '${scratch}' stash`)), '');
  assert.notEqual(guard(root, bash(`cd "${scratch}" && cd "${root}" && git stash`)), '');
  assert.notEqual(guard(root, bash(`git -C "${root}" reset --hard`), { cwd: scratch, startedIn: root }), '');
  assert.notEqual(guard(root, bash('echo "a \\"quoted\\" word; git status" && git stash')), '');
  assert.equal(guard(root, bash('echo "a \\"quoted\\" word; git stash"')), '');
  // `/c/Users/…` is drive C, not a folder named `c`: the project reached by that name is still the project.
  assert.notEqual(guard(root, bash(`cd ${driveless(root)} && git stash`), { cwd: scratch, startedIn: root }), '');
  assert.notEqual(guard(root, bash(`git -C ${driveless(root)} reset --hard`), { cwd: scratch, startedIn: root }), '');
  assert.notEqual(guard(root, bash(`git -C ${driveless(root)}/src checkout app.js`), { cwd: scratch, startedIn: root }), '');
  assert.notEqual(guard(root, bash(`git checkout ${driveless(root)}/src/app.js`)), '');
  assert.notEqual(guard(root, bash('git stash'), { cwd: driveless(root) }), '');
  assert.equal(guard(root, bash(`cd ${driveless(scratch)} && git commit -m x --allow-empty`)), '');
  assert.equal(guard(root, bash(`git -C ${driveless(scratch)} stash`)), '');
  for (const dir of [root, scratch]) fs.rmSync(dir, { recursive: true, force: true });
});

test('stays silent without a run of this session', () => {
  const none = project({ marker: null });
  assert.equal(guard(none, bash('git stash')), '');
  const other = project();
  assert.equal(guard(other, bash('git stash'), { session: 'another' }), '');
  const closed = project({ marker: { status: 'complete' } });
  assert.equal(guard(closed, bash('git commit -m done')), '');
  const stopped = project({ marker: { status: 'stopped' } });
  assert.equal(guard(stopped, bash('git stash')), '');
  const specKit = project({ marker: { mode: 'pipeline' } });
  assert.equal(guard(specKit, bash('git stash')), '');
  for (const root of [none, other, closed, stopped, specKit]) fs.rmSync(root, { recursive: true, force: true });
});

test('guards a prune, and a session still at intake', () => {
  const prune = project({ marker: { mode: 'prune', dir: '.uroboros/prune-1', state_file: '.uroboros/prune-1/loop-state.md' } });
  assert.notEqual(guard(prune, bash('git checkout -- src/app.js')), '');
  const intake = project({ marker: null, intake: `SESSION: ${OWNER}\nLANGUAGE: Spanish\n` });
  assert.notEqual(guard(intake, bash('git stash')), '');
  assert.equal(guard(intake, bash('git stash'), { session: 'another' }), '');
  assert.equal(guard(intake, bash('git checkout -b goal/x')), '');
  for (const root of [prune, intake]) fs.rmSync(root, { recursive: true, force: true });
});

test('stays silent on input it cannot read', () => {
  const root = project();
  for (const input of ['', 'not json', '{}', JSON.stringify({ tool_name: 'Bash' }), JSON.stringify({ tool_name: 'Bash', tool_input: { command: 7 }, cwd: root, session_id: OWNER })]) {
    const result = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
  }
  fs.rmSync(root, { recursive: true, force: true });
});

test('refuses a subagent\'s edit of the run\'s own files', () => {
  const root = project();
  const implementer = { agent: 'uroboros:uroboros-implementer' };
  for (const rel of ['.uroboros/f/goal.md', '.uroboros/f/plan.md', '.uroboros/f/loop-state.md', '.uroboros/active-run.json', '.uroboros/project-notes.md']) {
    assert.match(guard(root, edit(root, rel), implementer), /change only through the orchestrator/, rel);
  }
  assert.match(guard(root, { tool_name: 'Write', tool_input: { file_path: path.join(root, '.uroboros/f/goal.md'), content: 'x' } }, implementer), /\.uroboros\/f\/goal\.md was not changed/);
  assert.notEqual(guard(root, edit(root, '.uroboros/f/goal.md'), { ...implementer, cwd: path.join(root, 'src') }), '');
  fs.rmSync(root, { recursive: true, force: true });
});

test('lets the orchestrator write the run\'s files, and a subagent write the project', () => {
  const root = project();
  assert.equal(guard(root, edit(root, '.uroboros/f/goal.md')), '');
  for (const rel of ['src/app.js', 'CLAUDE.md', 'REVIEW.md', 'docs/.uroboros-notes.md']) {
    assert.equal(guard(root, edit(root, rel), { agent: 'uroboros-implementer' }), '', rel);
  }
  assert.equal(guard(root, edit(root, '.uroboros/f/goal.md'), { session: 'another', agent: 'Explore' }), '');
  fs.rmSync(root, { recursive: true, force: true });
});

test('a prune\'s maker writes its ledger and nothing else under .uroboros/', () => {
  const root = project({ marker: { mode: 'prune', dir: '.uroboros/prune-1', state_file: '.uroboros/prune-1/loop-state.md' } });
  const maker = { agent: 'uroboros-implementer' };
  assert.equal(guard(root, edit(root, '.uroboros/prune-1/ledger.md'), maker), '');
  assert.notEqual(guard(root, edit(root, '.uroboros/prune-1/loop-state.md'), maker), '');
  fs.rmSync(root, { recursive: true, force: true });
});

test('refuses a subagent\'s edit of a frozen acceptance test, and nothing else for it', () => {
  const frozen = ['tests/acceptance/export.test.js', '.\\tests\\Acceptance\\Import.test.js'];
  const root = project({ marker: { frozen }, files: ['src/app.js', 'tests/acceptance/export.test.js', 'tests/acceptance/import.test.js', 'tests/unit/app.test.js'] });
  const implementer = { agent: 'uroboros:uroboros-implementer' };
  assert.match(guard(root, edit(root, 'tests/acceptance/export.test.js'), implementer), /acceptance tests: written before the code/);
  assert.match(guard(root, edit(root, 'tests/acceptance/import.test.js'), implementer), /tests\/acceptance\/import\.test\.js was not changed/);
  assert.notEqual(guard(root, { tool_name: 'Write', tool_input: { file_path: path.join(root, 'tests/acceptance/export.test.js'), content: 'x' } }, implementer), '');
  assert.notEqual(guard(root, edit(root, 'tests/acceptance/export.test.js'), { ...implementer, cwd: path.join(root, 'src') }), '');
  // The tests the project already had, and the code, stay the implementer's.
  for (const rel of ['tests/unit/app.test.js', 'src/app.js', 'tests/acceptance/new.test.js']) {
    assert.equal(guard(root, edit(root, rel), implementer), '', rel);
  }
  // The orchestrator is not a subagent; another session's agent is not this run's.
  assert.equal(guard(root, edit(root, 'tests/acceptance/export.test.js')), '');
  assert.equal(guard(root, edit(root, 'tests/acceptance/export.test.js'), { session: 'another', agent: 'Explore' }), '');
  fs.rmSync(root, { recursive: true, force: true });
});

test('an emptied or unreadable frozen list freezes nothing: the tests\' author edits them', () => {
  for (const frozen of [[], 'tests/acceptance/export.test.js', null, [7, '', {}]]) {
    const root = project({ marker: { frozen }, files: ['tests/acceptance/export.test.js'] });
    assert.equal(guard(root, edit(root, 'tests/acceptance/export.test.js'), { agent: 'uroboros-implementer' }), '', JSON.stringify(frozen));
    fs.rmSync(root, { recursive: true, force: true });
  }
  // A closed run guards nothing: the tests are the user's again.
  const closed = project({ marker: { status: 'complete', frozen: ['tests/acceptance/export.test.js'] }, files: ['tests/acceptance/export.test.js'] });
  assert.equal(guard(closed, edit(closed, 'tests/acceptance/export.test.js'), { agent: 'uroboros-implementer' }), '');
  fs.rmSync(closed, { recursive: true, force: true });
});
