#!/usr/bin/env node
// PreToolUse hook (matcher: the Claude desktop app's session tools) for
// Uroboros. When Claude notices something worth fixing outside the work in hand,
// the desktop app has it suggest a session for it, and that session starts with
// whatever prompt Claude wrote and knows nothing else
// (code.claude.com/docs/en/desktop, Suggested tasks). During a run that takes an
// error out of the loop: it is fixed with no test, no review and nothing written
// down. So while a run is open — active, or closed with its Loop Report not
// delivered — this hook refuses, in the session that owns it and in its
// subagents, a session whose prompt does not start with the plugin's command.
//
// The tools are `start_session` and, in older versions of the app,
// `spawn_task`, whose prompt is `prompt`; and `hand_off_to_session`, which moves
// the work in hand to another session with a plan in place of a prompt, so it is
// refused whatever it says. All are of the server `ccd_session`. `start_session`
// can also offer the user a session by its title alone and take the prompt once
// they accept: that offer is refused too, or they would accept a session that is
// then never started.
// Anthropic does not document either name: where they change, this hook is
// silent and the run keeps the rule as a prompt (skills/run/SKILL.md, hard rule 10).
// It emits nothing on ANY doubt: unreadable input, any other call with no prompt, no
// run, a prune, another session's run, a run whose report was delivered.

'use strict';

const { findRunRoot, readMarker, languageNote } = require('./run-marker');
const { reportOwed } = require('./close-check');

// hooks.json calls this hook for these names, and tests/hooks.test.js checks that the two agree.
const HAND_OFF = 'mcp__ccd_session__hand_off_to_session';
const SESSION_TOOLS = ['mcp__ccd_session__start_session', 'mcp__ccd_session__spawn_task', HAND_OFF];
const PLUGIN_COMMAND = /^\s*\/uroboros:(?:run|prune)\b/;

function quiet() {
  process.exit(0);
}

/** Whether the call would open, or offer, a session that does not start with the plugin's command. */
function opensPlainSession({ tool_name: tool, tool_input: given }) {
  if (!SESSION_TOOLS.includes(tool) || !given) return false;
  if (tool === HAND_OFF) return true;
  const prompt = typeof given.prompt === 'string' ? given.prompt : '';
  return prompt.trim() ? !PLUGIN_COMMAND.test(prompt) : given.initiation === 'offer';
}

/** The open run this session owns, as { root, run }; null on any doubt. */
function openRun(cwd, sessionId) {
  const root = findRunRoot(cwd);
  if (!root) return null;
  try {
    const run = readMarker(root);
    if (!run || run.mode !== 'goal' || run.session_id !== sessionId) return null;
    return run.status === 'active' || reportOwed(root, run) ? { root, run } : null;
  } catch (_) {
    return null;
  }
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
  if (!input || !opensPlainSession(input)) {
    quiet();
    return;
  }
  const cwd = typeof input.cwd === 'string' ? input.cwd : '';
  const sessionId = typeof input.session_id === 'string' ? input.session_id : '';
  const mine = cwd && sessionId ? openRun(cwd, sessionId) : null;
  if (!mine) {
    quiet();
    return;
  }
  const inSubagent = typeof input.agent_id === 'string' && input.agent_id !== '';
  const reason = inSubagent
    ? `Uroboros: no session was started. What you found belongs in your report, where the run takes it from: a session of its own would ` +
      `fix it with no test, no review and no record.`
    : `Uroboros: no session was started. Run "${mine.run.feature || 'unknown'}" is still open here, and a session with a prompt of its own ` +
      `would fix this outside the loop: no test, no review, no record. An error found while testing gets its entry in ERRORS, and the user ` +
      `says where it is fixed (verify protocol, Errors found while testing); a session for it is started, not offered or handed off, with the prompt ` +
      `"/uroboros:run --part=<its draft>" (parts protocol, P3). If the user asked, in their own words, for a session that has nothing to do with this run, tell them they can ` +
      `start it themselves, or ask again once the Loop Report is delivered. Do not start it another way.`;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason + (inSubagent ? '' : languageNote(mine.root, mine.run)),
      },
    })
  );
  process.exit(0);
});
