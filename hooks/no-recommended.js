#!/usr/bin/env node
// PreToolUse hook (matcher "AskUserQuestion") for Uroboros. The plugin never
// marks an option of a question about the product as recommended (AGENTS.md
// invariant 6), but AskUserQuestion's own tool description asks the model to add
// "(Recommended)" to the option it recommends. This hook refuses such a question
// in the session that owns a run — the active-run marker, or the intake draft's
// SESSION line before the marker exists — and tells the orchestrator to ask it
// again without the mark. The questions it lets through are the model and
// effort questions (model protocol, Recommended choices), known by their options:
// the family question marks one option, never Haiku; the effort question one per
// family, never max; the question that raises a role's choice (labels
// "<Family> · <effort>") one, never a pair at max. An effort mark worded otherwise
// than the protocol's form is refused with that form, so the right mark is kept.
// It emits nothing on ANY doubt: unreadable input, no run, another session's run.

'use strict';

const fs = require('fs');
const path = require('path');
const { readMarker } = require('./run-marker');

// A mark is a parenthesized or bracketed word meaning "recommended", "suggested",
// "preferred" or "default" in the languages the plugin's users write in, optionally
// followed by one word and the model families it is recommended with:
// "(recommended with Opus and Fable)". Only the mark form is matched, so a product
// that has "recommendations" can still be asked about.
const WORDS =
  'recommended|recommend|suggested|preferred|default|' +
  'recomendad[ao]s?|recomendable|sugerid[ao]s?|preferid[ao]s?|por defecto|predeterminad[ao]|' +
  'recommand[ée]e?s?|sugg[ée]r[ée]e?s?|par d[ée]faut|' +
  'empfohlen|voreingestellt|' +
  'consigliat[ao]|predefinit[ao]|' +
  'recomendad[ao]|padr[ãa]o';
