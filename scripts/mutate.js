#!/usr/bin/env node
// Breaks the product on purpose, one line at a time, to see whether the tests
// notice (implement protocol, Mutations). The reviewer says which line and what
// takes its place; this script — never the orchestrator or a subagent by hand —
// makes the change, runs the test that has to fail and puts the line back.
//
//   node mutate.js        reads {"mutations": [{"id", "file", "line", "is",
//                         "becomes", "run"}, …]} from its input, tries each one,
//                         then runs every command once more on the code as it was
//   node mutate.js undo   puts back a line an interrupted run of this script left
//                         changed
//   node mutate.js done   for a line `undo` could not put back: drops its record
//                         once that line was put right by hand
//
// `is` is the whole line as it is in the file and `becomes` the line that takes
// its place, indented as it was. `run` is the command that runs the test.
//
// It says of each mutation whether the command noticed it, with the lines of the
// output that tell why; the whole output stays in `<git folder>/uroboros/mutate/`.
// The last run of each command, on the code as it was, does two things: it shows
// that the command fails because of the mutation and not by itself, and it builds
// again whatever the command had built from the broken code.
//
// Nothing it breaks outlives it. Before it changes a file it writes there, to
// disk, which line it changes, and a copy of the file; it puts the line back when
// the command ends, when it runs out of time and when it is told to stop; and when
// it is killed, or the machine goes down, `undo` finds that record: the Stop hook
// calls it (hooks/goal-gate.js), and so does the start of any session in the
// project (hooks/put-back.js). The record goes only once the line is seen to be as
// it was. One call at a time works in a checkout. It changes only files of the
// project: never one outside it, one under `.git` or `.uroboros/`, or a frozen
// test; and it runs no command that the guard (hooks/run-guard.js) refuses. Node
// standard library only.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { findRunRoot, readMarker, isFrozen } = require('../hooks/run-marker');
const { refusedGit } = require('../hooks/run-guard');

// One call ends within ALL_MS, under the ten minutes the Bash tool gives a command, the runs on the code as it was included; and
// no command runs longer than ONE_MS.
const ALL_MS = 9 * 60 * 1000;
const ONE_MS = 4 * 60 * 1000;
// A lock older than this is of a process that is gone, whatever runs under its number today.
const STALE_MS = ALL_MS + 2 * 60 * 1000;
// A mutation can make a program print without end: past this its command is stopped, before it fills the disk.
const LOG_MAX = 50 * 1024 * 1024;

// Files are read byte for byte, so that a line is changed and nothing else, whatever the file's encoding and line ends.
const bytesOf = (text) => Buffer.from(text, 'utf8').toString('latin1');
const textOf = (line) => Buffer.from(line, 'latin1').toString('utf8').trim();
// The spaces around a line, and never a byte of its last letter: read this way, `à` ends in what trim() takes for a space.
const trimmed = (line) => line.replace(/^[ \t\r\f\v]+|[ \t\r\f\v]+$/g, '');

/** The project a command at `cwd` works in: the folder that holds the run (hooks/run-marker.js), else `cwd`. */
const projectRoot = (cwd) => findRunRoot(cwd) || path.resolve(cwd);

/**
 * Where what is planted is written down, for a command at `cwd`: { base, dir }, of the checkout that folder is in and then of each
 * one around it — a submodule is inside its project's. `dir` is inside the checkout's git folder, a worktree's own, or in
 * `.uroboros/` when there is no git; `base` is its top, which the recorded path starts from, so that a session started in any
 * folder of it finds the file. Read without running git, since a hook calls this at every turn end.
 */
