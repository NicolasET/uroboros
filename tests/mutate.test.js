// The script that breaks the product on purpose (scripts/mutate.js): what it
// says of a test that notices and of one that does not, what it refuses to
// touch, and that the code is back as it was however it ends — also when it is
// killed (hooks/goal-gate.js). Run with `node --test` from the repository root.
// Node standard library only.

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const SCRIPT = path.resolve(__dirname, '..', 'scripts', 'mutate.js');
const HOOKS = path.resolve(__dirname, '..', 'hooks');
const { tryAll, undo, done, recordDir, shellFor } = require(SCRIPT);
const OWNER = 'session-owner';

/** Removes a folder; Windows keeps the one a process was in for a moment after it ends. */
function remove(dir) {
  for (let tries = 1; ; tries++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch (err) {
      if (tries === 200) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

// Each case has a project of its own and mostly waits for a command to end, so they run side by side (last line of this file).
const cases = [];
const test = (...args) => cases.push(args);

const PAY = ['exports.pay = (order, charge) => {', '  if (order.paid) return false;', '  charge(order);', '  return true;', '};', ''].join('\n');
// A test of its own in one file each, run as `node test/<name>.js`: it exits 1 when its assertion fails.
const TESTS = {
  once: "const c = []; require('../src/pay').pay({}, (o) => c.push(o)); require('assert').equal(c.length, 1, 'charged once');",
  answers: "require('assert').ok(require('../src/pay').pay({}, () => {}));",
  hangs: "const { pay } = require('../src/pay'); while (pay({ paid: true }, () => {})) {}",
};

/** A project with a product file, its tests, and — with `marker` — a run of OWNER. `git`: a repository, or a worktree's `.git` file pointing at `git`. */
function project({ git = true, marker = null, pay = PAY } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uroboros-mutate-')));
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  if (git) fs.mkdirSync(path.join(root, '.git'));
  write('src/pay.js', pay);
  for (const [name, text] of Object.entries(TESTS)) write(`test/${name}.js`, `${text}\n`);
  if (marker) {
    write('.uroboros/f/loop-state.md', 'LANGUAGE: Spanish\n');
    write('.uroboros/active-run.json', JSON.stringify({ mode: 'goal', feature: 'f', dir: '.uroboros/f', state_file: '.uroboros/f/loop-state.md', session_id: OWNER, status: 'active', rounds_max: 3, relaunches: 0, ...marker }));
  }
  const file = path.join(root, 'src', 'pay.js');
  // An old file, as most are: changing one written this very second waits for the next.
  fs.utimesSync(file, 1e9, 1e9);
  return { root, file, write, now: () => fs.readFileSync(file, 'utf8'), clean: () => remove(root) };
}

const TWICE = { id: 'AC-1', file: 'src/pay.js', line: 3, is: 'charge(order);', becomes: 'charge(order); charge(order);', run: 'node test/once.js' };

/** Runs the script on `mutations` in `cwd`; resolves what it printed and its exit code. With `limits` of its own, by its function and still in a process apart: these cases share one, and hold each other's clock up. */
function mutate(cwd, mutations, { limits, env = process.env } = {}) {
  const limited = `require(${JSON.stringify(SCRIPT)}).tryAll(process.cwd(), JSON.parse(require('fs').readFileSync(0, 'utf8')).mutations, console.log, ${JSON.stringify(limits)})`;
  return new Promise((resolve) => {
    const child = spawn(process.execPath, limits ? ['-e', limited] : [SCRIPT], { cwd, env });
    let [out, err] = ['', ''];
    child.stdout.setEncoding('utf8').on('data', (text) => { out += text; });
    child.stderr.setEncoding('utf8').on('data', (text) => { err += text; });
    child.on('close', (status) => {
      assert.equal(err, '');
      resolve({ out, status });
    });
    child.stdin.end(JSON.stringify({ mutations }));
  });
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (_) {
    return false;
  }
};
const until = async (what, holds) => {
  for (let i = 0; i < 200 && !holds(); i++) await new Promise((done) => setTimeout(done, 50));
  assert.ok(holds(), what);
};

test('a test that notices the mutation and one that does not are told apart, and the code is back byte for byte', async () => {
  const at = project();
  const { out, status } = await mutate(at.root, [TWICE, { ...TWICE, id: 'AC-2', becomes: ';', run: 'node test/answers.js' }]);
  assert.equal(status, 0);
  assert.match(out, /^AC-1: noticed — src\/pay\.js:3 changed, exit 1, /m);
  assert.match(out, /^ {4}.*charged once/m);
  assert.match(out, /^AC-2: NOT noticed — src\/pay\.js:3 changed, exit 0, /m);
  assert.match(out, /^CODE AS IT WAS: put back; 2 of 2 commands pass on it\./m);
  assert.equal(at.now(), PAY);
  assert.equal(undo(at.root).state, 'none');
  at.clean();
});

test('a command that fails on the code as it was proves nothing, whatever it said of the mutation', async () => {
  const at = project();
  const { out } = await mutate(at.root, [{ ...TWICE, run: 'node test/missing.js' }]);
  assert.match(out, /^AC-1: proves nothing — its command also fails on the code as it was: node test\/missing\.js$/m);
  assert.match(out, /0 of 1 command pass/);
  at.clean();
});

test('a command that could not run, printed without end, or wrote the file again says nothing of the test', async () => {
  const at = project();
  at.write('floods.js', "const { pay } = require('./src/pay'); let n = 0; pay({}, () => { n += 1; }); if (n > 1) for (;;) require('fs').writeSync(1, 'x'.repeat(1 << 20));\n");
  at.write('src/pay.tmpl', PAY);
  at.write('build.js', "require('fs').copyFileSync('src/pay.tmpl', 'src/pay.js');\n");
  const { out, status } = await mutate(at.root, [
    { ...TWICE, run: 'no-such-program-at-all' },
    { ...TWICE, id: 'AC-2', run: 'node floods.js' },
    { ...TWICE, id: 'AC-3', run: 'node build.js && node test/once.js' },
  ]);
  assert.match(out, /^AC-1: not usable — its command could not be run, exit \d+/m);
  assert.match(out, /^AC-2: not usable — with src\/pay\.js:3 changed the command printed without end$/m);
  assert.match(out, /^AC-3: not usable — src\/pay\.js:3 was written again while the command ran/m);
  assert.equal(status, 0);
  assert.equal(at.now(), PAY);
  at.clean();
});

test('a test whose output goes through another program still fails', { skip: spawnSync('bash', ['-c', 'true']).status !== 0 && 'no bash' }, async () => {
  const at = project();
  assert.match((await mutate(at.root, [{ ...TWICE, run: 'node test/once.js 2>&1 | cat' }])).out, /^AC-1: noticed/m);
  at.clean();
});

test('two calls at once: one tries its mutations and the other says that it did not', async () => {
  const at = project();
  const other = { ...TWICE, id: 'AC-9', line: 2, is: 'if (order.paid) return false;', becomes: ';' };
  for (let i = 0; i < 3; i++) {
    // The second time over the lock of a process that is gone.
    if (i) fs.writeFileSync(`${recordDir(at.root)}.lock`, JSON.stringify({ pid: 2 ** 30, since: Date.now() }));
    const outs = (await Promise.all([mutate(at.root, [TWICE]), mutate(at.root, [other])])).map(({ out }) => out);
    assert.ok(outs.filter((out) => /1 of 1 command pass/.test(out)).length === 1 || outs.every((out) => /1 of 1 command pass/.test(out)), outs.join('\n--\n'));
    for (const out of outs) assert.match(out, /1 of 1 command pass|^MUTATIONS: not run — another call is trying some/);
    assert.equal(at.now(), PAY);
  }
  assert.equal(fs.existsSync(`${recordDir(at.root)}.lock`), false);
  at.clean();
});

test('the last run of a command is on the code as it was, so what it builds holds no mutation', async () => {
  const at = project();
  at.write('build.js', "require('fs').copyFileSync('src/pay.js', 'built.js');\n");
  await mutate(at.root, [{ ...TWICE, run: 'node build.js && node test/once.js' }]);
  assert.equal(fs.readFileSync(path.join(at.root, 'built.js'), 'utf8'), PAY);
  at.clean();
});

test('a line is found by its text when its number is off; one that is missing, or there twice, is not guessed', async () => {
  const at = project({ pay: PAY.replace('  return true;', '  log(order);\n  log(order);\n  return true;') });
  const before = at.now();
  assert.match((await mutate(at.root, [{ ...TWICE, line: 40 }])).out, /src\/pay\.js:3 changed/);
  assert.match((await mutate(at.root, [{ ...TWICE, is: 'refund(order);' }])).out, /^AC-1: not usable — src\/pay\.js has no such line$/m);
  assert.match((await mutate(at.root, [{ ...TWICE, is: 'log(order);', line: 1 }])).out, /not usable — that line is in src\/pay\.js 2 times, and none is line 1/);
  assert.match((await mutate(at.root, [{ ...TWICE, is: 'log(order);', line: 5, becomes: '// nothing' }])).out, /src\/pay\.js:5 changed/);
  for (const bad of [{ becomes: 'charge(order);' }, { becomes: '' }, { becomes: 'a\nb' }, { run: '' }]) assert.match((await mutate(at.root, [{ ...TWICE, ...bad }])).out, /^AC-1: not usable — /m, JSON.stringify(bad));
  assert.equal(at.now(), before);
  at.clean();
});

test('only the line changes: Windows line ends, indentation and bytes that are not UTF-8 stay', async () => {
  const at = project();
  const bytes = Buffer.concat([Buffer.from("// caf\xe9\r\n", 'latin1'), Buffer.from("\tsay('voilà');\r\n// à\r\n", 'utf8')]);
  fs.writeFileSync(at.file, bytes);
  at.write('show.js', "const b = require('fs').readFileSync('src/pay.js'); require('fs').writeFileSync('seen', b); process.exit(1);\n");
  const said = [];
  await tryAll(at.root, [{ id: 'AC-1', file: 'src/pay.js', line: 2, is: "say('voilà');", becomes: "say('no');", run: 'node show.js' }, { id: 'AC-2', file: 'src/pay.js', line: 3, is: '// à', becomes: '// b', run: 'true' }], (line) => said.push(line));
  assert.match(said.join('\n'), /AC-1: noticed[\s\S]*AC-2: NOT noticed/);
  assert.ok(fs.readFileSync(at.file).equals(bytes));
  at.clean();
});

test('it touches product code only: nothing outside the project, of the run, or frozen', async (t) => {
  const at = project({ marker: { frozen: ['test/once.js'] } });
  const elsewhere = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uroboros-mutate-')));
  const outside = path.join(elsewhere, 'pay.js');
  fs.writeFileSync(outside, 'charge(order);\n');
  const refused = async (file) => (await mutate(at.root, [{ ...TWICE, file, line: 1 }])).out;
  assert.match(await refused(outside), /is outside the project/);
  assert.match(await refused(`../${path.basename(elsewhere)}/pay.js`), /is outside the project/);
  assert.match(await refused('.uroboros/active-run.json'), /is not product code/);
  at.write('packages/lib/.git/HEAD', 'charge(order);\n');
  assert.match(await refused('packages/lib/.git/HEAD'), /is not product code/);
  assert.match(await refused('test/once.js'), /is an acceptance test, not product code/);
  assert.match(await refused('src/none.js'), /src\/none\.js is not there/);
  assert.match(await refused('src'), /is a link or a folder/);
  try {
    fs.symlinkSync(elsewhere, path.join(at.root, 'link'), 'junction');
    assert.match(await refused('link/pay.js'), /leads outside the project/);
    fs.unlinkSync(path.join(at.root, 'link'));
    fs.symlinkSync(path.join(at.root, 'test'), path.join(at.root, 'same'), 'junction');
    assert.match(await refused('same/once.js'), /test\/once\.js is an acceptance test/);
    fs.unlinkSync(path.join(at.root, 'same'));
  } catch (err) {
    if (err.code !== 'EPERM') throw err;
    t.diagnostic('this system does not let the test create a link');
  }
  assert.equal(fs.readFileSync(outside, 'utf8'), 'charge(order);\n');
  remove(elsewhere);
  at.clean();
});

test('a mutation that never lets the test end is stopped and proves nothing', async () => {
  const at = project();
  const loop = { id: 'AC-3', file: 'src/pay.js', line: 2, is: 'if (order.paid) return false;', becomes: 'if (order.paid) return true;', run: 'node test/hangs.js' };
  const { out } = await mutate(at.root, [loop], { limits: { one: 5000, all: 60000 } });
  assert.match(out, /^AC-3: not usable — with src\/pay\.js:2 changed the command had not ended/m);
  assert.match(out, /1 of 1 command pass on it/);
  assert.equal(at.now(), PAY);
  at.clean();
});

test('a call ends in its time: a mutation starts only when it fits with the runs on the code as it was, and a run that does not fit is said, not judged', async () => {
  const at = project();
  at.write('slow.js', "setTimeout(() => require('./test/once.js'), 2000);\n");
  const slow = (id, extra = '') => ({ ...TWICE, id, run: `node slow.js${extra}` });
  // Three commands of two seconds or more, each run twice: the third never fits in ten.
  const first = await mutate(at.root, [slow('AC-1'), slow('AC-2', ' b'), slow('AC-3', ' c')], { limits: { one: 60000, all: 10000 } });
  assert.match(first.out, /^AC-1: noticed/m);
  assert.match(first.out, /^AC-3: not run — .*: try it in another$/m);
  assert.doesNotMatch(first.out, /proves nothing/);
  // The first time it ends at once, and on the code as it was it does not end in the time that is left.
  at.write('later.js', "const fs = require('fs'); if (fs.existsSync('once')) setTimeout(() => {}, 60000); else { fs.writeFileSync('once', ''); require('./test/once.js'); }\n");
  const second = await mutate(at.root, [{ ...TWICE, run: 'node later.js' }], { limits: { one: 60000, all: 6000 } });
  assert.match(second.out, /^AC-1: noticed/m);
  assert.match(second.out, /^AC-1: no time was left to run its command on the code as it was\. Run it now.*: node later\.js$/m);
  assert.equal(at.now(), PAY);
  at.clean();
});

test('on Windows the commands go to Git Bash or to PowerShell, never to the bash of its Linux subsystem', async () => {
  const shell = (platform, env) => shellFor('npm test', { platform, env })[0];
  assert.equal(shell('linux', {}), 'bash');
  assert.equal(shell('win32', { MSYSTEM: 'MINGW64' }), 'bash');
  assert.equal(shell('win32', { CLAUDE_CODE_GIT_BASH_PATH: 'D:\\Git\\bin\\bash.exe' }), 'D:\\Git\\bin\\bash.exe');
  assert.equal(shell('win32', {}), 'powershell.exe');
  if (process.platform !== 'win32') return;
  const at = project();
  const { MSYSTEM, CLAUDE_CODE_GIT_BASH_PATH, ...env } = process.env;
  const { out } = await mutate(at.root, [TWICE], { env });
  assert.match(out, /^AC-1: noticed — src\/pay\.js:3 changed, exit 1, [\s\S]*1 of 1 command pass on it/m);
  assert.equal(at.now(), PAY);
  at.clean();
});

test('its command may not commit or discard work, and what it leaves running ends with it', async () => {
  const at = project();
  assert.match((await mutate(at.root, [{ ...TWICE, run: 'git stash -u && node test/once.js' }])).out, /^AC-1: not usable — its command would commit or discard work: git stash -u$/m);
  // On Windows too, where nothing groups the processes of a command that has ended.
  at.write('server.js', "require('fs').writeFileSync('server', String(process.pid)); setInterval(() => {}, 1000);\n");
  const { out } = await mutate(at.root, [{ ...TWICE, run: 'node server.js & while [ ! -s server ]; do sleep 0.05; done; node test/once.js' }]);
  assert.match(out, /^AC-1: noticed/m);
  const pid = Number(fs.readFileSync(path.join(at.root, 'server'), 'utf8'));
  await until('the server has ended', () => !alive(pid));
  at.clean();
});

test('the file ends with a time in another second than the changed one had: Python tells its compiled copies apart by that', async () => {
  const at = project();
  at.write('time.js', "require('fs').appendFileSync('times', Math.floor(require('fs').statSync('src/pay.js').mtimeMs / 1000) + ' ');\n");
  await tryAll(at.root, [{ ...TWICE, run: 'node time.js' }], () => {});
  const [changed, back] = fs.readFileSync(path.join(at.root, 'times'), 'utf8').trim().split(' ');
  assert.notEqual(changed, back);
  at.clean();
});

test('input that is not a list of mutations changes nothing', async () => {
  const at = project();
  for (const input of ['', 'not json', '{}', '{"mutations": []}']) {
    const { stdout, status } = spawnSync(process.execPath, [SCRIPT], { cwd: at.root, input, encoding: 'utf8' });
    assert.equal(status, 1);
    assert.match(stdout, /^MUTATIONS: not run/);
  }
  assert.equal(at.now(), PAY);
  at.clean();
});

// ---------------------------------------------------------------- interrupted

/** Leaves a line of the product changed as a killed run of the script does. */
function leaveMutated(at, was = '  charge(order);', planted = '  charge(order); charge(order);') {
  const dir = recordDir(at.root);
  const lines = PAY.split('\n');
  const count = (line) => lines.filter((one) => one === line).length;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'planted.original'), PAY);
  fs.writeFileSync(path.join(dir, 'planted.json'), JSON.stringify({ file: 'src/pay.js', at: lines.indexOf(was), was, planted, like: count(was), others: count(planted), run: 'node test/once.js' }));
  fs.writeFileSync(at.file, PAY.replace(was, planted));
}

/** Starts the script, from `cwd`, on a mutation whose test never ends, and waits until the line is changed. */
async function interrupted(at, cwd = at.root) {
  const child = spawn(process.execPath, [SCRIPT], { cwd, stdio: ['pipe', 'ignore', 'ignore'] });
  const gone = new Promise((done) => child.on('exit', done));
  at.write('wait.js', "require('fs').writeFileSync('waiting', String(process.pid)); setInterval(() => {}, 1000);\n");
  child.stdin.end(JSON.stringify({ mutations: [{ ...TWICE, run: 'node wait.js' }] }));
  await until('the test is running', () => fs.existsSync(path.join(at.root, 'waiting')) && fs.readFileSync(path.join(at.root, 'waiting'), 'utf8') !== '');
  assert.match(at.now(), /charge\(order\); charge\(order\);/);
  return { child, gone, test: Number(fs.readFileSync(path.join(at.root, 'waiting'), 'utf8')) };
}
/** What a killed script leaves behind: the test it was running. */
const endTest = (pid) => {
  if (alive(pid)) process.kill(pid, 'SIGKILL');
};

test('told to stop, it puts the line back and ends the test it was running, also from a repository inside the project', { skip: process.platform === 'win32' && 'Windows ends a process without telling it' }, async () => {
  for (const from of ['', 'lib']) {
    const at = project({ marker: {} });
    fs.mkdirSync(path.join(at.root, 'lib', '.git'), { recursive: true });
    const { child, gone, test: pid } = await interrupted(at, path.join(at.root, from));
    child.kill('SIGTERM');
    await gone;
    assert.equal(at.now(), PAY);
    assert.equal(fs.existsSync(`${recordDir(at.root)}.lock`), false);
    await until('the test it was running has ended', () => !alive(pid));
    at.clean();
  }
});

test('killed under a parent that never looks at it, as in some containers, it still counts as gone', { skip: process.platform !== 'linux' && 'told by /proc' }, async () => {
  const at = project();
  leaveMutated(at);
  const parent = spawn('sh', ['-c', 'true & echo $!; exec sleep 60'], { stdio: ['ignore', 'pipe', 'ignore'] });
  const pid = Number(await new Promise((resolve) => parent.stdout.once('data', (text) => resolve(String(text)))));
  await until('it has ended and stays listed', () => alive(pid) && / Z /.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')));
  fs.writeFileSync(`${recordDir(at.root)}.lock`, JSON.stringify({ pid, since: Date.now() }));
  assert.equal(undo(at.root).state, 'restored');
  assert.equal(at.now(), PAY);
  parent.kill('SIGKILL');
  at.clean();
});

test('killed, `undo` puts the line back; while it still runs, `undo` leaves it alone', async () => {
  const at = project();
  const { child, gone, test: pid } = await interrupted(at);
  const back = () => spawnSync(process.execPath, [SCRIPT, 'undo'], { cwd: at.root, encoding: 'utf8' }).stdout.trim();
  assert.match(back(), /is being tried now/);
  child.kill('SIGKILL');
  await gone;
  assert.match(at.now(), /charge\(order\); charge\(order\);/);
  assert.equal(back(), 'MUTATION: src/pay.js put back as it was. What this command built from the changed line may still be there, so run it again: node wait.js');
  assert.equal(at.now(), PAY);
  assert.equal(back(), 'MUTATION: none left in the code');
  endTest(pid);
  at.clean();
});

test('a file edited after its line was changed: the line goes back and the edit stays, or it says that it cannot tell and keeps the record', async () => {
  const twice = 'charge(order); charge(order);';
  const own = 'exports.always = () => {\n  return true;\n};\n';
  const edits = [
    // name, what was planted in the place of what, the edit, the state, the file after it
    ['nothing', ['  charge(order);', `  ${twice}`], (text) => text, 'restored', PAY],
    ['an edit elsewhere', ['  charge(order);', `  ${twice}`], (text) => `// edited\n${text}`, 'restored', `// edited\n${PAY}`],
    ['the end of the file deleted', ['  charge(order);', `  ${twice}`], (text) => text.slice(0, -18), 'restored', PAY.slice(0, -18)],
    ['the line put right by somebody', ['  charge(order);', `  ${twice}`], () => PAY, 'gone'],
    ['put right, and the file edited', ['  charge(order);', `  ${twice}`], () => `// edited\n${PAY}`, 'gone'],
    ['put right, and a line like the planted one written', ['  charge(order);', '  return 1;'], () => `${PAY}exports.one = () => {\n  return 1;\n};\n`, 'left'],
    ['the changed line split in two by a formatter', ['  charge(order);', `  ${twice}`], (text) => text.replace(twice, 'charge(order);\n  charge(order);'), 'left'],
    ['the changed line reworded', ['  charge(order);', `  ${twice}`], (text) => text.replace(twice, 'charge( order ); charge( order );'), 'left'],
    // Longer than the original without its last line, so it could be a write that was cut: putting the whole file back would undo the edit.
    ['the last line deleted from the longer file', ['  charge(order);', `  ${twice}`], (text) => text.slice(0, -3), 'left'],
    ['the last line deleted, its line end kept out', ['  charge(order);', `  ${twice}`], (text) => text.slice(0, -4), 'left'],
    ['put right, and the last line deleted', ['  charge(order);', '  ;'], () => PAY.slice(0, -3), 'left'],
    ['another line like it', ['  charge(order);', '  return true;'], (text) => `${own}${text}`, 'left'],
  ];
  for (const [name, [was, planted], edit, state, after] of edits) {
    const at = project();
    leaveMutated(at, was, planted);
    const edited = edit(at.now());
    fs.writeFileSync(at.file, edited);
    const result = undo(at.root);
    assert.equal(result.state, state, name);
    assert.equal(at.now(), after || edited, name);
    if (state === 'left') {
      assert.equal(fs.readFileSync(result.original, 'utf8'), PAY);
      assert.equal(undo(at.root).state, 'left', `${name}: the record stays`);
      fs.writeFileSync(at.file, `// another way\n${PAY.replace(was, '  charge(order, 1);')}`);
      assert.equal(undo(at.root).state, 'left', `${name}: nothing tells that the line is right`);
      assert.equal(done(at.root).state, 'gone', name);
    }
    assert.equal(undo(at.root).state, 'none', name);
    at.clean();
  }
});

test('`done` does not drop the record while the changed line is still there', async () => {
  const at = project();
  leaveMutated(at, '  charge(order);', '  return true;');
  fs.writeFileSync(at.file, at.now().replace('};', '  return true;\n};'));
  assert.equal(done(at.root).state, 'left');
  assert.equal(undo(at.root).state, 'left');
  at.clean();
});

test('a change a full disk left half written is told from an edit, and the whole file goes back', async () => {
  const long = '  charge(order); charge(order);';
  for (const [planted, half] of [
    [long, (mutated) => mutated.slice(0, PAY.length + 5)], // the longer file, cut where the room ended
    [long, (mutated) => mutated.slice(0, 90) + PAY.slice(90)], // some of the new over the old
    ['  ;', () => PAY.slice(0, PAY.length - 6)], // the original, half of its last piece back
  ]) {
    const at = project();
    leaveMutated(at, '  charge(order);', planted);
    fs.writeFileSync(at.file, half(at.now()));
    assert.equal(undo(at.root).state, 'restored');
    assert.equal(at.now(), PAY);
    at.clean();
  }
});

test('a file that is not there any more keeps its record, and with it the file as it was', async () => {
  const at = project();
  leaveMutated(at);
  fs.renameSync(at.file, `${at.file}.moved`);
  const { state, original } = undo(at.root);
  assert.equal(state, 'left');
  assert.equal(fs.readFileSync(original, 'utf8'), PAY);
  fs.renameSync(`${at.file}.moved`, at.file);
  assert.equal(undo(at.root).state, 'restored');
  assert.equal(at.now(), PAY);
  leaveMutated(at);
  fs.rmSync(at.file);
  assert.equal(done(at.root).state, 'gone');
  at.clean();
});

test('the record is in the git folder — a worktree\'s own —, and in .uroboros/ without git', async () => {
  const at = project({ git: false });
  const inner = path.join(at.root, 'main', '.git', 'worktrees', 'part');
  fs.mkdirSync(inner, { recursive: true });
  assert.equal(recordDir(at.root), path.join(at.root, '.uroboros', 'mutate'));
  fs.writeFileSync(path.join(at.root, '.git'), `gitdir: ${inner}\n`);
  assert.equal(recordDir(at.root), path.join(inner, 'uroboros', 'mutate'));
  assert.equal(recordDir(path.join(at.root, 'src')), path.join(inner, 'uroboros', 'mutate'));
  at.clean();
});

// ---------------------------------------------------------------- goal-gate.js and put-back.js

const hook = (name, input) => {
  const { stdout, stderr, status } = spawnSync(process.execPath, [path.join(HOOKS, name)], { input: JSON.stringify(input), encoding: 'utf8' });
  assert.equal(status, 0, stderr);
  return stdout ? JSON.parse(stdout) : {};
};
const stop = (at, session = OWNER, more = {}) => hook('goal-gate.js', { cwd: at.root, session_id: session, background_tasks: [], ...more }).reason || '';

test('Stop: a line an interrupted run left changed is put back, whatever the run\'s state; another session leaves it', async () => {
  for (const status of ['active', 'stopped', 'complete']) {
    const at = project({ marker: { status } });
    leaveMutated(at);
    assert.equal(stop(at, 'another'), '');
    assert.notEqual(at.now(), PAY);
    const reason = stop(at);
    assert.equal(at.now(), PAY, status);
    assert.match(reason, /A mutation an interrupted command had left in src\/pay\.js was put back/, status);
    at.clean();
  }
});

test('Stop: what came of the line is said also at a turn end that is allowed, and one that could not be put back once per turn', async () => {
  const waiting = { background_tasks: [{ type: 'subagent' }] };
  for (const [marker, more] of [[{}, waiting], [{ relaunches: 3 }, {}], [{ status: 'complete', close_blocks: 3 }, {}], [{ status: 'stopped' }, {}]]) {
    const at = project({ marker });
    const name = JSON.stringify(marker);
    assert.equal(stop(at, OWNER, more), '', name);
    leaveMutated(at);
    const reason = stop(at, OWNER, more);
    assert.match(reason, /src\/pay\.js was put back.* Tell the user in one line.*Spanish/, name);
    assert.equal(stop(at, OWNER, more), '', name);
    leaveMutated(at);
    fs.writeFileSync(at.file, `  charge(order); charge(order);\n${at.now()}`);
    assert.match(stop(at, OWNER, more), /src\/pay\.js still holds a line/, name);
    assert.equal(stop(at, OWNER, { ...more, stop_hook_active: true }), '', name);
    at.clean();
  }
});

test('Stop: a run does not close over a line that could not be put back', async () => {
  const at = project({ marker: { status: 'complete' } });
  leaveMutated(at);
  fs.writeFileSync(at.file, `  charge(order); charge(order);\n${at.now()}`);
  const reason = stop(at);
  assert.match(reason, /src\/pay\.js still holds a line a mutation broke on purpose, and it could not be put back/);
  assert.match(reason, /Set the marker's status back to "active"/);
  at.clean();
});

test('SessionStart: the next session in the project puts the line back, from any folder and with no run left; with nothing to put back it says nothing', async () => {
  const at = project();
  const start = (cwd) => (hook('put-back.js', { cwd, session_id: 'another', source: 'startup' }).hookSpecificOutput || {}).additionalContext || '';
  assert.equal(start(at.root), '');
  leaveMutated(at);
  assert.match(start(path.join(at.root, 'test')), /src\/pay\.js was put back as it was\..*`node test\/once\.js`/);
  assert.equal(at.now(), PAY);
  assert.equal(start(at.root), '');
  // It names the language of the run the project holds, when it holds one.
  const spanish = project({ marker: {} });
  leaveMutated(spanish);
  assert.match(start(path.join(spanish.root, 'test')), /Tell the user in Spanish/);
  spanish.clean();
  // Stashed with the broken line in it: the file is right now, and the copy that was put away is not.
  leaveMutated(at);
  fs.writeFileSync(at.file, PAY);
  assert.match(start(at.root), /that copy still says `charge\(order\); charge\(order\);` where it said `charge\(order\);`/);
  assert.equal(start(at.root), '');
  at.clean();
});

test('a record that names a file outside the project is not followed', async () => {
  const at = project();
  const outside = `${at.root}-outside.js`;
  fs.writeFileSync(outside, 'theirs\n');
  leaveMutated(at);
  const record = path.join(recordDir(at.root), 'planted.json');
  fs.writeFileSync(record, JSON.stringify({ ...JSON.parse(fs.readFileSync(record, 'utf8')), file: `../${path.basename(outside)}` }));
  fs.writeFileSync(path.join(recordDir(at.root), 'planted.original'), 'theirs\nnot\n');
  assert.equal(undo(at.root).state, 'left');
  assert.equal(fs.readFileSync(outside, 'utf8'), 'theirs\n');
  fs.rmSync(outside);
  at.clean();
});

describe('scripts/mutate.js, and the hooks that put its line back', { concurrency: 4 }, () => cases.forEach((args) => it(...args)));
