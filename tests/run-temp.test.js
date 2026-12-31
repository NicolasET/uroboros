// The run's temporary folder (scripts/run-temp.js) and its removal when a run
// is over (hooks/goal-gate.js): what a sweep reports and deletes, what it
// remembers of the baseline, and what it refuses to touch. Every case runs with
// the system's temporary folder pointed at a folder of its own, which the case
// deletes. Run with `node --test` from the repository root. Node standard
// library only.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.resolve(__dirname, '..', 'scripts', 'run-temp.js');
const HOOK = path.resolve(__dirname, '..', 'hooks', 'goal-gate.js');
const { stem } = require(SCRIPT);
const OWNER = 'session-owner';

/** A system temporary folder for one case, and a project in it; `marker` (an object) gives the project a run. Both go with `clean`. */
function setup({ marker = null } = {}) {
  const system = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uroboros-temp-')));
  const root = path.join(system, 'project');
  fs.mkdirSync(path.join(root, 'packages', 'api'), { recursive: true });
  if (marker) {
    fs.mkdirSync(path.join(root, '.uroboros', 'f'), { recursive: true });
    fs.writeFileSync(path.join(root, '.uroboros', 'f', 'loop-state.md'), 'LANGUAGE: Spanish\n');
    const run = { mode: 'goal', feature: 'f', dir: '.uroboros/f', state_file: '.uroboros/f/loop-state.md', session_id: OWNER, status: 'active', rounds_max: 3, relaunches: 0, ...marker };
    fs.writeFileSync(path.join(root, '.uroboros', 'active-run.json'), JSON.stringify(run));
  }
  const env = { ...process.env, TMPDIR: system, TEMP: system, TMP: system };
  delete env.CLAUDE_PROJECT_DIR;
  return { system, root, env, clean: () => fs.rmSync(system, { recursive: true, force: true }) };
}

