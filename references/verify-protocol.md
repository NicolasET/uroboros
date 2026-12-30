# Verify protocol — the product used, not only tested

Read when a build round reaches CLEAN-with-evidence, tests that notice the mutations and a green gate, its closing checks included (loop protocol, step C). The gate (step A2) proves the code passes its own tests; verification proves the product does what the user approved when it is used. It is part of the gate: the build is not done while a scenario fails (hard rule 5).

## V1 — Dispatch

1. Take a snapshot (loop protocol, Working-tree snapshots) and record it as the tree before verification; with `SNAPSHOTS: unavailable`, record `git status --porcelain` and `git diff --stat` instead, both without the worktrees that section leaves out.
2. Dispatch `uroboros-verifier` on the verifier's model and effort — asked now, before its first dispatch, unless they are recorded (model protocol, First use) — waited for (hard rule 7), with `INSTRUCTIONS: ${CLAUDE_PLUGIN_ROOT}/references/verifier-instructions.md` as the first line, `ROUND`, `GOAL_FILE`, `PLAN_FILE` on a large or very large run, `CHANGED_FILES` (the changed-file list), `BASE_TREE` (the recorded `BASE TREE`, or `none`), `RUN_COMMANDS` (the `VERIFY COMMANDS` in `loop-state.md`, else those of the project notes, else `none` — the verifier then starts from the plan's *How to run it* or the project's own scripts), `TEMP_DIR` (loop protocol, The run's temporary folder — swept right before this dispatch), `VERIFY_SKILL` (the absolute path of `.claude/skills/verify/SKILL.md` when the project has that file: the steps its owner wrote for starting and using the product, which come before anything a run found out by itself), `FIXED` from round 2, `STATE_FILE`, `EARLIER_FEATURES` (if any), the DECISION LOG, and its `MODEL GUIDE:` block if one applies.
3. Run the Model check and the Contract check on its report.

## V2 — It touched nothing

