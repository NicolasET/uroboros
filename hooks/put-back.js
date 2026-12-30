#!/usr/bin/env node
// SessionStart hook for Uroboros: the next session in a project puts back a
// line of its code that a run broke on purpose and did not live to put back.
//
// A run breaks the product one line at a time to see whether the tests notice
// (scripts/mutate.js), and puts each line back itself; the Stop hook does it
// for a command that was killed. Neither runs when the session's own process is
// killed or the machine goes down in between, and nobody may ever resume that
// run: the line would stay broken in the user's code with nothing to tell them.
// So any session that starts in the project looks, whoever's it is. It says
// something only when there was a line to put back, and nothing on any doubt.

'use strict';

const path = require('path');

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  raw += chunk;
});
process.stdin.on('end', () => {
  let said = '';
  try {
    const { cwd } = JSON.parse(raw);
    const { state, file, original, was, planted, run } = require(path.join(__dirname, '..', 'scripts', 'mutate.js')).undo(cwd);
    const had = `A Uroboros run that was interrupted had left a line of ${file} broken on purpose, to test the tests`;
    if (state === 'restored') said = `${had}; ${file} was put back as it was. What this command built from the broken line may still be there, and running it again builds it anew: \`${run}\`.`;
    if (state === 'gone') said = `${had}, and ${file} no longer holds it. If the user put that file away and did not put the line right (a stash, another branch, a copy), that copy still says \`${planted}\` where it said \`${was}\`: tell them.`;
    if (state === 'left') said = `${had}, and it could not be put back: the file changed since, is not there, or cannot be written. The file as it was before is ${original}. The user has to know before that code is used. Once that line is right, \`node "${path.join(__dirname, '..', 'scripts', 'mutate.js')}" done\` ends this notice.`;
  } catch (_) {
    // unreadable input, or a file that cannot be read now: the next start looks again
  }
  if (said) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: said } }));
  process.exit(0);
});
