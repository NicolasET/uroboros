# Model/effort protocol — who runs on what, and how each report is checked

Read at every start, before any role is dispatched, and again on every resume.

## Model/effort protocol

Each role — refuter, reviewer, implementer, verifier — runs on a model + effort the user chooses at runtime. A choice given by flag (`--refuter=`, `--reviewer=`, `--implementer=`, `--verifier=`) IS the user's choice — record it and do not ask. A choice no flag gives is asked **when its role is about to be dispatched for the first time, and not before** (First use, below), so the user chooses knowing the work that role is about to do. Each is one blocking `AskUserQuestion` call that holds **two separate questions** for that role, each naming the role and what it does in plain words: question 1 = the model family (options: Fable, Opus, Sonnet — each described as the latest release of that family — plus free-form "Other"; never put version numbers in the options, they go stale); question 2 = the effort (options: low, medium, high, xhigh; `max` is accepted via "Other" — the question holds four options). Never combine model and effort into one question's options. The option labels are the family names and the effort levels as written here, in every language: the question hook knows this question by them. One option of each question may carry a mark (Recommended choices, below).

**First use.** A role's choice is asked right before:

| Role | Its first dispatch |
|---|---|
| Refuter | the first batch sent to it — intake's first round (question protocol, The record answers first) |
| Reviewer | the first review — of `goal.md` on a medium or large run, of the first build round on a small one (loop protocol, step B) |
| Implementer | the first build round (implement protocol, step A) |
| Verifier | the first verification (verify protocol, V1) |

- **Under `--auto`** every choice no flag gives is asked at the very start instead — right after parsing the flags, before intake — in as many calls as it takes (a call holds four questions). They are the only `AskUserQuestion` calls the run makes.
- **Before an idea is split into parts** every choice not yet recorded is asked, once, by the session that ran intake: each part inherits all four (parts protocol, P2).

**Recommended choices.** This is the one question of a run that marks an option (question protocol, No option is recommended). In a role's two questions, the family and the effort of its row carry the mark — the word for "recommended" in the user's language, in parentheses, at the end of the label — and the marked option's description says in one sentence, in the user's language, what the mark rests on. No other option of the run is ever marked, and these are not reordered.

| Role | Family | Effort | What the mark rests on |
|---|---|---|---|
| Refuter | Sonnet | medium | Anthropic's guide: well-defined, repeated agent tasks. Testbed: no real catch lost to the refuter in 24 reviews. |
| Reviewer | Opus | medium | Anthropic's guide: the starting point for most work. Testbed: 23 of 24 planted defects, nothing reported on clean copies. |
| Implementer | Sonnet | high | Anthropic's guide: a feature built against a spec. Testbed: 14 of 14 hidden tests in 6 runs, at half Opus's token price. |
| Verifier | Sonnet | high | Testbed: 15 of 15 planted defects, no false failure, 41% below Opus at medium. The guide names no model for verification. |

- **Sources.** Anthropic's guide is [Which Claude model should you build with?](https://claude.dev/blog/which-claude-model-should-you-build-with/) (2026-11-09). The measurements are uroboros 1.1.0 on Sonnet 5.5, Opus 5.5 and Fable 5.2, each role changed alone against Opus at medium ([uroboros-testbed, `results/1.1.0/variants/`](https://github.com/NicolasET/uroboros-testbed/tree/main/results/1.1.0/variants)).
- **Only for the releases measured.** When the model list in your environment context shows a newer release of Sonnet, Opus or Fable than those, mark nothing: the comparison no longer holds.
- **What they do not say.** They come from one small feature, where Opus at medium already caught everything planted, so they show where a cheaper model lost nothing — not what a harder feature needs. The guide itself points to Opus or Fable for a migration or a hard optimization, even with a clear spec. The choice stays the user's.

**How a choice is dispatched.** Each role is one agent — `uroboros-reviewer`, `uroboros-implementer`, `uroboros-verifier` (plugin-scoped name, e.g. `uroboros:uroboros-reviewer`) — that carries no instructions of its own. On every Agent call pass the chosen family alias (`fable`, `opus`, `sonnet`, `haiku`) as the call's `model` — it resolves to the latest release of that family — and the chosen effort as its `effort`, and make the first line of the prompt `INSTRUCTIONS: ${CLAUDE_PLUGIN_ROOT}/references/reviewer-instructions.md` (or `implementer-instructions.md`, `verifier-instructions.md`). If this session's Agent tool has no `effort` parameter (Claude Code before 2.1.292), stop before the first dispatch and say which version the plugin needs; never dispatch on an agent's own effort instead.

- **An effort that does not exist** (anything but low, medium, high, xhigh, max — via "Other" or a flag): ask again, naming the efforts that exist. *(Under `--auto`: it is asked in the calls at the start, as if the flag were missing.)*
- **An exact version** (e.g. "Opus 5"): if it is the latest release of its family per the model list in your environment context, record it and dispatch the family alias. Otherwise the alias would run a different release than the one named — ask one question per the question protocol: run on that family's latest release (name it) or choose another family. *(Under `--auto`: use the latest release and record `A<n>`.)*

