#!/usr/bin/env node
// Joins the parts of a split idea in a copy of the project of their own, so that
// they can be run together before the user merges anything (parts protocol, P6).
//
//   node join-parts.js <name> <worktree> [<worktree> …]
//
// Run from the checkout of the main part. It makes a new worktree,
// `.claude/worktrees/<name>` (`<name>-2`, … when that one exists), detached at
// this checkout's HEAD, and leaves in it, staged, what this checkout and each
// worktree hold: their commits and whatever they have not committed. It prints
//
//   JOINED: <path> — on tree <id>
//   SHARED: <file> (<who changed it>) …   the files more than one of them changed
//   CONFLICT: <file> — <why>              one line per file git cannot join
//   LEFT OUT: <folder> of <who> — <why>   a repository inside the project whose
//                                         content git does not take from there
//
// A text file two of them changed in the same lines is left with both versions
// between git's own marks; any other conflict keeps the version that was there
// first. It makes no commit and no branch, and it changes nothing in this
// checkout, in the worktrees or in their indexes: it reads each one as the
// loop protocol's snapshots do, into tree objects. Files under `.uroboros/` are
// the runs' own notes: both sides' lines are kept, and what says that a run is
// going on stays out of the copy. So do the state file and the report of the run
// that joins them: it goes on writing both, and the copy's would only be in the
// way when the user merges it. The project can be a folder of its repository: the
// copy is of the whole repository, and the project is the same folder in it. Node standard library only, and git 2.17 or later.

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { findRunRoot, readMarker } = require('../hooks/run-marker');

// Of the runs' own files, the ones that say one is going on: a session opened in the copy would take it up.
// At any depth: a project can be a folder of its repository.
const RUNNING = ['active-run.json', 'intake.md', 'parts/**'].map((name) => `:(top,glob)**/.uroboros/${name}`);
const isRunFile = (file) => /(^|\/)\.uroboros\//.test(file);

class CannotJoin extends Error {}

/** Runs git in `cwd` with an index of its own when `index` is given. Returns its output as bytes; throws with what git said when it fails. */
function git(cwd, args, { index, input, ok = [0] } = {}) {
  const env = { ...process.env, LC_ALL: 'C' };
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX']) delete env[name];
  if (index) env.GIT_INDEX_FILE = index;
  const result = spawnSync('git', args, { cwd, env, input, maxBuffer: 1024 * 1024 * 1024, windowsHide: true });
  if (result.error) throw new CannotJoin(`git cannot run: ${result.error.message}`);
  if (!ok.includes(result.status)) {
    const said = result.stderr.toString('utf8').trim().split(/\r?\n/);
    throw new CannotJoin(`git ${args[0]} failed in ${cwd}: ${said.find((line) => /^(fatal|error):/.test(line)) || said.pop()}`);
  }
  return { out: result.stdout, code: result.status };
}
const say = (cwd, args, options) => git(cwd, args, options).out.toString('utf8').trim();

/** A folder for this script's own files, inside the git folder of the checkout at `root`. */
const ownDir = (root) => path.resolve(root, say(root, ['rev-parse', '--git-path', 'uroboros/join']));

/** The tree of everything the checkout at `root` holds and git does not ignore, without the worktrees kept inside it and without what says a run is going on. */
function snapshot(root, index) {
  try {
    fs.copyFileSync(path.resolve(root, say(root, ['rev-parse', '--git-path', 'index'])), index);
  } catch (_) {
    git(root, ['read-tree', '--empty'], { index });
  }
  git(root, ['add', '-A'], { index });
  git(root, ['rm', '-rqf', '--cached', '--ignore-unmatch', '--', '.claude/worktrees', ...RUNNING], { index });
  return say(root, ['write-tree'], { index });
}

/** The tree of this checkout as `snapshot` takes it, with the state file and the report of the run `project` holds — the checkout or a folder of it — as HEAD has them: absent, when they were never committed. */
function ownSnapshot(root, project, index) {
  snapshot(root, index);
  let dir = '';
  try {
    const marker = readMarker(project);
    dir = marker && typeof marker.dir === 'string' ? marker.dir.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '') : '';
  } catch (_) {
    // no run is recorded here
  }
  if (/^\.uroboros\/[^/]+$/.test(dir)) {
    const inside = path.relative(root, project).split(path.sep).filter(Boolean);
    for (const name of ['loop-state.md', 'loop-report.md']) {
      const file = [...inside, dir, name].join('/');
      const committed = say(root, ['ls-tree', 'HEAD', '--', file]).split(/[ \t]/);
      if (committed.length > 2) git(root, ['update-index', '--add', '--cacheinfo', `${committed[0]},${committed[2]},${file}`], { index });
      else git(root, ['update-index', '--force-remove', '--', file], { index });
    }
  }
  return say(root, ['write-tree'], { index });
}