Take a snapshot again and compare it with V1's: `git diff --name-status <before> <after>` (without snapshots, V1's two commands again). If an existing file was modified or deleted (`M`, `D`), do not use the report: ask per the question protocol, listing each file and its diff stat, whether the change stays (it is reviewed in the next round as part of the feature) or the user reverts it by hand before the run continues. *(Under `--auto`: stop and report.)* Added files (`A`; without snapshots, new untracked files) are recorded for the Loop Report with the report's `created` list. Then sweep the run's temporary folder (loop protocol, The run's temporary folder) and record its `TEMP LEFT` line under the round: it is what the product and the verifier left there while the product was used, already deleted.

## V3 — Read the results

Record under the round a `### Verification <n>` block in `loop-state.md`: each scenario and probe id, its outcome and one line of evidence (a probe also with its `source`; a `sequence` probe, per pattern, the occurrences that held, what ran and how many times, and what was stood in), each `open` probe, the browser used, the `observed` items and the `rechecked` ones. Every error it shows goes to `ERRORS` too (Errors found while testing). The first time, record `run_commands` as `VERIFY COMMANDS` and reuse them on every later round and on resume.

**Whose a failure is.** A base that fails too is not enough to call a failure older than the run: what the run was asked to build did not exist there, so it fails there as well — a new route that answers 500 where its criterion says 400 answers 404 on the base. A failed probe was there before the run only when its base fails too *and* it checks something the run was asked neither to build nor to change: a constraint that something stays as it is, an earlier feature's decision, a surface out of scope. Every other failed probe, and every failed scenario, is the run's own, also when you cannot tell: taken for an older one, it could be left in a feature that closes as complete.

- **Every scenario and probe `pass`, `not-run` or, once answered for (Errors found while testing), a failure that was there before the run; no `open`; and no error waiting for an answer or for a fix in this run** → V4, then close the run (loop protocol, Closing the run).
- **A `fail` that is the run's own** (Whose a failure is) is a gate failure (step D): fixed, not asked, unless the fix needs a product decision. Re-dispatch the implementer with each failed scenario or probe, expected versus observed and the evidence; then the gate (A2), the reviewer with the fix as its `FOLDS` (step B), and V1 again with `FIXED` (for a failed `property` probe, its seed and failing input from the report's `evidence`; for a failed `sequence` probe, its pattern and the first occurrence that failed). Each pass counts as a round against the cap (step D); an exhausted cap with a failing scenario or probe goes on as step D's exhausted cap says, and is never left out. Under `--auto`, a scenario or probe that fails the same way two rounds in a row is dropped as step D says for a gate check (`skipped — red`); a `sequence` probe dropped this way is recorded as an `A<n>` marked `exception`.
- **A `sequence` fail the recorded decisions cause** — the code does what they say and the promise still fails — is not fixed without a question: it goes to loop protocol, step D (Guarantees after every answer).
- **`open` probes** are behaviors the text never decided, so nobody chose them. When a verification has `open` probes and no `fail` of the run's own, once the record has answered first (question protocol), ask one question that lists each one left in plain words — what was done, what the product does today, the criterion it falls under. Options: *All stay as built* / *Change some* (the user writes which and how). Each one kept is a user decision (`D<n>`, kept as built); each change is a `D<n>` the implementer gets as a failed probe, then the round continues as for a `fail`. When every one is kept, V4, then close. Decided ones are not asked again: the next verification reads them in the DECISION LOG; each is read against the Guarantees (loop protocol, step D, Guarantees after every answer). *(Under `--auto`: each stays as built, as an `A<n>`.)*
- **Any other error** — a failure that was there before the run (never a `sequence` probe's: verifier instructions, The base), an `observed` item, whether or not it touches a changed file → Errors found while testing, below.

## Errors found while testing — part of the run, whoever caused them

Using the product shows errors the run did not cause too. One that goes to the report without a question is fixed later outside the loop — no test, no review, nothing written down — or not at all. So every error testing shows enters the run before it closes: what was seen, its cause, what was asked and answered, and its fix.

**The record.** `ERRORS` in `loop-state.md` — `ERRORS: none` after a verification that shows none — holds one entry per error, with a run-global `O<n>` (question protocol, Trace ids), restated (hard rule 9) and brought up to date as each thing happens. An error that shows in several places, or again in a later verification, is one entry:

- `source`: the verification and its item (`verification 1 P7`), or `the user, <date>`;
- `seen`: what the product did, where, and how to see it again;
- `this run's`: `yes`, `no` or `unknown`, with the fact that shows it (a failed scenario or probe: V3, Whose a failure is);
- `cause`: what makes it happen and where — what you read in the code, then what the fix found (the implementer's `notes`) — or `not found`;
- `asked`: the `D<n>` or `A<n>` of each question it raised, or `nothing — <why>`;
- `fix`: `here, round <n>` with its `AC-<n>`; `own session, <slug>`; `in part <slug>`; `left`; or `none` when the record settled it;
- `end`: `gone in verification <n>`, the session's result, `written down`, or `settled by the record`.

**What the record settles.** A `fail` of the run's own is fixed without a question (V3). One that was there before the run is asked about: its text fixes what the product should do, and its base shows it was already so. Send every other new error to the refuter in one batch (question protocol, The record answers first), each with what was seen and where:

- `unreachable`, `no-outcome`, `discoverable` → recorded; nothing to do.
- `decided` — an acceptance criterion or a recorded decision states what the product should do there → a gate failure (step D): fixed, not asked. Only an earlier feature's decision states it, and the item touches no changed file → asked, with that decision as what the product should do: fixing it is more than this feature was asked for.
- `not-this-run`, `corroborated`, `inconclusive` → asked.

**Where to fix it.** One question per error — errors with one cause are one — at the verification that showed it, also beside a `fail`, so that its fix joins the same round. Look for its cause in the code before you ask. Say what was seen and where, whether it was already so before this run, its cause as far as you found it, and why it matters. Options, each worded as what it means:

- *Fix it in this run* — with a test, a review and a verification, before the final report; the change joins this feature's.
- *Fix it in its own session* — a new session that starts with `/uroboros:run` and this error loaded, on its own copy of the project; the final report waits for it and tells what it did. Offered only as *In its own session*, below, allows; when it is not, the question says why in one sentence.
- *Leave it written down* — nothing changes; the final report lists it.

More than four are first asked as one: *Fix them all in this run* / *Leave them all written down* / *Decide one by one*. Each error is its own `D<n>`, and one already answered is not asked again when a later verification shows it. In a split idea, read the `ERRORS` of the other parts first (parts protocol, P5, says where each is): one already asked there is not asked again — left there, it is left here; being fixed there or in a session of its own, its `fix` here is `in part <slug>` and nothing is built. *(Under `--auto`: each is left written down, as an `A<n>`, except one the user reports, below. Under `--only-business` it is asked: whoever uses the product can see it.)*

**In this run.** It is fixed like a `fail`, never by your hand. When `goal.md` does not state what the product should do there, that is a decision of its own: where to fix it does not say how it should behave. Ask what the record leaves open (question protocol), then add it to `goal.md` as the next `AC-<n>` and to `IDEA ITEMS` as the next `I<n>` (loop protocol, A criterion that appears mid-run; what sent it to be fixed — the answer, or the user's own words — is its confirmation), so its test is written before its code, and the review and the verification judge it. The implementer gets its `O<n>` with what was seen, where, and the cause you found; the next verification gets the `O<n>` in `FIXED` and reports it under `rechecked`: `still there` is a `fail`. How its rounds count: step D, Cap.

**In its own session.** That session runs the whole loop, asks its own questions, and its result comes back to this run: parts protocol, *Error part*. Its copy of the project starts from a commit, and the plugin never commits, so it lacks whatever is uncommitted here. Offer it only when every file the error involves — where it shows and where its cause is — is tracked and unchanged (`git ls-files --error-unmatch -- <files>` lists them all and `git status --porcelain -- <files>` prints nothing), HEAD is on a branch, and this session was not itself started with `--part=`.

**An error the user reports** — in the chat while the run is open, or after its report (implement protocol, After the run closes) — is one more entry, with their words in the private record. It does not go to the refuter: they saw it, so when you cannot see it happen, ask what they did, step by step. When their words ask for the fix, it is fixed in this run without the question above, unless they say where else; when they only say what they saw, the question is asked, unless `goal.md` or a decision of this run says what the product should do there: that is a failure of the run's own, fixed as any other. When they ask for its own session and *In its own session* does not allow it, say why and ask between the other two. *(Under `--auto` nothing is asked: it is fixed in this run, also in these two cases, and each such choice is an `A<n>`. The user came to report it, and left written down it would only tell them what they said. One you can neither see nor find the cause of is left written down, with what you tried.)* Fixed here, it joins the next implementer dispatch and that round's `FIXED`.

A run that stops names, in its stop message, each entry with no `end` and each session still working on one.

## V4 — Scenarios not run

A run does not close in silence over a scenario nobody could run. In this section a `sequence` probe counts as a scenario. When a verification has `not-run` scenarios and nothing above is left to fix or ask, list each one in plain words with its reason, in two groups: the ones that could run here if something were added — a connected browser, test data in the project's seed or fixture files, a way to plug a `sequence` probe's clock or services in from outside the project — and the ones nothing local can supply (an external service, production, a stand-in).

- **The first group has any** → ask one question about the run (never sent to the refuter), per the question protocol, showing both groups. Options: *Leave them unverified in this feature* / *I added what was missing — verify again* (re-dispatch V1 when the user answers — after the gate (A2) and a review of the change (step B) when what was added changed the product's code; that verification does not count against the round cap, a `fail` it finds does). After a second verification only the scenarios still `not-run` are listed.
- **The first group is empty** → there is nothing to decide: nothing is asked.

The list is part of the run's closing summary either way. Every scenario the user chose to leave is its own `D<n>` marked `not-run` *(under `--auto` nothing is asked, and each is an `A<n>` marked `not-run`)*; one nothing local can supply is no decision: record it as `not-run` under the round with its reason. Other `not-run` probes are not listed one by one: record them grouped by reason with their count. The closing record, the run's final one-line summary and the Loop Report's first line then read `complete — <n> scenarios not verified`, n counting every scenario that stayed `not-run`.

## Resume

A run interrupted during verification resumes at V1 of the recorded round.
