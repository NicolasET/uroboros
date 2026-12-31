// The script that joins the parts of a split idea in a copy of their own
// (scripts/join-parts.js): what the copy holds, what it says of files two parts
// changed, and that nothing else in the repository moves. Run with
// `node --test` from the repository root. Node standard library and git only.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.resolve(__dirname, '..', 'scripts', 'join-parts.js');

function git(cwd, args) {
  const { stdout, stderr, status } = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
  assert.equal(status, 0, `git ${args.join(' ')}: ${stderr}`);
  return stdout.trim();
}
const write = (root, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const LINES = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n';

/** A repository with one commit and, per name in `parts`, a worktree on a branch of that name, as the parts protocol makes them. */
function repository(parts) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'uroboros-join-')));
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['config', 'core.autocrlf', 'false']);
  git(root, ['config', 'commit.gpgsign', 'false']);
  write(root, 'src/list.txt', LINES);
  write(root, 'src/old.txt', 'old\n');
  write(root, '.gitignore', '.env\n');
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '-m', 'first']);
  const at = Object.fromEntries(parts.map((name) => {
    git(root, ['worktree', 'add', '-q', '-b', name, `.claude/worktrees/${name}`]);
    return [name, path.join(root, '.claude', 'worktrees', name)];
  }));
  return { root, at, clean: () => fs.rmSync(root, { recursive: true, force: true }) };
}

function join(root, ...args) {
  const { stdout, status } = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });
  const joined = /^JOINED: (.+) — on tree ([0-9a-f]+)$/m.exec(stdout);
  return { out: stdout, status, copy: joined && joined[1], tree: joined && joined[2] };
}

test('the copy holds what this checkout and every part hold, committed or not, and git says of nobody else that anything moved', () => {
  const { root, at, clean } = repository(['pause', 'export']);
  write(root, 'src/main.txt', 'main\n');
  write(root, 'src/list.txt', LINES.replace('one', 'ONE'));
  write(at.pause, 'src/pause.txt', 'pause\n');
  write(at.pause, 'src/list.txt', LINES.replace('seven', 'SEVEN'));
  git(at.pause, ['add', '-A']);
  git(at.pause, ['commit', '-q', '-m', 'the part, committed']);
  write(at.pause, 'src/pause.txt', 'pause, and one more change\n');
  fs.rmSync(path.join(at.export, 'src/old.txt'));
  write(at.export, 'src/new folder/ñandú.txt', 'export\n');
  write(at.export, '.env', 'SECRET=1\n');
  const state = () => [root, at.pause, at.export].map((dir) => git(dir, ['status', '--porcelain', '--branch', '-uall', '--', ':(top,exclude).claude/worktrees'])).concat(git(root, ['for-each-ref']), git(root, ['rev-list', '--all', '--count']));
  const before = state();
  const { out, status, copy, tree } = join(root, 'pause-joined', at.pause, at.export);
  assert.equal(status, 0, out);
  assert.equal(copy, path.join(root, '.claude', 'worktrees', 'pause-joined'));
  assert.equal(read(copy, 'src/list.txt'), LINES.replace('one', 'ONE').replace('seven', 'SEVEN'));
  assert.equal(read(copy, 'src/main.txt'), 'main\n');
  assert.equal(read(copy, 'src/pause.txt'), 'pause, and one more change\n');
  assert.equal(read(copy, 'src/new folder/ñandú.txt'), 'export\n');
  for (const gone of ['src/old.txt', '.env', '.claude']) assert.equal(fs.existsSync(path.join(copy, gone)), false, gone);
  assert.match(out, /^SHARED: src\/list\.txt \(this checkout, pause\)$/m);
  assert.match(out, /^CONFLICT: none$/m);
  assert.deepEqual(state(), before);
  assert.equal(git(copy, ['write-tree']), tree);
  assert.equal(git(copy, ['rev-parse', 'HEAD']), git(root, ['rev-parse', 'HEAD']));
  assert.equal(git(copy, ['diff', '--name-only']), '', 'the copy is staged whole');
  assert.equal(fs.existsSync(path.join(root, '.git', 'uroboros', 'join')), false);
  clean();
});

