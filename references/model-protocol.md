# Model/effort protocol — who runs on what, and how each report is checked

Read at every start, before any role is dispatched, and again on every resume after a compaction or in a new session (SKILL.md, Your context).

## Model/effort protocol

Each role — refuter, reviewer, implementer, verifier — runs on a model + effort the user chooses at runtime. A choice given by flag (`--refuter=`, `--reviewer=`, `--implementer=`, `--verifier=`) IS the user's choice — record it and do not ask. A choice no flag gives is asked **when its role is about to be dispatched for the first time, and not before** (First use, below), so the user chooses knowing the work that role is about to do. Each is **two blocking `AskUserQuestion` calls, one after the other** — the family first, the effort once the family is answered, because the effort question marks by the family the user just chose (Recommended choices) and a call that held both would be written before that answer exists. Each question names the role and what it does in plain words, and the effort question also names the family chosen: question 1 = the model family (options: Fable, Opus, Sonnet, Haiku — each described as the latest release of that family — plus the "Other" the tool adds; never put version numbers in the options, they go stale); question 2 = the effort (options: low, medium, high, xhigh; `max` is accepted via "Other" — the question holds four options). Never combine model and effort into one question's options, and never put a role's effort question in the call that asks its family. Each option's label is the family name or the effort as written here, in every language, and nothing else — on a marked option, followed by its mark (Recommended choices, below); what the option is (the latest release of the family, what the effort does) goes in its description. The question hook knows these questions by those labels — the four families, or four efforts: a label with any other word makes it take the question for an ordinary one and refuse its mark.

**First use.** A role's choice is asked right before:

| Role | Its first dispatch |
|---|---|
| Refuter | the first batch sent to it — intake's first round (question protocol, The record answers first) |
| Reviewer | the first review — of `goal.md` on every size but small, of the first build round on a small run (loop protocol, step B) |
| Implementer | the first build round (implement protocol, step A) |
| Verifier | the first verification (verify protocol, V1) |

Intake's step 2 records the run's level (`LEVEL`) before any of these, so every question can mark by it (Recommended choices).

- **Under `--auto`** every choice no flag gives is asked right after intake's step 2 records the size and the level — before any role is dispatched — in two calls (a call holds four questions): the family question of every such role, then, once they are answered, the effort question of each, marked by the family its role just got. They are the only `AskUserQuestion` calls the run makes.
- **Before an idea is split into parts** every choice not yet recorded is asked, once, by the session that ran intake, in the same two calls as under `--auto`: each part inherits all four (parts protocol, P2).
- **In a prune** (`/uroboros:prune`) two roles are dispatched, each asked right before its first dispatch: the maker, marked by the implementer's rows, and the checker, by the reviewer's. Both mark at level 3, which a prune records as its `LEVEL` (prune protocol, T1).

