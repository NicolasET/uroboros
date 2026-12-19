#!/usr/bin/env node
// The run's temporary folder (loop protocol, The run's temporary folder).
//
// A run executes the project's checks again and again — the baseline, every
// round, the second run of a red check, the closing checks — and its subagents
// run tests and start the product in between. Whatever those leave in the
// system's temporary folder (a test's working directory, a browser profile)
// would pile up there with nobody to delete it. So a run points the commands it
// launches at one folder of its own, and this script — the only thing that
// deletes it — says what a step left there and empties it.
//
//   node run-temp.js            sweep: create the folder if it is missing, say
//                               what is in it, delete what is in it
//   node run-temp.js baseline   the same, and remember what was left as what
//                               the project's checks left before the run
//   node run-temp.js close      the same, then remove the folder and what was
//                               remembered
//
// It prints `TEMP DIR:` (the folder, or `unavailable — <why>`), `TEMP LEFT:`
// and, once a baseline is remembered, `TEMP NEW SINCE BASELINE:`. It always
// exits 0: housekeeping never fails a step.
//
// The folder is `<the system's temporary folder>/uroboros-run-<hash of the
// project's path>`. The path is computed here and never taken from an argument,
// a file or the marker, so nothing can point the deletion somewhere else; a
// link found in its place is refused, and a link inside it is removed, never
// followed. Node standard library only.

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findRunRoot } = require('../hooks/run-marker');

const NAME = /^uroboros-run-[0-9a-f]{10}$/;

// Files counted for a size before it is reported as "at least": a count never holds a step for minutes.
const SIZE_LIMIT = 100000;

/** The system's temporary folder — the one above, when this process already runs inside a run's own. */
function systemTemp() {
  let dir = path.resolve(os.tmpdir());
  while (NAME.test(path.basename(dir))) dir = path.dirname(dir);
  return dir;
}

/** The project a command at `cwd` belongs to: the folder that holds the run (hooks/run-marker.js), else `cwd`. */
function projectRoot(cwd) {
  const root = findRunRoot(cwd) || path.resolve(cwd);
  try {
    return fs.realpathSync(root);
  } catch (_) {
    return root;
  }
}

/** The run's temporary folder for the project at `cwd`, and the file beside it that remembers the baseline. */
function runTemp(cwd) {
  const root = projectRoot(cwd);
  const key = process.platform === 'win32' ? root.toLowerCase() : root;
  const dir = path.join(systemTemp(), `uroboros-run-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 10)}`);
  return { root, dir, memory: `${dir}.json` };
}

/**
 * A name without the part that changes at every creation, so that the hundred folders one test leaves read as one line:
 * `scenes-Ab3xZ9` and `scenes-Qw7pLm` are both `scenes-*`, Python's `tmpk3j2h1x9` is `tmp*`. The part is what follows the last
 * hyphen or dot — Python puts underscores in it — else the last underscore. A name with no such part is itself.
 */
function stem(name) {
  const cut = /^(.*[-.])[A-Za-z0-9_]{4,}$/.exec(name) || /^(.*_)[A-Za-z0-9]{4,}$/.exec(name);
  if (cut) return `${cut[1]}*`;
  const bare = /^(tmp|temp)[A-Za-z0-9_]{6,}$/i.exec(name);
  return bare ? `${bare[1]}*` : name;
}

/** The size of what `entry` holds, links not followed; `counted.files` stops the walk at SIZE_LIMIT. */
function sizeOf(entry, counted) {
  let bytes = 0;
  const pending = [entry];
  while (pending.length && counted.files < SIZE_LIMIT) {
    const current = pending.pop();
    let stats;
    try {
      stats = fs.lstatSync(current);
    } catch (_) {
      continue;
    }
    counted.files += 1;
    if (stats.isDirectory()) {
      try {
        for (const name of fs.readdirSync(current)) pending.push(path.join(current, name));
      } catch (_) {
        // unreadable: counted as empty
      }
    } else {
      bytes += stats.size;
    }
  }
  return bytes;
}

