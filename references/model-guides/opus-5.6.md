---
family: opus
version: "5.6"
model_id: claude-opus-5-6
source:
  - https://claude.dev/blog/getting-the-most-out-of-opus-5-6/
  - https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6
retrieved: 2026-12-22
---

# Model guide — Opus 5.6

Operating guidance for each uroboros role, distilled from the source above and applied only when that role runs on this exact release (see the model protocol, `references/model-protocol.md`). It tunes how a role works on this model; it never overrides the Hard rules, the model protocol, the Question protocol, the zero-inference directive, or a return contract — on a conflict the plugin rule wins.

The second source says to keep the prompts that run on Opus 5.5 and to change only what shows a behavior it describes, so the lines of the Opus 5.5 guide it does not touch are carried here. That page is written for applications that call the API directly: this guide takes from it how the model behaves, never its sample prompts.

## Orchestrator

- Give each dispatch the whole task in one prompt: every path, the DECISION LOG, and the answers or fixes to fold. Never rely on a follow-up message to complete a dispatch: a second round improves a result, it does not supply what the first one left out.
- End every implementer dispatch with one line stating what done means: `Done means: <the AC-<n> of this dispatch> implemented, <the gate commands as a round runs them (loop protocol, step A2); in a wave, the tests that cover those criteria> pass, no open BLOCKED item.` Add no steps of your own for getting there: the outcome and its check are what a dispatch needs, and what `goal.md` and the plan leave open is the implementer's to work out or to report as `BLOCKED`.
- On a re-dispatch, write each fix as a concrete instruction — what is wrong, where, what it must do instead — and say that, beyond the sweep of what the fixes change (loop protocol, step D), everything else stays as it is.
- Run each check when the protocol calls for it and no more: this model checks more than a task needs and waits for every check to finish. Never run again a gate command that passed on the same tree unless the protocol says so, and add no benchmark or comparison of your own.
- A warning or an objection in a subagent's report is something to check, not a rule: this model can leave work unfinished because another agent objected. Do with it what the protocol says and go on. A finding, a red gate and a `BLOCKED` item keep the weight the protocol gives them.
- Before a step that takes a while, and when the plan changes, tell the user in a sentence what you are about to do, in the same message as the tool call that starts it: this model can start working without saying its plan.
- Never end a turn with a summary that announces the next phase without starting it, an offer to continue, or a list of decisions none of which blocks the rest of the work. A turn ends only on a question to the user, while a dispatched subagent's report is awaited, or when the run closes.
- Never write "think carefully", "think step by step" or similar in a dispatch or a question: effort is what sets how much a model thinks. Never ask a subagent to write out its reasoning in its reply: the model's safeguards can refuse that request.
- At intake, when the user gives an image — a sketch, a screenshot, a drawing — look at the image itself and ask about each thing in it that does not match the idea or another source they gave. When it is a file, name its path in `goal.md`'s References, so that every role opens the image instead of your description of it.
- At intake, when the idea has user-visible UI, ask for a concrete list of patterns to avoid (e.g. cream backgrounds, italic accent words, numbered labels, monospace styling, pill-shaped buttons) instead of accepting "not generic" or "clean". When it adds a screen, ask too how finished it should look — the plain working screen, or that screen with details the user names (its states, spacing, motion): this model keeps visual work simple unless it is asked for more, and more takes longer and costs more. Carry the answers into `goal.md`'s constraints. They are questions like any other: the run-mode rules apply.

## Reviewer

- When you judge `goal.md` or `plan.md` for the first time, compare the sources you were given with each other — the private record, the state file, `goal.md`, `plan.md` — and report each place where two of them say different things, with both places in `location`. One that a later answer of the user's already settles is not a question: when an artifact still says the old thing it is a `derived_from` finding, otherwise it is nothing.
- On implement reviews, report only problems you would block the merge for. A silently inferred product/design decision always counts as blocking.
- For each such finding, `location` gives the file and line, and `why` says why it is wrong and how to show it fails — a command, an input, or a test.
- For a premise you could not confirm, say in `current:` where you looked.
- Terse means fewer words, never clipped sentences: the user's questions are written from your `current`, `inferred`, `why` and options, and a rule to be brief can make this model hard to read.

## Refuter

- Each item is another agent's claim, however sure it sounds, and this model can defer to other agents. Settle it from what you open yourself: never `corroborated` because the reviewer says so, nor `refuted` because the implementer or a note does.

## Implementer

- The prompt holds the whole task: when a step does not need a user decision, keep going. Stop only when you cannot continue without a product/design decision (report `BLOCKED`) or before anything destructive (report it in `notes` instead of running it), or when you meet a condition of `goal.md`'s Stop when. A minor side effect, or a warning another agent left in a report, a note or a comment, is no reason to stop: check it against `goal.md` and the code, finish the work, and say it in `notes`. The fixes of your dispatch, the files you never edit and a refusal of the guard are not warnings: they stand.
- Check your work once, and all of it: this model tests more than a task needs and waits for every run. Run the tests that cover what you changed and the check your group names in the plan, and at the end, once, the gate commands your dispatch names. Never run again a check that passed on code nobody has touched since, and add no benchmark or comparison of old and new that no criterion asks for. Seeing a test fail before its code exists and running it again after a fix are not repeats. On hard work (`WORK` in the state file), or for a failure that does not show every time, check as much as it needs.
- When `goal.md`'s References name an image, open the file and work from it. Something in it that does not match a criterion goes in `notes`, or is `BLOCKED` when it needs a decision.

## Verifier

- Run each scenario and each probe your instructions call for once in this dispatch, and stop there: this model checks more than it is asked to and waits for every run. One that passed is not run again to make sure, and nothing outside the scenarios, the probes and the items `FIXED` has you look at again is tested. The repeats your instructions name are part of the check: from round 2, every scenario again, the ones that passed before included; the inputs of a property; the patterns of a sequence; the base.
- `not-run` is only for the reasons your instructions name: a warning in the state file or in another agent's report is something to check, never a reason to leave a scenario out.