function placesOf(cwd) {
  const places = [];
  for (let base = path.resolve(cwd); ; base = path.dirname(base)) {
    const dotGit = path.join(base, '.git');
    try {
      if (fs.statSync(dotGit).isDirectory()) places.push({ base, dir: path.join(dotGit, 'uroboros', 'mutate') });
      else {
        const pointed = /^gitdir: (.+)$/m.exec(fs.readFileSync(dotGit, 'utf8'));
        if (pointed) places.push({ base, dir: path.join(path.resolve(base, pointed[1].trim()), 'uroboros', 'mutate') });
      }
    } catch (_) {
      // no `.git` here: look above
    }
    if (path.dirname(base) === base) break;
  }
  const root = projectRoot(cwd);
  return places.length ? places : [{ base: root, dir: path.join(root, '.uroboros', 'mutate') }];
}
const placeOf = (root) => placesOf(root)[0];
const recordDir = (root) => placeOf(root).dir;

/** The place that holds a record, for a command at `cwd`: the project's, else one of those around `cwd`; the project's when none does. */
function recordedPlace(cwd) {
  const places = [placeOf(projectRoot(cwd)), ...placesOf(cwd)];
  return places.find(({ dir }) => readRecord(dir)) || places[0];
}

const recordFile = (dir) => path.join(dir, 'planted.json');
const originalFile = (dir) => path.join(dir, 'planted.original');

/** What is written down in `dir` as planted; null when nothing is. */
function readRecord(dir) {
  try {
    const record = JSON.parse(fs.readFileSync(recordFile(dir), 'utf8'));
    return record && typeof record.file === 'string' && typeof record.planted === 'string' && typeof record.was === 'string' ? record : null;
  } catch (_) {
    return null;
  }
}

function forget(dir) {
  for (const file of [recordFile(dir), originalFile(dir)]) fs.rmSync(file, { force: true });
}

/** Why `target` is not a file of the folder `base` that may be written; '' when it is. */
function notAFileOf(base, target) {
  const outside = (from, to) => {
    const way = path.relative(from, to);
    return !way || way.split(path.sep)[0] === '..' || path.isAbsolute(way);
  };
  if (outside(base, target)) return 'is outside the project';
  try {
    if (!fs.lstatSync(target).isFile()) return 'is a link or a folder, not a file';
    if (outside(fs.realpathSync(base), fs.realpathSync(target))) return 'leads outside the project';
  } catch (_) {
    return 'is not there';
  }
  return '';
}

// ---------------------------------------------------------------- one call at a time

const lockFile = (dir) => `${dir}.lock`;

/** Who holds the lock of `dir`, as written there: { pid, since }; null when nobody does, or its process is gone. */
function holder(dir) {
  let lock;
  try {
    lock = JSON.parse(fs.readFileSync(lockFile(dir), 'utf8'));
  } catch (_) {
    return null;
  }
  if (!lock || !Number.isInteger(lock.pid) || Date.now() - lock.since > STALE_MS || lock.since < Date.now() - os.uptime() * 1000) return null;
  try {
    process.kill(lock.pid, 0);
  } catch (err) {
    if (err.code !== 'EPERM') return null;
  }
  try {
    // Ended, and its parent has not looked yet: some containers never do.
    if (/^\d+ \(.*\) [ZX] /s.test(fs.readFileSync(`/proc/${lock.pid}/stat`, 'utf8'))) return null;
  } catch (_) {
    // not Linux
  }
  return lock;
}