const GITLINK = '160000';
const LINK = '120000';

/** The repositories inside the checkout at `root` — a submodule, or one git knows nothing of — whose content its `tree` does not carry: git keeps only the commit each is at. */
function leftOut(root, tree, who) {
  const inside = say(root, ['ls-tree', '-r', '-z', tree]).split('\0').filter((entry) => entry.startsWith(GITLINK)).map((entry) => entry.slice(entry.indexOf('\t') + 1));
  if (!inside.length) return [];
  const declared = say(root, ['config', '--blob', `${tree}:.gitmodules`, '--get-regexp', '^submodule\\..*\\.path$'], { ok: [0, 1, 128] }).split(/\r?\n/).map((line) => line.slice(line.indexOf(' ') + 1));
  return inside.flatMap((folder) => {
    const at = path.join(root, folder);
    if (!declared.includes(folder)) return [{ folder, who, why: 'a repository inside the project, and not a submodule of it' }];
    const changed = fs.existsSync(path.join(at, '.git')) && say(at, ['status', '--porcelain']);
    return changed ? [{ folder, who, why: 'a submodule with changes that are not committed in it' }] : [];
  });
}

/** The files that differ between two trees, the runs' own notes left out. */
function changed(root, from, to) {
  return say(root, ['-c', 'core.quotePath=false', 'diff-tree', '-r', '--no-renames', '--name-only', '-z', from, to]).split('\0').filter((file) => file && !isRunFile(file));
}


/** Joins `theirs` into `ours`, both started from `base`: three trees in, one tree out. Adds to `conflicts` what git cannot join. */
function join(root, dir, base, ours, theirs, name, conflicts) {
  const index = path.join(dir, 'joined.index');
  fs.rmSync(index, { force: true });
  git(root, ['read-tree', '-i', '-m', '--aggressive', base, ours, theirs], { index });
  const files = new Map(); // path → { 1: base, 2: ours, 3: theirs }, each { mode, id }
  for (const entry of git(root, ['ls-files', '-u', '-z'], { index }).out.toString('utf8').split('\0').filter(Boolean)) {
    const [, mode, id, stage, file] = /^(\d+) ([0-9a-f]+) ([123])\t([\s\S]+)$/.exec(entry);
    files.set(file, { ...files.get(file), [stage]: { mode, id } });
  }
  const set = [];
  for (const [file, { 1: was, 2: our, 3: their }] of files) {
    const mine = isRunFile(file);
    const keep = (one, why) => {
      set.push(`${one.mode} ${one.id} 0\t${file}\0`);
      if (!mine) conflicts.push({ file, why });
    };
    if (!our || !their) {
      // Deleted on one side — or moved: git's own merge may still follow a move — and changed on the other.
      keep(our || their, `${our ? name : 'what was joined before'} deleted or moved it, and ${our ? 'what was joined before' : name} changed it`);
      continue;
    }
    if ([our, their].some(({ mode }) => mode === GITLINK || mode === LINK)) {
      keep(our, `${name} and what was joined before point it at different places`);
      continue;
    }
    const versions = [['ours', our], ['base', was], ['theirs', their]].map(([side, one]) => {
      const copy = path.join(dir, side);
      fs.writeFileSync(copy, one ? git(root, ['cat-file', 'blob', one.id]).out : '');
      return copy;
    });
    const merged = git(root, ['merge-file', '-p', ...(mine ? ['--union'] : []), '-L', 'joined before', '-L', 'where both started', '-L', name, ...versions], { ok: [...Array(128).keys(), 255] });
    if (merged.code === 255) {
      keep(our, `${name} and what was joined before changed it, and it is not text`);
      continue;
    }
    const id = say(root, ['hash-object', '-w', '--stdin'], { input: merged.out });
    const mode = was && was.mode === our.mode ? their.mode : our.mode;
    set.push(`${mode} ${id} 0\t${file}\0`);
    if (merged.code > 0) conflicts.push({ file, why: `${name} and what was joined before ${was ? 'changed the same lines' : 'each created it'}` });
  }
  if (set.length) git(root, ['update-index', '-z', '--index-info'], { index, input: set.join('') });
  return say(root, ['write-tree'], { index });
}

