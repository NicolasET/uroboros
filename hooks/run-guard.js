#!/usr/bin/env node
// PreToolUse hook (matcher "Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit")
// for Uroboros. A run or a prune leaves everything it writes uncommitted, so
// one command can lose it for good, and a prompt's "never" is still the
// model's to follow. While a run is active — the marker, or the intake draft's
// SESSION line before the marker exists — this hook refuses, in the session
// that owns it and in the plugin's own subagents:
//
//   - a git command that commits or moves the branch (commit, merge, rebase,
//     pull, cherry-pick, revert, am) — the plugin never commits (AGENTS.md
//     invariant 3) and the base branch is the user's to update;
//   - a git command that discards work that is not committed (reset, restore,
//     clean, stash, checkout of paths or with force, switch with force);
//   - a subagent's edit of a file under `.uroboros/` — the goal, the plan, the
//     state file, the marker: what judges the work changes only through the
//     orchestrator. A prune's maker still writes its ledger;
//   - a subagent's edit of a file the marker lists as `frozen` — a run's
//     acceptance tests, written before the code so that they do not follow it
//     (implement protocol, Acceptance tests). The orchestrator empties the list
//     while their author works.
//
// It reads the command's text, so it is a guard against a slip, not a security
// boundary: an alias, a script or another tool that discards work passes. The
// judging-source check after each dispatch (implement protocol, step A, item 4)
// still runs, and still covers REVIEW.md, CLAUDE.md and AGENTS.md, which a
// criterion may name as files to change.
// It emits nothing on ANY doubt: unreadable input, no run, another session's run.

'use strict';

const fs = require('fs');
const path = require('path');
const { findRunRoot, readMarker, languageNote } = require('./run-marker');

function quiet() {
  process.exit(0);
}

// ---------------------------------------------------------------- the command's git calls

/** The command without the bodies of its here-documents: they are data a command reads, not commands. */
function withoutHeredocs(command) {
  const lines = command.split(/\r?\n/);
  const out = [];
  let until = null;
  let dash = false;
  for (const line of lines) {
    if (until !== null) {
      if ((dash ? line.replace(/^\t+/, '') : line) === until) until = null;
      continue;
    }
    out.push(line);
    const here = /<<(-?)\s*(?:'([^']+)'|"([^"]+)"|\\?([A-Za-z_][\w.-]*))/.exec(line);
    if (here && !/<<</.test(line)) {
      until = here[2] || here[3] || here[4];
      dash = here[1] === '-';
    }
  }
  return out.join('\n');
}

// What a backslash escapes inside double quotes in a POSIX shell.
const ESCAPED_IN_DOUBLE_QUOTES = ['$', '`', '"', '\\', '\n'];

/**
 * The simple commands of a shell command line, each as its words with the quotes taken off: split at `;`, `&`, `|`, a new
 * line and parentheses, and at `$( … )` and backticks wherever they are, since what they hold runs too. In PowerShell the
 * backtick is the escape character and a backslash is part of a path; in the other shells a backslash inside double quotes
 * is part of a path too, unless it escapes one of the five characters it can there.
 */
function simpleCommands(command, powershell = false) {
  const out = [];
  const stack = [];
  let words = [];
  let word = null;
  let state = 'normal';
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length) out.push(words);
    words = [];
  };
  const add = (text) => {
    word = (word === null ? '' : word) + text;
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (state === 'single') {
      if (c === "'") state = 'normal';
      else add(c);
      continue;
    }
    if (c === (powershell ? '`' : '\\') && i + 1 < command.length) {
      // Inside double quotes a shell's backslash escapes only these; before any other character it is itself: "C:\Users\me".
      if (!powershell && state === 'double' && !ESCAPED_IN_DOUBLE_QUOTES.includes(command[i + 1])) {
        add(c);
        continue;
      }
      if (command[i + 1] !== '\n') add(command[i + 1]);
      i++;
      continue;
    }
    if (c === '$' && command[i + 1] === '(') {
      endCommand();
      stack.push({ state, close: ')' });
      state = 'normal';
      i++;
      continue;
    }
    if (c === '`' && !powershell) {
      endCommand();
      if (stack.length && stack[stack.length - 1].close === '`') state = stack.pop().state;
      else {
        stack.push({ state, close: '`' });
        state = 'normal';
      }
      continue;
    }
    if (state === 'double') {
      if (c === '"') state = 'normal';
      else add(c);
      continue;
    }
    if (c === "'" || c === '"') {
      add('');
      state = c === "'" ? 'single' : 'double';
      continue;
    }
    if (c === ')' && stack.length && stack[stack.length - 1].close === ')') {
      endCommand();
      state = stack.pop().state;
      continue;
    }
    if (c === '#' && word === null) {
      while (i + 1 < command.length && command[i + 1] !== '\n') i++;
      continue;
    }
    if (c === '\n' || c === ';' || c === '&' || c === '|' || c === '(' || c === ')') endCommand();
    else if (/\s/.test(c)) endWord();
    else add(c);
  }
  endCommand();
  return out;
}