const FAMILIES = ['fable', 'opus', 'sonnet', 'haiku'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const FAMILY = `(?:${FAMILIES.join('|')})`;
const WITH_FAMILIES = `(?:\\s+[^\\s()\\[\\]]+\\s+${FAMILY}(?:(?:\\s*,\\s*|\\s+)(?:[^\\s,()\\[\\]]+\\s+)?${FAMILY})*)?`;
const MARK = new RegExp(`[(\\[]\\s*(?:${WORDS})${WITH_FAMILIES}\\s*[)\\]]`, 'i');

// The raise question's options: "<Family> · <effort>".
const PAIRS = FAMILIES.flatMap((family) => EFFORTS.map((effort) => `${family} · ${effort}`));

function quiet() {
  process.exit(0);
}

function ownsRun(cwd, sessionId) {
  try {
    const run = readMarker(cwd);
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

// The family the family question never marks, and the effort no question marks (model protocol, Recommended choices).
const NEVER_FAMILY = 'haiku';
const NEVER_EFFORT = 'max';

// A parenthesized or bracketed text that starts with a word for "recommended" and goes on — read only to tell an effort
// question whose mark is worded otherwise than MARK reads ("(recomendado si eliges Opus o Fable)") from an ordinary question.
const LOOSE_MARK = new RegExp(`[(\\[]\\s*(?:${WORDS})(?:\\s[^()\\[\\]]*)?[)\\]]`, 'i');

const REASON_ONLY_MODEL =
  'A Uroboros run marks options only in the model and effort questions — one family, one effort per family, ' +
  "one option of the question that raises a role's choice — " +
  '(Question protocol, "No option is recommended"), ' +
  "even though AskUserQuestion's own description asks for it. Remove the mark and ask the same question again.";
const REASON_NEVER =
  'A Uroboros run never marks Haiku as a family, nor max as an effort or in a pair (model protocol, Recommended choices). ' +
  'Remove that mark and ask the same question again.';
const REASON_FORM =
  'The hook cannot read this mark. Write it as the model protocol says (Recommended choices, The mark\'s form): in ' +
  'parentheses, the word for "recommended", one linking word, then the families, with one linking word before the last — ' +
  '"medium (recommended with Opus and Fable)", "medium (recomendado con Opus y Fable)". Then ask the same questions again.';

const marked = (option) => [option.label, option.description].some((text) => typeof text === 'string' && MARK.test(text));

/** An option's label without the mark `mark` takes off, in lower case, with " · " spaced alike. */
const bareLabel = (option, mark = MARK) => option.label.replace(mark, '').trim().toLowerCase().replace(/\s*·\s*/g, ' · ');

/** Whether every option of the question is one of `names`, once `mark` is taken off its label. */
function optionsAre(question, names, mark = MARK) {
  const options = question && Array.isArray(question.options) ? question.options : [];
  return options.length > 0 && options.every((o) => o && typeof o.label === 'string' && names.includes(bareLabel(o, mark)));
}

/** The families a marked option's mark names, in order, a repeat kept ("(recommended with Opus and Fable)" → opus, fable). */
function markFamilies(option) {
  const mark = typeof option.label === 'string' ? MARK.exec(option.label) : null;
  return mark ? (mark[0].toLowerCase().match(new RegExp(FAMILY, 'g')) || []) : [];
}

/** A marked option, and why its mark is not allowed. */
const refused = (option, reason) => ({ option, reason });

// Each kind of model question has a rule: given its marked options, the marks it refuses.
/** The family question: one mark, never on the family the run never marks. */
function familyRule(marks) {
  const never = marks.filter((o) => bareLabel(o) === NEVER_FAMILY).map((o) => refused(o, REASON_NEVER));
  return never.length ? never : marks.slice(1).map((o) => refused(o, REASON_ONLY_MODEL));
}

/** The effort question: one effort per family — no family named twice, in one mark or across two — and never the effort never marked. */
function effortRule(marks) {
  const never = marks.filter((o) => bareLabel(o) === NEVER_EFFORT).map((o) => refused(o, REASON_NEVER));
  if (never.length) return never;
  const seen = new Set();
  return marks
    .filter((option) => {
      const families = markFamilies(option);
      const repeats = (marks.length > 1 && !families.length) || families.some((family, k) => seen.has(family) || families.indexOf(family) !== k);
      families.forEach((family) => seen.add(family));
      return repeats;
    })
    .map((o) => refused(o, REASON_ONLY_MODEL));
}

/** The raise question: one mark, never on a pair at the effort never marked (a pair on Haiku may carry it). */
function pairRule(marks) {
  const never = marks.filter((o) => bareLabel(o).endsWith(` · ${NEVER_EFFORT}`)).map((o) => refused(o, REASON_NEVER));
  return never.length ? never : marks.slice(1).map((o) => refused(o, REASON_ONLY_MODEL));
}

/**
 * The questions of the call that may carry marks, each with its rule: the family question and the effort question when the
 * call holds both, and the question that raises a role's choice.
 */
function modelQuestions(questions) {
  const rules = new Map();
  const families = questions.filter((q) => optionsAre(q, FAMILIES));
  const efforts = questions.filter((q) => optionsAre(q, EFFORTS));
  if (families.length && efforts.length) {
    families.forEach((q) => rules.set(q, familyRule));
    efforts.forEach((q) => rules.set(q, effortRule));
  }
  questions.filter((q) => optionsAre(q, PAIRS)).forEach((q) => rules.set(q, pairRule));
  return rules;
}

/**
 * Beside a family question, an effort question whose mark is worded otherwise than MARK reads: its options are efforts once
 * LOOSE_MARK is taken off, and one carries a mark MARK does not read. Its first such option; null when there is none.
 */
function misworded(questions) {
  if (!questions.some((q) => optionsAre(q, FAMILIES, LOOSE_MARK))) return null;
  for (const q of questions.filter((q) => optionsAre(q, EFFORTS, LOOSE_MARK))) {
    const option = q.options.find((o) => LOOSE_MARK.test(o.label) && !MARK.test(o.label));
    if (option) return refused(option, REASON_FORM);
  }
  return null;
}

/** The first option marked where no mark is allowed, with why; null when there is none. */
function markedOption(questions) {
  if (!Array.isArray(questions)) return null;
  const valid = questions.filter((q) => q && Array.isArray(q.options));
  const form = misworded(valid);
  if (form) return form;
  const rules = modelQuestions(valid);
  for (const q of valid) {
    const marks = q.options.filter((o) => o && marked(o));
    // A model question carries the marks its rule allows; any other question marks none.
    const excess = rules.has(q) ? rules.get(q)(marks) : marks.map((o) => refused(o, REASON_ONLY_MODEL));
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