test('a conflict is named and left in the copy: the same lines, a file one deleted, a file both created, one that is not text', () => {
  const { root, at, clean } = repository(['a', 'b']);
  const picture = (n) => Buffer.from([0, 1, 2, n, 0, 255]);
  write(at.a, 'src/list.txt', LINES.replace('three', 'three, by a'));
  write(at.b, 'src/list.txt', LINES.replace('three', 'three, by b'));
  fs.rmSync(path.join(at.a, 'src/old.txt'));
  write(at.b, 'src/old.txt', 'old, changed by b\n');
  write(at.a, 'src/both.txt', 'a\n');
  write(at.b, 'src/both.txt', 'b\n');
  write(at.a, 'logo.bin', picture(7));
  write(at.b, 'logo.bin', picture(8));
  write(at.a, 'same.txt', 'same\n');
  write(at.b, 'same.txt', 'same\n');
  const { out, status, copy } = join(root, 'j', at.a, at.b);
  assert.equal(status, 0, out);
  assert.match(out, /^CONFLICT: src\/list\.txt — b and what was joined before changed the same lines$/m);
  assert.match(out, /^CONFLICT: src\/old\.txt — what was joined before deleted or moved it, and b changed it$/m);
  assert.match(out, /^CONFLICT: src\/both\.txt — b and what was joined before each created it$/m);
  assert.match(out, /^CONFLICT: logo\.bin — .* it is not text$/m);
  assert.equal(out.match(/^CONFLICT:/gm).length, 4, out);
  assert.match(read(copy, 'src/list.txt'), /<<<<<<< joined before\nthree, by a\n=======\nthree, by b\n>>>>>>> b\n/);
  assert.equal(read(copy, 'src/old.txt'), 'old, changed by b\n');
  assert.ok(fs.readFileSync(path.join(copy, 'logo.bin')).equals(picture(7)));
  clean();
});

test("the runs' own files: every feature's record is there, both sides' notes are kept, and nothing says that a run is going on", () => {
  const { root, at, clean } = repository(['b']);
  for (const [dir, name] of [[root, 'a'], [at.b, 'b']]) {
    write(dir, '.uroboros/active-run.json', '{}');
    write(dir, '.uroboros/intake.md', name);
    write(dir, `.uroboros/parts/${name}/intake.md`, name);
    write(dir, `.uroboros/${name}/loop-state.md`, `${name}\n`);
    write(dir, '.uroboros/project-notes.md', `note of ${name}\n`);
  }
  const { out, copy } = join(root, 'j', at.b);
  assert.match(out, /^SHARED: none\nCONFLICT: none$/m);
  assert.deepEqual(fs.readdirSync(path.join(copy, '.uroboros')).sort(), ['a', 'b', 'project-notes.md']);
  assert.equal(read(copy, '.uroboros/project-notes.md'), 'note of a\nnote of b\n');
  clean();
});

test("the joining run's own state file and report stay out, so that merging the copy does not bring back an older one", () => {
  for (const committed of [false, true]) {
    const { root, at, clean } = repository(['b']);
    if (committed) {
      write(root, '.uroboros/f/loop-report.md', 'committed\n');
      git(root, ['add', '-A', '--', '.uroboros']);
      git(root, ['commit', '-q', '-m', 'an earlier report']);
    }
    write(root, '.uroboros/active-run.json', JSON.stringify({ mode: 'goal', dir: '.uroboros/f', status: 'complete' }));
    write(root, '.uroboros/f/goal.md', 'goal\n');
    write(root, '.uroboros/f/loop-state.md', 'LOOP REPORT: pending\n');
    write(root, '.uroboros/f/loop-report.md', 'being written\n');
    write(at.b, 'b.txt', 'b\n');
    const { copy } = join(root, 'joined', at.b);
    assert.deepEqual(fs.readdirSync(path.join(copy, '.uroboros', 'f')).sort(), committed ? ['goal.md', 'loop-report.md'] : ['goal.md']);
    if (committed) assert.equal(read(copy, '.uroboros/f/loop-report.md'), 'committed\n');
    // What the Loop Report tells the user to do: commit here, commit the copy, merge it.
    write(root, '.uroboros/f/loop-state.md', 'LOOP REPORT: delivered\n');
    git(root, ['add', '-A', '--', '.', ':(exclude).claude', ':(exclude).uroboros/active-run.json']);
    git(root, ['commit', '-q', '-m', 'the run']);
    git(copy, ['switch', '-q', '-c', 'joined']);
    git(copy, ['commit', '-q', '-m', 'joined']);
    git(root, ['merge', '-q', '--no-edit', 'joined']);
    assert.equal(read(root, '.uroboros/f/loop-state.md'), 'LOOP REPORT: delivered\n');
    assert.equal(read(root, 'b.txt'), 'b\n');
    clean();
  }
});