/** Takes the lock of `dir`; false when another process holds it. */
function lock(dir) {
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const create = (text) => {
    try {
      fs.writeFileSync(lockFile(dir), text, { flag: 'wx' });
      return true;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      return false;
    }
  };
  const mine = JSON.stringify({ pid: process.pid, since: Date.now() });
  if (create(mine)) return true;
  pause(50); // one that is being written this moment reads as nobody's
  const aside = `${lockFile(dir)}.${process.pid}`;
  try {
    const theirs = fs.readFileSync(lockFile(dir), 'utf8');
    if (holder(dir)) return false;
    // Left by a process that is gone. Moved aside and looked at before it goes: another call may have taken its place just now.
    fs.renameSync(lockFile(dir), aside);
    const moved = fs.readFileSync(aside, 'utf8');
    fs.rmSync(aside, { force: true });
    if (moved !== theirs) {
      create(moved);
      return false;
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err; // it was let go meanwhile
  }
  return create(mine);
}

function unlock(dir) {
  const held = holder(dir);
  if (held && held.pid === process.pid) fs.rmSync(lockFile(dir), { force: true });
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// ---------------------------------------------------------------- the files

/**
 * Writes a file over itself and has it on disk before it returns: what puts a line back has to outlive the machine going down.
 * Over itself, so that on a full disk what is there already has its place; `flag` 'w' makes a new one.
 */
function writeThrough(file, bytes, flag = 'r+') {
  const handle = fs.openSync(file, flag);
  try {
    for (let at = 0; at < bytes.length; ) at += fs.writeSync(handle, bytes, at, bytes.length - at, at);
    fs.ftruncateSync(handle, bytes.length);
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
}

/**
 * Writes a file of the project, trying again for a moment: Windows refuses while another program — a scanner, an editor — holds
 * it. The file ends with a time in another second than the one it had: Python takes the compiled copy of a file for current when
 * its size and its time, in whole seconds, are the same, and would go on running the broken line after it is put back.
 */
function writeProduct(target, bytes) {
  const second = () => Math.floor(fs.statSync(target).mtimeMs / 1000);
  const before = second();
  for (let tries = 1; ; tries++) {
    try {
      writeThrough(target, bytes);
      break;
    } catch (err) {
      if (tries >= 10) throw err;
      pause(100);
    }
  }
  if (second() !== before) return;
  pause(1050 - (Date.now() % 1000));
  const now = new Date();
  fs.utimesSync(target, now, now);
}

const linesOf = (bytes) => bytes.toString('latin1').split('\n');
const count = (lines, line) => lines.filter((one) => one === line).length;
const withLine = (bytes, at, line) => {
  const lines = linesOf(bytes);
  lines[at] = line;
  return Buffer.from(lines.join('\n'), 'latin1');
};

/**
 * Whether `now` is `to` written over `from`, whole or up to some point: what a full disk leaves ('yes'). One that is shorter than
 * both was cut by somebody (''). One that is `to` up to the end of a line can be either ('unclear'): a write cut there by chance, or
 * a file whose last lines somebody deleted, and putting the whole file back would bring those lines back.
 */
function writtenOver(now, from, to) {
  if (now.length < Math.min(from.length, to.length)) return '';
  let same = 0;
  while (same < now.length && same < to.length && now[same] === to[same]) same += 1;
  if (same < now.length) return now.subarray(same).equals(from.subarray(same)) ? 'yes' : '';
  const atLineEnd = same < to.length && (now[same - 1] === 10 || /^\r?\n/.test(to.toString('latin1', same, same + 2)));
  return atLineEnd ? 'unclear' : 'yes';
}

/**
 * Puts back the line a run of this script left changed in the project `cwd` is in. Returns { state, file, original, run }:
 * 'none' — nothing is planted; 'running' — its process still runs and will do it; 'restored'; 'gone' — the changed line is not
 * there and the one it replaced is: somebody put it right, or put the changed file away; 'left' — the file changed since in a way
 * that does not tell where the line is, is not there, or cannot be written. Then the record stays, and with it the file as it was
 * (`original`). `run` is the command that was running on the changed line.
 */
function undo(cwd) {
  const { base, dir } = recordedPlace(cwd);
  const record = readRecord(dir);
  if (!record) return { state: 'none', file: '' };
  const { file, was, planted, run } = record;
  const result = (state) => ({ state, file, was: textOf(was), planted: textOf(planted), original: originalFile(dir), run: typeof run === 'string' ? run : '' });
  const held = holder(dir);
  if (held && held.pid !== process.pid) return result('running');
  const target = path.join(base, file);
  if (notAFileOf(base, target)) return result('left');
  try {
    const original = fs.readFileSync(originalFile(dir));
    const now = fs.readFileSync(target);
    const mutated = withLine(original, record.at, planted);
    if (!now.equals(original)) {
      let back = original;
      const half = [writtenOver(now, original, mutated), writtenOver(now, mutated, original)];
      if (!half.includes('yes')) {
        if (half.includes('unclear')) return result('left');
        // Edited since: the line goes back when it is the only one like it and the one it replaced is missing.
        const lines = linesOf(now);
        const [there, before] = [count(lines, planted), count(lines, was)];
        if (there <= record.others && before === record.like) {
          forget(dir);
          return result('gone');
        }
        if (there !== 1 || record.others !== 0 || before !== record.like - 1) return result('left');
        back = withLine(now, lines.indexOf(planted), was);
      }
      writeProduct(target, back);
      forget(dir);
      return result('restored');
    }
  } catch (_) {
    return result('left');
  }
  forget(dir);
  return result('gone');
}

/** Drops the record of a line `undo` could not put back, once it was put right by hand. Returns what undo does: 'left' while the changed line is there and the one it replaced is not. */
function done(cwd) {
  const result = undo(cwd);
  if (result.state !== 'left') return result;
  const { base, dir } = recordedPlace(cwd);
  const record = readRecord(dir);
  try {
    const lines = linesOf(fs.readFileSync(path.join(base, record.file)));
    if (count(lines, record.planted) > record.others && count(lines, record.was) < record.like) return result;
  } catch (_) {
    // it is not there any more: whoever says it is done knows where it went
  }
  forget(dir);
  return { ...result, state: 'gone' };
}

/** The file a mutation names, as { file, target } — its path from the root with forward slashes, and the whole path —, or { refused }. */
function targetOf(root, given) {
  if (typeof given !== 'string' || !given) return { refused: 'it names no file' };
  const target = path.resolve(root, given);
  const refused = notAFileOf(root, target);
  if (refused) return { refused: `${given} ${refused}` };
  // Its own path, also when it was named through a link to a folder.
  const file = path.relative(fs.realpathSync.native(root), fs.realpathSync.native(target)).split(path.sep).join('/');
  if (/(^|\/)\.git(\/|$)|^\.uroboros(\/|$)/i.test(file)) return { refused: `${file} is not product code` };
  let marker = null;
  try {
    marker = readMarker(root);
  } catch (_) {
    // no run here: nothing is frozen
  }
  if (marker && isFrozen(file, marker)) return { refused: `${file} is an acceptance test, not product code` };
  return { file, target };
}

/** Changes the line `mutation` names and writes down how to put it back; returns { file, line }, or { refused } with why it cannot be tried. */
function plant(root, mutation) {
  const { file, target, refused } = targetOf(root, mutation.file);
  if (refused) return { refused };
  const [is, becomes] = [mutation.is, mutation.becomes].map((line) => (typeof line === 'string' ? bytesOf(trimmed(line)) : ''));
  if (!is || !becomes) return { refused: 'it needs the line as it is (`is`) and the line that takes its place (`becomes`)' };
  if (/[\r\n]/.test(is + becomes)) return { refused: 'it changes more than one line' };
  if (is === becomes) return { refused: 'it changes nothing' };
  const original = fs.readFileSync(target);
  const lines = linesOf(original);
  const same = lines.flatMap((line, i) => (trimmed(line) === is ? [i] : []));
  const at = same.includes(Number(mutation.line) - 1) ? Number(mutation.line) - 1 : same.length === 1 ? same[0] : -1;
  if (at < 0) return { refused: same.length ? `that line is in ${file} ${same.length} times, and none is line ${mutation.line}` : `${file} has no such line` };
  const was = lines[at];
  const start = was.indexOf(is);
  const planted = was.slice(0, start) + becomes + was.slice(start + is.length);
  const { base, dir } = placeOf(root);
  // The record is whole on disk before the file changes, so whatever stops this leaves either nothing changed or a record of it.
  writeThrough(originalFile(dir), original, 'w');
  const record = { file: path.relative(base, target).split(path.sep).join('/'), at, was, planted, like: count(lines, was), others: count(lines, planted), run: mutation.run };
  writeThrough(`${recordFile(dir)}.new`, Buffer.from(JSON.stringify(record), 'utf8'), 'w');
  fs.renameSync(`${recordFile(dir)}.new`, recordFile(dir));
  writeProduct(target, withLine(original, at, planted));
  return { file, line: at + 1 };
}

// ---------------------------------------------------------------- the commands

/**
 * What a command that has ended left running on Windows, where nothing groups the processes it started: each one still names the
 * process that started it, also when that one is gone. Of the ones that name `pid`, only those started while it ran are its own,
 * since Windows gives a number again. One started by a process in between that is gone too cannot be told, and stays.
 */
function leftBy(pid, from, to) {
  const list = "Get-CimInstance Win32_Process | ForEach-Object { if ($_.CreationDate) { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } }";
  const { stdout } = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', list], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  return (stdout || '').split(/\r?\n/).map((line) => line.split(' ').map(Number)).filter(([, parent, since]) => parent === pid && since >= from && since <= to).map(([own]) => own);
}

/** Ends a command and everything it started: a test runner leaves workers behind when only its shell is stopped. `from` and `to`: when it started and ended, once it has. */
function stopTree(child, from, to) {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') {
    const roots = child.exitCode === null ? [child.pid] : to ? leftBy(child.pid, from, to) : [];
    for (const pid of roots) spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch (_) {
      // already gone
    }
  }
}

let running = null; // the command being run, for a script that is told to stop

/**
 * The shell the recorded commands are written for: bash, that of the Bash tool. On Windows a `bash` found by name can be the one
 * of its Linux subsystem, another machine with other programs: there it is Git Bash when this script was started from it, or the
 * one Claude Code is told to use, and PowerShell otherwise. `pipefail`: a test whose output goes through another program still fails.
 */
function shellFor(command, { platform, env } = process) {
  if (platform === 'win32' && !env.MSYSTEM && !env.CLAUDE_CODE_GIT_BASH_PATH) return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command]];
  const bash = platform === 'win32' && !env.MSYSTEM ? env.CLAUDE_CODE_GIT_BASH_PATH : 'bash';
  return [bash, ['-o', 'pipefail', '-c', command]];
}

