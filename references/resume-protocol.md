# Resume protocol — picking up an interrupted run

Read when a start finds no new idea (SKILL.md, Phase −1): an empty input or one that says to resume or continue, a relaunch by the Stop hook, or a compaction. After a compaction the plugin's SessionStart hook (`hooks/resume-context.js`) names the run skill, this file, the state file and the marker for the owning session to re-read before it goes on with this check. A relaunch by the Stop hook reads again no protocol it has already read (SKILL.md, Your context): where a case below says to read a protocol, it reads only one not yet in its context.

## What was interrupted

- `.uroboros/intake.md` exists → the run was interrupted during intake. Restore its ACTIVE FLAGS (overridden by flags on this invocation), its `LANGUAGE` (SKILL.md, The user's language), its decision tree and its logs, and continue the intake protocol from the recorded frontier.
- The marker's `mode` is `prune` → it is a prune, not a run. Tell the user that `/uroboros:prune` with no arguments resumes it, and change nothing in its folder.
- The marker names a run that is `"active"` or `"stopped"` and whose state file shows it incomplete → resume it. Write this session's id into `session_id` and `"active"` into `status` with Edit (SKILL.md, Your context), restore the recorded ACTIVE FLAGS and `LANGUAGE` (SKILL.md, The user's language), re-resolve the MODEL GUIDES, and read the protocol of the recorded point: the loop protocol always; the plan protocol while the plan of a large or very large run is not CLEAN; the implement protocol from the first implementer dispatch on; the verify protocol during verification. Check open dispatches and stale results (loop protocol) and base drift (implement protocol, step A, item 2), then continue from the recorded point — never from intake. Follow again each guarantee whose `CHECKED:` line stops before the last recorded decision (intake protocol, step 4, Guarantees after each round).
- The marker names a run that is `"complete"` and whose report is not delivered: write this session's id into `session_id`, so the hooks act for it here, and leave `status` as it is. Its state file holds `LOOP REPORT: waits for` — `JOINT REPORT: pending` in a run from an earlier version — → read the parts protocol and follow P5. `LOOP REPORT: pending` → its report is still owed: go on from the loop protocol, Closing the run, after the closing record.
- Neither → tell the user there is nothing to resume and ask for an idea.

## Runs from earlier versions

**A run started before 1.0.0 on this flow** (`--goal`) resumes like any other. A size recorded as `standard` reads as *medium*. Its state file holds the idea and the user's messages as typed: it is that run's record and is not rewritten, and what the user types from now on goes to a private record. One without `IDEA ITEMS` was started before 0.32.0: list them from the recorded idea.

**A run started before 1.5.0** has no `LEVEL` line: at the resume, derive it from its `SIZE` and `WORK` as intake's step 2 does, record it the same way and tell the user in one line — a run still in intake before step 2 gets it there. One started before 1.4.0 has no `WORK` line either: classify it first as intake's step 2 does, from the intake draft when the run is still in intake, otherwise from `goal.md`, `plan.md` and the code, and record it the same way.

**A run started before 1.11.0** — its `UROBOROS:` line names an earlier version first — has no `GUARANTEES` or `BREAKERS` line. One still in intake records them at the resume as intake's step 2 does and asks what they open in its next round; one past intake records `GUARANTEES: none — started before 1.11.0` and `BREAKERS: none`, and nothing judges a guarantee in it unless one is added later (loop protocol, step D, Guarantees after every answer).

**A run whose state file has no `ERRORS`** started before errors found while testing had a record. List in it what its verifications recorded as `observed` or `base: fails too`, and ask about the ones nobody was asked about before the run closes (verify protocol, Errors found while testing).

**An unfinished run of spec-kit's pipeline.** A resume that finds one — a marker with `mode: "sdd"`, or a state file under `specs/` whose phases are specify to implement — does not continue it: those phases left the plugin in 1.0.0. Tell the user that 0.32.0 can finish it, or that a new run can start from it: its `spec.md` and `plan.md` read as references, and its decisions count as an earlier feature's, so nothing decided is asked again. Change nothing in that folder.