/** Runs the script in `cwd`; returns its lines by key (`TEMP DIR`, `TEMP LEFT`, …). */
function sweep(at, mode, cwd = at.root, env = at.env) {
  const result = spawnSync(process.execPath, mode ? [SCRIPT, mode] : [SCRIPT], { cwd, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return Object.fromEntries(result.stdout.trim().split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
}

const leave = (dir, name, bytes = 0) => {
  fs.mkdirSync(path.join(dir, name));
  fs.writeFileSync(path.join(dir, name, 'voice.wav'), Buffer.alloc(bytes));
};

test('a sweep creates the folder inside the system temporary folder and finds it empty', () => {
  const at = setup();
  try {
    const first = sweep(at);
    assert.equal(path.dirname(first['TEMP DIR']), at.system);
    assert.match(path.basename(first['TEMP DIR']), /^uroboros-run-[0-9a-f]{10}$/);
    assert.ok(fs.statSync(first['TEMP DIR']).isDirectory());
    assert.equal(first['TEMP LEFT'], 'none');
    assert.equal(first['TEMP NEW SINCE BASELINE'], undefined);
    assert.deepEqual(sweep(at), first);
  } finally {
    at.clean();
  }
});

test('what a step left is reported by name and size, deleted, and the folder stays', () => {
  const at = setup();
  try {
    const dir = sweep(at)['TEMP DIR'];
    leave(dir, 'scenes-Ab3xZ9', 2048);
    leave(dir, 'scenes-Qw7pLm', 2048);
    leave(dir, 'playwright_chromiumdev_profile-XyZ12a');
    fs.writeFileSync(path.join(dir, 'jest_dx'), 'cache');
    const after = sweep(at);
    assert.equal(after['TEMP LEFT'], '4 entries, 4.0 KB — scenes-* ×2, jest_dx ×1, playwright_chromiumdev_profile-* ×1');
    assert.deepEqual(fs.readdirSync(dir), []);
    assert.equal(sweep(at)['TEMP LEFT'], 'none');
  } finally {
    at.clean();
  }
});

test('names lose the part that changes at every creation', () => {
  assert.equal(stem('ysinoah-duration-long-AbC123'), 'ysinoah-duration-long-*');
  assert.equal(stem('puppeteer_dev_chrome_profile-9fK2pQ'), 'puppeteer_dev_chrome_profile-*');
  assert.equal(stem('pyleak-ab_cd123'), 'pyleak-*');
  assert.equal(stem('work_Ab3xZ9'), 'work_*');
  assert.equal(stem('tmpk3j2h1x9'), 'tmp*');
  assert.equal(stem('jest_dx'), 'jest_dx');
});

test('a baseline is remembered, and a later sweep says only what is new since it', () => {
  const at = setup();
  try {
    const dir = sweep(at)['TEMP DIR'];
    leave(dir, 'old-helper-aaaa11');
    fs.writeFileSync(path.join(dir, 'jest_dx'), 'cache');
    const baseline = sweep(at, 'baseline');
    assert.equal(baseline['TEMP LEFT'], '2 entries, 5 B — jest_dx ×1, old-helper-* ×1');
    assert.equal(baseline['TEMP NEW SINCE BASELINE'], undefined);

    leave(dir, 'old-helper-bbbb22');
    fs.writeFileSync(path.join(dir, 'jest_dx'), 'cache');
    assert.equal(sweep(at)['TEMP NEW SINCE BASELINE'], 'none');

    leave(dir, 'old-helper-cccc33');
    leave(dir, 'old-helper-dddd44');
    leave(dir, 'new-test-eeee55');
    assert.equal(sweep(at)['TEMP NEW SINCE BASELINE'], 'new-test-* ×1, old-helper-* ×1');
  } finally {
    at.clean();
  }
});

test('the folder is the same from a subfolder of a project that holds a run, and another project has its own', () => {
  const at = setup({ marker: {} });
  try {
    const dir = sweep(at)['TEMP DIR'];
    assert.equal(sweep(at, '', path.join(at.root, 'packages', 'api'))['TEMP DIR'], dir);
    const other = path.join(at.system, 'other');
    fs.mkdirSync(other);
    assert.notEqual(sweep(at, '', other)['TEMP DIR'], dir);
  } finally {
    at.clean();
  }
});

test('a command that already runs inside the folder gets the same folder, never one nested in it', () => {
  const at = setup();
  try {
    const dir = sweep(at)['TEMP DIR'];
    const inside = { ...at.env, TMPDIR: dir, TEMP: dir, TMP: dir };
    assert.equal(sweep(at, '', at.root, inside)['TEMP DIR'], dir);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    at.clean();
  }
});

test('close removes the folder and what was remembered', () => {
  const at = setup();
  try {
    const dir = sweep(at, 'baseline')['TEMP DIR'];
    leave(dir, 'scenes-Ab3xZ9');
    const closed = sweep(at, 'close');
    assert.equal(closed['TEMP DIR'], `${dir} (removed)`);
    assert.equal(closed['TEMP LEFT'], '1 entry, 0 B — scenes-* ×1');
    assert.deepEqual(fs.readdirSync(at.system), ['project']);
    assert.equal(sweep(at, 'close')['TEMP LEFT'], 'none');
    assert.deepEqual(fs.readdirSync(at.system), ['project']);
  } finally {
    at.clean();
  }
});

test('a link inside the folder is removed, never followed', (t) => {
  const at = setup();
  try {
    const dir = sweep(at)['TEMP DIR'];
    fs.writeFileSync(path.join(at.root, 'keep.txt'), 'the project');
    try {
      fs.symlinkSync(at.root, path.join(dir, 'to-project'), 'junction');
    } catch (_) {
      t.skip('this system does not let the test create a link');
      return;
    }
    assert.equal(sweep(at)['TEMP LEFT'].startsWith('1 entry'), true);
    assert.deepEqual(fs.readdirSync(dir), []);
    assert.equal(fs.readFileSync(path.join(at.root, 'keep.txt'), 'utf8'), 'the project');
  } finally {
    at.clean();
  }
});

test('a link in the place of the folder is refused, and what it points at is left alone', (t) => {
  const at = setup();
  try {
    const dir = sweep(at, 'close')['TEMP DIR'].replace(' (removed)', '');
    fs.writeFileSync(path.join(at.root, 'keep.txt'), 'the project');
    try {
      fs.symlinkSync(at.root, dir, 'junction');
    } catch (_) {
      t.skip('this system does not let the test create a link');
      return;
    }
    for (const mode of ['', 'baseline', 'close']) {
      assert.match(sweep(at, mode)['TEMP DIR'], /^unavailable — .*not a folder of its own/);
      assert.equal(fs.readFileSync(path.join(at.root, 'keep.txt'), 'utf8'), 'the project');
    }
  } finally {
    at.clean();
  }
});

// ---------------------------------------------------------------- goal-gate.js

const wait = (ms) => spawnSync(process.execPath, ['-e', `setTimeout(() => {}, ${ms})`]);

/** Ends a turn of `session` in the project. The hook deletes the folder in a process of its own: wait for it to go when it should, and long enough to see it stay when it should not. */
function stop(at, dir, session, gone, tasks = []) {
  const result = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ cwd: at.root, session_id: session, background_tasks: tasks }), env: at.env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  if (!gone) wait(700);
  for (let i = 0; gone && i < 50 && (fs.existsSync(dir) || fs.existsSync(`${dir}.json`)); i++) wait(100);
}

test('Stop: a run that is over loses its folder; one still active, or another session, keeps it', () => {
  for (const [marker, session, gone, tasks] of [
    // Something of it still works, such as the check of its parts together, which runs in that folder.
    // `close_blocks`: this project has no closing record, and a close held back keeps the folder anyway.
    [{ status: 'complete', close_blocks: 3 }, OWNER, false, [{ type: 'shell' }]],
    [{ status: 'complete', close_blocks: 3 }, OWNER, true],
    [{ mode: 'prune', status: 'complete' }, OWNER, true],
    [{ status: 'stopped' }, OWNER, true],
    [{ status: 'stopped' }, 'someone-else', false],
    [{ status: 'active' }, OWNER, false],
  ]) {
    const at = setup({ marker });
    try {
      const dir = sweep(at, 'baseline')['TEMP DIR'];
      leave(dir, 'scenes-Ab3xZ9');
      stop(at, dir, session, gone, tasks);
      assert.equal(fs.existsSync(dir), !gone, JSON.stringify(marker));
      assert.equal(fs.existsSync(`${dir}.json`), !gone, JSON.stringify(marker));
    } finally {
      at.clean();
    }
  }
});
