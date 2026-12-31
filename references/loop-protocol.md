# Loop protocol — review, fold, advance

Read when `goal.md` is written, before the first review, and again on every resume after intake that follows a compaction or starts a new session (SKILL.md, Your context).

## Contents

- The phases — who makes what, and who judges it
- Step A2 — the hard gate
- Step B — dispatch the reviewer
- Step C — parse the report
- Step D — relay, fold, and the round cap
- Step E — advance
- The build rounds
- A size that proves too small
- A choice that proves too low
- Working-tree snapshots
- The run's temporary folder
- Open dispatches and stale results
- Closing the run

## The phases

| Phase | What B judges | Who makes it | Runs on |
|---|---|---|---|
| `goal` | `goal.md` | you, at intake | every size but small |
| `plan` | `plan.md` | you (plan protocol) | large, very large |
| `implement` | the run's diff, each build round | the implementer (implement protocol) | every size |

Every phase goes the same way: the gate (A2), the review (B), the parsed report (C), the relay and the fold (D) — repeated until CLEAN-with-evidence — and then you advance (E). On every size but small no implementer is dispatched before `goal.md` is CLEAN-with-evidence; on a large or very large run, nor before `plan.md` is.

**A small run has no `goal` phase.** `goal.md` is not reviewed on its own. Every review of the build rounds carries `GOAL_REVIEW: pending` until one returns `CLEAN` with it: the reviewer applies the goal profile and the implement profile in one pass, and that `CLEAN` needs evidence for every `I<n>`, `AC-<n>` and `GT<n>`. Record `GOAL_REVIEW: done` in `loop-state.md` then. A finding it raises about `goal.md` is folded into `goal.md` by you; the implementer brings the code in line on its next dispatch, once the test of each criterion the fold changes has gone back to its author (implement protocol, Acceptance tests).

## Step A2 — The hard gate (the part that can actually fail)

- **`implement`:** run the project's checks — the commands the project itself configures to test, lint, and type-check or build its code, in whatever language it uses. **Discover them once** (the project notes first, then the check steps of its CI workflow, its task runner or manifest scripts — e.g. a `Makefile`, `package.json` or `pyproject.toml` — and, on a large or very large run, the plan's *How to run it*), **record the exact commands in `loop-state.md`, and reuse that recorded list on every later round and on resume** — do not re-derive them each time; running a known command is cheaper than reasoning it out again. A kind of check the project does not configure — no linter, no type checker (in a compiled language the build is that check) — is recorded as `none` with where you looked; never install or invent a tool to fill it. A check the run itself sets up (a criterion adds a test runner or a linter) joins the recorded list from then on. No command at all is asked about (implement protocol, step A). Capture pass/fail and the failing output. A red check is run once more, unchanged, only to tell a flaky one from a broken one; it never turns the gate green (implement protocol, Flaky checks). A failure means the round is **not done** no matter how good the code looks — record it and treat it as a blocking item in step D. Never advance past a red gate. Three kinds of failure do not count toward it: a check dropped under `--auto` per step D, a failure the gate baseline recorded before the run and the user (or `--auto`) left out of the gate (implement protocol, step A), and a flaky check the user (or `--auto`) left out of the gate (implement protocol, Flaky checks).
- **In the run's temporary folder.** Every gate run — the baseline, a round's, the second run of a red check, the closing checks — runs with the run's own folder as its temporary folder, and what it left there is part of its result (The run's temporary folder).
- **What the rounds leave for the close.** The whole gate runs on the untouched tree and on each tree the reviewer returns `CLEAN` for (step C). Every other gate run of the build rounds — after a dispatch, between groups, before a wave — leaves out the commands recorded as `CLOSING CHECKS` and runs the rest as `ROUND GATE` says (implement protocol, step A, item 2), a narrowed command for the files of the changed-file list that still exist (Working-tree snapshots), which is what the whole run changed and not only the last fold: among its tests are always the run's acceptance tests and every test that failed in an earlier gate run of this run, save the ones left out of the gate. A narrowed command runs whole when it reports that it ran no test at all, which proves nothing, and in a round that changed what every test depends on — a dependency manifest or lockfile, a build or test configuration, a helper or fixture the tests share. The **closing checks** are what has not run whole on that tree: the commands left out and each one the round narrowed. Record which commands each gate run ran, and which of them narrowed. A state file without `ROUND GATE` — a run from an earlier version, or one with no baseline — narrows nothing.
- **`goal` and `plan`:** the gate is B's `CLEAN`-*with-evidence* in step C. There is no suite to run, so the proof is B citing positive evidence for every criterion the phase defines.