// Words that only introduce the command that follows them.
const BEFORE_A_COMMAND = new Set(['sudo', 'env', 'command', 'builtin', 'exec', 'time', 'nohup', 'nice', 'timeout', 'xargs', 'then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', '{']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'pwsh', 'powershell', 'cmd']);
const baseName = (word) => word.split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '');
const isGit = (word) => baseName(word) === 'git';

/** Where a simple command names its program: past assignments, the words that introduce a command, and their options and numbers. */
function programIndex(words) {
  const exec = words.findIndex((w) => w === '-exec' || w === '-execdir' || w === '-ok');
  let i = exec >= 0 ? exec + 1 : 0;
  while (i < words.length && (/^[A-Za-z_]\w*=/.test(words[i]) || BEFORE_A_COMMAND.has(words[i]) || (i > 0 && /^(-|\d+[smhd]?$)/.test(words[i])))) i++;
  return i;
}

// Git's own options that take a value in the next word.
const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env']);

/**
 * A path of the command as Node reads paths on this machine. On Windows the Bash tool is Git Bash, which names drive C `/c`
 * (Cygwin `/cygdrive/c`, WSL `/mnt/c`); read as written, `/c/Users/me/project` is a folder named `c` at the root of the
 * current drive, outside every project, and a command that goes there by that name would pass unread.
 */
function nativePath(given, powershell = false) {
  if (process.platform !== 'win32' || powershell || typeof given !== 'string') return given;
  const drive = /^\/(?:cygdrive\/|mnt\/)?([A-Za-z])(\/.*)?$/.exec(given);
  return drive ? `${drive[1].toUpperCase()}:${drive[2] || '/'}` : given;
}

// Commands that move the ones after them to another folder.
const CHANGE_DIR = new Set(['cd', 'pushd', 'chdir', 'set-location', 'sl']);

/**
 * Every git call of the command, also inside `sh -c '…'` and `eval`: { sub, args, dir, powershell } — the subcommand, what
 * follows it, the folder it runs in as far as the text says (the `cd`s before it and git's `-C`, relative to where the command
 * starts), and whether PowerShell reads it.
 */
function gitCalls(command, powershell = false, depth = 0, from = '') {
  const calls = [];
  let here = from;
  for (const words of simpleCommands(withoutHeredocs(command), powershell)) {
    const at = programIndex(words);
    if (at >= words.length) continue;
    const program = baseName(words[at]);
    if (CHANGE_DIR.has(program)) {
      const to = nativePath(words.slice(at + 1).find((w) => !w.startsWith('-')), powershell);
      if (to) here = path.isAbsolute(to) ? to : path.join(here, to);
      continue;
    }
    if (depth < 3 && (program === 'eval' || SHELLS.has(program))) {
      const scripts = program === 'eval' ? words.slice(at + 1) : words.slice(at + 1).filter((w, k, rest) => k > 0 && /^[-/](c|lc|command|ic)$/i.test(rest[k - 1]));
      for (const script of scripts) calls.push(...gitCalls(script, powershell && program !== 'bash' && program !== 'sh', depth + 1, here));
      continue;
    }
    if (!isGit(words[at])) continue;
    let dir = here;
    let i = at + 1;
    while (i < words.length && words[i].startsWith('-')) {
      if (words[i] === '-C' && i + 1 < words.length) {
        const to = nativePath(words[i + 1], powershell);
        dir = path.isAbsolute(to) ? to : path.join(dir, to);
      }
      i += GIT_VALUE_OPTIONS.has(words[i]) ? 2 : 1;
    }
    if (i < words.length) calls.push({ sub: words[i].toLowerCase(), args: words.slice(i + 1), dir, powershell });
  }
  return calls;
}