/** Runs `command` in the project as the Bash tool would, its output in `log`. Resolves { code, stopped, seconds }: `stopped` says why it was, when it was. */
function runCommand(root, command, log, limit) {
  return new Promise((resolve) => {
    const out = fs.openSync(log, 'w');
    const started = Date.now();
    const options = { cwd: root, stdio: ['ignore', out, out], detached: process.platform !== 'win32', windowsHide: true };
    let stopped = '';
    let ended = false;
    let timer = null;
    let watch = null;
    let child = null;
    const end = (code) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      clearInterval(watch);
      // What it left running — a server, a watcher — would go on with the broken code.
      stopTree(child, started, Date.now());
      running = null;
      fs.closeSync(out);
      resolve({ code, stopped, seconds: (Date.now() - started) / 1000 });
    };
    const start = (begun, onMissing) => {
      child = begun;
      running = child;
      child.on('error', () => (onMissing ? onMissing() : end(-1)));
      child.on('exit', (code) => end(code === null ? -1 : code));
    };
    // A machine without that shell runs them in its own.
    start(spawn(...shellFor(command), options), () => start(spawn(command, { ...options, shell: true })));
    const stop = (why) => {
      stopped = stopped || why;
      stopTree(child);
    };
    // One turn later: when the machine slept or was busy past the limit, a command that had ended by then is heard first.
    timer = setTimeout(() => setImmediate(() => ended || stop('time')), limit);
    watch = setInterval(() => {
      if (fs.fstatSync(out).size > LOG_MAX) stop('output');
    }, 200);
  });
}