test('a project that is a folder of its repository: the runs\' own files in it are treated as at the top', () => {
  const { root, at, clean } = repository(['b']);
  const shop = path.join(root, 'apps', 'shop');
  write(shop, '.uroboros/active-run.json', JSON.stringify({ mode: 'goal', dir: '.uroboros/f', status: 'complete' }));
  write(shop, '.uroboros/f/goal.md', 'goal\n');
  write(shop, '.uroboros/f/loop-state.md', 'LOOP REPORT: pending\n');
  write(shop, '.uroboros/parts/b/intake.md', 'b\n');
  write(shop, '.uroboros/project-notes.md', 'note of a\n');
  write(at.b, 'apps/shop/.uroboros/active-run.json', '{}');
  write(at.b, 'apps/shop/.uroboros/project-notes.md', 'note of b\n');
  write(at.b, 'apps/shop/b.txt', 'b\n');
  const { out, copy } = join(shop, 'j', at.b);
  assert.match(out, /^SHARED: none\nCONFLICT: none$/m);
  assert.equal(copy, path.join(root, '.claude', 'worktrees', 'j'));
  assert.deepEqual(fs.readdirSync(path.join(copy, 'apps/shop/.uroboros')).sort(), ['f', 'project-notes.md']);
  assert.deepEqual(fs.readdirSync(path.join(copy, 'apps/shop/.uroboros/f')), ['goal.md']);
  assert.equal(read(copy, 'apps/shop/.uroboros/project-notes.md'), 'note of a\nnote of b\n');
  assert.equal(read(copy, 'apps/shop/b.txt'), 'b\n');
  clean();
});

test('a repository inside the project is said to be left out when git does not take its content', () => {
  const { root, at, clean } = repository(['b', 'c']);
  const library = `${root}-library`;
  write(library, 'lib.txt', 'lib\n');
  git(library, ['init', '-q', '-b', 'main']);
  git(library, ['add', '-A']);
  git(library, ['commit', '-q', '-m', 'lib']);
  git(at.b, ['-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', library, 'vendor/lib']);
  assert.doesNotMatch(join(root, 'one', at.b).out, /LEFT OUT/);
  write(at.b, 'vendor/lib/lib.txt', 'changed\n');
  git(at.c, ['clone', '-q', library, 'tools/own']);
  const { out, status } = join(root, 'two', at.b, at.c);
  assert.equal(status, 0, out);
  assert.match(out, /^LEFT OUT: vendor\/lib of b — a submodule with changes that are not committed in it$/m);
  assert.match(out, /^LEFT OUT: tools\/own of c — a repository inside the project, and not a submodule of it$/m);
  fs.rmSync(library, { recursive: true, force: true });
  clean();
});

test('a second copy takes the next name, and the first stays', () => {
  const { root, at, clean } = repository(['b']);
  write(at.b, 'b.txt', '1\n');
  const first = join(root, 'j', at.b).copy;
  write(at.b, 'b.txt', '2\n');
  const second = join(root, 'j', at.b).copy;
  assert.equal(path.basename(second), 'j-2');
  assert.deepEqual([read(first, 'b.txt'), read(second, 'b.txt')], ['1\n', '2\n']);
  clean();
});

test('what cannot be joined is said and leaves nothing behind: no worktree of this repository, this checkout itself, a name with a path in it', () => {
  const { root, at, clean } = repository(['b']);
  const other = repository([]);
  const worktrees = git(root, ['worktree', 'list']);
  const refused = [
    [['j', other.root], /is not a worktree of this repository/],
    [['j', path.join(root, 'nowhere')], /is not a worktree of this repository/],
    [['j', root], /is this checkout, which is joined anyway/],
    [['j'], /at least one part/],
    [['../j', at.b], /a name for the copy/],
    [['', at.b], /a name for the copy/],
  ];
  for (const [args, why] of refused) {
    const { out, status } = join(root, ...args);
    assert.equal(status, 1, out);
    assert.match(out, why);
    assert.match(out, /^JOINED: no — /);
  }
  assert.equal(git(root, ['worktree', 'list']), worktrees);
  other.clean();
  clean();
});