// ---------------------------------------------------------------- what a run never runs

const COMMITS = new Set(['commit', 'merge', 'rebase', 'pull', 'cherry-pick', 'revert', 'am']);
const has = (args, ...flags) => args.some((a) => flags.includes(a));
/** A short option among bundled ones: `-fd` holds `f`. */
const hasShort = (args, letter) => args.some((a) => /^-[A-Za-z]+$/.test(a) && a.includes(letter));

/** Why the run never runs this git call — 'commit' or 'discard' — or null when it may. `base` is the folder the call runs in. */
function refusal(call, base) {
  const { sub, args } = call;
  if (COMMITS.has(sub)) return 'commit';
  if (sub === 'reset') return 'discard';
  if (sub === 'clean') return has(args, '--dry-run') || hasShort(args, 'n') ? null : 'discard';
  if (sub === 'stash') return ['list', 'show', 'create'].includes((args[0] || '').toLowerCase()) ? null : 'discard';
  if (sub === 'restore') return (has(args, '--staged') || hasShort(args, 'S')) && !has(args, '--worktree') && !hasShort(args, 'W') ? null : 'discard';
  if (sub === 'switch') return has(args, '--discard-changes', '--force') || hasShort(args, 'f') ? 'discard' : null;
  if (sub === 'checkout') {
    // `git checkout -b <new>` makes the feature's branch (intake protocol); a bare branch name switches. Paths discard.
    if (has(args, '--', '.', '--force', '--patch', '--ours', '--theirs', '--pathspec-from-file') || hasShort(args, 'f') || hasShort(args, 'p')) return 'discard';
    if (has(args, '-b', '--orphan')) return null;
    return args.some((a) => !a.startsWith('-') && fs.existsSync(path.resolve(base, nativePath(a, call.powershell).replace(/\\/g, '/')))) ? 'discard' : null;
  }
  return null;
}

const REASONS = {
  commit: (shown) =>
    `Uroboros: "${shown}" was not run. A run never commits, merges, rebases or pulls: every change it makes is left uncommitted for the ` +
    `user to review, and the branch the feature started from is the user's to update. If the user asked for it in this session, tell ` +
    `them the run is still active — they can run it in their own terminal, or ask again once the run is closed. Do not reach the same ` +
    `result another way.`,
  discard: (shown) =>
    `Uroboros: "${shown}" was not run. It can discard work that is not committed, and while a run is active nothing the run wrote is ` +
    `committed yet. To put one file back, write it from a snapshot or from HEAD (git show <tree>:<path>) — never reset, restore, ` +
    `clean, stash, or check out paths. Do not reach the same result another way.`,
  judging: (shown) =>
    `Uroboros: ${shown} was not changed. The files under .uroboros/ — the goal, the plan, the state file, the marker — say what done is ` +
    `and how it is judged, and change only through the orchestrator. A mismatch that decides nothing goes in your report's notes; one ` +
    `that needs a decision is blocked_on.`,
  frozen: (shown) =>
    `Uroboros: ${shown} was not changed. It is one of the run's acceptance tests: written before the code, by another dispatch, so ` +
    `that the tests do not follow the code. Build the behavior that makes it pass. If the test itself is wrong — it asserts what ` +
    `goal.md does not state — leave its criterion in tasks_remaining and say what is wrong in notes; its author changes it.`,
};

// ---------------------------------------------------------------- whose call this is

const PLUGIN_AGENT = /(^|:)uroboros-(implementer|reviewer|verifier)$/;

/**
 * The run this call belongs to: { root, run } for the active run or prune of the session, or of one of the plugin's own subagents;
 * { root, run: null } while this session's intake has written no marker yet; null on any doubt.
 */