const TELLS = /assert|expect|receiv|actual|fail|error|panic|exception|mismatch|not equal|no tests?\b|[✗✘✕×]/i;

/** The few lines of a command's output that say what it found: the ones that speak of a failure, else the last ones. */
function telling(log) {
  let text = '';
  try {
    const bytes = fs.readFileSync(log);
    text = bytes.subarray(Math.max(0, bytes.length - 200000)).toString('utf8');
  } catch (_) {
    return [];
  }
  const lines = [...new Set(text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !/^at /.test(line)))];
  const found = lines.filter((line) => TELLS.test(line)).slice(0, 5);
  return (found.length ? found : lines.slice(-3)).map((line) => (line.length > 200 ? `${line.slice(0, 200)}…` : line));
}

const seconds = (n) => `${n.toFixed(1)} s`;

/** Tries each mutation, then runs each command on the code as it was; `say` prints a line as soon as it is known. Returns whether they were tried and everything is back in its place. */
async function tryAll(cwd, mutations, say, limits = {}) {
  const root = projectRoot(cwd);
  const dir = recordDir(root);
  if (!lock(dir)) {
    say('MUTATIONS: not run — another call is trying some in this project: wait until it ends');
    return false;
  }
  try {
    return await tryLocked(root, dir, mutations, say, limits);
  } finally {
    unlock(dir);
  }
}

