# Prune protocol — fewer tests, the same proof

Read in full at every start of `/uroboros:prune`, fresh or resumed. A prune takes one **zone** — a folder or package of the project — and deletes or merges the tests in it that prove nothing new. It changes tests only, applies nothing the user did not approve, and proves each removal before making it. `SKILL.md` here is the prune skill's (`skills/prune/SKILL.md`).

## Contents

- What a prune may touch
- T1 — Start, marker and zone
- T2 — Baseline
- T3 — The list
- T4 — The list, checked
- T5 — The approval
- T6 — The application
- T7 — The result, checked
- T8 — Fix rounds
- T9 — Close and report
- Resume

## What a prune may touch

- **A candidate** is a test inside the zone: a whole test file, one test of a file, or one assertion of a test. The test that stays and proves the same behavior — its **keeper** — may be anywhere in the project.
- **Causes.** A candidate has one cause of a closed list (prune maker instructions, Causes): the four kinds of *Tests that prove nothing new*, a test that cannot fail, and a test file split from another of the same entry point.
- **Actions.** `delete` and `merge`, nothing else: no test is rewritten to prove something new, none is added, and no product code changes (hard rule 10).
- **Never a candidate, and never a keeper:** a test that failed or was flaky on the untouched tree (T2). **Never a candidate:** a test that a rule the project writes in its `CLAUDE.md`, `AGENTS.md` or `REVIEW.md` asks for, and a test another entry names as its keeper.
- **The ledger** — `.uroboros/prune-<n>/ledger.md` — is the list: one entry per candidate, `L<n>`, in the format of the prune maker instructions. The first `list` dispatch creates it. The maker writes the entries and their outcomes; you write only its two top sections, `## Checked` and `## Approved`.

## T1 — Start, marker and zone

1. Parse the flags and read the question protocol and the model protocol. Follow your own model guide's `## Orchestrator` section when one exists for your release (model protocol, Model guides). Read the plugin version, the project notes and the glossary (intake protocol, Project records). A prune neither reads nor writes the model record, raises no role's choice mid-prune, and puts no `MODEL GUIDE:` block in a dispatch: all three were written for a build's roles.
2. **Git is required.** Without git, or when a snapshot cannot be taken (loop protocol, Working-tree snapshots), stop: nothing a prune removed could be restored.
3. **Resume or fresh.** When the marker's `mode` is `prune`, its state file shows the prune unfinished, and the input is empty or says to resume → Resume, below. Otherwise this is a fresh prune.
4. **The marker, before the zone or a model is asked** (hard rule 2). `<n>` is the lowest number for which neither `.uroboros/prune-<n>/` exists nor the private record `prune-<n>.md` (SKILL.md, Private record): another worktree's prune holds its number there. Create that private record first — it reserves the number — then `.uroboros/prune-<n>/loop-state.md` with the `UROBOROS:` line, ACTIVE FLAGS, `LANGUAGE` (SKILL.md, The user's language), `LEVEL: 3 — prune`, and an empty DECISION LOG and ASSUMPTION LOG. Each stage is recorded there under its own heading, which carries no status: when a stage ends, its last line is `T<n>: done`, written under everything the stage records — a report that arrives last included — and a stage without that line is unfinished. Then write `.uroboros/active-run.json`: `{"mode": "prune", "feature": "prune-<n>", "dir": ".uroboros/prune-<n>", "state_file": ".uroboros/prune-<n>/loop-state.md", "session_id": "<this session's id>", "status": "active", "rounds_used": 0, "relaunches": 0, "rounds_max": <the value of --rounds, or 3>}`. **One active run per repo:** if the marker already shows `"active"` — for another session, or for another run or prune of this one — ask first, per the question protocol: *Take it over* (that run or prune is no longer kept alive or resumed) / *Stop this prune*. *(Under `--auto`: take it over, recorded as `A<n>`.)*
5. **The zone.** The input names it: a folder or package of the project that holds test files — the files the project's test commands collect, by the test runner's configured patterns or its defaults. Check that it exists and holds some. With no zone, list the project's zones — each workspace package, or else each top folder under which test files live, with how many it holds — and ask which one per the question protocol: the four with the most test files are the options, the rest are named in the question, and the user may type any folder. *(Under `--auto`: stop and say a zone is needed.)* Record `ZONE: <path>`; the user's words go to the private record (hard rule 9).
6. **Branch.** Record `BASE BRANCH: <name> @ <sha>` and create `prune/<the zone in kebab-case>-<n>` with plain git (`git checkout -b`).
7. Tell the user in one line the zone, how many test files it holds and in how many batches they will be read (T3).