function human(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** `{ 'scenes-*': 22, … }` as `scenes-* ×22, …`, the most numerous first, eight names at most. */
function listed(groups) {
  const sorted = Object.entries(groups).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const shown = sorted.slice(0, 8).map(([name, count]) => `${name} ×${count}`);
  const rest = sorted.length - shown.length;
  return shown.join(', ') + (rest > 0 ? `, and ${rest} more name${rest === 1 ? '' : 's'}` : '');
}

function readMemory(file) {
  try {
    const memory = JSON.parse(fs.readFileSync(file, 'utf8'));
    return memory && typeof memory.baseline === 'object' && memory.baseline ? memory.baseline : null;
  } catch (_) {
    return null;
  }
}

/** Whether `dir` is a real directory — never a link or a junction someone put in its place. */
function isOwnFolder(dir) {
  try {
    const stats = fs.lstatSync(dir);
    return stats.isDirectory() && !stats.isSymbolicLink();
  } catch (_) {
    return false;
  }
}

/**
 * Sweeps the run's temporary folder of the project at `cwd`: what was in it, and what could not be deleted.
 * `mode` is 'sweep', 'baseline' (remember what was left) or 'close' (remove the folder too).
 * Returns { dir, unavailable, entries, bytes, atLeast, groups, added, kept } and never throws.
 */
function sweep(cwd, mode = 'sweep') {
  const { dir, memory } = runTemp(cwd);
  const result = { dir, unavailable: '', entries: 0, bytes: 0, atLeast: false, groups: {}, added: null, kept: [] };
  try {
    if (fs.existsSync(dir) || mode !== 'close') {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      if (!isOwnFolder(dir)) {
        result.unavailable = `${dir} is not a folder of its own (a link, or a file)`;
        return result;
      }
      const counted = { files: 0 };
      for (const name of fs.readdirSync(dir)) {
        const entry = path.join(dir, name);
        result.entries += 1;
        result.groups[stem(name)] = (result.groups[stem(name)] || 0) + 1;
        result.bytes += sizeOf(entry, counted);
        try {
          fs.rmSync(entry, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
        } catch (_) {
          result.kept.push(name); // in use (Windows refuses to delete an open file): the next sweep tries again
        }
        if (fs.existsSync(entry) && !result.kept.includes(name)) result.kept.push(name);
      }
      result.atLeast = counted.files >= SIZE_LIMIT;
    }
    const baseline = readMemory(memory);
    if (mode === 'baseline') {
      fs.writeFileSync(memory, JSON.stringify({ baseline: result.groups }) + '\n');
    } else if (baseline) {
      result.added = {};
      for (const [name, count] of Object.entries(result.groups)) {
        if (count > (baseline[name] || 0)) result.added[name] = count - (baseline[name] || 0);
      }
    }
    if (mode === 'close') {
      fs.rmSync(memory, { force: true });
      if (fs.existsSync(dir) && isOwnFolder(dir) && !result.kept.length) fs.rmdirSync(dir);
    }
  } catch (err) {
    result.unavailable = String((err && err.message) || err).split(/\r?\n/)[0];
  }
  return result;
}

/** The lines a sweep prints. */
function report(result, mode = 'sweep') {
  if (result.unavailable) return [`TEMP DIR: unavailable — ${result.unavailable}`];
  const lines = [mode === 'close' && !result.kept.length ? `TEMP DIR: ${result.dir} (removed)` : `TEMP DIR: ${result.dir}`];
  lines.push(
    result.entries
      ? `TEMP LEFT: ${result.entries} entr${result.entries === 1 ? 'y' : 'ies'}, ${result.atLeast ? 'at least ' : ''}${human(result.bytes)} — ${listed(result.groups)}`
      : 'TEMP LEFT: none'
  );
  if (result.added) lines.push(`TEMP NEW SINCE BASELINE: ${Object.keys(result.added).length ? listed(result.added) : 'none'}`);
  if (result.kept.length) {
    lines.push(`TEMP NOT DELETED: ${result.kept.length} entr${result.kept.length === 1 ? 'y' : 'ies'} still in use — ${result.kept.slice(0, 5).join(', ')}; the next sweep tries again`);
  }
  return lines;
}

module.exports = { runTemp, stem, sweep, report };

if (require.main === module) {
  const mode = ['baseline', 'close'].includes(process.argv[2]) ? process.argv[2] : 'sweep';
  let lines;
  try {
    lines = report(sweep(process.cwd(), mode), mode);
  } catch (err) {
    lines = [`TEMP DIR: unavailable — ${String((err && err.message) || err).split(/\r?\n/)[0]}`];
  }
  process.stdout.write(lines.join('\n') + '\n');
  process.exit(0);
}
