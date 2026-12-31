#!/usr/bin/env node
// PreToolUse hook (matcher "AskUserQuestion") for Uroboros. The plugin never
// marks an option of a question about the product as recommended (AGENTS.md
// invariant 6), but AskUserQuestion's own tool description asks the model to add
// "(Recommended)" to the option it recommends. This hook refuses such a question
// in the session that owns an open run — the active-run marker, active or closed
// with its Loop Report not delivered, or the intake draft's SESSION line before
// the marker exists — and tells the orchestrator to ask it
// again without the mark. The questions it lets through are the model and
// effort questions (model protocol, Recommended choices), known by their options:
// the family question (the four families) marks one option, never Haiku; the
// effort question (four efforts) marks one, never max, with the word alone and in
// a call that asks no family, since its mark goes by the family already chosen;
// the question that raises a role's choice (labels "<Family> · <effort>") marks
// one, never a pair at max.
// It emits nothing on ANY doubt: unreadable input, no run, another session's run.

'use strict';

const fs = require('fs');
const path = require('path');
const { readMarker } = require('./run-marker');
const { reportOwed } = require('./close-check');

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
const FAMILIES = ['fable', 'opus', 'sonnet', 'haiku'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

// The raise question's options: "<Family> · <effort>".
const PAIRS = FAMILIES.flatMap((family) => EFFORTS.map((effort) => `${family} · ${effort}`));

function quiet() {
  process.exit(0);
}

function ownsRun(cwd, sessionId) {
  try {
    const run = readMarker(cwd);
    if (run && run.session_id === sessionId && (run.status === 'active' || reportOwed(cwd, run))) return true;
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

// The family the family question never marks, and the effort no question marks (model protocol, Recommended choices).
const NEVER_FAMILY = 'haiku';
const NEVER_EFFORT = 'max';

// How many options the family question and the effort question hold (model protocol): a question with fewer is not taken for one.
const MODEL_OPTIONS = 4;

// A parenthesized or bracketed text that starts with a word for "recommended" and goes on — read only on an effort question,
// to refuse a mark that says more than the word ("(recommended with Sonnet and Haiku)", "(recomendado si eliges Fable)").
const LOOSE_MARK = new RegExp(`[(\\[]\\s*(?:${WORDS})(?:\\s[^()\\[\\]]*)?[)\\]]`, 'i');

const REASON_ONLY_MODEL =
  "A Uroboros run marks options only in the model and effort questions — one family, one effort, one option of the question that raises a role's choice — " +
  '(Question protocol, "No option is recommended"), ' +
  "even though AskUserQuestion's own description asks for it. The hook knows those questions by their options: the four " +
  'families, or four efforts, each label the bare name. On any other question, remove the mark and ask it again.';
const REASON_NEVER =
  'A Uroboros run never marks Haiku as a family, nor max as an effort or in a pair (model protocol, Recommended choices). ' +
  'Remove that mark and ask the same question again.';
const REASON_FORM =
  'An effort mark is the word for "recommended" alone, in parentheses — "medium (recommended)", "medium (recomendado)" — and ' +
  "names no family: the effort question marks only the rung of the family the user already chose for that role (model protocol, " +
  'Recommended choices). Mark that one effort with the word alone and ask the same question again.';
const REASON_ONE_EFFORT =
  'The effort question marks one effort: the rung of the family the user already chose for that role, at the run\'s level ' +
  '(model protocol, Recommended choices). Keep only that mark and ask the same question again.';
const REASON_FAMILY_FIRST =
  "An effort mark goes by the family the user chose, so a role's effort question is never in the call that asks a family " +
  '(model protocol): ask the family question alone, then the effort question, marked by the family answered.';

const marked = (option) => [option.label, option.description].some((text) => typeof text === 'string' && MARK.test(text));

/** An effort option that carries a mark, in the form the protocol gives or any other that starts with its word. */
const looselyMarked = (option) => marked(option) || (typeof option.label === 'string' && LOOSE_MARK.test(option.label));

/** An option's label without the mark `mark` takes off, in lower case, with " · " spaced alike. */
const bareLabel = (option, mark = MARK) => option.label.replace(mark, '').trim().toLowerCase().replace(/\s*·\s*/g, ' · ');

/** Whether every option of the question is one of `names`, once `mark` is taken off its label — and, with `count`, the question holds that many, all different. */
function optionsAre(question, names, { mark = MARK, count = 0 } = {}) {
  const options = question && Array.isArray(question.options) ? question.options : [];
  if (!options.length || !options.every((o) => o && typeof o.label === 'string' && names.includes(bareLabel(o, mark)))) return false;
  return !count || (options.length === count && new Set(options.map((o) => bareLabel(o, mark))).size === count);
}

/** A marked option, and why its mark is not allowed. */
const refused = (option, reason) => ({ option, reason });

// Each kind of model question has a rule: given its marked options, the marks it refuses.
/** The family question: one mark, never on the family the run never marks. */
function familyRule(marks) {
  const never = marks.filter((o) => bareLabel(o) === NEVER_FAMILY).map((o) => refused(o, REASON_NEVER));
  return never.length ? never : marks.slice(1).map((o) => refused(o, REASON_ONLY_MODEL));
}

/**
 * The effort question: one mark, the word alone, never on the effort never marked — and none when the call also asks a family
 * (`besideFamily`), since the mark goes by the family already chosen.
 */
function effortRule(marks, besideFamily) {
  const never = marks.filter((o) => bareLabel(o, LOOSE_MARK) === NEVER_EFFORT).map((o) => refused(o, REASON_NEVER));
  if (never.length) return never;
  const worded = marks.filter((o) => typeof o.label !== 'string' || !MARK.test(o.label)).map((o) => refused(o, REASON_FORM));
  if (worded.length) return worded;
  if (besideFamily) return marks.map((o) => refused(o, REASON_FAMILY_FIRST));
  return marks.slice(1).map((o) => refused(o, REASON_ONE_EFFORT));
}

/** The raise question: one mark, never on a pair at the effort never marked (a pair on Haiku may carry it). */
function pairRule(marks) {
  const never = marks.filter((o) => bareLabel(o).endsWith(` · ${NEVER_EFFORT}`)).map((o) => refused(o, REASON_NEVER));
  return never.length ? never : marks.slice(1).map((o) => refused(o, REASON_ONLY_MODEL));
}

/**
 * The questions of the call that may carry marks, each with what it counts as a mark and its rule: the family questions, the
 * effort questions and the question that raises a role's choice.
 */
function modelQuestions(questions) {
  const kinds = new Map();
  const families = questions.filter((q) => optionsAre(q, FAMILIES, { count: MODEL_OPTIONS }));
  families.forEach((q) => kinds.set(q, { isMarked: marked, rule: familyRule }));
  questions
    .filter((q) => optionsAre(q, EFFORTS, { mark: LOOSE_MARK, count: MODEL_OPTIONS }))
    .forEach((q) => kinds.set(q, { isMarked: looselyMarked, rule: (marks) => effortRule(marks, families.length > 0) }));
  questions.filter((q) => optionsAre(q, PAIRS)).forEach((q) => kinds.set(q, { isMarked: marked, rule: pairRule }));
  return kinds;
}

/** The first option marked where no mark is allowed, with why; null when there is none. */
function markedOption(questions) {
  if (!Array.isArray(questions)) return null;
  const valid = questions.filter((q) => q && Array.isArray(q.options));
  const kinds = modelQuestions(valid);
  for (const q of valid) {
    // A model question carries the marks its rule allows; any other question marks none.
    const kind = kinds.get(q) || { isMarked: marked, rule: (marks) => marks.map((o) => refused(o, REASON_ONLY_MODEL)) };
    const excess = kind.rule(q.options.filter((o) => o && kind.isMarked(o)));
    if (excess.length) return excess[0];
  }
  return null;
}

const optionText = (option) => (typeof option.label === 'string' ? option.label : String(option.description));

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
  const found = markedOption(input.tool_input.questions);
  if (!found || !ownsRun(cwd, sessionId)) {
    quiet();
    return;
  }

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: `Uroboros: the option "${optionText(found.option)}" is marked as recommended, suggested, preferred or default. ${found.reason}`,
      },
    })
  );
  process.exit(0);
});