const real = (dir) => {
  try {
    return fs.realpathSync.native(path.resolve(dir));
  } catch (_) {
    return '';
  }
};

/** The worktrees of the repository `root` is in: [{ dir, name }], `name` its branch, else its folder's name. */
function worktreesOf(root) {
  return say(root, ['worktree', 'list', '--porcelain']).split(/\r?\n\r?\n/).map((entry) => {
    const dir = (/^worktree (.+)$/m.exec(entry) || [])[1] || '';
    return { dir: real(dir), name: (/^branch refs\/heads\/(.+)$/m.exec(entry) || [])[1] || path.basename(dir) };
  });
}

/** The folder of the checkout at `root` whose run a command at `cwd` belongs to: the nearest one with a run, `cwd` or above it; `root` when there is none. */
function projectOf(cwd, root) {
  const found = real(findRunRoot(cwd) || root);
  const way = path.relative(root, found);
  return way.split(path.sep)[0] === '..' || path.isAbsolute(way) ? root : found;
}

/** Joins the checkout at `cwd` and the worktrees `parts` in a new worktree; returns { path, tree, shared, conflicts, missing }. */
function joinParts(cwd, name, parts) {
  if (!/^[A-Za-z0-9][\w.-]*$/.test(name || '')) throw new CannotJoin('it needs a name for the copy, with no slash or space in it');
  const root = real(say(cwd, ['rev-parse', '--show-toplevel']));
  const known = worktreesOf(root);
  const given = [...new Set(parts.map((dir) => real(path.resolve(cwd, dir))))].map((dir, i) => {
    const found = dir && known.find((one) => one.dir === dir);
    if (!found) throw new CannotJoin(`${parts[i]} is not a worktree of this repository`);
    if (dir === root) throw new CannotJoin(`${parts[i]} is this checkout, which is joined anyway`);
    return found;
  });
  if (!given.length) throw new CannotJoin('it needs the worktree of at least one part');
  const dir = ownDir(root);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  try {
    const index = path.join(dir, 'snapshot.index');
    const head = say(root, ['rev-parse', 'HEAD']);
    const mine = ownSnapshot(root, projectOf(cwd, root), index);
    const conflicts = [];
    const missing = leftOut(root, mine, 'this checkout');
    const touched = new Map(); // file → who changed it
    const note = (who, files) => files.forEach((file) => touched.set(file, new Set([...(touched.get(file) || []), who])));
    let tree = mine;
    for (const part of given) {
      let base;
      try {
        base = say(part.dir, ['merge-base', head, 'HEAD']);
      } catch (_) {
        throw new CannotJoin(`${part.name} shares no commit with this checkout`);
      }
      const theirs = snapshot(part.dir, index);
      note('this checkout', changed(root, base, mine));
      note(part.name, changed(root, base, theirs));
      missing.push(...leftOut(part.dir, theirs, part.name));
      tree = join(root, dir, base, tree, theirs, part.name, conflicts);
    }
    const free = (n) => path.join(root, '.claude', 'worktrees', n === 1 ? name : `${name}-${n}`);
    let n = 1;
    while (fs.existsSync(free(n))) n += 1;
    const copy = free(n);
    git(root, ['worktree', 'add', '--detach', '--no-checkout', copy, head]);
    try {
      git(copy, ['read-tree', tree]);
      git(copy, ['checkout-index', '-a', '-f']);
    } catch (err) {
      git(root, ['worktree', 'remove', '--force', copy]);
      throw err;
    }
    return { path: copy, tree, shared: [...touched].filter(([, who]) => who.size > 1).map(([file, who]) => ({ file, who: [...who] })), conflicts, missing };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { joinParts, CannotJoin };

if (require.main === module) {
  const print = (line) => process.stdout.write(`${line}\n`);
  try {
    const { path: copy, tree, shared, conflicts, missing } = joinParts(process.cwd(), process.argv[2], process.argv.slice(3));
    print(`JOINED: ${copy} — on tree ${tree}`);
    print(`SHARED: ${shared.length ? shared.map(({ file, who }) => `${file} (${who.join(', ')})`).join('; ') : 'none'}`);
    if (!conflicts.length) print('CONFLICT: none');
    for (const { file, why } of conflicts) print(`CONFLICT: ${file} — ${why}`);
    for (const { folder, who, why } of missing) print(`LEFT OUT: ${folder} of ${who} — ${why}`);
  } catch (err) {
    print(`JOINED: no — ${err instanceof CannotJoin ? err.message : err.stack}`);
    process.exit(1);
  }
}