- **Reviewer:** its answer governs every reviewer dispatch of the run — do not re-ask per dispatch. **Per-phase mappings are allowed:** if the user's answer (typically via "Other") assigns different models/efforts to different phases — e.g. "Fable xhigh for plan and implement reviews, Sonnet high for the rest" — record the mapping and dispatch each review with the model/effort mapped to its phase.
- **Refuter:** its own choice, for every batch of the run. It is dispatched as `uroboros-reviewer` on its model and effort with `INSTRUCTIONS: ${CLAUDE_PLUGIN_ROOT}/references/refuter-instructions.md` as the first line.
- **Verifier:** its own choice. It is dispatched as `uroboros-verifier` with `INSTRUCTIONS: ${CLAUDE_PLUGIN_ROOT}/references/verifier-instructions.md` as the first line.
- **Implementer:** one choice per run; every implementer of a wave runs on it.
- **When `AskUserQuestion` is unavailable** (e.g. a headless `-p` session): dispatch each role without a model or effort override — its agent's frontmatter: `fable` high for the reviewer, the refuter and the verifier, `opus` xhigh for the implementer — recorded as `A<n>`.
- **Record** every choice when it is made, in the DECISION LOG and where the run's state is at that moment: the intake draft until the feature has its folder (the intake protocol copies it to `loop-state.md`), `loop-state.md` after.
- **On a resume** a recorded choice is not silently reused: confirm it when its role is next dispatched, once per resume — not at the start, and never for a role the rest of the run does not dispatch. A choice not yet recorded is asked at its role's first use, as in any run. A run started before 1.2.0 records the refuter and the verifier as following the reviewer: that is their recorded choice. *(Under `--auto`: reuse every recorded choice and note the reuse in the log; ask the unrecorded ones at the start of the resume.)* A part session's first start confirms nothing (parts protocol, P4); a relaunch by the Stop hook or a compaction, in the session that owns the run, is not a new start and confirms nothing.
- If a dispatch is due and no choice is recorded, apply the protocol now (once) — never substitute a model of your own outside the assumption mechanism.

**Model guides.** A model release sometimes ships with its own prompting guidance. The plugin carries it curated per exact release in `${CLAUDE_PLUGIN_ROOT}/references/model-guides/<family>-<version>.md` (e.g. `opus-5.5.md`), with one section per role: `## Orchestrator`, `## Reviewer`, `## Implementer` (and `## Refuter` or `## Verifier` when the guide has advice for that role).

- **Subagents.** Once a subagent's choice is settled, resolve its family alias to the exact release it runs on — the latest release of that family per the model list in your environment context. If `<family>-<version>.md` exists for that release, paste its section for the role, verbatim, as a `MODEL GUIDE:` block into every dispatch of that agent. A guide for any other release of the family is never applied. If the release cannot be resolved, or no guide exists for it, dispatch without one.
- **Yourself.** At the start of the run (and of a resume), do the same for the model you are running on: if a guide exists for your exact release, read its `## Orchestrator` section and follow it for the whole run.
- **Record** under `MODEL GUIDES` in the DECISION LOG and `loop-state.md`, per role (orchestrator, reviewer, refuter, implementer, verifier): the resolved release and the guide applied, or `none` — noting when a guide exists only for another release of the family. Re-resolve on a resume; a new release may have shipped.
- **Precedence.** A guide never overrides the Hard rules, this protocol, the question protocol, or a return contract. On a conflict the plugin rule wins; note the conflict in `loop-state.md`.

**Model check.** Every subagent report carries a `model:` line with the exact model it ran on. If it differs from the release the alias resolved to — ignoring a context-window suffix such as `[1m]` — that dispatch did not run on the chosen model (e.g. its safeguards rerouted it to an older one): do not use the report yet — ask via `AskUserQuestion`, per the question protocol, whether to accept this dispatch's result or re-dispatch it. *(Under `--auto`: discard the report and re-dispatch once; if the mismatch repeats, stop and report — never assume past it.)* Record every mismatch and its resolution in `loop-state.md`.

**Contract check.** After the Model check, check every report against the output block of its role file. It breaks the contract when the block or a required field is missing — an implementer's `unrequested` included: a report without that line has not declared `none`; when `status: CLEAN` comes without an `evidence` block; when that block leaves out a criterion — on goal, plan and implement, any `AC-<n>`; on goal, and on an implement review that carries `GOAL_REVIEW: pending`, also any `I<n>` — or is empty; or when a `refuted` result has no `reason` or no `proof`. A broken report is not used. Repair it once, asking only for what is missing: with `SendMessage` to the same agent when this session has that tool, otherwise with a fresh dispatch of the same role, inputs and model plus a `REPAIR:` line naming what was missing. If the repaired report still breaks the contract, dispatch the role fresh once more; if that report breaks it too, stop and report, in every mode. Record each repair in `loop-state.md`.