async function tryLocked(root, dir, mutations, say, { all = ALL_MS, one = ONE_MS }) {
  const before = undo(root);
  if (before.state !== 'none') say(SAID[before.state](before));
  if (before.state === 'left') return false;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const started = Date.now();
  const left = () => all - (Date.now() - started);
  const tried = new Map(); // command → { ids: of the mutations it was run on, ms: how long it took }
  const longest = () => Math.max(0, ...[...tried.values()].map(({ ms }) => ms));
  // A mutation starts when it fits in what is left together with the runs on the code as it was: one per command, its own included.
  const fits = (command) => {
    const owed = [...tried.values()].reduce((sum, { ms }) => sum + ms, 0);
    const own = tried.has(command) ? tried.get(command).ms : longest();
    return !tried.size || own + owed + (tried.has(command) ? 0 : own) <= left();
  };
  for (const [i, mutation] of mutations.entries()) {
    const id = mutation && typeof mutation.id === 'string' && mutation.id ? mutation.id : `mutation ${i + 1}`;
    if (!mutation || typeof mutation.run !== 'string' || !mutation.run.trim()) {
      say(`${id}: not usable — it names no command to run`);
      continue;
    }
    const refused = refusedGit(mutation.run, root, root);
    if (refused) {
      say(`${id}: not usable — its command would commit or discard work: ${refused.shown}`);
      continue;
    }
    if (!fits(mutation.run)) {
      say(`${id}: not run — it does not fit in the time of this call: try it in another`);
      continue;
    }
    let planted;
    try {
      planted = plant(root, mutation);
    } catch (err) {
      planted = { refused: `the file cannot be changed (${err.code || err.message})` };
    }
    let result = null;
    const log = path.join(dir, `${i + 1}.log`);
    if (!planted.refused) result = await runCommand(root, mutation.run, log, Math.min(one, left()));
    const back = undo(root);
    if (back.state === 'left') {
      say(SAID.left(back));
      return false;
    }
    if (planted.refused) {
      say(`${id}: not usable — ${planted.refused}`);
      continue;
    }
    const known = tried.get(mutation.run) || { ids: [], ms: 0 };
    tried.set(mutation.run, { ids: [...known.ids, id], ms: Math.max(known.ms, result.seconds * 1000) });
    const where = `${planted.file}:${planted.line}`;
    const took = `exit ${result.code}, ${seconds(result.seconds)}`;
    if (result.stopped === 'time') say(`${id}: not usable — with ${where} changed the command had not ended after ${seconds(result.seconds)}`);
    else if (result.stopped) say(`${id}: not usable — with ${where} changed the command printed without end`);
    else if (back.state !== 'restored') say(`${id}: not usable — ${where} was written again while the command ran, so the test may not have seen the change, ${took}`);
    else if (result.code === 126 || result.code === 127) say(`${id}: not usable — its command could not be run, ${took}`);
    else say(`${id}: ${result.code === 0 ? 'NOT noticed' : 'noticed'} — ${where} changed, ${took}`);
    for (const line of telling(log)) say(`    ${line}`);
  }
  let clean = 0;
  for (const [n, [command, { ids }]] of [...tried].entries()) {
    const log = path.join(dir, `clean-${n + 1}.log`);
    const limit = Math.min(one, left());
    const { code, stopped } = limit > 0 ? await runCommand(root, command, log, limit) : { stopped: 'time' };
    if (code === 0) clean += 1;
    else if (stopped === 'time' && limit < one) say(`${ids.join(', ')}: no time was left to run its command on the code as it was. Run it now, so that what it builds holds no mutation: ${command}`);
    else {
      say(`${ids.join(', ')}: proves nothing — its command ${stopped ? 'does not end' : 'also fails'} on the code as it was: ${command}`);
      for (const line of telling(log)) say(`    ${line}`);
    }
  }
  say(tried.size ? `CODE AS IT WAS: put back; ${clean} of ${tried.size} command${tried.size === 1 ? '' : 's'} pass on it. Whole output: ${dir}` : 'CODE AS IT WAS: nothing was changed');
  return true;
}

