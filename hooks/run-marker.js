// The run marker, `.uroboros/active-run.json`, as the plugin's hooks read it —
// one place, so the three hooks read it the same way — and the sentence two of
// them add about the run's language. Node standard library only.

'use strict';

const fs = require('fs');
const path = require('path');

/** Where the marker of the repo at `cwd` lives. */
function markerPath(cwd) {
  return path.join(cwd, '.uroboros', 'active-run.json');
}

/**
 * The marker's JSON. A leading byte-order mark is dropped first: a shell or an
 * editor may write one (Windows PowerShell 5.1's `Set-Content -Encoding utf8`
 * does), and JSON.parse refuses it. Throws when the file is missing or is not
 * JSON, so each hook keeps its own rule for doubt.
 */
function readMarker(cwd) {
  return JSON.parse(fs.readFileSync(markerPath(cwd), 'utf8').replace(/^﻿/, ''));
}

/**
 * The language the run recorded: the `LANGUAGE:` line of the state file the
 * marker names. '' on any doubt — no state file, no line, or a value that is
 * not a plain language name — so nothing unexpected reaches a hook's message.
 */
function runLanguage(cwd, run) {
  const dir = typeof run.dir === 'string' && run.dir ? run.dir : '';
  const stateFile = typeof run.state_file === 'string' && run.state_file ? run.state_file : dir ? `${dir}/loop-state.md` : '';
  if (!stateFile) return '';
  try {
    const line = /^LANGUAGE:[ \t]*(.+?)[ \t]*$/m.exec(fs.readFileSync(path.resolve(cwd, stateFile), 'utf8'));
    return line && /^[\p{L}][\p{L} ()'-]{1,39}$/u.test(line[1]) ? line[1] : '';
  } catch (_) {
    return '';
  }
}

/**
 * What a hook's message says about language. The hooks write in English, and
 * their message is the last thing the orchestrator reads before it goes on, so
 * it names there the language the user reads.
 */
function languageNote(cwd, run) {
  const language = runLanguage(cwd, run);
  return (
    ` This message is in English because the plugin's are; everything you write to the user stays in the run's language` +
    (language ? ` — ${language}, the state file's LANGUAGE line` : ` (the state file's LANGUAGE line)`) +
    ` (SKILL.md, The user's language).`
  );
}

module.exports = { markerPath, readMarker, runLanguage, languageNote };
