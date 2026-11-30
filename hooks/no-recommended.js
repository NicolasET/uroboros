#!/usr/bin/env node
// PreToolUse hook (matcher "AskUserQuestion") for Uroboros. The plugin never
// marks an option of a question about the product as recommended (AGENTS.md
// invariant 6), but AskUserQuestion's own tool description asks the model to add
// "(Recommended)" to the option it recommends. This hook refuses such a question
// in the session that owns a run — the active-run marker, or the intake draft's
// SESSION line before the marker exists — and tells the orchestrator to ask it
// again without the mark. The one question it lets through is the model and
// effort question (model protocol, Recommended choices), known by its options.
// It emits nothing on ANY doubt: unreadable input, no run, another session's run.

'use strict';

const fs = require('fs');
const path = require('path');

// A mark is a parenthesized or bracketed word meaning "recommended", "suggested",
// "preferred" or "default" in the languages the plugin's users write in. Only the
// mark form is matched, so a product that has "recommendations" can still be asked about.
const WORDS =
  'recommended|recommend|suggested|preferred|default|' +
  'recomendad[ao]s?|recomendable|sugerid[ao]s?|preferid[ao]s?|por defecto|predeterminad[ao]|' +
  'recommand[ée]e?s?|sugg[ée]r[ée]e?s?|par d[ée]faut|' +
  'empfohlen|voreingestellt|' +
  'consigliat[ao]|predefinit[ao]|' +
  'recomendad[ao]|padr[ãa]o';
const MARK = new RegExp(`[(\\[]\\s*(?:${WORDS})\\s*[)\\]]`, 'i');

// The model and effort question: every option of one question is a model family,
// every option of another is an effort level, and both are in the same call.
const FAMILIES = ['fable', 'opus', 'sonnet', 'haiku'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

function quiet() {
  process.exit(0);
}

function ownsRun(cwd, sessionId) {
  try {
    const run = JSON.parse(fs.readFileSync(path.join(cwd, '.uroboros', 'active-run.json'), 'utf8'));
    if (run && run.status === 'active' && run.session_id === sessionId) return true;
  } catch (_) {
    // no marker yet: intake may be in progress
  }
  try {
    const intake = fs.readFileSync(path.join(cwd, '.uroboros', 'intake.md'), 'utf8');
    return intake.split(/\r?\n/).some((line) => line.trim() === `SESSION: ${sessionId}`);
  } catch (_) {
    return false;
  }
}

const marked = (option) => [option.label, option.description].some((text) => typeof text === 'string' && MARK.test(text));

/** Whether every option of the question is one of `names`, once a mark is taken off its label. */
function optionsAre(question, names) {
  const options = question && Array.isArray(question.options) ? question.options : [];
  return (
    options.length > 0 &&
    options.every((o) => o && typeof o.label === 'string' && names.includes(o.label.replace(MARK, '').trim().toLowerCase()))
  );
}

/** The questions of the call that may mark one option: the family and the effort questions, when the call holds both. */
function modelQuestions(questions) {
  const families = questions.filter((q) => optionsAre(q, FAMILIES));
  const efforts = questions.filter((q) => optionsAre(q, EFFORTS));
  return families.length && efforts.length ? [...families, ...efforts] : [];
}

/** The label of the first option marked where no mark is allowed; empty when there is none. */
function markedOption(questions) {
  if (!Array.isArray(questions)) return '';
  const allowed = modelQuestions(questions);
  for (const q of questions) {
    if (!q || !Array.isArray(q.options)) continue;
    const marks = q.options.filter((o) => o && marked(o));
    // A model or effort question marks one option at most; any other question marks none.
    const excess = allowed.includes(q) ? marks.slice(1) : marks;
    if (excess.length) return typeof excess[0].label === 'string' ? excess[0].label : String(excess[0].description);
  }
  return '';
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
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : '';
  const sessionId = typeof input.session_id === 'string' ? input.session_id : '';
  if (!cwd || !sessionId || input.tool_name !== 'AskUserQuestion' || !input.tool_input) {
    quiet();
    return;
  }
  const label = markedOption(input.tool_input.questions);
  if (!label || !ownsRun(cwd, sessionId)) {
    quiet();
    return;
  }

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          `Uroboros: the option "${label}" is marked as recommended, suggested, preferred or default. ` +
          'A Uroboros run marks an option only in the model and effort question, one per question ' +
          '(Question protocol, "No option is recommended"), ' +
          "even though AskUserQuestion's own description asks for it. Remove the mark and ask the same question again.",
      },
    })
  );
  process.exit(0);
});