function owned(input) {
  const cwd = typeof input.cwd === 'string' && input.cwd ? nativePath(input.cwd) : '';
  const sessionId = typeof input.session_id === 'string' ? input.session_id : '';
  if (!cwd) return null;
  const root = findRunRoot(cwd);
  if (!root) return null;
  let run = null;
  try {
    run = readMarker(root);
  } catch (_) {
    // no marker yet: intake may be in progress
  }
  const isPrune = run && run.mode === 'prune';
  const isRun = run && (run.mode === 'goal' || (run.mode === undefined && Object.prototype.hasOwnProperty.call(run, 'rounds_max')));
  if (run && run.status === 'active' && (isRun || isPrune)) {
    const ownAgent = typeof input.agent_type === 'string' && PLUGIN_AGENT.test(input.agent_type);
    return (sessionId && run.session_id === sessionId) || ownAgent ? { root, run } : null;
  }
  if (!sessionId) return null;
  try {
    const intake = fs.readFileSync(path.join(root, '.uroboros', 'intake.md'), 'utf8');
    return intake.split(/\r?\n/).some((line) => line.trim() === `SESSION: ${sessionId}`) ? { root, run: null } : null;
  } catch (_) {
    return null;
  }
}

/** The path of a file tool's call, relative to the run's root with forward slashes; '' when it is outside it or unreadable. */
function relativeTarget(input, root) {
  const given = input.tool_input.file_path || input.tool_input.notebook_path;
  if (typeof given !== 'string' || !given) return '';
  const target = path.resolve(root, nativePath(given));
  const relative = path.relative(root, target).split(path.sep).join('/').replace(/\\/g, '/');
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : '';
}

/**
 * Whether `target` is one of the files the marker lists as frozen. Compared without case, since Windows and macOS do not tell
 * `Tests/` from `tests/`; a list that is not an array of paths freezes nothing.
 */
function isFrozen(target, run) {
  if (!Array.isArray(run.frozen)) return false;
  const wanted = target.toLowerCase();
  return run.frozen.some((entry) => {
    if (typeof entry !== 'string' || !entry) return false;
    const listed = entry.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').toLowerCase();
    return listed === wanted;
  });
}

function deny(reason) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
  process.exit(0);
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  raw += chunk;
});
process.stdin.on('end', () => {
  let input;
  try {
    input = JSON.parse(raw);
  } catch (_) {
    quiet();
    return;
  }
  if (!input || typeof input.tool_name !== 'string' || !input.tool_input || typeof input.tool_input !== 'object') {
    quiet();
    return;
  }
  const inSubagent = typeof input.agent_id === 'string' && input.agent_id !== '';

  if (input.tool_name === 'Bash' || input.tool_name === 'PowerShell') {
    const command = input.tool_input.command;
    // Most commands name no git: leave before reading anything from disk.
    if (typeof command !== 'string' || !/git/i.test(command)) {
      quiet();
      return;
    }
    let calls;
    try {
      calls = gitCalls(command, input.tool_name === 'PowerShell');
    } catch (_) {
      calls = [];
    }
    const mine = calls.length ? owned(input) : null;
    if (!mine) {
      quiet();
      return;
    }
    // Only a call that runs inside the project: a scratch repository elsewhere is not the run's work.
    let found = null;
    for (const call of calls) {
      const base = path.resolve(nativePath(input.cwd), call.dir);
      const inside = path.relative(mine.root, base);
      if (inside.startsWith('..') || path.isAbsolute(inside)) continue;
      const why = refusal(call, base);
      if (why) {
        found = { why, shown: `git ${[call.sub, ...call.args].join(' ')}`.slice(0, 120) };
        break;
      }
    }
    if (!found) {
      quiet();
      return;
    }
    // The orchestrator may pass this on to the user, so its copy names the run's language, as the other hooks' messages do.
    deny(REASONS[found.why](found.shown) + (mine.run && !inSubagent ? languageNote(mine.root, mine.run) : ''));
    return;
  }

  // A file tool. The orchestrator writes the run's files; a subagent never does.
  if (!inSubagent) {
    quiet();
    return;
  }
  const mine = owned(input);
  if (!mine || !mine.run) {
    quiet();
    return;
  }
  const target = relativeTarget(input, mine.root);
  if (!target) {
    quiet();
    return;
  }
  if (isFrozen(target, mine.run)) {
    deny(REASONS.frozen(target));
    return;
  }
  if (!/^\.uroboros(\/|$)/i.test(target)) {
    quiet();
    return;
  }
  // A prune's maker writes the entries of its ledger (prune maker instructions, rule 1).
  const dir = typeof mine.run.dir === 'string' ? mine.run.dir.replace(/\\/g, '/').replace(/\/+$/, '') : '';
  if (mine.run.mode === 'prune' && dir && target.toLowerCase() === `${dir}/ledger.md`.toLowerCase()) {
    quiet();
    return;
  }
  deny(REASONS.judging(target));
});