const again = (run) => (run ? `. What this command built from the changed line may still be there, so run it again: ${run}` : '');
const SAID = {
  none: () => 'MUTATION: none left in the code',
  running: ({ file }) => `MUTATION: ${file} is being tried now; it is put back when that ends`,
  restored: ({ file, run }) => `MUTATION: ${file} put back as it was${again(run)}`,
  gone: ({ file, was, planted }) => `MUTATION: ${file} no longer holds the line that was changed on purpose. If it was put away and not put right (a stash, another branch, a copy), that copy still says \`${planted}\` where it said \`${was}\``,
  left: ({ file, original }) => `MUTATION: ${file} holds a line this script broke on purpose, and it could not put it back: the file changed since, is not there, or cannot be written. The file as it was is ${original}: put that line right by hand, wherever the file is now, then run this script with "done"`,
};

module.exports = { undo, done, tryAll, recordDir, shellFor, SAID };

if (require.main === module) {
  const say = (line) => process.stdout.write(`${line}\n`);
  if (process.argv[2] === 'undo' || process.argv[2] === 'done') {
    const result = (process.argv[2] === 'undo' ? undo : done)(process.cwd());
    say(SAID[result.state](result));
    process.exit(result.state === 'left' ? 1 : 0);
  }
  // Told to stop, or failing by itself, it leaves the code as it found it.
  process.on('exit', () => {
    stopTree(running);
    const result = undo(process.cwd());
    if (result.state === 'restored' || result.state === 'left') say(SAID[result.state](result));
    unlock(recordDir(projectRoot(process.cwd())));
  });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));
  const refuse = (why) => {
    say(`MUTATIONS: not run — ${why}`);
    process.exit(1);
  };
  let given;
  try {
    given = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '')).mutations;
  } catch (err) {
    refuse(`the input is not JSON with a "mutations" list: ${String(err.message).split('\n')[0]}`);
  }
  if (!Array.isArray(given) || !given.length) refuse('the "mutations" list is empty');
  tryAll(process.cwd(), given, say).then((back) => process.exit(back ? 0 : 1), (err) => refuse(err.message));
}