**Recommended choices.** Two kinds of question mark options, and no other (question protocol, No option is recommended): the family and effort questions that settle a role's choice — at its first use, in the `--auto` calls after intake's step 2, or before a split (First use) — and the question that offers to raise a role's choice, which marks as that section says (loop protocol, A choice that proves too low). The mark is the word for "recommended" in the user's language, in parentheses, at the end of the label; the options are not reordered. A role's family and effort questions mark by the run's level (`LEVEL`, intake protocol, step 2; for a split idea, parts protocol, P2): the family question marks the family the second table gives the role at that level, and the effort question marks the rung of the family the user chose. A family's rung is the effort of its row at that level, unless the project's model record moves it (*The project's model record*, below).

`*` = measured in the testbed, at levels 3 and 4. How both tables were derived: README, *Which model the question marks*.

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

| Role | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Refuter | Sonnet | Sonnet | Sonnet* | Sonnet* | Sonnet |
| Reviewer | Sonnet | Sonnet | Sonnet | Sonnet | Opus |
| Implementer | Sonnet | Sonnet | Sonnet | Opus* | Opus |
| Verifier | Sonnet | Sonnet | Sonnet* | Opus* | Opus |

- **The effort question marks one effort, the chosen family's.** It is asked once the role's family is settled — the answer to the family question, after any question *An exact version* needs — so it marks one option: that family's rung at the run's level, whichever family was chosen, Haiku included. The family question still marks one family, never Haiku.
- **The mark names no family.** On the effort question as on the family question, the mark is the word for "recommended" alone — `medium (recommended)`, `medium (recomendado)`. The question hook refuses an effort mark that names a family or adds any other word, a second mark, and a marked effort question in the call that asks a family.
- **A family answer that already gives the effort** — "Other" with `opus high`, or a per-phase mapping with its efforts (*Reviewer*, below) — settles both: the effort question is not asked. A mapping that names families without their efforts gets one effort question per family it names, each saying which phases it covers and marking that family's rung.
- **The project's model record** (intake protocol, Project records) moves efforts only: the family marked stays the table's. For each family, read the role's latest entry at the run's level whose `<release>` is the one that family's alias resolves to now (Model guides). Its effort mark starts from the effort the entry ran on: after `short`, one effort above it; after `slack`, one effort below it; after `enough`, the entry's effort when it is above the family's rung at that level — a raise that worked is kept — otherwise the rung. Never below `low`, and never `max`: `xhigh` instead.
- **The mark is the label, and nothing else.** The marked option carries the same description as every other option: what the family is, or what the effort does. Neither the question nor any option says what the mark rests on, whether its rung was measured, or which level the run has. That is documented once, in the README (*Which model the question marks*).
- **Only for the releases measured.** A family whose latest release, by the model list in your environment context, is newer than the one its row rests on — Sonnet 5.5, Opus 5.5 and Haiku 5.5 from the testbed, Fable 5.2 from the guide — carries no effort mark; when that family is Sonnet or Opus, the family question marks nothing either.
- **The orchestrator** is never asked: it runs on the session's model, and the ladder has no row for it. The setting that fits it: Sonnet · high or Opus · low at levels 1 to 3, Opus · medium at levels 4 and 5. Intake names it in one line (intake protocol, step 2).

**How a choice is dispatched.** Each role is one agent — `uroboros-reviewer`, `uroboros-implementer`, `uroboros-verifier` (plugin-scoped name, e.g. `uroboros:uroboros-reviewer`) — that carries no instructions of its own. On every Agent call pass the chosen family alias (`fable`, `opus`, `sonnet`, `haiku`) as the call's `model` — it resolves to the latest release of that family — and the chosen effort as its `effort`, and make the first line of the prompt `INSTRUCTIONS: ${CLAUDE_PLUGIN_ROOT}/references/reviewer-instructions.md` (or `implementer-instructions.md`, `verifier-instructions.md`). If this session's Agent tool has no `effort` parameter (Claude Code before 2.1.292), stop before the first dispatch and say which version the plugin needs; never dispatch on an agent's own effort instead.

- **An effort that does not exist** (anything but low, medium, high, xhigh, max — via "Other" or a flag): ask again, naming the efforts that exist. *(Under `--auto`: it is asked in the calls after intake's step 2, as if the flag were missing.)*
- **An exact version** (e.g. "Opus 5"): if it is the latest release of its family per the model list in your environment context, record it and dispatch the family alias. Otherwise the alias would run a different release than the one named — ask one question per the question protocol: run on that family's latest release (name it) or choose another family. *(Under `--auto`: use the latest release and record `A<n>`.)*

- **Reviewer:** its answer governs every reviewer dispatch of the run until a raise changes it (loop protocol, A choice that proves too low) — do not re-ask per dispatch. **Per-phase mappings are allowed:** if the user's answer (typically via "Other") assigns different models/efforts to different phases — e.g. "Fable xhigh for plan and implement reviews, Sonnet high for the rest" — record the mapping and dispatch each review with the model/effort mapped to its phase.
- **Refuter:** its own choice, for every batch until a raise changes it. It is dispatched as `uroboros-reviewer` on its model and effort with `INSTRUCTIONS: ${CLAUDE_PLUGIN_ROOT}/references/refuter-instructions.md` as the first line.
- **Verifier:** its own choice. It is dispatched as `uroboros-verifier` with `INSTRUCTIONS: ${CLAUDE_PLUGIN_ROOT}/references/verifier-instructions.md` as the first line.
- **Implementer:** one choice until a raise changes it; every implementer of a wave or of a very large run's groups runs on it.
- **When `AskUserQuestion` is unavailable** (e.g. a headless `-p` session): a role no flag names runs on the family Recommended choices marks for it at the run's level, at that family's marked effort. Pass that family and effort on the dispatch as for any choice, and record one `A<n>` per role, naming the role, the pair and the level it came from — e.g. `A3: reviewer on Sonnet · low, its mark at level 2 (AskUserQuestion unavailable)`. The mark applies here even when a newer release of its family has shipped — the alias then runs the newer release, and the `A<n>` says so: a run that cannot ask still needs a choice. Each agent's frontmatter repeats its role's mark at level 4 and runs only if a dispatch carries no model at all; the refuter runs on the reviewer's agent and gets its own mark on the dispatch, like any choice.
- **Record** every choice when it is made, in the DECISION LOG and where the run's state is at that moment: the intake draft until the feature has its folder (the intake protocol copies it to `loop-state.md`), `loop-state.md` after.
- **On a resume** a recorded choice is not silently reused: confirm it when its role is next dispatched, once per resume — not at the start, and never for a role the rest of the run does not dispatch. A choice not yet recorded is asked at its role's first use, as in any run. A run started before 1.2.0 records the refuter and the verifier as following the reviewer: that is their recorded choice. A run started before 1.5.0 gets its level first (resume protocol, Runs from earlier versions). *(Under `--auto`: reuse every recorded choice and note the reuse in the log; ask the unrecorded ones at the start of the resume — or, on a resume in intake before step 2 is recorded, right after it.)* A part session's first start confirms nothing (parts protocol, P4); a relaunch by the Stop hook or a compaction, in the session that owns the run, is not a new start and confirms nothing.
- If a dispatch is due and no choice is recorded, apply the protocol now (once) — never substitute a model of your own outside the assumption mechanism.

**Model guides.** A model release sometimes ships with its own prompting guidance. The plugin carries it curated per exact release in `${CLAUDE_PLUGIN_ROOT}/references/model-guides/<family>-<version>.md` (e.g. `opus-5.5.md`), with one section per role: `## Orchestrator`, `## Reviewer`, `## Implementer` (and `## Refuter` or `## Verifier` when the guide has advice for that role).

- **Subagents.** Once a subagent's choice is settled, resolve its family alias to the exact release it runs on — the latest release of that family per the model list in your environment context. If `<family>-<version>.md` exists for that release, paste its section for the role, verbatim, as a `MODEL GUIDE:` block into every dispatch of that agent. A guide for any other release of the family is never applied. If the release cannot be resolved, or no guide exists for it, dispatch without one.
- **Yourself.** At the start of the run (and of a resume), do the same for the model you are running on: if a guide exists for your exact release, read its `## Orchestrator` section and follow it for the whole run.
- **Record** under `MODEL GUIDES` in the DECISION LOG and `loop-state.md`, per role (orchestrator, reviewer, refuter, implementer, verifier): the resolved release and the guide applied, or `none` — noting when a guide exists only for another release of the family. Re-resolve on a resume; a new release may have shipped.
- **Precedence.** A guide never overrides the Hard rules, this protocol, the question protocol, or a return contract. On a conflict the plugin rule wins; note the conflict in `loop-state.md`.

**Model check.** Every subagent report carries a `model:` line with the exact model it ran on. If it differs from the release the alias resolved to — ignoring a context-window suffix such as `[1m]` — that dispatch did not run on the chosen model (e.g. its safeguards rerouted it to an older one): do not use the report yet — ask via `AskUserQuestion`, per the question protocol, whether to accept this dispatch's result or re-dispatch it. *(Under `--auto`: discard the report and re-dispatch once; if the mismatch repeats, stop and report — never assume past it.)* Record every mismatch and its resolution in `loop-state.md`.

**Short reports.** Every report stays in your context for the rest of the run, so each role's contract carries the same *Cite, do not paste* line, word for word (`scripts/check-coherence.js` keeps them alike). Evidence per criterion is still required, in that form. It changes how fields are filled, not which fields there are: a report that pastes still meets the Contract check and is not repaired for it.

**Contract check.** After the Model check, check every report against the output block of its role file. It breaks the contract when the block or a required field is missing — an implementer's `unrequested` included: a report without that line has not declared `none`; when `status: CLEAN` comes without an `evidence` block; when that block leaves out a criterion — on goal, plan and implement, any `AC-<n>`; on goal, and on an implement review that carries `GOAL_REVIEW: pending`, also any `I<n>`; on goal and implement, also any `GT<n>` — or is empty; or when a `refuted` result has no `reason` or no `proof`. A broken report is not used. Repair it once, asking only for what is missing: with `SendMessage` to the same agent when this session has that tool, otherwise with a fresh dispatch of the same role, inputs and model plus a `REPAIR:` line naming what was missing. If the repaired report still breaks the contract — a signal (Signals, below) — dispatch the role fresh once more; if that report breaks it too, stop and report, in every mode. Record each repair in `loop-state.md`.

**Signals.** After the Contract check of every report — at intake too, where the refuter's report can give one — and after every gate run and verification, check the signals of loop protocol, A choice that proves too low. One that fires during intake is handled as that section says: read `${CLAUDE_PLUGIN_ROOT}/references/loop-protocol.md` for it.
