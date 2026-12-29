# Parts protocol — work of one run in more than one session

Read this when intake's split question (intake protocol, step 3) ends with parts to run at the same time, when the user sends an error to its own session (verify protocol, Errors found while testing), when a run starts with `--part=`, and when a resumed run's state file holds `PARTS`.

**Terms.** A *part* is one slice of a split idea that can ship on its own. The session that ran intake carries the *main part*. Every other part runs in a *part session*: a full Claude Code session of its own — never a subagent, which cannot ask the user anything — in its own git worktree, with its own orchestrator, reviewer, state file and Loop Report. An *error part* is one error found while testing (verify protocol): the run that found it is its main part, and P1 does not apply to it. What else differs is under *Error part* in each step.

## P1 — Which parts start now

- Record the parts in the intake draft as `PARTS`: per part a slug, its scope in one line, and `after: <slug>` when it needs code another part writes. A worktree starts from a commit and the plugin never commits (hard rule 6), so one part cannot see another's code: only parts without `after:` start now. A part with `after:` goes to **Out of scope** as a future run, named with the part it waits for.
- Intake goes on for the whole tree: every part's decisions, each asked once and recorded with the parts it applies to. Step 5's summary groups them by part and gives each part its own size, type of work and level.
- No part session starts, the other parts become future runs, and the user is told why, when there is no git repository or HEAD is detached.
- Uncommitted changes outside `.uroboros/` (`git status --porcelain`) are not in a new worktree. List them and ask per the question protocol — a question about the run, never sent to the refuter: *Start the parts without these changes* / *Only this part now*.

## P2 — The part draft

After step 5 confirms, ask every model/effort choice not yet recorded — the parts are about to use all four roles, and each inherits them (model protocol, First use). Each question marks by the highest level among the main part and the parts that start now (model protocol, Recommended choices). Then write `.uroboros/parts/<slug>/intake.md` for each part that starts now: a complete intake draft (intake protocol, The intake draft) for that part alone.

- `PART: <slug> — <scope>`, `MAIN: <absolute path of this checkout>` and `BASE: <branch> @ <sha>` (the current HEAD). The draft holds none of the user's text (hard rule 9): P3 adds where the part reads it.
- ACTIVE FLAGS, the `UROBOROS:` line, `LANGUAGE`, every model/effort choice, `EARLIER FEATURES`, `SURFACES`, `READERS`, the size, the type of work and the level.
- Every `IDEA ITEMS` entry, each marked with the part that carries it: this part builds its own, and the reviewer reads the others as carried elsewhere.
- Every DECISION LOG entry that applies to the part, under the id it has here, and the `GUARANTEES` and `BREAKERS` entries of the work the part builds; what is out of scope, the other parts among them.
- `INTAKE: confirmed`. No `SESSION:` line: the part session writes its own.

**Error part.** You know what was seen, not everything its fix will need decided, so the draft leaves its intake to do. Write it when the user's answer arrives, with `PART` (the error in one line), `MAIN` and `BASE` as above and:

- `ERROR: O<n>` and its entry of `ERRORS` as it stands — what was seen, how to see it again, the cause as far as it is known — with the `VERIFY COMMANDS`.
- ACTIVE FLAGS, the `UROBOROS:` line, `LANGUAGE`, every model/effort choice, and `EARLIER FEATURES` by absolute path, this run's own state file among them: its worktree does not hold what is uncommitted here.
- `IDEA ITEMS`: one, the error to fix; and every DECISION LOG entry that says something about it, under the id it has here.
- `INTAKE: open`.

Its private record is a new one, `…/uroboros/private/<slug>.md` (P4), named in the draft's `PRIVATE RECORD:` line: as `IDEA`, the error as the question put it to the user and their answer as given. A copy of this run's would give that session this feature's idea as its own.

## P3 — Starting a part session

