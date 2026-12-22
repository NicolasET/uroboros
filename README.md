# Uroboros

**Zero-inference loop engineering for Claude Code.**

You give one raw idea. Uroboros takes it to working code: it asks you every decision the idea leaves open, writes down what "done" means, has one agent build it, a second one review it, and a third one use the finished product to check it. Neither agent is ever allowed to guess a product or design decision.

How much of that runs depends on the size of the idea. Changing the color of a button does not go through the steps a new feature with its own data does. Nothing else needs to be installed in your project.

A second command, `/uroboros:prune`, goes the other way: it takes the tests a project already has and leaves fewer of them proving the same behaviors (*Pruning tests*, below).

> *The uroboros is the serpent that eats its own tail: a loop. This one also refuses to swallow assumptions.*

## Why

Coding agents are optimized to keep moving: they make "informed guesses," accept "reasonable defaults," and declare themselves done. That momentum is exactly how your idea drifts away from what gets built. Uroboros inverts the incentive:

- **Zero inference.** Any gap or ambiguity in scope, behavior, data, UX, or architecture becomes a question to you — never a silent assumption.
- **Questions you can actually answer.** Every question is self-contained: it tells you what is there today, why it matters, and offers the current value as an explicit option — never a bare internal id like "F17". No option about your product is ever marked as recommended; only the questions of which model and effort a role runs on mark options, with no word on why — that is explained once, below (*Which model the question marks*).
- **Maker/checker split.** The agent that produces something is never the one that judges it. A fresh-context reviewer audits every artifact ([the single most useful structural trick in a loop](https://addyosmani.com/blog/loop-engineering/)).
- **Done is proof, not a claim.** The orchestrator runs your project's own checks — its tests, linter, and type checker or build — as a hard gate; a check weakened to pass it is restored, never accepted; and a verifier then uses the built product, criterion by criterion. The reviewer's `CLEAN` requires evidence per criterion: "found nothing to flag" is not a pass.
- **Proportional.** The run sizes your idea as small, medium, large or very large and tells you which; the size sets which steps run. You can correct it.
- **Fewer questions, none assumed.** A decision that surfaces in several places is asked once; a family of edge cases is asked as one rule first; what an earlier answer already settles is fixed citing that answer; and before any question reaches you, a second checker tries to answer it from what is already recorded. Every decision still comes from you.
- **The repo remembers.** A per-feature `loop-state.md` records every finding, resolution, accepted risk and gate result, so an interrupted run resumes instead of restarting, and later runs never ask again what you already decided.
- **Your words stay on your machine.** What you type — the idea, your messages, your answers — is kept inside `.git`, never in a file of the project. The files a teammate can see hold the decisions, restated.

## What's inside

| Component | Role |
|---|---|
| `/uroboros:run` (skill) | **The orchestrator.** Intake, the artifacts, every dispatch, the final Loop Report. The only agent that talks to you. You start it; Claude invokes it itself only in a session the plugin started for one part of a split idea (below). |
| `/uroboros:prune` (skill) | **The orchestrator of a prune.** Has the tests of one folder or package listed and checked, asks you once, and removes only the ones whose proof holds. It changes tests only. You start it, by typing it or by asking for a prune. |
| `uroboros-reviewer` (subagent) | **The checker.** Fresh context, read-only. Audits `goal.md`, the plan and the code; `CLEAN` requires evidence. The same agent also runs as the **refuter**, which tries to answer each question from the record before it reaches you. In a prune it checks the list and then what was applied. |
| `uroboros-implementer` (subagent) | **The maker.** Fresh context, write-capable. Builds what the criteria ask and nothing else, declares anything visible it had to add that nobody asked for, and reports ambiguities instead of guessing. Before any code, a separate dispatch of it writes each criterion's test and builds nothing; the one that builds cannot edit those tests. In a prune it lists the candidates and applies the ones you approved. |
| `uroboros-verifier` (subagent) | **The checker that uses the product.** Runs commands and drives a browser but never edits the project. Starts the product on local hosts, calls its API or CLI and drives its UI, criterion by criterion, then probes each rule, error and edge, with evidence. |
| `references/` | The protocol of each stage and the instructions of each role, read only when its moment arrives, which keeps the always-loaded skill short. |
| `hooks/goal-gate.js` | **Keeps a run alive.** A Stop hook: while `.uroboros/active-run.json` records an active run or prune, it relaunches the session that owns it when a turn ends with no subagent and no background command working (at most as many times as the round cap), and its message names the language the run talks to you in. Inert in every other session. |
| `hooks/no-recommended.js` | **Neutral options.** A PreToolUse hook on `AskUserQuestion`: in the session that owns a run or a prune, it refuses a question with an option marked as recommended — every question but the model and effort ones, which may mark one family, one effort — with the word alone, in a dialog that asks no family — and one option when a role's choice is raised. Silent in every other case. |
| `hooks/run-guard.js` | **Nothing committed, nothing discarded.** A PreToolUse hook on the shell and file tools: while a run or a prune is active, in the session that owns it and in the plugin's subagents, it refuses the git commands that commit or move the branch (`commit`, `merge`, `rebase`, `pull`…) and the ones that discard work not yet committed (`reset`, `restore`, `clean`, `stash`, a `checkout` of paths), and a subagent's edit of the run's own files under `.uroboros/` or of the run's acceptance tests. It reads the command's text: it stops a slip, not a script that hides the command. Silent in every other case. |
| `hooks/resume-context.js` | **Compaction recovery.** A SessionStart hook for `compact`: it names the files the owning session re-reads, so it resumes from disk instead of from a summary, and the language the run talks to you in. |
| `hooks/close-check.js` | **A close that is checked.** Part of the Stop hook. When a run marks itself complete, it reads the run's closing record before the session stops: the review returned `CLEAN`, the gate passed on that same tree, the verification passed, and no file of the project was modified or deleted since. A close that does not hold is sent back with what is missing, three times at most. It checks the record and the tree, and does not run your checks again. |
| `scripts/run-temp.js` | **Nothing left in your temporary folder.** A run launches your project's checks many times, and its subagents run tests and start the product in between; a test that leaves a working directory or a browser profile behind would add to your system's temporary folder each time. So all of that runs with a folder of the run's own as its temporary folder. This script — the only thing that deletes it — says what each step left there and empties it, and the Stop hook removes the folder when the run is over. What your own tests already left before the run is reported; what the run's tests leave is fixed in the loop. |

Each role is one agent. The model and the effort you choose are passed on every dispatch; the agents carry no rules of their own and read their instructions from `references/`.

## Prerequisites

- **Claude Code 2.1.292 or later**: the effort you choose for each subagent is passed on its dispatch, which older versions cannot do. A run on an older version stops before its first dispatch and says so.
- **Node.js** on your PATH, and an accepted workspace **trust dialog**: the hooks are Node scripts registered for every session where the plugin is enabled — one runs when a turn ends, one before each shell command and file edit. They exit immediately when no run is active; without Node, Claude Code shows a `hook error` notice each time one would run.
- **Git**, in practice: the feature branch, the snapshots that tell what a run changed, and the private record of what you typed all rely on it. Without git a run still works, with the fallbacks noted below. A prune needs git: without it nothing it removed could be put back, so it stops.
- Optional: **[Claude in Chrome](https://code.claude.com/docs/en/chrome)** connected (or the Claude desktop app's built-in browser) so the verifier can drive a UI. Without a browser, the UI scenarios are listed before the run closes, and you choose whether to connect one and verify again or leave them unverified.

## Install

```
/plugin marketplace add nicolaset/uroboros
/plugin install uroboros@uroboros
```

Restart Claude Code after installing (subagents load at startup).

## Usage

Start from a raw idea, in any language (the run's artifacts are English; everything the run tells you — questions, summaries, the final report — comes in your language):

```
/uroboros:run I want sellers to be able to pause a listing without losing its ranking...
```

That language is the one you write in. To fix it whatever an idea is written in — a pasted ticket, a path — set [`language`](https://code.claude.com/docs/en/settings-reference#language) in Claude Code's settings: a run answers in it first.

### What each size runs

| Step | small | medium | large | very large |
|---|---|---|---|---|
| Questions at intake | only what your idea and the code leave open | the whole decision tree | the whole decision tree | the whole decision tree |
| One confirmation of what was understood | yes | yes | yes | yes |
| `goal.md` reviewed before any code | no — judged with the code | yes | yes | yes |
| A technical plan, reviewed before any code | no | no | yes | yes |
| A test per criterion, written and seen failing before any code | yes | yes | yes | yes |
| Implementer → your checks → reviewer | yes | yes | yes | yes — the first round group by group of the plan |
| Verifier uses the product | yes | yes | yes | yes |
| Review rounds per step, at most | 2 | 3 | 3 | 3 |

The run decides the size from three signals and takes the largest one any of them reaches:

- **Reach**: configuration, copy or one module (small); new behavior in one flow or screen (medium); several flows, screens or systems that depend on each other (large); a whole area of the product built or rebuilt — several features that depend on each other and cannot ship one without the others (very large).
- **Risk**: stored data or something that cannot be undone, security or permissions, a contract others consume, concurrency, delivery or environment. None is small, one is medium; a data migration, an irreversible step or two of them is large; that in two or more systems or stores at once is very large.
- **Open technical design**: none (small), one choice (medium), several or approaches you would notice the difference between (large), how the systems are divided or talk to each other (very large).

Features that could ship on their own are not a very large run: intake offers to split them (*Split ideas*, below). A very large run does everything a large one does, and builds its first round one group of the plan at a time — a fresh implementer per group, your checks between groups, one review and one verification at the end.

Counts of files or lines never decide it. You are told the size and the signal that set it, and you can correct it when you confirm the summary. If the work later shows it was sized too small, you are asked whether to go on or to add the missing steps.

**Type of work.** Intake also checks five signals: a migration of data the product already stored, a performance target the product itself must meet (how fast, under how much load or how small — not a limit it enforces on its users, such as a maximum length or a page size), concurrency, security (sign-in, permissions, secrets) or money that is charged, paid, refunded, owed or held (payments, balances, totals to charge) — showing, sorting or filtering prices does not count — and a refactor across modules. Any of them makes the work *hard*; none makes it a *feature* built against its spec. You can correct it with the size.

**Level.** The size counts 1 (small) to 4 (very large), and hard work adds 1. The level decides which options the model questions mark — and, in a session that cannot ask, what each role runs on (*Which model the question marks*).

### The flow you'll experience

1. **Models, when each is needed.** Four roles run as subagents: the refuter (it tries to answer each question from what you already said, before it reaches you), the reviewer, the implementer and the verifier. Each asks which model and effort it runs on right before it first runs — the refuter at intake's first questions, the verifier only once there is something to verify — so you choose knowing the work (skipped for the ones you pass by flag; under `--auto` all are asked once intake has read the code around your idea: every family first, then every effort). The family comes first: Fable, Opus, Sonnet or Haiku, one of them marked as recommended by the run's level. Then the effort, with one option marked: the effort that goes with the family you just picked, at that level. When a family's newest release has not been measured here yet, its mark stays and is never below `medium`. The options say nothing about why — see *Which model the question marks*. If a role's work later shows its setting falls short, you are offered to raise it. These are the only questions that mark an option, and the choice stays yours.
2. **Intake.** A **blind-spot pass** explores the codebase around your idea to surface what you would not think to mention — prior work, invariants your idea touches, decisions it silently implies. It lists each separate thing your idea asks for, sizes the idea and names its type of work and level — and, in one line, the model this session runs on and the setting that fits the orchestrator at that level — then asks in **rounds**: each round holds only the decisions whose prerequisites you already settled, architecture-changing ones first, for as many rounds as it takes. It covers scope, entities, failure behavior and edge cases, every place the behavior can be reached or seen, the way back from every new state, and how everything that already reads that thing treats the new state. A promise your idea makes about every occurrence of something — none may be missed, none skipped, none run twice — becomes a **guarantee** with a sequence (a schedule alone does not): the run lists the existing code that decides whether it holds, and reads all your answers together against it, at intake and after; when they still let it fail in some case, it tells you plainly what can happen and when, and asks whether you keep the promise or accept that exception. Facts are looked up in the repo, not asked. An idea that is really several features is offered to be split. "I don't know" is accepted: the decision is never filled in — it comes back with narrower options, one of them leaving it out of the feature. Look and feel is asked with a mockup or with sketched alternatives. It ends with one summary of what it understood — the one thing you confirm. The details it wrote instead of asking (a text, a limit, an order) are in it, and the ones nothing you said gives are listed apart, as chosen by the run.
3. **`goal.md`.** The run writes what done means: one measurable end state with its check, numbered acceptance criteria, constraints, what is out of scope, each guarantee with the exceptions you accepted, and your exact strings (labels, messages) carried as you gave them. On every size but small the reviewer audits it before any code is written, and what it finds comes to you as questions.
4. **Plan** (large and very large). The run writes a short technical plan — approach, data, decisions, risks, and two to five groups of work with how each is checked — and the reviewer audits it. A technical choice you would notice the difference of is asked, not chosen.
5. **Build rounds.** Before any code, the orchestrator finds your project's checks and runs them once on the untouched tree. If they cannot run because the project is not installed, it installs with the command your project's notes or instructions name, or asks you before installing. If they are already red you choose whether to fix them here, leave them out of this run's gate, or stop. When that first run took more than 10 minutes, the run shows how long each check took and asks which ones to leave for the close: those run again only on code the reviewer has passed, before the verifier, instead of in every round, and your answer holds for the project's later runs while its checks stay the same. Then, on every size, a dispatch that builds nothing writes one test per acceptance criterion — at the outermost point a test can drive: the route, the job, the command, the screen — and sees each one fail before any code exists. Those tests are frozen: the implementer cannot edit them (the plugin's guard refuses it, and a change made any other way is put back), and one changes only by going back to its author — when your answer changes what a criterion says, or when the reviewer or the implementer shows the test is wrong. A criterion no test can drive is left to the verifier, and a project with no test command gets none: a run never installs a test runner. The implementer then writes the code that makes them pass, and proves once, at that same outermost point, any behavior they leave out — adding the case to the test file that already covers it before creating another. The orchestrator runs the checks as a hard gate — a red check is run again only to tell a flaky test from a broken one, never to turn it green. The reviewer audits exactly what the run changed, checks that no test or lint rule was weakened to get there, has the tests the run added that prove nothing new removed or merged, and puts to you any behavior nobody asked for. A testing rule you write in `CLAUDE.md`, `AGENTS.md` or `REVIEW.md` wins over the plugin's. Your answers go back to the implementer; later rounds only verify that they landed. The implementer never edits what judges its work: `goal.md`, the plan, `loop-state.md`, the acceptance tests, `REVIEW.md`, `CLAUDE.md`, `AGENTS.md`.
6. **Verification.** The verifier starts the product on local hosts — following your project's `verify` skill (`.claude/skills/verify/SKILL.md`) when it has one, since you know how it starts better than a run can find out — and uses it: every acceptance criterion as written, then probes of each rule — its errors, invalid inputs and edges, a rule stated for every input on 100 generated inputs, that a refused action changes nothing, that shared code it touched still behaves as before, and, for each guarantee, several occurrences in a row with failures and no manual fix between occurrences. A failure is fixed like a red gate; a behavior nobody decided is listed for you to keep or change. A scenario nobody could run is never passed in silence: it is listed, and the run closes as "complete — n scenarios not verified".
7. **Loop Report.** Your idea item by item with what was built for each, every decision, the gate and verification results with the commands to run the product yourself, and everything left **uncommitted** for you to review.

**Split ideas.** When your idea holds several features that could ship on their own, intake asks whether to split it: one feature, only one part now, or every independent part at the same time. With the last one, intake still asks everything once; then each other part runs in its own Claude Code session and git worktree while this session carries the part you chose. When all are done, this session gives one report: every part's own report, the files more than one part changed, and how to bring the worktrees together. Nothing is committed and no worktree is removed.

**After the report.** A fix or one more thing you ask for in the same session is never edited in by hand: it reopens the loop — the test of what changes, implementer, checks, reviewer and verifier — and you get the report again. Something that is another feature needs its own run.

**Interrupted?** The Stop hook relaunches a run whose session ends a turn mid-way. From a new session, run `/uroboros:run` with no arguments: it picks up from the point recorded in `loop-state.md`, re-runs a subagent whose result never arrived, asks you about files that changed since the last check, and tells you if the branch the feature started from has moved (it never pulls or rebases). One run is active per repository: a second one asks before taking the first one over.

### Flags — dial down the questions

By default Uroboros asks about everything. Flags let you delegate — but a suppressed question never becomes a silent guess: it becomes a **recorded assumption** (`A1`, `A2`, …) with a rationale, logged in `loop-state.md` and presented as an audit ledger in the Loop Report.

```
/uroboros:run --only-business I want sellers to pause a listing...
/uroboros:run --auto --reviewer=sonnet:high --implementer=fable:max Fix the...
```

| Flag | Effect |
|---|---|
| `--auto` | One question batch, once intake has read the code around your idea and set its size and level — the model and effort of each role not given by flag — then no questions at all. Every other decision is resolved conservatively and recorded as an assumption — except a guarantee, which is kept rather than narrowed; an exception the run had to accept is marked as one. Review rounds are capped at twice an asked run's (6 per step, 4 on a small run) unless you pass `--rounds`: when the cap runs out, the review of the goal or the plan goes on with what was not checked marked `unverified`, and the build stops and reports. What comes back unchanged right after it was addressed is skipped instead of retried forever, and a gate check that fails the same way two rounds in a row is dropped from the gate (the rest must still pass). Accepted exceptions, then skipped and left-out items, head the assumption ledger. |
| `--only-business` | Only product/business questions reach you; purely technical choices (no user-visible difference) become recorded assumptions. |
| `--reviewer=<model>:<effort>` | Pre-answers the reviewer's model and effort (e.g. `sonnet:high`). |
| `--implementer=<model>:<effort>` | Same for the implementer. |
| `--refuter=<model>:<effort>` | Same for the refuter. |
| `--verifier=<model>:<effort>` | Same for the verifier. |
| `--rounds=N` | Max review rounds per step (default 3, or 2 on a small run; twice that under `--auto`). When a cap runs out with items left, each open decision is asked with an extra option to leave it out of the feature, and up to two more rounds run before the run stops and reports. Also caps the Stop hook's relaunches. |
| `--parallel=N` | The first build round runs the groups of work that share no file at the same time, at most N implementers at once. Each extra implementer reads the feature's artifacts again: on a small feature a wave cost 48% more and saved no time. Leave it off for projects whose tests cannot run twice at the same time (a fixed port, a shared local database). |
| `--goal` | Accepted and ignored. Before 1.0.0 it selected the flow every run now uses. |

### Pruning tests — `/uroboros:prune`

Every run leaves tests behind, and tests only add up. `/uroboros:prune` takes one folder or package of your project and leaves fewer tests proving the same behaviors. It changes tests only — never the product's code — removes nothing you did not approve, and commits nothing.

```
/uroboros:prune packages/core
/uroboros:prune
```

With no folder, it lists the project's folders with how many test files each holds and asks which one.

1. **Baseline.** Your project's checks run on the untouched tree. A test that already fails, or fails only sometimes, is never removed and never counted on. With no check to run, the prune stops: it could prove nothing.
2. **The list.** The implementer reads the tests, 40 files per dispatch, and writes one entry per candidate in `.uroboros/prune-<n>/ledger.md`: the test, why it is a candidate, the test that stays and proves the same thing, and how that will be proven. A candidate has one of six causes:
   - it proves again what another test already proves at the outermost point a test can drive — the route, the job, the command, the screen;
   - its test double returns the very value it then asserts;
   - it compares a constant with its own text;
   - it repeats what the type checker already guarantees;
   - it cannot fail: it has no assertion that can, or it still passes when what its title promises is broken;
   - its file drives an entry point another test file already covers, on a copy of that file's setup. These tests move into one file; none goes.

   A test that fits none of them stays, and so does one a rule in your `CLAUDE.md`, `AGENTS.md` or `REVIEW.md` asks for.
3. **The check.** The reviewer, in fresh context and read-only, reads every entry — the candidate, the test that stays and the code under both — and confirms or rejects it. A rejection is final: that test stays.
4. **One question.** You get the count per cause with an example of each, how many entries the checker rejected, and the path of the list: *Apply the whole list*, *Apply nothing*, or write what to leave out.
5. **Proof, then removal.** Before a test goes, the implementer breaks on purpose the code it claims to prove — one small change, put back byte for byte — and runs the test that stays. When that test does not notice, the entry is not applied, and the report says so: a test listed as surplus that turned out to prove something. A test that "cannot fail" is shown still passing with the code broken. A test moved into a file whose setup differs in anything from its own is shown failing there first, each one on its own, or the files stay apart.
6. **The result.** The orchestrator puts back any file that changed outside the approved entries, runs your checks, and compares the number of tests with what the applied entries say they removed. The reviewer then reads the diff: nothing outside the list, every moved assertion as strict as it was, every proof holding in the code. What it finds is put back, never argued.
7. **The report.** Tests, files, lines and the time of each check, before and after; what was applied, what was not and why; and every behavior or decided value left with no test at all, so you can decide whether one deserves a test in a `/uroboros:run`.

| Flag | Effect |
|---|---|
| `--auto` | Asks only the model and effort of the two roles. The list is written and checked, and **nothing is applied**: removing a test is never assumed. |
| `--reviewer=<model>:<effort>` | Pre-answers the checker's model and effort. |
| `--implementer=<model>:<effort>` | Same for the role that lists and removes. |
| `--rounds=N` | How many times a faulty application is fixed before the prune stops (default 3). Also caps the Stop hook's relaunches. |

**What it does not do.** It writes no test, so a behavior nothing proved stays unproven until you ask for one. It changes no product code, so an export or a flag only a removed test used stays. It does not judge a test by its age, its speed or its name. And it has been tried, not measured: five live prunes in two projects, on folders of 22 to 158 test files, deleted from under 1 to 5 tests in 100 — 101 of 4,910 in all — and the time of each project's test command did not go down: expect a prune to remove what is provably repeated, not to make a large suite small. The 40 files per dispatch are a choice, not a result. A prune resumes like a run: `/uroboros:prune` with no folder picks up the one in progress.

## What a run writes, and where

| Where | What | Shared with your team? |
|---|---|---|
| `.git/uroboros/private/` | What you typed: the idea, your messages, your answers. | Never — it is inside `.git`, and every worktree of the repository reads the same file. |
| `.uroboros/<feature>/` | `goal.md`, `plan.md` on a large or very large run, and `loop-state.md`: decisions restated in neutral words, findings, gate results. | If you commit it. Keep `loop-state.md` on disk either way: later runs read what you decided there. |
| `.uroboros/prune-<n>/` | A prune's `loop-state.md` and its `ledger.md`: every candidate with its cause and the test that stays, the checker's rejections, what you approved, and what happened to each entry. | If you commit it. |
| `.uroboros/project-notes.md` | Technical facts runs verified about the project — gate commands, how to start the product, setup traps. Never about your machine. | Commit it. |
| `.uroboros/glossary.md` | The names you give the product's things, so questions call them what you call them. | Commit it; edit it freely. |
| `.uroboros/model-record.md` | One line per role and setting a run used: the model and effort, the level, the release, and whether it fell short, was enough, or (implementer only) had slack. The next run's effort marks follow it. | Commit it. |
| `.uroboros/intake.md`, `.uroboros/active-run.json` | The intake in progress and the marker of the run in progress. | Safe to gitignore. |
| `.git/uroboros/` | Snapshots of the working tree (git *tree* ids — no commit, no ref, your index untouched), the diffs the reviewer reads, your review rules as they were before the run. | Never. |
| `uroboros-run-<id>/` in the system's temporary folder | The run's own temporary folder, one per project: what its checks, its tests and the product leave there while a run or a prune works. Emptied after every step, removed when the run is over. | Never — it is not in the project. |

A snapshot turns every non-ignored file, untracked ones included, into a git object until `git gc` prunes it (two weeks by default): keep secrets in ignored files, as you would anyway. Claude Code treats `.git` as a [protected path](https://code.claude.com/docs/en/permission-modes#protected-paths): in the `default` and `acceptEdits` permission modes each write there asks you first. A session in a worktree is refused a file write into the main checkout's `.git`, so there the private record is written with a shell command. Without git, or in a session that refuses those writes too, the private record lives in the system temp folder and the run falls back to file lists instead of snapshots; the state file says so.

**The temporary folder.** Every command a run launches for your checks gets that folder through `TMPDIR`, `TEMP` and `TMP`, and the subagents are told to do the same with the tests they run and the product they start. Three limits. A program that ignores those variables — a test that writes to a path such as `/tmp/x`, written out — still writes to the system's own temporary folder; the reviewer reports a test of the run that does it. A tool that keeps a cache there (a test runner's transform cache) rebuilds it at every gate run, since the folder starts empty each time. And nothing here cleans what was already in your temporary folder, or what your tests leave when you run them yourself: the Loop Report tells you when your project's checks leave something behind before any change, with how much per run.

## Configuration

- **Models and efforts:** chosen at runtime, each when its role is first used, and offered to be raised when a role's setting falls short (*Raised during the run*, below). Effort is `low`, `medium`, `high`, `xhigh` or `max` (the question lists the first four, and `max` is typed in "Other"); a version you name that is not the latest of its family is put back to you, since only the latest release of a family can be dispatched. Sessions that cannot ask (e.g. headless `-p`) run each role on its mark at the run's level in Recommended choices (`references/model-protocol.md`), recorded as an assumption; each agent's frontmatter repeats its role's mark at level 4. The marks say what lost nothing in the testbed, not what your project needs.
- **Model guides:** when a model release ships with its own prompting guidance, the plugin carries it distilled per role in `references/model-guides/<family>-<version>.md` — today for Fable 5.2, Opus 5.6, Opus 5.5, Sonnet 5.6, Sonnet 5.5 and Haiku 5.5, from Anthropic's per-model prompting pages ([Fable 5.2](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5-2), [Opus 5.6](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6), [Opus 5.5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-5), [Sonnet 5.6](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-6), [Sonnet 5.5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-5), [Haiku 5.5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-haiku-5-5)) and, for Opus, Getting the most out of [Opus 5.6](https://claude.dev/blog/getting-the-most-out-of-opus-5-6/) and [Opus 5.5](https://claude.dev/blog/getting-the-most-out-of-opus-5-5/). Each role gets the guide for the exact release it runs on, never one written for another release. A guide can change what a role does on its release. On Opus 5.6 the implementer and the verifier run each check once, except on hard work, since this release checks more than a task needs; no role stops because another agent objected; the reviewer also reports where the idea, `goal.md` and `plan.md` contradict each other; intake asks about anything in an image you give that does not match the rest; and an idea that adds a screen gets one more question, how finished it should look. As on Opus 5.5, an idea with a UI is asked which visual patterns to avoid, and a review of the code reports only what it would block the merge for. On Sonnet 5.6 the reviewer, the implementer and the verifier check their report against their work before they return it, since this release can leave details out, and the implementer keeps to the smallest change that fully meets a criterion. Every subagent report states the model it actually ran on; a mismatch is put to you before the report is used.
- **Claude Code's `askUserQuestionTimeout`:** leave it at its default, `never`, during a run. When it closes a question, Claude Code tells the model to proceed on its own judgment, and no rule of the plugin covers that answer.
- **Commit policy:** Uroboros never commits. All changes are left for you, by design.
- **`REVIEW.md`:** your project's review rules, read by every review of the code — the same files Claude Code's [Code Review](https://code.claude.com/docs/en/code-review-customize) reads on GitHub. They are taken as they were before the run, so a change can never rewrite what reviews it, and they only add checks. A violated rule with one way to comply is fixed without a question. The Loop Report proposes new rules and rules to prune.
- **Earlier features:** every run reads the other features' `loop-state.md` and never asks again what they decided, unless the new work changes it — and then you are asked whether it still holds. Assumptions an `--auto` run made are not decisions and are asked.

### Which model the question marks

Each role asks two questions, one after the other. The family question marks one family. Once you answer it, the effort question marks one effort — the one that goes with the family you picked, at the run's level — as `medium (recommended)`. The mark names no family: it goes by the one you picked. The options say nothing about why: this section is the one place that does. What the run marks is written once in `references/model-protocol.md` (Recommended choices); how its tables were derived is written here.

**The ladder.** Each role has, per family, an effort for each level (the size, 1 to 4, plus 1 for hard work). A `*` marks a rung measured in [uroboros-testbed](https://github.com/NicolasET/uroboros-testbed/tree/main/results/1.3.0) on uroboros 1.3.0. A measured task sits at the level the plugin's own intake records for it when a full run of it exists, otherwise at the level its eval's state file records, and the two features count as feature work, as 1.4.0 treated them. The pause-listing feature was recorded as large in all four pipeline runs of uroboros 1.3.0 and 1.4.0, though the state file of the role evals that use it says medium; the orders feature and the migration have only their state files (large; large and hard). So every role was measured at level 3 — the refuter, the reviewer and the verifier on the pause-listing feature, the implementer on the orders feature — and at level 4 on the migration. Three Sonnet rungs at those levels carry no `*`: the reviewer's at levels 3 and 4 and the implementer's at level 3 are set above what the testbed measured (*Where a mark is set above the measurement*, below).

| Role · family | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Refuter · Sonnet | low | low | low* | low* | medium |
| Refuter · Opus | low | medium | medium | medium* | high |
| Refuter · Haiku | low | low | low* | low* | medium |
| Reviewer · Sonnet | low | low | medium | high | xhigh |
| Reviewer · Opus | low | medium | medium | medium* | high |
| Reviewer · Haiku | low | low | low* | high* | xhigh |
| Implementer · Sonnet | low | low | medium | high* | xhigh |
| Implementer · Opus | low | medium | medium* | medium* | high |
| Implementer · Haiku | low | low | low* | low* | medium |
| Verifier · Sonnet | low | low | low* | xhigh* | xhigh |
| Verifier · Opus | low | medium | medium | medium* | high |
| Verifier · Haiku | medium | medium | medium* | xhigh* | xhigh |
| Every role · Fable | medium | medium | medium | medium | high |

The rungs nobody measured follow one rule. An Opus rung at level 2 or 3 that nothing measured is `medium`, the starting effort [Anthropic's model guide](https://claude.dev/blog/which-claude-model-should-you-build-with/) gives. Otherwise, level 2 is one effort below level 3 and level 1 one effort below level 2, never below `low` and never an effort that lost something at level 3 (Haiku as verifier missed two planted defects at low, so it stays at medium); level 5 is one effort above level 4, never above `xhigh`. Fable was not measured, so its row is the guide's alone.

**The family marked.**

| Role | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Refuter | Sonnet | Sonnet | Sonnet* | Sonnet* | Sonnet |
| Reviewer | Sonnet | Sonnet | Sonnet | Sonnet | Opus |
| Implementer | Sonnet | Sonnet | Sonnet | Opus* | Opus |
| Verifier | Sonnet | Sonnet | Sonnet* | Opus* | Opus |

At levels 3 and 4, where every role was measured, a family's rung is its lowest effort that lost nothing, unless a higher one cost less — three Sonnet rungs are set above that (*Where a mark is set above the measurement*, below); the family marked is the cheaper of Sonnet and Opus, and when the two are less than 10% apart the one the guide recommends for that work wins. Where Opus had no measurement on the same test (the "—" below), there is nothing to compare Sonnet with, and Sonnet is marked. Three level-4 marks rest on the guide: the refuter (Sonnet at low and Opus at medium both lost nothing, $13.00 and $13.96; the guide names Sonnet for repeated review), the implementer (Opus at medium and Sonnet at high both passed, within 3%; the guide names Opus for a migration, and Fable, not measured, for a major one) and the verifier (Sonnet at high missed one planted defect and at xhigh lost nothing, at about Opus's cost and twice the time; the guide says that past high the next model up at a lower effort comes first). At levels 1, 2 and 5 the mark is Sonnet while its rung is `high` or lower, and Opus past `high`, by that same advice — so the reviewer's mark at level 5, where its Sonnet rung is `xhigh`, is Opus.

Haiku is never marked as a family: it passed every row at some effort, and cost least in several, but the guide keeps code edits and judgment calls on the main model and names Haiku for classification, extraction and subagents that search, read logs or summarize. When you choose it, its effort is still marked.

**What the numbers rest on.** Each role was changed alone against Opus at medium, on Sonnet 5.5, Opus 5.5 and Haiku 5.5, in Claude Code 2.1.327, three runs per case. The pause-listing feature (sellers pause and resume a listing through the API) has 8 planted defects and 2 clean copies for the reviewer and the refuter, and 5 planted defects for the verifier; the orders feature (buyers cancel, sellers fulfill and both read an order through the API) has 14 hidden tests for the implementer; the migration of stored records from CSV to JSON Lines has 5 planted defects for the reviewer, the refuter and the verifier, and 14 hidden tests for the implementer. Costs are per eval and include the session that dispatches the role, which stays on Opus: compare them within a row.

| Role · level | Sonnet | Opus | Haiku (never marked as a family) |
|---|---|---|---|
| Refuter · 3 | low: nothing lost, $17.57 | — | low: nothing lost, $16.40 |
| Reviewer · 3 | low: 24/24, clean copies clean, $14.20; medium: 24/24, clean copies clean, $14.42 | — | low: 24/24, clean copies clean, $9.90 |
| Implementer · 3 | low: 14/14 in 6 runs, $17.64 | medium: 14/14, $20.37 | low: 14/14, $18.98 |
| Verifier · 3 | low: 15/15, $5.49 | — | low missed 2 of 15; medium: 15/15, $5.13 |
| Refuter · 4 | low: nothing lost, $13.00 | medium: nothing lost, $13.96 | low: nothing lost, $11.52 |
| Reviewer · 4 | low: 15/15, clean copy clean, $9.38 | medium: 15/15, $13.96 | high: 15/15, $8.19 — on the clean copy it raised two points the scenario leaves undecided |
| Implementer · 4 | low: not run; medium: measured only on an earlier version of the eval; high: 14/14 in 3 runs, $15.26; xhigh: $18.28 | medium: $15.67; low: $21.36 | low: 14/14, $19.50 |
| Verifier · 4 | low: not run; medium: measured only on an earlier version of the eval; high missed 1 of 15; xhigh: 15/15, $17.18, 143 min | medium: 15/15, $16.72, 75 min | medium and high missed 1 of 15; xhigh: 15/15, $14.00, 312 min |

**Where a mark is set above the measurement.** Every stored result of the reviewer and implementer evals caught every planted defect and passed every hidden test, Sonnet at low included, so those evals cannot tell `low` from a higher effort. Published results can. A [preprint](https://arxiv.org/abs/2611.33639v2) had reviewers in Claude Code read the repository and run commands on 90 agent-written Django patches, 51 of them wrong: Sonnet 5.5 passed 34 of the wrong ones at low, 30 at medium and 25 at high, at $0.023, $0.027 and $0.047 a review, against 23 and $0.095 for Opus 5.5 at medium. [Anthropic's model guide](https://claude.dev/blog/which-claude-model-should-you-build-with/) starts Sonnet at `medium` for agent tasks run repeatedly, review among them, and at `medium`, then `high` for harder tasks, for well-scoped coding. So three Sonnet rungs sit above the lowest effort that lost nothing in the testbed: the reviewer's is `medium` at level 3 and `high` at level 4, and the implementer's is `medium` at level 3; the rungs derived from them follow (the reviewer's is `xhigh` at level 5). Sonnet stays the family marked at those three rungs. Of the three, the testbed ran only the reviewer at medium on level 3, which lost nothing; none is marked as measured, since no measurement chose it. The preprint is not peer reviewed, its authors work at a company that builds an agent framework, only its Opus part was preregistered, and its reviewer is not the plugin's.

**What they do not say.** Each measured level is one feature, and Opus at medium caught everything planted in each, so the evals show where a cheaper setting lost nothing — not what a harder feature needs. Levels 1, 2 and 5, the four hard-work signals other than a migration, and Fable were not measured. Once a family has a release newer than the one its row rests on — Sonnet 5.5, Opus 5.5 and Haiku 5.5 from the testbed, Fable 5.2 from the guide — its marks stay, but no measurement of ours stands behind them: the family marked is carried over, and a rung of `low` becomes `medium`, where Anthropic [starts Opus 5.6 and Sonnet 5.6](https://platform.claude.com/docs/en/build-with-claude/effort), because a level does not mean the same amount of thinking from one release to the next. That is the case today for both: they came out on 2026-12-21, at the token prices of the 5.5 releases, and neither has been measured here. `medium` costs more than `low`. On Sonnet 5.6, Anthropic [says](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-6), `low` often still beats Sonnet 5.5 but checks its work less, so `low` is the one to try when cost comes first. The choice stays yours.

**In a prune.** Its two questions mark as a level-3 run's do: the implementer's rows for the role that lists and removes, the reviewer's for the one that checks. No prune was measured; level 3 is borrowed from a large feature, whose work is the closest the testbed has — careful reading across many files. A prune neither reads nor writes `.uroboros/model-record.md`, and never offers to raise a role's choice.

**Your project's own runs.** Each run writes to `.uroboros/model-record.md` one line per role and setting: the family, effort and level it ran on, the model release, and whether it was `short`, `enough` or — for the implementer only — `slack`. `short` is written the moment a sign shows the setting fell short (below), whatever you answer and in every mode, so a run that stops still leaves it. `slack` means every check run of the first round passed the first time, the first review returned `CLEAN` and the first verification passed. `enough` is neither; when both hold, `short` wins. When the run closes, each role's last setting gets its line, unless it already has a `short` one. A reviewer, refuter or verifier is never recorded as `slack`: one that found nothing cannot be told from one that missed something.

The next run in the project reads, for each family, the role's latest line at the same level on the release that family runs today, and moves only that family's effort mark — the family marked stays the table's. It starts from the effort that line ran on: one effort up after `short`, one effort down after `slack`, and after `enough` that same effort when it is above the ladder's rung — a raise that worked is kept — otherwise the rung. Never below `low`, and never `max`: `xhigh` instead.

**Raised during the run.** Some facts show a role's setting falls short: an implementer fix that comes back unchanged in the next round, or the round cap running out with a check still red; verification failing after the reviewer's `CLEAN` for the second time in the run; a verifier that changed a file of the project or left a scenario unrun for a reason it was not given; a report that still breaks its format after a repair. Then, before that role's next dispatch, you are asked about it: keep its setting, one effort up, or the next family (Haiku, Sonnet, Opus, Fable) at one effort lower. `max` is never offered, and on Fable at `xhigh` or `max` nothing is left to offer, so the sign is only recorded. The mark rests on the guide's order: past `high` it says to try the next model up at a lower effort, so the mark goes on one effort up while the setting is below `high`, and on the next family from `high` on. Choosing another family also switches the model guide the role gets. Under `--auto`, or in a session that cannot ask, nothing changes. Every sign is recorded, with what you chose or what would have been marked, and listed right after the Loop Report's first line.

**Where the aliases run something else.** The marks were measured on the Anthropic API, on the releases above. Which release an alias runs depends on your Claude Code, your provider and your organization ([model configuration](https://code.claude.com/docs/en/model-config)): from Claude Code 2.1.354 `opus` is Opus 5.6 and `sonnet` is Sonnet 5.6, and an earlier version runs older ones; on Amazon Bedrock some regions can keep Opus 5.5 and Sonnet 4.5; an organization that has not allowed a release gets the newest one it allows; and `haiku` is Haiku 4.5 everywhere but the Anthropic API, where Haiku 5.5 needs 2.1.293. The marks say nothing about a release they were not measured on; when a report shows a model other than the one the run expected, the run asks you whether to accept it.

**The orchestrator** — the session you start the run in — is not asked: it runs on your session's model. Once intake sets the level, the run tells you in one line what the session runs on and the setting that fits the orchestrator at that level, and that `/model` and `/effort` change it: Sonnet at high or Opus at low at levels 1 to 3; Opus at medium at levels 4 and 5, by the guide, since nothing measured them. On an Opus newer than 5.5 it names Opus at medium at every level: `low` was measured on Opus 5.5, and Anthropic's [guidance for Opus 5.6](https://claude.dev/blog/getting-the-most-out-of-opus-5-6/) starts at medium. Sonnet at high was measured on Sonnet 5.5, and is above where Anthropic starts Sonnet 5.6. Levels 2 and 3 were measured, on the testbed's two pipeline runs, two different ideas: a maximum-price filter for the search, which intake recorded as medium, and the pause-listing feature, which it recorded as large. Level 1 takes their setting. On those runs Opus at low, Haiku at low and at medium, and Sonnet at high lost nothing ($6.50, $5.66, $6.51 and $6.81 for both runs); Sonnet at medium missed one hidden test ($6.26). Opus at medium, the testbed's baseline, cost $8.34 in uroboros 1.3.0's release-candidate run ([`results/1.3.0+61907c2.dirty`](https://github.com/NicolasET/uroboros-testbed/tree/main/results/1.3.0+61907c2.dirty)); the other settings are in `results/1.3.0/variants/`.

### The weight of your environment

Before a run's first request, Claude Code has already loaded your environment: its system prompt and tools, your MCP servers' tool names and instructions, your skills' descriptions, `CLAUDE.md` and memory files ([context window](https://code.claude.com/docs/en/context-window), [MCP tool search](https://code.claude.com/docs/en/mcp)). In 25 real runs (November 2026) the orchestrator's first request already carried a median of about 111,000 tokens (100,000 to 129,000), and that base was in every one of its requests — about 190 per run on average. Uroboros does not choose it; you do:

- Run `/context` in the session you will use: it shows what fills the window ([context window](https://code.claude.com/docs/en/context-window)).
- Turn off in `/mcp` the servers the run will not need — the toggle keeps their configuration ([MCP](https://code.claude.com/docs/en/mcp)) — or start the session with only the servers you name: `claude --strict-mcp-config --mcp-config <file>` ([CLI reference](https://code.claude.com/docs/en/cli-reference)).
- If the feature has a screen, keep the browser the verifier uses: Claude in Chrome or the desktop app's built-in browser.

### Permission modes, and a run in the cloud

Uroboros was built and measured in Claude Code's `default` and `acceptEdits` modes, on your own machine. What follows for the rest is what Claude Code's documentation says, and what no run has shown yet.

- **`default`, `acceptEdits`.** Each write into `.git` — the snapshots, the private record — asks you first ([protected paths](https://code.claude.com/docs/en/permission-modes#protected-paths)). The run's checks are launched with `TMPDIR=… TEMP=… TMP=…` in front of each command (*The temporary folder*, above): an allow rule you wrote for the bare command does not match that form, since an allow rule matches past only certain known-safe variables ([permissions](https://code.claude.com/docs/en/permissions)), so each of them asks too.
- **`auto`.** Those writes go to auto mode's classifier, which decides them instead of asking you. The classifier also blocks by itself the git commands it presumes would discard uncommitted changes (`git reset --hard`, `git checkout -- .`, `git clean -fd` and the like); the plugin's guard refuses those too, and others, in any mode. After 3 blocks in a row, or 20 in a session, Claude Code goes back to asking ([auto mode](https://code.claude.com/docs/en/permission-modes#when-auto-mode-falls-back)). Not yet seen in a run: whether the classifier lets the snapshot commands and the private record through, or spends those blocks on them.
- **A cloud session.** A plugin installed on your computer is not there: add Uroboros to your claude.ai account first ([Install a plugin, *Cloud session*](https://code.claude.com/docs/en/plugins/install#install-a-plugin)). The documentation does not say whether a plugin's hooks run in a cloud session. Without the Stop hook a run stops at its first turn end and goes on when you send `/uroboros:run` again; without the guard and the question hook, the rules they enforce are the prompt's alone, and the closing record is not checked. A thread of a [project](https://code.claude.com/docs/en/cloud-environments#what-carries-over-from-your-setup) loads less of a repository's configuration than a cloud session does. No run has been made in the cloud.

## Coming from a version before 1.0.0

Until 0.32.0 Uroboros drove [GitHub Spec Kit](https://github.com/github/spec-kit)'s six-phase pipeline and needed it installed. Since 1.0.0 it does not use spec-kit at all:

- **Nothing to install or keep in sync.** `/uroboros:compat` and the compatibility contract are gone. A `.specify/` folder in your project is left alone and ignored.
- **A run that was left unfinished on the old pipeline** is not continued. Install 0.32.0 to finish it, or start a new run: it reads the old `spec.md` and `plan.md` as references and never asks again what you decided there.
- **Features under `specs/`** are still read as earlier decisions.
- **Your spec-kit constitution** (`.specify/memory/constitution.md`) is no longer read. Move the principles you want enforced to `CLAUDE.md`, `AGENTS.md` or `REVIEW.md`, which every run treats as rules the implementer cannot edit.
- **`--goal`** no longer changes anything: its flow is the only one.
- **`loop-state.md` files written before 1.0.0** hold your idea and messages as you typed them. The plugin does not rewrite them; gitignore or delete them if that matters in your repository — deleting one loses what you decided there.

## Design notes & credits

- The loop architecture follows [Addy Osmani's *Loop Engineering*](https://addyosmani.com/blog/loop-engineering/) — maker/checker separation, state on disk ("the agent forgets, the repo doesn't"), and verification gates that can actually fail work. One deliberate departure: where agents are commonly tuned to make a sensible assumption and keep going, Uroboros does the opposite. Assumptions are the failure mode it exists to eliminate.
- Sizing the loop to the idea follows two projects that arrived at the same answer: [ECC](https://github.com/affaan-m/ECC)'s `orch-pipeline` (score a request on a few signals, take the highest, say it in one line so the user can override) and [gentle-ai](https://github.com/Gentleman-Programming/gentle-ai) (no count of files or lines decides the size; a short list of risks does). The text is this plugin's own.
- Doing less review where the work is simple, and keeping the plan at the level of design, follow Anthropic's [Harness design for long-running application development](https://www.anthropic.com/engineering/harness-design-long-running-apps): an evaluator is worth its cost when the task is beyond what the model does reliably alone, and a plan that fixes granular detail up front passes its errors on to the code. Naming how each risky step is retried or undone comes from OpenAI's [execution plans for Codex](https://developers.openai.com/cookbook/articles/codex_exec_plans).
- Keeping the checks out of reach of the change they judge, never re-running a flaky test until it passes, running the cheap checks first and the heavy ones before the change is accepted, review rules a diff triggers, and property-style probes come from Anthropic's [How the Claude Code team thinks about verification](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/). The verifier follows [How the Claude Code team does code review](https://claude.dev/blog/solving-code-review-at-anthropic/): give Claude something it can run, and have it show the output instead of saying it is done.
- Proving each behavior once, where a user or a caller meets it, follows two sources. Anthropic's verification post, linked above, would keep the end-to-end test if it had to pick one kind, because a unit test can pass while the feature is broken. [openclaw's `test-audit` skill](https://github.com/openclaw/openclaw/blob/main/.agents/skills/test-audit/SKILL.md) gives the rest: extend an existing test before adding one, no assertion that only repeats a type guarantee, no mock that supplies the result, no production seam that only tests use. The text is this plugin's own. It answers what two projects built with the plugin showed in December 2026: eight to nine tests per acceptance criterion, nearly all written in the implementer's first pass, some of them proving again, at an inner layer, what a test at the entry point already proved.
- Removing tests a project already has follows the same two sources. Anthropic's verification post says that test suites "only grow if you let them", and that its team tidies them up on a routine. openclaw's [test-pruning campaign](https://github.com/openclaw/openclaw/blob/main/.agents/skills/test-audit/CAMPAIGN.md) gives the shape: a ledger that names, for each test to delete, the proof that remains; independent reviewers who compare what was deleted with the tests that stay; and a deliberate mutation of the production code to confirm that the test which stays goes red, restored byte for byte. Its `test-audit` skill adds that a test failing on the baseline may be a bug to repair, not a test to delete. A prune makes that mutation before each removal, where the campaign makes it for a contract it restores. One deliberate departure: for a long task that spans several context windows, Anthropic's [prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-4-best-practices) suggest reminding Claude that "It is unacceptable to remove or edit tests". A build still follows it — the implementer never weakens a check to pass. A prune removes tests, but only the ones you approved, and only after that proof.
- Tests written before the code that whoever builds cannot edit, a round cap for every run and five unlikely cases per review at most, rules a hook enforces instead of a prompt that asks — no commit, nothing discarded, a close that is checked — the project's `verify` skill, the same CI on every pull request, and an AGENTS.md without a map of the repository follow Anthropic's [Rethinking Claude Code best practices](https://claude.dev/blog/rethinking-claude-code-best-practices/): a "never" in a prompt is still up to the model, so what cannot be broken goes in a hook or a check.
- Each skill is kept short and points to one file per stage, as Claude Code's [skills documentation](https://code.claude.com/docs/en/skills) asks: after a compaction only the start of a skill is kept.
- Uroboros was born on top of [GitHub Spec Kit](https://github.com/github/spec-kit) and ran its pipeline until 0.32.0.
- [uroboros-testbed](https://github.com/NicolasET/uroboros-testbed) measures the plugin on fixed scenarios (ambiguities caught, hidden tests passed, questions, cost, time), and the results are compared between the versions it was run on. Since 1.5.0 a release does not require a run: its notes link the run or list what no live run exercised.

## License

MIT — see [LICENSE](./LICENSE).