**The questions of a prune** are all about the prune itself, never about the product's design: none goes to a refuter (question protocol, The record answers first), and each follows the rest of that protocol. Only the model and effort questions mark an option. They are asked as the model protocol says — the family, then the effort — right before each role's first dispatch: the maker's at T3, marked by the implementer's rows of Recommended choices at level 3, and the checker's at T4, by the reviewer's. *(Under `--auto`: both roles' right after step 4.)* When `AskUserQuestion` is unavailable, the prune runs as under `--auto` and each role takes its mark at level 3 (model protocol, When `AskUserQuestion` is unavailable).

## T2 — Baseline

Take `BASE TREE` (loop protocol, Working-tree snapshots). Discover and record the gate commands (loop protocol, step A2), run them on this untouched tree and record `GATE BASELINE` and `GATE TIMES`, as implement protocol, step A, item 2 says — with these differences:

- **No command:** stop. With nothing to run, no removal can be proven.
- **Already red:** no question. Record each failing test as `baseline — red`: it is never a candidate nor a keeper, and a new failure in the same command still counts. A command that fails without naming the tests that fail is left out of the gate when it runs no test of the zone, and stops the prune when it does. Say which in one line.
- **Flaky** (implement protocol, Flaky checks): a test that fails in one of the two runs is recorded `flaky` and treated as a red one, with no question.
- **Not installed** and **closing checks:** as that item says, each with its question; an earlier feature's answer about the closing checks included. No command is narrowed (`ROUND GATE`): a prune counts the tests each one reports.
- Base drift and judging sources are a build's: they do not apply.

Record `BEFORE:` the zone's test files, and the number of tests the test command reports for the zone when it reports one. Every snapshot you take from here on is also recorded as `LAST TREE`.

## T3 — The list

The maker's model and effort are asked now, unless a flag gave them or they are recorded (T1, The questions of a prune).

Split the zone's test files into batches of at most 40, the files of one folder together, and record them as `BATCHES`. For each batch in turn — one at a time, since every batch writes the same ledger — take `PRE TREE`, write `DISPATCH OPEN` (loop protocol, Open dispatches) and dispatch `uroboros-implementer` with the chosen model and effort. Its prompt holds:

- `INSTRUCTIONS: ${CLAUDE_PLUGIN_ROOT}/references/prune-maker-instructions.md` — first line.
- `TASK: list`, `ZONE:`, `BATCH: <k>` and `FILES:` its test files.
- `LEDGER:` the ledger's absolute path, and `FIRST_ID:` the next free `L<n>`.
- `STATE_FILE:` the path of `loop-state.md`, `NEVER:` the tests recorded `baseline — red` or `flaky`, and `PROJECT_RULES:` the project's `CLAUDE.md`, `AGENTS.md` and `REVIEW.md` files, when it has any.
- `TEMP_DIR:` the run's temporary folder, swept before and after every dispatch of the maker and every gate run (loop protocol, The run's temporary folder): a prune runs the zone's tests many times, and what they leave there is deleted. Nothing judges it in a prune; the report gives the `TEMP BASELINE` line.

When its `PRUNE-MAKER-REPORT` arrives, take a snapshot, run the Model check and the Contract check (model protocol), and run the tree check of T6: a `list` dispatch may add its batch's entries to the ledger and change nothing else. Record the batch's counts under `### List`.

## T4 — The list, checked