## Step B — Dispatch the reviewer

Use the Agent tool to call `uroboros-reviewer` with the model and effort from the model protocol (the per-phase mapping if the user gave one) — asked now, before the run's first review, unless they are recorded (model protocol, First use). Put in its prompt:

- `INSTRUCTIONS:` `${CLAUDE_PLUGIN_ROOT}/references/reviewer-instructions.md` — first line.
- `PHASE:` `goal`, `plan` or `implement`.
- `ROUND:` this phase's round number. From round 2, also `FOLDS:` every resolution folded since B's last report — its run-global id, the answer in plain words, and each file and section edited.
- `RUN_MODE:` the active flags (or `default`).
- `STATE_FILE:` the path to `loop-state.md` (tell B to read it first), and `PRIVATE_RECORD:` the private record's absolute path (hard rule 9).
- `EARLIER_FEATURES:` the paths listed under `EARLIER FEATURES` (question protocol, Earlier features), if any.
- `GOAL_FILE:` the absolute path of `goal.md`; on a large or very large run, `PLAN_FILE:` the absolute path of `plan.md` once it exists.
- `DECISION LOG:` the live summary of everything the user has already decided.
- On `implement`: the run's diff per Working-tree snapshots — `RUN_DIFF:` (and `FOLD_DIFF:` from round 2), the `--stat` of the run's diff and the changed-file list; the **gate result** from A2 (the commands run, pass/fail and any failing output, and its `TEMP LEFT` and `TEMP NEW SINCE BASELINE` lines — The run's temporary folder); `REVIEW_RULES:` when the project has review rules (implement protocol, Review rules); and, on a small run, `GOAL_REVIEW: pending` until a review returned CLEAN with it (The phases).
- `MODEL GUIDE:` the reviewer section of the guide for its resolved release, verbatim — only if one applies (model protocol).
- Instruction: "Read the state file first; interrogate per your profile (from round 2, verify the folds only); CLEAN requires evidence; do not re-report anything already resolved in the state file, DECISION LOG, or ASSUMPTION LOG."

Every subagent dispatch of the run carries its role's `INSTRUCTIONS:` line, `EARLIER_FEATURES` when there are any and, when one applies, its `MODEL GUIDE:` block.

## Step C — Parse B's report

Run the Model check on its `model:` line and the Contract check first (model protocol). Give its findings and risks run-global ids as you log them (question protocol).

- If `status: CLEAN` *with a satisfactory `evidence` block* — one entry per criterion (Contract check), each naming its `source` and citing where; on `implement` none rests on the implementer's word alone — and, on `implement`, a green gate → go to E. On `implement`, two steps on that tree come first. Break the product on purpose with the report's `mutations` (implement protocol, Mutations): a test that does not notice is a `proof` finding for step D, and the `CLEAN` does not stand. Then run the closing checks (A2): a red one is a gate failure for step D, with its output, and the `CLEAN` does not stand either. With both passed, the round goes through verification (verify protocol) before E.
- Else collect `findings` (and `risks` on `plan` and `implement`), plus any gate failure from A2. A `minor_omitted` count (reviewer instructions, At most five `minor` findings) is recorded under the round as `MINOR NOT LISTED: <n>`.
- **Derived findings are folded, not asked.** A finding with `derived_from:` names a recorded decision (the idea and the user's messages as written, DECISION LOG, an earlier feature's decision this run leaves untouched, a project review rule no decision of this run contradicts — implement protocol, Review rules) that leaves one consistent answer. Check that the cited decision leaves no other answer; if it does, fold that answer without asking and log it as `F<n> → derived from <id>`; if another answer is still consistent, it is an ordinary finding. The next review round verifies the fold like any other.
- **Proof findings are fixed, not asked.** A finding with `weight: proof` (`implement` only) is a fault in the proof with one fix and no decision in it. It is a gate failure: it skips the refuter and goes to step D to be fixed — by the implementer, or by the test's author when it is located in an acceptance test (implement protocol, Acceptance tests).
- **Refute before asking** (question protocol, The record answers first): the remaining findings (any `weight` but `proof`) and the risks go to the refuter with the inputs B received in step B except `ROUND`/`FOLDS`/`FOLD_DIFF` and B's instruction line, plus `FINDINGS:` those findings and risks verbatim from B's report.
- **Defects are fixed, not offered for acceptance.** A risk left after the refuter with `kind: defect` (reviewer instructions) is mitigated. When the reviewer gives one fix, fold it without asking (on `implement`, the implementer applies it in the code on its next dispatch; one that lands in a judging source is yours), log it as `R<n> → mitigated: <the fix>`, and list it with the refuted items (question protocol, The record answers first); the next review round verifies it like any fold. When it gives several, ask which one per the question protocol: the options are the fixes, never accepting the risk or leaving it out. *(When the run mode suppresses that question, the assumption mechanism chooses among the fixes.)* A `kind: limitation` risk is asked like any other.

## Step D — Relay to the user and fold

- Turn each finding/risk (and any gate failure) into an `AskUserQuestion` question per the question protocol — one decision per question (findings on the same point merged, a rule before its instances, `weight: minor` and `weight: value` findings each in the round's one list), B's `current:` paraphrased as what the artifact says today, the current value as an explicit option, ids only as trailing trace tags (use its `options`, always allow a free-form "Other"; batch <=4 questions per call; no option recommended). A limitation's options (`accept`, `mitigate`, `gate`, `out-of-scope`) are labels, not outcomes: phrase each as what it means for that risk (e.g. "Ship as is; the risk is recorded", "Add a check that fails when it happens"). Questions in the user's language. **Order by impact: findings whose answer changes architecture or data shape go in the first batch; wording-level gaps last.** A gate failure — a `weight: proof` finding included — is not a question of taste: fix it; only ask the user when the fix involves a product/design choice. *(Under `--auto`: resolve every finding/risk via the assumption mechanism instead of asking. Under `--only-business`: ask business findings, assume technical ones.)*
- **A point the review raised can be left out.** A `leave_out: yes` finding (reviewer instructions) is asked with one more option, *Leave it out of this feature*, unless an option that builds nothing is already offered. Chosen, it is a `D<n>` marked out of scope: what brought the point in leaves the artifact or moves to its **Out of scope**, and nothing is built for it. A suppressed question never takes it: the assumption mechanism chooses among the finding's own options.
- Record every answer per the question protocol (Record what was answered) and append its restatement to `loop-state.md` under this phase (finding → resolution; assumptions go to the ASSUMPTION LOG).
- **Guarantees after every answer.** An answer or an assumption in any phase — to a finding, a `BLOCKED` item, an `open` probe, a criterion that appears mid-run — and a `sequence` fail the decisions themselves cause are read against `goal.md`'s Guarantees as intake's step 4 says (Guarantees after each round): a case it opens is asked the same way, and an accepted exception is folded into `goal.md`'s Guarantees and the state file's `GUARANTEES`. *(Under `--auto`: the promise is kept as that step says, not by the Assumption mechanism's smaller scope.)* A promise that appears later, from a reviewer finding or a user message, is confirmed with one question restating it — *Add it as a guarantee* / *No, it was not a promise about every occurrence* — and, added, goes to the state file's `GUARANTEES` and `BREAKERS` and to `goal.md` as intake's steps 2 and 6 say, on a large or very large run into a plan group too; its sequence joins the round's list of values, its breakers are asked as one family, and the next review verifies it as a fold.
- **You** edit the artifact to fold the answers in: replace inferred values and delete obsoleted assumptions. B never edits. On `implement` the fold goes through the implementer (implement protocol, The fold).
- **Sweep before re-review.** After folding, Grep `goal.md` and `plan.md` for each concept the fold changed and bring every mention in line, so the next round does not find the old text. On `implement`, the implementer sweeps the code and tests on its re-dispatch.
- Re-run the gate (A2) if code changed, then re-dispatch B (step B) to verify. Repeat C–D until CLEAN-with-evidence and, on `implement`, a green gate.
- **Round cap and repeated items — the single definition; every other file refers here.**
  - **Cap:** the round cap of SKILL.md (The run, by size) — by size, and twice that under `--auto`, where nobody is there to leave an item out; `--rounds=N` replaces either — counted per phase. Every run has one: a fold that keeps opening new items would otherwise go on, round after round, with nobody watching. An error the run did not cause that is fixed in this run (verify protocol, Errors found while testing) is work added, not a fix that failed: the first time its fix is dispatched the count starts from one again, and the marker's `relaunches` goes back to 0 — once for each such error, fixes dispatched together counting as one, since each is there because the user sent it. Round 1 audits the phase; every later round only verifies the folds (reviewer instructions, Round 2 and later).
  - **Exhausted cap:** when the cap is exhausted with items left, nothing is asked about the cap itself. Each item that needs a decision is asked as above, with one more option unless it is already offered, *Leave it out of this feature* (a user decision, `D<n>`, out of scope); folds, gate failures and `proof` findings need no question and are never left out, and a guarantee's question (Guarantees after every answer) is never left out either. Review rounds then go on, at most **two** beyond the cap, each adding one to `rounds_max` in the marker so the Stop hook keeps relaunching. If items are still left after them, stop and report (SKILL.md, Failure handling), each item in plain words. Record the extra rounds and their outcome in `loop-state.md`.
  - **Under `--auto`, repeated items are skipped, not retried.** An item that comes back unchanged in the round right after its fold is skipped: a finding or risk (same location, same undecided point) becomes an `A<n>` marked `skipped — repeated`, settled-by-policy for every later dispatch of B; a gate check that fails the same way two rounds in a row is dropped from the gate for the rest of the run — the narrowest unit its output names (the failing test, else the command) — as an `A<n>` marked `skipped — red`. A `proof` finding that comes back unchanged in the round right after its fix is skipped the same way (`skipped — red`). The rest of the gate must still pass. The run keeps going.
  - **Under `--auto`, an exhausted cap** — its own or `--rounds=N` — asks nothing and adds no round: on `goal` and `plan`, **advance** — record every resolution from the last fold that B has not verified as an `A<n>` marked `unverified`, record the exhausted cap in `loop-state.md`, and continue; on `implement`, **stop and report** — never advance code past an exhausted cap or a red gate.

## Step E — Advance

Write the phase's closing record to `loop-state.md` (status: done, inferences caught, items the refuter answered, questions answered, defects mitigated, risks accepted, assumptions made, gate result, verification result for `implement`, files changed). Emit a one-line summary in the run's language (SKILL.md, The user's language), followed by the items the refuter answered and the defects mitigated without a question (question protocol, The record answers first), and continue automatically. Do not ask permission to advance.

After the review of `goal.md` and after the review of `plan.md` — on a small run, after the first build round's review — the summary ends with the **growth line**: how many things the idea asked for (`IDEA ITEMS`), how many acceptance criteria `goal.md` holds, on a large or very large run how many groups the plan holds, and how many `leave_out: yes` questions so far were answered with something to build and how many left out. Record it as `GROWTH:` under the phase.

## The build rounds

Before the first one, read `${CLAUDE_PLUGIN_ROOT}/references/implement-protocol.md` and take the base and the gate baseline as its step A, item 2, says, and have the acceptance tests written (its Acceptance tests). Then loop; at the start of each round increment `rounds_used` in the marker and open a `### Round <n>` record in `loop-state.md`:

1. **Implement.** Dispatch the implementer and handle its report as the implement protocol says (step A). You never hand-edit code; every fold goes through the implementer.
2. **Gate.** Run the recorded gate commands (A2); the closing checks wait for the review's `CLEAN` (step C). A red gate means the round is not done.
3. **Review.** Dispatch the reviewer with `PHASE: implement` (step B). CLEAN requires evidence per acceptance criterion plus a green gate.
4. **Fold.** Refute and relay findings and risks (steps C–D); record every resolution; re-dispatch the implementer with them and the sweep of step D; re-run the gate; re-dispatch the reviewer.

On CLEAN-with-evidence, tests that notice the mutations and a green gate (step C), read `${CLAUDE_PLUGIN_ROOT}/references/verify-protocol.md` and verify against each `AC-<n>`; the rounds end when verification passes. A failed scenario or probe is the next round's fix. The round cap and repeated items follow step D. The signals of A choice that proves too low are checked as model protocol, Signals, says.

**A criterion that appears mid-run.** When a free-text answer during the rounds asks for something the product must do that no `AC-<n>` states, confirm it with one question per the question protocol, restating the answer: *Add it as an acceptance criterion* / *No, it was not a new requirement*. Added: append it to `goal.md` as the next `AC-<n>` with a `D<n>`, and to `IDEA ITEMS` as the next `I<n>`; its acceptance test is written before the implementer builds it (implement protocol, Acceptance tests), the next review verifies it as a fold of `goal.md`, and verification checks it like the others. It is read against the Guarantees (step D, Guarantees after every answer).

## A size that proves too small

When a finding, a `BLOCKED` item or the run's diff shows what a larger size's definition names (intake protocol, step 2), say what showed it and ask per the question protocol: *Go on as sized* / *Treat it as <size>*. Treated as the larger size, the run does that size's steps not yet done before the next implementer dispatch — the branches of the decision tree intake did not walk, asked as an intake round; the review of `goal.md` when no review has judged it; on *large* or *very large*, the plan (plan protocol); on *very large*, the groups not yet built go group by group (implement protocol, Group by group) — and takes its round cap (step D), written to `rounds_max` in the marker. A run that began small also asks **Stop when** (intake protocol, step 4). Record the new `SIZE` and `LEVEL` with the answer (intake protocol, step 2). *(Under `--auto`: treat it as the larger size, as `A<n>`.)*

## A choice that proves too low

Signals, each a recorded fact (checked as model protocol, Signals, says):
- implementer: a gate check, a `proof` finding, a finding or a failed scenario comes back unchanged in the round right after its fix; or the cap is exhausted with a gate failure left;
- reviewer: verification fails after the reviewer's `CLEAN` for the second time in the run;
- verifier: its report changed a project file (V2) or gave a `not-run` reason its instructions do not name;
- any role: its report still breaks the contract after its repair.

**The current pair** is the pair the dispatch that produced the signal ran on. When a signal fires, write the role's `short` line for that pair to the model record (intake protocol, Project records), then ask one question, before the role's next dispatch, saying the role, what it runs on and what was seen. Options, labelled `<Family> · <effort>`:
- the current pair;
- the next effort up — none when the current effort is `xhigh` or `max`: `max` is never offered;
- the next family at one effort lower, never below `low` — the families go Haiku, Sonnet, Opus, Fable, so none on Fable.

The mark goes on the next effort while the current one is below `high`, otherwise on the next family; when that option is not offered, nothing is marked. When nothing is left to offer besides the current pair (Fable at `xhigh` or `max`), no question is asked: the signal is only recorded.

The question is about the run (question protocol, The record answers first). Each label is the pair and, on the marked option, the mark — nothing else: the question hook knows the question by those labels. The answer is a `D<n>` and governs the role's later dispatches. When the current pair is chosen, that role is not asked again in the run; its later signals are still recorded. After a raise to another family, re-resolve the role's release and its model guide before its next dispatch (model protocol, Model guides), so the Model check compares with the new release. *(Under `--auto`, or when `AskUserQuestion` is unavailable: nothing changes and nothing is asked.)*

Every time a signal fires, record `MODEL SIGNAL: <role> on <Family> · <effort> — <what was seen>; <outcome>` where the run's state is — the intake draft during intake, `loop-state.md` after. `<outcome>` is what was answered when the question was asked (`chose <Family> · <effort>`), and `would mark <Family> · <effort>` — or `would mark nothing` — when it was not. The Loop Report lists them right after its first line.

## Working-tree snapshots — what this run changed

The build rounds judge only what this run changed. A **snapshot** is the id of a git tree that holds every non-ignored file of the working tree, untracked files included, written without a commit, without a ref and without touching the user's index (hard rule 6). Take one with the Bash tool — a POSIX shell, never PowerShell — exactly so; it prints the id:

```
idx="$(git rev-parse --git-path uroboros/snapshot.index)"; mkdir -p "$(dirname "$idx")"
cp "$(git rev-parse --git-path index)" "$idx" 2>/dev/null || GIT_INDEX_FILE="$idx" git read-tree --empty
GIT_INDEX_FILE="$idx" git add -A && GIT_INDEX_FILE="$idx" git rm -rqf --cached --ignore-unmatch .claude/worktrees && GIT_INDEX_FILE="$idx" git write-tree
```

The third line leaves out the worktrees Claude Code keeps in `.claude/worktrees/`: a part started while this run works (parts protocol) is another checkout, never a change of this run. A comparison leaves them out too, with `-- ':(top,exclude).claude/worktrees'` at its end, as in the commands below: any other `git diff` between two snapshots, and any `git status` that stands in for one, ends the same way. A tree an earlier version of the plugin recorded may hold them, and they would read as deleted.

- **`BASE TREE`** — taken before the first implementer dispatch (implement protocol, step A) and recorded in `loop-state.md`. Changes the user made before the run are part of it, so they never count as the run's.
- **`PRE TREE`** — taken right before each implementer dispatch (one before a wave) and recorded with its `DISPATCH OPEN` line (Open dispatches); a dispatch reopened on a resume keeps the recorded one. It is what implement protocol, step A, item 4 compares the judging sources with.
- **`ROUND TREE <n>`** — taken first when each implementer report arrives (a wave: when its last report arrives), before you write anything, and recorded under round n; a later dispatch in the same round (a `BLOCKED` answer, the next wave, the dispatch after a wave) replaces it.
- **The run's diff** is `git diff <BASE TREE> <ROUND TREE n> -- ':(top,exclude).claude/worktrees'`, n the latest round. Write it, unified, to `$(git rev-parse --git-path uroboros/run.diff)` — inside `.git`, so no file lands in the project — and pass that absolute path as `RUN_DIFF:` to the reviewer and the refuter, which cannot run git. From round 2, also write `git diff <ROUND TREE n-1> <ROUND TREE n> -- ':(top,exclude).claude/worktrees'` to `…/uroboros/fold.diff` and pass it as `FOLD_DIFF:`.
- **The changed-file list** is `git diff --name-only <BASE TREE> <ROUND TREE n> -- ':(top,exclude).claude/worktrees'`; every step that needs the run's changed files uses it.
- **Fallback.** Without git, when `write-tree` fails, or when a recorded tree is gone (`git cat-file -e <id>` fails: `git gc` prunes unreferenced objects once they are older than `gc.pruneExpire`, two weeks by default), record `SNAPSHOTS: unavailable — <reason>` and pass no `RUN_DIFF`. The changed-file list is then `git diff --name-only -- ':(top,exclude).claude/worktrees'` plus `git ls-files --others --exclude-standard -- ':(top,exclude).claude/worktrees'`, or, without git, the union of the implementer reports' `files_changed`.

## The run's temporary folder — what the run launches leaves nothing behind

A run executes the project's checks many times — the baseline, every round, the second run of a red check, the closing checks — and its subagents run tests and start the product in between. A test that creates a working directory, or a browser that leaves its profile, in the system's temporary folder and never deletes it adds to that folder at every one of those runs, and nobody sees it until the disk is full. So what the run launches uses one folder of its own, and a script — never you or a subagent by hand — says what each step left there and deletes it.

- **The sweep** is `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-temp.js"`, run with the Bash tool from the project's root. It creates the folder when it is missing, prints `TEMP DIR: <path>` and `TEMP LEFT:` what was in it, or `none`, and empties it. The path is the one it prints, read again at every sweep: the script computes it, and it deletes nothing else.
- **Around every step that runs the project's commands** — a gate run (step A2); the mutations (implement protocol); a dispatch of the implementer, of the acceptance tests' author or of the verifier; a wave, once for all of it — sweep right before it, so the folder is there and empty, and right after it. Run each gate command with that folder as its temporary folder — in Bash `TMPDIR='<path>' TEMP='<path>' TMP='<path>' <command>`, in PowerShell `$env:TMPDIR = $env:TEMP = $env:TMP = '<path>'; <command>` — and pass the path to each of those dispatches as `TEMP_DIR:`.
- **What a gate run left is part of its result.** Record the `TEMP LEFT` line of the sweep after it with the gate result. The sweep after the gate baseline is `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-temp.js" baseline`: it remembers what the project's checks leave before any change — record its line as `TEMP BASELINE:` — and every later sweep also prints `TEMP NEW SINCE BASELINE:`, recorded with the gate result too. What the baseline already left is not this run's: it goes to the Loop Report under *Seen outside this feature*. What the run's own tests and code leave is the reviewer's to find, and is fixed without a question (reviewer instructions, Temporary files). The line after a dispatch is not recorded, the verifier's excepted (verify protocol, V2).
- **At the close** run `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-temp.js" close`, which removes the folder. A prompt that asks for it does not make it run, so the Stop hook removes the folder of every run that is over — closed or stopped (`hooks/goal-gate.js`).
- **`TEMP DIR: unavailable — <why>`:** record it as `RUN TEMP: unavailable — <why>`, run the step in the system's own temporary folder, and say so in the Loop Report.

## Open dispatches and stale results — a long run is not lost

- **Open dispatches.** Before every Agent call, write `DISPATCH OPEN: <role> <phase or round> <session_id>` in `loop-state.md` — an implementer of a wave, or of a very large run's group, also names its group after the round (`implementer round 1 G2 <session_id>`), and an implementer's line ends with its `PRE TREE` — and remove it when you read the report. A resume that finds one open: the same session (the Stop hook relaunched it, or its context was compacted) keeps waiting for the completion notification — unless the hook's message says no subagent is running, which means the dispatch is lost: use its report if the completion notification is already in the conversation, otherwise dispatch it again. Another session dispatches it again and never assumes its result.
- **Stale results.** From the first build round on, every gate run, review and verification records the snapshot it ran on (`on tree <id>`), and `LAST TREE: <id>` in `loop-state.md` follows the latest recorded snapshot — each `ROUND TREE`, and the one each gate run and verification ran on. A resume with no open dispatch takes a snapshot; if it differs from `LAST TREE`, it lists the files (`git diff --name-status <LAST TREE> <snapshot> -- ':(top,exclude).claude/worktrees'`) and asks the question of verify protocol V2 before anything recorded is used. *(Under `--auto`: stop and report.)*

## Closing the run

When verification passes and no error found while testing waits for an answer or a fix in this run (verify protocol), write the closing record in `loop-state.md`, and only then set the marker's `status` to `"complete"`. The record opens with four lines, each naming the snapshot its step ran on (Stale results; `unavailable` without snapshots), and a fifth that says where the Loop Report is:

```
CLOSE REVIEW: CLEAN on tree <the tree the last review returned CLEAN for>
CLOSE MUTATIONS: <tried | none> on tree <that same tree>
CLOSE GATE: <green | no gate> on tree <the tree the whole gate last passed on, its closing checks included; with no gate, the review's>
CLOSE VERIFICATION: passed on tree <the tree taken before the last verification (verify protocol, V1)>
LOOP REPORT: pending
```

`tried` says that each mutation that `CLEAN` named has its outcome, and `none` that it named none or that no gate command runs tests (implement protocol, Mutations). `green` is the gate of step A2, the checks it leaves out left out; with scenarios left `not-run` (verify protocol, V4) the fourth line reads `passed, <n> scenarios not verified, on tree <id>`. A line is written only for a step that ran with that result. A prompt that asks for a step does not make it run, so the Stop hook reads the record before the session stops (`hooks/close-check.js`): a missing line, a mutation still to try, a gate passed or mutations tried on another tree than the review's, or a project file modified or deleted since the verification's tree holds the close back and says what it found — at most three times, counted in the marker's `close_blocks`. A run closed again (implement protocol, After the run closes) writes five new lines below the earlier ones: the hook reads the last of each.

**The run ends when its Loop Report is delivered, not before.** `LOOP REPORT` reads `pending` until you have printed the report, `waits for <slug>, …` while a part is still working (parts protocol, P5), and `delivered` once it is printed: edit the line then, as your last tool call, and end with the line `loop-report.md` gives. The Stop hook reads it in the same check, so a closed run whose report is `pending`, or that has no such line below its last `CLOSE VERIFICATION`, is held back too, and a resume or a compaction finds that the report is still owed.

Then remove the run's temporary folder (The run's temporary folder, At the close), write the project notes, the glossary and the model record's closing lines (intake protocol, Project records), then read `${CLAUDE_PLUGIN_ROOT}/references/loop-report.md` and produce the Loop Report it specifies. A run whose state file holds `PARTS` first waits for them (parts protocol, P5). Do not commit anything. A change the user asks for, or an error they report, in this session after the report reopens the loop (implement protocol, After the run closes).
