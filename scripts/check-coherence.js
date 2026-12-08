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
const REPORT_NAMES = ['LOOP-REVIEW-FINDINGS', 'LOOP-REFUTER-RESULTS', 'IMPLEMENTER-REPORT', 'VERIFIER-REPORT'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const ROLES = ['reviewer', 'implementer', 'verifier'];

// ---------------------------------------------------------------- files

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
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

const FAMILY_EFFORT = /^([a-z]+),\s*([a-z]+)$/;

/**
 * The Recommended choices table of the model protocol — its header starts `| Role |` and every other cell reads `<Family>, <effort>`:
 * { columns: [type of work, …], rows: role → { [column]: { family, effort } } }, all lower case.
 */
function recommendedTable() {
  const lines = read(path.join(ROOT, 'references', 'model-protocol.md')).split(/\r?\n/);
  const cells = (line) => line.split('|').slice(1, -1).map((c) => c.trim().toLowerCase());
  for (let i = 0; i < lines.length - 2; i++) {
    if (!/^\|\s*Role\s*\|/.test(lines[i])) continue;
    const body = [];
    for (let j = i + 2; j < lines.length && lines[j].startsWith('|'); j++) body.push(cells(lines[j]));
    if (!body.length || !body.every((row) => row.length > 1 && row.slice(1).every((c) => FAMILY_EFFORT.test(c)))) continue;
    const columns = cells(lines[i]).slice(1);
    const rows = new Map(
      body.map((row) => [
        row[0],
        Object.fromEntries(
          columns.map((column, k) => {
            const [, family, effort] = FAMILY_EFFORT.exec(row[k + 1] || '') || [];
            return [column, { family, effort }];
          })
        ),
      ])
    );
    return { columns, rows };
  }
  return null;
}

/** The column the agents' frontmatter repeats, as the model protocol's fallback names it: "frontmatter repeats its role's cell under *<column>*". */
function frontmatterColumn() {
  const m = /frontmatter repeats its role's cell under \*([^*]+)\*/.exec(read(path.join(ROOT, 'references', 'model-protocol.md')));
  return m ? m[1].trim().toLowerCase() : null;
}

/** The table and the frontmatter column, or the failure that stops a check that needs them. */
function recommendedOrFailure() {
  const table = recommendedTable();
  if (!table) return { failure: 'references/model-protocol.md: no Recommended choices table (| Role | <type of work> … | with "<Family>, <effort>" cells) found' };
  return { table };
}

/**
 * The family and the effort no cell may mark, as AGENTS.md invariant 6 names them ("never <Family> and never `<effort>`"), so the
 * check reads the rule from the invariant instead of copying it.
 */
function neverMarked() {
  const m = /never ([A-Z][a-z]+) and never `([a-z]+)`/.exec(read(path.join(ROOT, 'AGENTS.md')));
  return m ? { family: m[1].toLowerCase(), effort: m[2] } : null;
}

/** No cell of Recommended choices marks the family or the effort AGENTS.md invariant 6 says is never marked (model protocol, Recommended choices). */
function checkNeverMarked() {
  const { table, failure } = recommendedOrFailure();
  if (failure) return [failure];
  const never = neverMarked();
  if (!never) return ['AGENTS.md: invariant 6 does not name what the model question never marks ("never <Family> and never `<effort>`")'];
  const failures = [];
  for (const [role, row] of table.rows) {
    for (const [col, cell] of Object.entries(row)) {
      if (cell.family === never.family) failures.push(`references/model-protocol.md: Recommended choices marks ${cell.family} for the ${role} (${col}); AGENTS.md invariant 6 never marks it`);
      if (cell.effort === never.effort) failures.push(`references/model-protocol.md: Recommended choices marks effort ${cell.effort} for the ${role} (${col}); AGENTS.md invariant 6 never marks it`);
      if (!EFFORTS.includes(cell.effort)) failures.push(`references/model-protocol.md: Recommended choices marks effort ${cell.effort} for the ${role} (${col}); the efforts are ${EFFORTS.join(', ')}`);
    }
  }
  return failures;
}

/**
 * Each agent's frontmatter repeats its role's cell of Recommended choices in the column the model protocol names — it runs only
 * when a dispatch carries no model (model protocol, When `AskUserQuestion` is unavailable).
 */
function checkAgentDefaults() {
  const { table, failure } = recommendedOrFailure();
  if (failure) return [failure];
  const column = frontmatterColumn();
  if (!column) return ["references/model-protocol.md: the fallback does not name the column the agents' frontmatter repeats (\"… cell under *<column>*\")"];
  if (!table.columns.includes(column)) return [`references/model-protocol.md: the frontmatter column "${column}" is not a column of Recommended choices (${table.columns.join(', ')})`];
  const failures = [];
  for (const role of ROLES) {
    const frontmatter = agentFrontmatter(role);
    if (!frontmatter) continue; // reported by checkAgents
    const cell = (table.rows.get(role) || {})[column];
    if (!cell) {
      failures.push(`references/model-protocol.md: Recommended choices has no row for the ${role}`);
      continue;
    }
    const model = frontmatterField(frontmatter, 'model');
    const effort = frontmatterField(frontmatter, 'effort');
    if (model !== cell.family || effort !== cell.effort) {
      failures.push(`agents: uroboros-${role}.md is ${model}/${effort}; its Recommended choices cell under ${column} is ${cell.family}/${cell.effort}`);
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
 * The four role contracts carry the same *Cite, do not paste* line, word for word (model protocol, Short reports):
 * a role subagent reads only its own instructions file, so the rule is copied into each and kept alike here.
 */
function checkCiteRule() {
  const marker = '**Cite, do not paste.**';
  const failures = [];
  const lines = new Map();
  for (const role of ['reviewer', 'refuter', 'implementer', 'verifier']) {
    const file = `references/${role}-instructions.md`;
    const found = read(path.join(ROOT, file)).split(/\r?\n/).filter((l) => l.includes(marker));
    if (found.length !== 1) failures.push(`${file} has ${found.length} "${marker}" lines; expected 1`);
    else lines.set(file, found[0].slice(found[0].indexOf(marker)).trim());
  }
  const distinct = new Set(lines.values());
  if (distinct.size > 1) failures.push(`the "${marker}" line differs between ${[...lines.keys()].join(', ')}`);
  return failures;
}

/** Keys of the four report templates whose value is an enum `<a | b>`, with the union of their values. */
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

/** Every hook script passes `node --check`. */
function checkHookSyntax() {
  const failures = [];
  for (const file of ALL_FILES.filter((f) => rel(f).startsWith('hooks/') && f.endsWith('.js'))) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (result.status !== 0) failures.push(`${rel(file)} fails node --check: ${(result.stderr || '').trim().split(/\r?\n/)[0]}`);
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

/** Every flag of the orchestrator's flag table is in its argument-hint and in the README's flag table. */
function checkFlags() {
  const failures = [];
  const skill = read(path.join(ROOT, 'skills', 'run', 'SKILL.md'));
  const readme = read(path.join(ROOT, 'README.md'));
  const hint = (/^argument-hint:\s*(.*)$/m.exec(skill) || [])[1] || '';
  // A row may name several flags in its first cell: `--reviewer=`, `--implementer=` …
  const flags = [...skill.matchAll(/^\|\s*(`--[^|]*)\|/gm)].flatMap((row) => [...row[1].matchAll(/`(--[a-z-]+)/g)].map((m) => m[1]));
  if (!flags.length) return ['skills/run/SKILL.md: no flag table found'];
  for (const flag of new Set(flags)) {
    if (!hint.includes(flag)) failures.push(`skills/run/SKILL.md: flag ${flag} is missing from argument-hint`);
    if (!new RegExp(`^\\|\\s*\`${flag}`, 'm').test(readme)) failures.push(`README.md: flag ${flag} is missing from the flags table`);
  }
  return failures;
}

// ---------------------------------------------------------------- main

const CHECKS = [
  ['cited paths exist', checkCitedPaths],
  ['one thin agent per role', checkAgents],
  ['agent frontmatter matches its Recommended choices cell', checkAgentDefaults],
  ['no Recommended choices cell marks what invariant 6 never marks', checkNeverMarked],
  ['report values match the templates', checkReportValues],
  ['one cite rule in the four role contracts', checkCiteRule],
  ['JSON parses', checkJson],
  ['hooks pass node --check', checkHookSyntax],
  ['plugin.json matches CHANGELOG', checkVersion],
  ['flags are documented', checkFlags],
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
