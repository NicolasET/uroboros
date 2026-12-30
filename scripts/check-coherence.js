#!/usr/bin/env node
// Coherence check for the Uroboros repository (AGENTS.md, "How a change is
// made", step 5). Every rule is derived from the files themselves — no list
// of names is copied here, so the check cannot drift from what it checks.
// Node standard library only. Exits 1 and lists every failure, else exits 0.

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REPORT_NAMES = ['LOOP-REVIEW-FINDINGS', 'LOOP-REFUTER-RESULTS', 'IMPLEMENTER-REPORT', 'ACCEPTANCE-REPORT', 'VERIFIER-REPORT', 'PRUNE-MAKER-REPORT', 'PRUNE-CHECKER-REPORT'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const ROLES = ['reviewer', 'implementer', 'verifier'];

// ---------------------------------------------------------------- files

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    // A folder with its own `.git` is another checkout — a linked worktree
    // under `.claude/worktrees/` — and is checked from inside itself.
    if (entry.isDirectory() && fs.existsSync(path.join(full, '.git'))) continue;
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const ALL_FILES = walk(ROOT);
const rel = (file) => path.relative(ROOT, file).split(path.sep).join('/');
const read = (file) => fs.readFileSync(file, 'utf8');

/** Markdown the plugin and its maintainers read. */
function pluginMarkdown() {
  return ALL_FILES.filter((f) => f.endsWith('.md'));
}

/** The role files — each the whole of what one subagent reads: `references/<role>-instructions.md`. */
function roleFiles() {
  return ALL_FILES.map(rel).filter((f) => /^references\/[\w-]+-instructions\.md$/.test(f)).sort();
}

/** The skills' entry files: `skills/<name>/SKILL.md`. */
function skillFiles() {
  return ALL_FILES.map(rel).filter((f) => /^skills\/[\w-]+\/SKILL\.md$/.test(f)).sort();
}

// ---------------------------------------------------------------- checks

/** Every repository path a markdown file cites exists. CHANGELOG is history: it may name files since renamed. */
function checkCitedPaths() {
  const failures = [];
  const cited = /(?<![\w./-])(?:\.\/)?((?:references|agents|hooks|skills|scripts|\.claude-plugin)\/[\w./-]*)/g;
  for (const file of pluginMarkdown()) {
    if (rel(file) === 'CHANGELOG.md') continue;
    const text = read(file).replace(/\$\{CLAUDE_PLUGIN_ROOT\}\//g, ' ');
    text.split(/\r?\n/).forEach((line, i) => {
      for (const match of line.matchAll(cited)) {
        const after = line.slice(match.index + match[0].length);
        if (/^[<{*]/.test(after)) continue; // a template: model-guides/<family>-<version>.md
        const target = match[1].replace(/[.,:]+$/, '');
        if (!fs.existsSync(path.join(ROOT, target))) failures.push(`${rel(file)}:${i + 1} cites ${target}, which does not exist`);
      }
    });
  }
  return failures;
}

/** The frontmatter block of an agent file, or null when it has none. */
function agentFrontmatter(role) {
  const file = path.join(ROOT, 'agents', `uroboros-${role}.md`);
  if (!fs.existsSync(file)) return null;
  const parts = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(read(file));
  return parts ? parts[1] : null;
}

const frontmatterField = (frontmatter, key) => (new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(frontmatter) || [])[1];

const MODEL_PROTOCOL = path.join(ROOT, 'references', 'model-protocol.md');
const tableCells = (line) => line.split('|').slice(1, -1).map((c) => c.trim().toLowerCase());
const unstar = (cell) => cell.replace(/\*$/, '');

/** The first table of `file` (the model protocol by default) whose header reads `| <first> | 1 | 2 | … |` — a column per level: its levels and body rows. */
function protocolTable(first, file = MODEL_PROTOCOL) {
  const lines = read(file).split(/\r?\n/);
  const header = lines.findIndex((line) => {
    const cells = tableCells(line);
    return line.startsWith('|') && cells[0] === first.toLowerCase() && cells.length > 1 && cells.slice(1).every((c) => /^\d+$/.test(c));
  });
  if (header < 0) return null;
  const body = [];
  for (let j = header + 2; j < lines.length && lines[j].startsWith('|'); j++) body.push(tableCells(lines[j]));
  return { columns: tableCells(lines[header]).slice(1), body };
}

/**
 * The ladder of Recommended choices — header `| Role · family | 1 | … |`, each row `<Role> · <Family>` (or `Every role · <Family>`)
 * and an effort per level, `*` marking a measured rung: { levels: ['1', …], rungs: Map('<role> · <family>' → { [level]: effort }) },
 * all lower case.
 */
function ladder() {
  const table = protocolTable('Role · family');
  if (!table || !table.body.length) return null;
  const rungs = new Map(table.body.map((row) => [row[0], Object.fromEntries(table.columns.map((level, k) => [level, unstar(row[k + 1] || '')]))]));
  return { levels: table.columns, rungs };
}

/** The family marked per role and level — header `| Role | 1 | … |`, a row may name several roles: Map(role → { [level]: family }). */
function markedFamilies() {
  const table = protocolTable('Role');
  if (!table || !table.body.length) return null;
  const marked = new Map();
  for (const row of table.body) {
    const byLevel = Object.fromEntries(table.columns.map((level, k) => [level, unstar(row[k + 1] || '')]));
    row[0].split(/\s*,\s*/).forEach((role) => marked.set(role, byLevel));
  }
  return { levels: table.columns, marked };
}

/** A role's rung on a family at a level: its own row, else the row every role shares. */
const rung = (rungs, role, family, level) => (rungs.get(`${role} · ${family}`) || rungs.get(`every role · ${family}`) || {})[level];

/** The level the agents' frontmatter repeats, as the model protocol's fallback names it: "frontmatter repeats its role's mark at level <n>". */
function frontmatterLevel() {
  const m = /frontmatter repeats its role's mark at level (\d+)/.exec(read(MODEL_PROTOCOL));
  return m ? m[1] : null;
}

/** The ladder and the marked families, or the failure that stops a check that needs them. */
function recommendedOrFailure() {
  const steps = ladder();
  if (!steps) return { failure: 'references/model-protocol.md: no Recommended choices ladder (| Role · family | 1 | … | with an effort per level) found' };
  const families = markedFamilies();
  if (!families) return { failure: 'references/model-protocol.md: no table of the family marked (| Role | 1 | … | with a family per level) found' };
  return { steps, families };
}

/** The roles the model protocol names ("Each role — refuter, reviewer, … — runs on"), lower case. */
function protocolRoles() {
  const m = /Each role — ([^—]+) — runs on/.exec(read(MODEL_PROTOCOL));
  return m ? m[1].split(/\s*,\s*/).map((role) => role.trim().toLowerCase()) : null;
}

/** The families the family question offers ("question 1 = the model family (options: Fable, Opus, … —"), lower case. */
function protocolFamilies() {
  const m = /question 1 = the model family \(options: ([A-Za-z, ]+?) —/.exec(read(MODEL_PROTOCOL));
  return m ? m[1].split(/\s*,\s*/).map((family) => family.trim().toLowerCase()) : null;
}

/**
 * Every role the model protocol names has a rung for every family the question offers, at every level — its own row or the row
 * every role shares — and a row in the table of the family marked; both tables have the same levels.
 */
function checkLadderComplete() {
  const { steps, families, failure } = recommendedOrFailure();
  if (failure) return [failure];
  const roles = protocolRoles();
  if (!roles) return ['references/model-protocol.md: no list of roles found ("Each role — <roles> — runs on")'];
  const offered = protocolFamilies();
  if (!offered) return ['references/model-protocol.md: no list of the families the question offers found ("(options: <families> —")'];
  const failures = [];
  if (steps.levels.join() !== families.levels.join()) {
    failures.push(`references/model-protocol.md: the ladder's levels (${steps.levels.join(', ')}) differ from the family table's (${families.levels.join(', ')})`);
  }
  for (const role of roles) {
    if (!families.marked.has(role)) failures.push(`references/model-protocol.md: the table of the family marked has no row for the ${role}`);
    for (const family of offered) {
      for (const level of steps.levels) {
        if (!rung(steps.rungs, role, family, level)) failures.push(`references/model-protocol.md: the ladder has no rung for the ${role} on ${family} at level ${level}`);
      }
    }
  }
  return failures;
}

/** The README's copies of the ladder and of the table of the family marked are the model protocol's, cell for cell. */
function checkReadmeTables() {
  const readme = path.join(ROOT, 'README.md');
  const failures = [];
  for (const [first, name] of [['Role · family', 'the ladder'], ['Role', 'the table of the family marked']]) {
    const own = protocolTable(first);
    if (!own) continue; // reported by the checks that read the protocol
    const copy = protocolTable(first, readme);
    if (!copy) {
      failures.push(`README.md: no copy of ${name} (| ${first} | 1 | … |) found`);
      continue;
    }
    const rows = (table) => [table.columns.join(' | '), ...table.body.map((row) => row.join(' | '))];
    const [ours, theirs] = [rows(own), rows(copy)];
    for (let k = 0; k < Math.max(ours.length, theirs.length); k++) {
      if (ours[k] !== theirs[k]) failures.push(`README.md: ${name}, row ${k}, reads "${theirs[k] || '(missing)'}"; the model protocol's reads "${ours[k] || '(missing)'}"`);
    }
  }
  return failures;
}

/**
 * The family and the effort never marked, as AGENTS.md invariant 6 names them ("<Family> is never marked as a family and `<effort>`
 * never is"), so the check reads the rule from the invariant instead of copying it.
 */
function neverMarked() {
  const m = /([A-Z][a-z]+) is never marked as a family and `([a-z]+)` never is/.exec(read(path.join(ROOT, 'AGENTS.md')));
  return m ? { family: m[1].toLowerCase(), effort: m[2] } : null;
}

/** No marked family is the one AGENTS.md invariant 6 never marks, and no rung is the effort it never marks or one that does not exist. */
function checkNeverMarked() {
  const { steps, families, failure } = recommendedOrFailure();
  if (failure) return [failure];
  const never = neverMarked();
  if (!never) return ['AGENTS.md: invariant 6 does not name what the model questions never mark ("<Family> is never marked as a family and `<effort>` never is")'];
  const failures = [];
  for (const [role, byLevel] of families.marked) {
    for (const [level, family] of Object.entries(byLevel)) {
      if (family === never.family) failures.push(`references/model-protocol.md: Recommended choices marks ${family} for the ${role} at level ${level}; AGENTS.md invariant 6 never marks it`);
      if (!rung(steps.rungs, role, family, level)) failures.push(`references/model-protocol.md: Recommended choices marks ${family} for the ${role} at level ${level}, and the ladder has no rung for it`);
    }
  }
  for (const [row, byLevel] of steps.rungs) {
    for (const [level, effort] of Object.entries(byLevel)) {
      if (effort === never.effort) failures.push(`references/model-protocol.md: the ladder's rung for ${row} at level ${level} is ${effort}; AGENTS.md invariant 6 never marks it`);
      if (!EFFORTS.includes(effort)) failures.push(`references/model-protocol.md: the ladder's rung for ${row} at level ${level} is ${effort}; the efforts are ${EFFORTS.join(', ')}`);
    }
  }
  return failures;
}

/**
 * Each agent's frontmatter repeats its role's mark — the family marked and that family's rung — at the level the model protocol
 * names; it runs only when a dispatch carries no model (model protocol, When `AskUserQuestion` is unavailable).
 */
function checkAgentDefaults() {
  const { steps, families, failure } = recommendedOrFailure();
  if (failure) return [failure];
  const level = frontmatterLevel();
  if (!level) return ["references/model-protocol.md: the fallback does not name the level the agents' frontmatter repeats (\"… mark at level <n>\")"];
  if (!steps.levels.includes(level) || !families.levels.includes(level)) return [`references/model-protocol.md: the frontmatter level ${level} is not a level of Recommended choices (${steps.levels.join(', ')})`];
  const failures = [];
  for (const role of ROLES) {
    const frontmatter = agentFrontmatter(role);
    if (!frontmatter) continue; // reported by checkAgents
    const family = (families.marked.get(role) || {})[level];
    const effort = family && rung(steps.rungs, role, family, level);
    if (!family || !effort) {
      failures.push(`references/model-protocol.md: Recommended choices has no mark for the ${role} at level ${level}`);
      continue;
    }
    const model = frontmatterField(frontmatter, 'model');
    const given = frontmatterField(frontmatter, 'effort');
    if (model !== family || given !== effort) {
      failures.push(`agents: uroboros-${role}.md is ${model}/${given}; its mark at level ${level} is ${family}/${effort}`);
    }
  }
  return failures;
}

/**
 * One agent per role, and nothing else: effort is passed on each dispatch, so no per-effort variant exists.
 * Each agent is a thin pointer to its role file — its frontmatter names it and repeats its role's recommended model and effort,
 * and its body sends the subagent to the `INSTRUCTIONS:` line instead of carrying rules of its own.
 */
function checkAgents() {
  const failures = [];
  const expected = new Set(ROLES.map((role) => `uroboros-${role}.md`));
  const found = ALL_FILES.filter((f) => rel(f).startsWith('agents/') && f.endsWith('.md'));
  for (const file of found) {
    if (!expected.has(path.basename(file))) failures.push(`agents: ${rel(file)} is not one of ${[...expected].join(', ')}`);
  }
  for (const role of ROLES) {
    const file = path.join(ROOT, 'agents', `uroboros-${role}.md`);
    if (!fs.existsSync(file)) {
      failures.push(`agents: uroboros-${role}.md is missing`);
      continue;
    }
    const parts = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(read(file));
    if (!parts) {
      failures.push(`agents: uroboros-${role}.md has no frontmatter`);
      continue;
    }
    const [, frontmatter, body] = parts;
    const field = (key) => frontmatterField(frontmatter, key);
    if (field('name') !== `uroboros-${role}`) failures.push(`agents: uroboros-${role}.md is named ${field('name')}`);
    if (!field('model')) failures.push(`agents: uroboros-${role}.md sets no default model`);
    if (!EFFORTS.includes(field('effort'))) failures.push(`agents: uroboros-${role}.md has effort ${field('effort')}; expected one of ${EFFORTS.join(', ')}`);
    if (!body.includes('INSTRUCTIONS:')) failures.push(`agents: uroboros-${role}.md does not point to its INSTRUCTIONS: line`);
    if (body.trim().split(/\r?\n/).length > 3) failures.push(`agents: uroboros-${role}.md carries more than a pointer — role rules live in references/${role}-instructions.md`);
  }
  return failures;
}

/**
 * Every role contract carries the same *Cite, do not paste* line, word for word (model protocol, Short reports):
 * a role subagent reads only its own instructions file, so the rule is copied into each and kept alike here.
 */
function checkCiteRule() {
  const marker = '**Cite, do not paste.**';
  const failures = [];
  const lines = new Map();
  if (!roleFiles().length) return ['references: no role file (<role>-instructions.md) found'];
  for (const file of roleFiles()) {
    const found = read(path.join(ROOT, file)).split(/\r?\n/).filter((l) => l.includes(marker));
    if (found.length !== 1) failures.push(`${file} has ${found.length} "${marker}" lines; expected 1`);
    else lines.set(file, found[0].slice(found[0].indexOf(marker)).trim());
  }
  const distinct = new Set(lines.values());
  if (distinct.size > 1) failures.push(`the "${marker}" line differs between ${[...lines.keys()].join(', ')}`);
  return failures;
}

/**
 * Every role file that names *Tests that prove nothing new* carries the same sentence, word for word: a maker avoids or
 * lists what a checker reports, and each reads only its own instructions file. A maker never carries it alone.
 */
function checkSurplusTestRule() {
  const marker = '**Tests that prove nothing new.**';
  const failures = [];
  const sentences = new Map();
  const carriers = roleFiles().filter((file) => read(path.join(ROOT, file)).includes(marker));
  if (carriers.length < 2) failures.push(`"${marker}" is in ${carriers.length} role file(s); a maker and its checker both carry it`);
  for (const file of carriers) {
    const text = read(path.join(ROOT, file));
    const starts = text.split(marker).length - 1;
    const end = text.indexOf('guarantees.', text.indexOf(marker));
    if (starts !== 1 || end === -1) failures.push(`${file} has ${starts} "${marker}" sentences ending in "guarantees."; expected 1`);
    else sentences.set(file, text.slice(text.indexOf(marker), end + 'guarantees.'.length));
  }
  if (new Set(sentences.values()).size > 1) failures.push(`the "${marker}" sentence differs between ${[...sentences.keys()].join(', ')}`);
  return failures;
}

/**
 * A sentence that starts with `marker` and ends with `end` is the same, word for word, in every role file that carries it, and at
 * least two do: a role subagent reads only its own instructions file, so such a sentence is copied into each and kept alike here.
 */
function sharedSentence(marker, end) {
  const failures = [];
  const sentences = new Map();
  const carriers = roleFiles().filter((file) => read(path.join(ROOT, file)).includes(marker));
  if (carriers.length < 2) failures.push(`"${marker}" is in ${carriers.length} role file(s); every role it binds carries it`);
  for (const file of carriers) {
    const text = read(path.join(ROOT, file));
    const starts = text.split(marker).length - 1;
    const stop = text.indexOf(end, text.indexOf(marker));
    if (starts !== 1 || stop === -1) failures.push(`${file} has ${starts} "${marker}" sentences ending in "${end}"; expected 1`);
    else sentences.set(file, text.slice(text.indexOf(marker), stop + end.length));
  }
  if (new Set(sentences.values()).size > 1) failures.push(`the "${marker}" sentence differs between ${[...sentences.keys()].join(', ')}`);
  return failures;
}

/** The roles that run the project's commands are told the same thing about the run's temporary folder (loop protocol, The run's temporary folder). */
const checkTempFolderRule = () => sharedSentence("**The run's temporary folder.**", 'Never delete the folder itself.');

/** The roles that write tests are told the same thing about what a test leaves outside the project. */
const checkNothingLeftRule = () => sharedSentence('**Nothing left behind.**', 'filling the disk.');

/** The reviewer, who chooses what to break, and the prune maker, who breaks it, mean the same by a mutation. */
const checkMutationSentence = () => sharedSentence('A mutation is the smallest change', 'which tests notice.');

/** Keys of the report templates whose value is an enum `<a | b>`, with the union of their values. */
function reportEnums() {
  const enums = new Map();
  for (const file of pluginMarkdown()) {
    for (const block of read(file).split('```').filter((_, i) => i % 2 === 1)) {
      const lines = block.split(/\r?\n/).filter((l) => l.trim());
      if (!lines.length || !REPORT_NAMES.includes(lines[0].trim())) continue;
      for (const line of lines.slice(1)) {
        const m = /^\s*(?:-\s*)?([a-z_]+):\s*<([^<>]+)>\s*$/.exec(line);
        if (!m || !m[2].includes('|')) continue;
        const values = m[2].split('|').map((v) => v.trim());
        if (!values.every((v) => /^[\w -]+$/.test(v))) continue;
        if (!enums.has(m[1])) enums.set(m[1], new Set());
        values.forEach((v) => enums.get(m[1]).add(v));
      }
    }
  }
  return enums;
}

/** Every `key: value` the prompts cite for a report key with an enum uses one of that enum's values. */
function checkReportValues() {
  const failures = [];
  const enums = reportEnums();
  if (!enums.size) return ['report templates: no enum found — the template parser no longer matches the role files'];
  for (const file of pluginMarkdown().filter((f) => /^(skills|references)\//.test(rel(f)))) {
    read(file).split(/\r?\n/).forEach((line, i) => {
      for (const m of line.matchAll(/`([a-z_]+):\s*([^`]+)`/g)) {
        const [, key, raw] = m;
        const value = raw.trim();
        if (!enums.has(key) || /^["'<]/.test(value)) continue;
        if (!enums.get(key).has(value)) failures.push(`${rel(file)}:${i + 1} cites \`${key}: ${value}\`; the report templates allow ${[...enums.get(key)].join(' | ')}`);
      }
    });
  }
  return failures;
}

/** Every JSON file parses. */
function checkJson() {
  const failures = [];
  for (const file of ALL_FILES.filter((f) => f.endsWith('.json'))) {
    try {
      JSON.parse(read(file));
    } catch (err) {
      failures.push(`${rel(file)} does not parse: ${err.message}`);
    }
  }
  return failures;
}

/** Every hook script, and every script a run executes or a hook loads, passes `node --check`. */
function checkHookSyntax() {
  const failures = [];
  for (const file of ALL_FILES.filter((f) => /^(hooks|scripts)\//.test(rel(f)) && f.endsWith('.js'))) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (result.status !== 0) failures.push(`${rel(file)} fails node --check: ${(result.stderr || '').trim().split(/\r?\n/)[0]}`);
  }
  return failures;
}

/** Every script `hooks/hooks.json` runs exists: a hook whose file is missing fails on every event it is registered for. */
function checkHookCommands() {
  const failures = [];
  const config = read(path.join(ROOT, 'hooks', 'hooks.json'));
  const scripts = [...config.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+)/g)].map((m) => m[1]);
  if (!scripts.length) return ['hooks/hooks.json names no script under ${CLAUDE_PLUGIN_ROOT} — the parser no longer matches it'];
  for (const script of new Set(scripts)) {
    if (!fs.existsSync(path.join(ROOT, script))) failures.push(`hooks/hooks.json runs ${script}, which does not exist`);
  }
  return failures;
}

/** The manifest version is the CHANGELOG's latest section. */
function checkVersion() {
  const version = JSON.parse(read(path.join(ROOT, '.claude-plugin', 'plugin.json'))).version;
  const latest = /^## (\d+\.\d+\.\d+)\b/m.exec(read(path.join(ROOT, 'CHANGELOG.md')));
  if (!latest) return ['CHANGELOG.md has no "## x.y.z" section'];
  return latest[1] === version ? [] : [`plugin.json is ${version} but the latest CHANGELOG section is ${latest[1]}`];
}

/** Every flag of each skill's flag table is in that skill's argument-hint and in a flags table of the README. */
function checkFlags() {
  const failures = [];
  const readme = read(path.join(ROOT, 'README.md'));
  if (!skillFiles().length) return ['skills: no SKILL.md found'];
  for (const file of skillFiles()) {
    const skill = read(path.join(ROOT, file));
    const hint = (/^argument-hint:\s*(.*)$/m.exec(skill) || [])[1] || '';
    // A row may name several flags in its first cell: `--reviewer=`, `--implementer=` …
    const flags = [...skill.matchAll(/^\|\s*(`--[^|]*)\|/gm)].flatMap((row) => [...row[1].matchAll(/`(--[a-z-]+)/g)].map((m) => m[1]));
    if (!flags.length) {
      failures.push(`${file}: no flag table found`);
      continue;
    }
    for (const flag of new Set(flags)) {
      if (!hint.includes(flag)) failures.push(`${file}: flag ${flag} is missing from argument-hint`);
      if (!new RegExp(`^\\|\\s*\`${flag}`, 'm').test(readme)) failures.push(`README.md: flag ${flag} of ${file} is missing from the flags tables`);
    }
  }
  return failures;
}

/**
 * Every marker mode a prompt writes — `{"mode": "<mode>", …` in a skill or a protocol — is one the Stop hook keeps alive and the
 * SessionStart hook resumes: a mode a hook does not know is a run that stops at the first turn end and loses its rules at a compaction.
 */
function checkMarkerModes() {
  const failures = [];
  const modes = new Map();
  for (const file of pluginMarkdown().filter((f) => /^(skills|references)\//.test(rel(f)))) {
    for (const m of read(file).matchAll(/\{"mode":\s*"([a-z-]+)"/g)) if (!modes.has(m[1])) modes.set(m[1], rel(file));
  }
  if (!modes.size) return ['no marker found in the prompts ({"mode": "<mode>", …}) — the parser no longer matches them'];
  for (const hook of ['goal-gate.js', 'resume-context.js']) {
    const source = read(path.join(ROOT, 'hooks', hook));
    for (const [mode, file] of modes) {
      if (!source.includes(`run.mode === '${mode}'`)) failures.push(`hooks/${hook} does not know the marker mode "${mode}" that ${file} writes`);
    }
  }
  return failures;
}

/**
 * Every value the prompts give the state file's `LOOP REPORT` line is one the hooks read (hooks/close-check.js): a value they do not
 * know leaves a closed run whose report is owed looking like one that is over.
 */
function checkLoopReportValues() {
  const { reportState } = require(path.join(ROOT, 'hooks', 'close-check.js'));
  const failures = [];
  let found = 0;
  for (const file of pluginMarkdown().filter((f) => /^(skills|references)\//.test(rel(f)))) {
    read(file).split(/\r?\n/).forEach((line, i) => {
      for (const m of line.matchAll(/LOOP REPORT: [^`<]*/g)) {
        found += 1;
        if (!reportState(m[0])) failures.push(`${rel(file)}:${i + 1} writes "${m[0].trim()}", which hooks/close-check.js does not read`);
      }
    });
  }
  return found ? failures : ['no `LOOP REPORT: <value>` found in the prompts — the parser no longer matches them'];
}

/**
 * Every skill carries *The user's language*, and the sentence that says where `LANGUAGE` comes from is the same in all of them,
 * word for word: each orchestrator reads only its own `SKILL.md`, so the order is copied into each and kept alike here.
 */
function checkLanguageOrder() {
  const start = '`LANGUAGE` is, in this order:';
  const failures = [];
  const sentences = new Map();
  if (!skillFiles().length) return ['skills: no SKILL.md found'];
  for (const file of skillFiles()) {
    const text = read(path.join(ROOT, file));
    if (!text.includes("\n## The user's language\n")) failures.push(`${file} has no "The user's language" section`);
    const found = text.split(/\r?\n/).filter((l) => l.startsWith(start));
    if (found.length !== 1) failures.push(`${file} has ${found.length} "${start}" lines; expected 1`);
    else sentences.set(file, found[0].trim());
  }
  if (new Set(sentences.values()).size > 1) failures.push(`the "${start}" line differs between ${[...sentences.keys()].join(', ')}`);
  return failures;
}

/**
 * Every record a role file names between backticks — an input of its prompt (`STATE_FILE`), a line of the state file (`ROUND GATE`),
 * a section of it (`### Red first`) — is named by a skill or a protocol, which is what passes or writes it: a record renamed on one
 * side leaves a subagent looking for something nobody gives it. A name with a `<` in it is a template the role itself fills.
 */
function checkRoleRecords() {
  const failures = [];
  const given = ALL_FILES.filter((f) => /^(skills\/|references\/)/.test(rel(f)) && f.endsWith('.md') && !roleFiles().includes(rel(f))).map(read).join('\n');
  let found = 0;
  for (const file of roleFiles()) {
    const named = new Set([...read(path.join(ROOT, file)).matchAll(/`(#{2,3} [A-Z][^`<]*|[A-Z]{2,}(?:[ _][A-Z]+)*)`/g)].map((m) => m[1]));
    found += named.size;
    for (const name of named) if (!given.includes(name)) failures.push(`${file} reads \`${name}\`, which no skill or protocol names`);
  }
  return found ? failures : ['no record found in the role files — the parser no longer matches them'];
}

// Tokens per byte of `skills/run/SKILL.md`, as the maintainer counted it with the models' tokenizer: 4,917 tokens in 14,333 bytes
// (CHANGELOG 1.3.0) and 4,985 in 14,518 (1.7.2). The larger of the two, so the estimate errs toward failing.
const TOKENS_PER_BYTE = 4985 / 14518;

/**
 * Each `SKILL.md` fits the limit AGENTS.md gives ("stays under <n> tokens"): Claude Code keeps only that much of a skill after a
 * compaction, so what is past it is lost when the orchestrator needs it most. An estimate by size; the tokenizer has the last word.
 */
function checkSkillSize() {
  const limit = /stays under ([\d,]+) tokens/.exec(read(path.join(ROOT, 'AGENTS.md')));
  if (!limit) return ['AGENTS.md does not give the size a SKILL.md stays under ("stays under <n> tokens")'];
  const max = Number(limit[1].replace(/,/g, ''));
  const failures = [];
  for (const file of skillFiles()) {
    const bytes = fs.statSync(path.join(ROOT, file)).size;
    const tokens = Math.ceil(bytes * TOKENS_PER_BYTE);
    if (tokens >= max) failures.push(`${file} is ${bytes} bytes, about ${tokens} tokens; AGENTS.md keeps a SKILL.md under ${max} — move what one stage needs to its protocol`);
  }
  return failures;
}

// ---------------------------------------------------------------- main

const CHECKS = [
  ['cited paths exist', checkCitedPaths],
  ['one thin agent per role', checkAgents],
  ['agent frontmatter matches its mark in Recommended choices', checkAgentDefaults],
  ['Recommended choices marks nothing invariant 6 never marks', checkNeverMarked],
  ['the ladder has a rung for every role, family and level', checkLadderComplete],
  ["the README's ladder and family table match the model protocol", checkReadmeTables],
  ['report values match the templates', checkReportValues],
  ['one cite rule in every role contract', checkCiteRule],
  ['one surplus-test sentence in the role contracts that carry it', checkSurplusTestRule],
  ['every record a role reads is one a protocol names', checkRoleRecords],
  ['one temporary-folder sentence in the role contracts that carry it', checkTempFolderRule],
  ['one nothing-left-behind sentence in the role contracts that carry it', checkNothingLeftRule],
  ['one mutation sentence in the role contracts that carry it', checkMutationSentence],
  ['JSON parses', checkJson],
  ['hooks and scripts pass node --check', checkHookSyntax],
  ['hooks.json runs scripts that exist', checkHookCommands],
  ['plugin.json matches CHANGELOG', checkVersion],
  ['flags are documented', checkFlags],
  ['hooks know every marker mode', checkMarkerModes],
  ['hooks read every LOOP REPORT value', checkLoopReportValues],
  ['one LANGUAGE order in every skill', checkLanguageOrder],
  ['each SKILL.md fits what is kept after a compaction', checkSkillSize],
];

let failed = 0;
for (const [name, check] of CHECKS) {
  const failures = check();
  if (failures.length) {
    failed += failures.length;
    console.log(`FAIL ${name}`);
    failures.forEach((f) => console.log(`  - ${f}`));
  } else {
    console.log(`ok   ${name}`);
  }
}
if (failed) {
  console.log(`\n${failed} failure(s).`);
  process.exit(1);
}