For a split idea, finish your own step 6 and the intake protocol's last section first. Then add `PRIVATE RECORD: <the absolute path of this run's private record>` to each part draft — the record has its final name only now — and start the parts.

Every part session gets the same first prompt — `/uroboros:run --part=<absolute path of its draft>` followed by the run's flags — and runs on this session's model and effort. A session a host tool starts receives that prompt as plain text and invokes the skill itself, which is why the skill allows it. Use the first means this session has:

1. **A host tool that starts a separate Claude Code session in its own git worktree.** The Claude desktop app gives its sessions one, `mcp__ccd_session__start_session`. Start the part with it: its own worktree, cut from the BASE branch; this session's model; the prompt above. The user's answer — to the split question, or to where an error is fixed — is the request for it. If the tool refuses to start a session because this turn did not begin with the user's own words — the desktop app starts one directly only then — propose each part with it instead, which shows the user a card, and tell the user in one line that each part starts when they open its card.
2. **By hand.** Create the worktree — `git worktree add -b <slug> .claude/worktrees/<slug> <BASE sha>` — and give the user, per part, the two commands to run in a terminal: `cd <worktree>` and `claude "<prompt>"`.

Record each part under `PARTS` in `loop-state.md`: its slug, how it was started, the session's name or id, its worktree once known, and `proposed` until something shows it started (P5) — a card nobody opened and a command nobody ran look the same from here. Tell the user in one message which parts are running, that each asks its questions in its own session, and how to open it. An error part's `fix` in `ERRORS` names it, and your own rounds go on meanwhile.

## P4 — A run started with `--part=`

- If the draft is not at that path, the run that wrote it took the part back: say so and stop. If its `MAIN` is this checkout, no part starts here. In the session that owns that run, the user chose the desktop app's *Do it here*, which sends the prompt to it as a message: for an error part that is the answer *Fix it in this run*, and the part is taken back (P5). Otherwise a part needs a worktree of its own: say so and give the commands of P3, item 2.
- If this worktree's intake draft or marker names this part, it is a resume: Phase −1 as written, taking out a `PART ENDED:` written before.
- Otherwise read the draft at that path. Every session of the repository reads the part's private record, `…/uroboros/private/<part slug>.md`, also once this worktree is merged or removed, so the main run is told there: write `PART STARTED: <this worktree>, <its branch>` in it as soon as it has that name, and when the part is over — closed, stopped, or never begun — `PART ENDED: <complete | stopped | not here> — <why, unless complete>` with the Loop Report below it when there is one.
- If `git merge-base --is-ancestor <BASE sha> HEAD` fails, this worktree does not start from the commit the part was cut at: end the part as `stopped`, tell the user, change nothing else.
- Copy the draft to `.uroboros/intake.md`, add `SESSION: <this session's id>`, and resume it as an interrupted intake (Phase −1) whose frontier is empty and whose step 5 is confirmed: go on from intake protocol, step 6. Copy the private record the draft names to `…/uroboros/private/<part slug>.md`: this session's messages and answers go to that copy. Intake is confirmed: none of it is asked again, and the recorded model/effort choices are not re-confirmed — the user gave them in this same intake. A decision the draft lacks is asked in the phase that finds it, as in any run.
- **Error part.** Copy the draft and add `SESSION:` the same way; its private record already has its name. See the error in this worktree before anything else: do what the draft says shows it or, when that cannot run here, find its cause in the code here. When it is not here, it depends on work the main run has not committed: end the part as `not here`, with what you tried, and tell the user that the run that found it will ask them again. Otherwise go on from intake protocol, step 2, as a run of its own — its size, the questions its fix raises, the summary — asking nothing the draft records, the model/effort choices included.
- The marker (intake protocol, Branch, state file and marker) carries `"part": "<slug>"`. The main run reads this part's Loop Report from its `<dir>/loop-report.md`. An error part's report ends by naming the run that waits for it, and that `/uroboros:run` with no arguments in `MAIN` goes on with it when its session is closed.
- Everything else is a run like any other: its own questions, reviews, gate, verification and report. It never commits and never writes outside its worktree, except its own private record in the shared `.git`.

## P5 — The main part waits, then reports once

- A part's worktree is the entry of `git worktree list --porcelain` whose `.uroboros/active-run.json` — before the feature has its folder, whose `.uroboros/intake.md` — names the part. A part has started when a worktree names it or its private record holds `PART STARTED:`. It is over when that record holds `PART ENDED:`, when its marker says `stopped`, when its marker says `complete` and its `<dir>/loop-report.md` is written, or when it had started and its worktree is gone: with no `PART ENDED:`, the user removed it before it ended, which counts as `stopped`. Until then it is `active`.
- **Error part.** The report waits for each one, so before you close your own run ask about each one that will not come back by itself: still `proposed` — *Wait for it* / *Fix it in this run* / *Leave it written down*; ended `not here` or `stopped` — the last two only, asked when it ends if that is while you wait. Either of those two takes the part back: its entry leaves `PARTS`, its draft is deleted, so a card opened later starts nothing, and its `fix` in `ERRORS` says the new place. *Fix it in this run* goes on as the verify protocol says; once your run has closed, it reopens it (implement protocol, After the run closes). When an error part is over, write in its `ERRORS` entry what its state file and report say, restated: the cause it found, each question with its answer, what changed, its gate, review and verification, its branch and worktree — or where it stopped and why.
- When your own run closes (loop protocol, Closing the run) and a part is not over, record `LOOP REPORT: waits for <slug>, …` and do not report yet. A part still `proposed` counts as `active`; if the user says they will not start it, it becomes a future run — an error part is taken back and its error left written down. While a part is `active`, tell the user which parts are still running — a part that waits for an answer stays `active` — and wait: with one background shell command that returns once every part is over (it checks every 30 seconds), or, where the host tells you each time a session you started ends a turn, by reading the markers again at each notice. Such a notice is not the end of the part: only what the first item reads says so.
- A resume that finds `LOOP REPORT: waits for` checks the parts before anything else.
- When every part is over, record `LOOP REPORT: pending`, delete `.uroboros/parts/`, produce the joint report (loop-report.md, Parts) and record `LOOP REPORT: delivered`. If the user asks for the report before that, give it with what is still running named as such, and leave the line as it is: the results still come back.
- Never remove a worktree: each one holds work that is not committed.