The checker's model and effort are asked now, as the maker's were at T3. Dispatch `uroboros-reviewer` once per batch that holds entries — all in one message: the checker is read-only and no batch waits on another — with the chosen model and effort. Each prompt holds `INSTRUCTIONS: ${CLAUDE_PLUGIN_ROOT}/references/prune-checker-instructions.md` as its first line, `STAGE: list`, `ZONE:`, `BATCH: <k>`, `ENTRIES:` that batch's ids, `LEDGER:`, `STATE_FILE:`, `NEVER:` and `PROJECT_RULES:`. Wait for every report (hard rule 7) and run the Model check and the Contract check on each: a report that leaves an entry without a verdict breaks the contract, and an entry still without one after the repair counts as rejected.

A `rejected` entry is out for good: the maker does not answer it, and the test stays. Record every verdict line under `### List verdicts`, and write each rejected entry with its reason under `## Checked` at the top of the ledger.

## T5 — The approval

With no confirmed entry, go to T9 and report that the zone holds nothing to remove.

Ask **one** question per the question protocol. In plain words it says:

- how many test files and tests the zone holds today, and how many the list would delete and how many it would merge;
- the count per cause — each cause said as what it is, never by its code — with one example from the list, told as what the two tests do;
- that an independent checker read every entry, and how many it rejected;
- what happens next: before a test goes, the code it claims to prove is broken on purpose to see that the test which stays notices, and a test whose proof does not hold stays;
- where the whole list is: the ledger's path.

Options: *Apply the whole list* / *Apply nothing*. A free-form answer that leaves out entries, files or a cause is applied as written: restate it and record what it leaves out; ask again only when it does not say which. "I don't know" applies nothing. Record the answer as a `D<n>`, and under `## Approved` at the top of the ledger the approved ids and the ones the user left out. *(Under `--auto`: apply nothing, as an `A<n>`.)*

With nothing approved, go to T9: the report gives the list's counts and its path, so the user can run the prune again and approve it.

## T6 — The application

For each batch with approved entries, in turn: take `PRE TREE`, write `DISPATCH OPEN`, and dispatch the maker as in T3 with `TASK: apply` and `ENTRIES:` the approved ids of that batch in place of `FILES` and `FIRST_ID`. It proves each entry first and deletes or merges only the ones whose proof holds (prune maker instructions, Apply and Mutations), and fills each entry's `outcome:` line in the ledger.

When its report arrives, take `ROUND TREE <k>` first, run the Model check and the Contract check, then:

- **The tree check — only what was approved.** List `git diff --name-status <PRE TREE> <ROUND TREE k>`. Leave out the prune's state file and the marker, which you and the Stop hook write. The only other files that may differ are the ledger and the test files and test support files the dispatch's entries name. Any other modified or deleted file — product code above all, where a mutation may have been left — is restored without a question, in every mode, from `git show <PRE TREE>:<path>`, and logged under `### Restored` with the batch and `PRE TREE`. An added file no entry names is only logged there: the checker judges it (T7). In the ledger the dispatch may have filled only the `outcome:` lines of its own entries; read `git diff <PRE TREE> <ROUND TREE k> -- <ledger>` and restore any other line the same way.
- **The gate.** Run the gate on that tree, the closing checks left out (loop protocol, step A2), with the second run that tells a flaky check from a broken one (implement protocol, Flaky checks). A failure the baseline does not hold is a fault of this batch: fix it (T8) before the next batch is dispatched.
- **Record** under `### Application` the entries applied and each one not applied, with its reason.

## T7 — The result, checked

- **The count.** When `BEFORE` holds a number of tests, the test command must now report that number less the tests the applied entries removed (`tests_removed` of each report). A difference is a gate failure for T8, with both numbers.
- **The checker.** Write each applied batch's diff — `git diff <its PRE TREE> <its ROUND TREE>`, run from the repository's root, where a path given from a subfolder would name only that subfolder — to `$(git rev-parse --git-path uroboros/prune-batch-<k>.diff)`, inside `.git`, and dispatch the checker once per applied batch, all in one message, as in T4 with `STAGE: result`, `ENTRIES:` the approved ids of the batch, `BATCH_DIFF:` that absolute path and the gate result. Each returns `CLEAN` with one line of evidence per applied entry, or findings.

