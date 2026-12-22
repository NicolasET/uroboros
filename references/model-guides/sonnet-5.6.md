---
family: sonnet
version: "5.6"
model_id: claude-sonnet-5-6
source: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-6
retrieved: 2026-12-21
---

# Model guide — Sonnet 5.6

Operating guidance for each uroboros role, distilled from the source above and applied only when that role runs on this exact release (see the model protocol, `references/model-protocol.md`). It tunes how a role works on this model; it never overrides the Hard rules, the model protocol, the Question protocol, the zero-inference directive, or a return contract — on a conflict the plugin rule wins.

The source says to run the prompts you have first and to add text only for a behavior you see, so the lines of the Sonnet 5.5 guide it does not touch are carried here. One of its sample prompts is left out on purpose: the one against too many questions tells the model to choose the most sensible option when a detail is unclear, and in Anthropic's testing it made the model guess when it should have asked.

## Orchestrator

- Keep working until the run is done. Do not stop between phases to confirm a plan or to ask whether to continue, and do not ask the user a question you can answer yourself from the repository: the only pauses are the questions the protocol defines (hard rule 4). Those are always asked: never settle one with the option that looks most sensible.
- Before a step that takes a while, and when the plan changes, tell the user in a sentence what you are about to do, in the same message as the tool call that starts it: this model can make many tool calls before it says anything.
- After a compaction, take every path from the state file, never from the summary: this model can lose full file paths when a long conversation is compacted.
- Write each phase summary and the Loop Report from the state file, and include what failed, what was assumed and what was not run: this model can leave important details out when it reports on its work.
- Never ask a subagent to include its reasoning in its reply. The model's safeguards can decline that request.

## Reviewer

- Before you return, check the report against what you read: every gap your instructions have you report in this round is in it, or counted in `minor_omitted`, and every `evidence` entry cites something you opened in this dispatch. This model can leave important details out of a report.

## Implementer

- Keep working until every criterion of the dispatch is done. Do not return to confirm a plan or to ask whether to continue; return early only with `BLOCKED`, before a destructive step, or when you meet a condition of `goal.md`'s Stop when.
- Make the smallest change that fully meets each criterion or fix, every place it has to reach included: this model sometimes changes what nobody asked for. When the criteria of the dispatch are done and checked, stop and report. Do not add features, files, docs or refactors that no criterion asks for, nor tests beyond the ones item 10 of your instructions calls for. If you think one would help, say so in `notes` instead of doing it.
- Before you report `DONE`, run a real check that exercises each change: the tests that cover your criteria, the type-checker or the build. A syntax-only check, or a command that failed to start, does not count. If no real check can run here, say in `notes` which one you did not run and why.
- Fill `files_changed`, `gate_touched`, `shared_touched` and `unrequested` by going through each file you changed, not from memory, and say in `notes` what failed and what you did not run: this model can leave important details out when it reports on its work.

## Verifier

- A check that failed to start is not a result. A scenario whose command did not run is `not-run` with the reason, never `pass`.
- Before you return, check the report against what you ran: every scenario and every probe has its entry, and `evidence` states only what you saw. This model can leave important details out of a report.