## T8 — Fix rounds

A finding of the checker, a wrong count and a gate failure the baseline does not hold are faults of the application. Each has one kind of fix and no decision in it — put back what was lost — so none is asked. Take `PRE TREE` and dispatch the maker with `TASK: fix`, `BATCH:`, `FINDINGS:` the findings or the failing output verbatim, and `BASE_TREE:`. It restores a test or an assertion from there, or redoes a merge, and corrects the entry's `outcome:`; it never edits product code and never weakens a test to pass (prune maker instructions, Fix). Then run the tree check and the gate of T6, and dispatch the checker again on that batch with `FIX_DIFF:` the diff of the fix beside `BATCH_DIFF:` the batch's diff up to the new tree.

Each such dispatch of the maker is a fix round: add one to the marker's `rounds_used`. After `--rounds` of them (default 3) with a finding or a red gate still left, stop (SKILL.md, Failure handling).

When every applied batch is `CLEAN` and the gate is green, run the closing checks on that tree (loop protocol, step A2). A red one is a gate failure for this step, and the `CLEAN` does not stand.

## T9 — Close and report

Set the marker's `status` to `"complete"`, write the closing record in the state file — every stage that ran closed by its `done` line (T1) — and write to the project notes what the prune verified — the gate commands and their times, and the install command when one was needed (intake protocol, Project records). Remove the run's temporary folder (loop protocol, The run's temporary folder, At the close). Then report to the user, in their language, plain words first and ids only as trailing tags:

1. **Before and after** — the zone's test files and tests; the lines of test code removed and added (`git diff --shortstat <BASE TREE> <the final tree> -- <zone>`); the time each gate command took at T2 and at the end; and, when `TEMP BASELINE` is not `none`, what one run of the gate left in the temporary folder — outside a prune or a run nothing deletes it.
2. **Applied** — how many tests were deleted and how many were moved by a merge, per cause; of the moved ones, how many were seen failing in their new place and how many kept their setup word for word. Count them from the `outcome:` lines: never say "each" or "all" for what only some showed.
3. **Not applied** — each entry whose proof did not hold, with what was seen: a test listed as surplus that turned out to prove something.
4. **Rejected by the checker**, and **left out by you** — counts, and where the ledger lists them.
5. **Left with no test** — the `behavior:` of each applied `supplied` or `cannot-fail` entry that named no keeper, and the value each applied `constant` or `type` entry with no keeper compared, so the user can decide whether one deserves a test, in a `/uroboros:run`.
6. **Restored** — every file the tree check put back, and why.
7. **Assumptions** (`A<n>`), the model and effort each role ran on, and what stopped the prune if something did.
8. **Nothing is committed.** The changes are in the working tree, on the prune's branch, for the user to review; `BASE TREE` holds every file as it was, and the report gives its id.

## Resume

A relaunch by the Stop hook, a compaction (the plugin's SessionStart hook, `hooks/resume-context.js`, names the files to re-read) or `/uroboros:prune` with no zone while the marker names an unfinished prune. Write this session's id and `"active"` into the marker with Edit, restore the ACTIVE FLAGS and `LANGUAGE` (SKILL.md, The user's language), and go on from the last stage the state file records as done — never from T1 for a prune past it.

- **An open dispatch** is handled as loop protocol, Open dispatches, says. Before a lost maker dispatch is sent again, take a snapshot and run the tree check of T6 against its `PRE TREE`: a mutation it left in product code is restored first.
- **A new session** — not a relaunch or a compaction in the session that owns the prune — confirms each recorded model choice at its role's next dispatch (model protocol, On a resume) and takes a snapshot. This replaces the *Stale results* rule the loop protocol gives beside its open dispatches: if the snapshot differs from `LAST TREE`, list the files (`git diff --name-status <LAST TREE> <snapshot>`) and ask per the question protocol: *Go on with the files as they are now* — an entry whose candidate or keeper changed is not applied — / *Stop the prune*. *(Under `--auto`: stop and report.)*
