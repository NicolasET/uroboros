# AGENTS.md — working on the Uroboros plugin

This file is for coding agents changing this repository. It is the source of truth for what Uroboros is for, what must never change, and how a change is made and released. Human contributors: see [CONTRIBUTING.md](./CONTRIBUTING.md).

## What Uroboros is, and why

A Claude Code plugin that takes one raw idea to working code: intake asks every decision the idea leaves open, `goal.md` states what done means, an implementer builds it, a reviewer judges it and a verifier uses the product. The size of the idea — small, medium, large or very large — sets how much of that runs. It needs no other tool. A second command, `/uroboros:prune`, reduces the tests a project already has: a maker lists the ones in a folder that prove nothing new, a checker judges each entry, the user approves the list once, and each removal is proven before it is made.

- **The problem.** AI builds well but does not always account for everything it was asked. Writing down what done means reduces that, but reading every artifact an agent produces is tedious. Uroboros puts an independent reviewer on every step to question the orchestrator's output; anything neither agent knows with certainty goes to the user as a question — the user is the one who knows the project.
- **Who it is for.** The maintainer's own projects, and anyone who wants to raise the quality of their projects and code. Open source, MIT.
- **One plugin, one line.** Every change must fit the whole plugin. A change that works locally but does not connect with the rest — a new rule that contradicts an old one, a concept renamed in one file and not the others — is the failure this repo guards against ("Frankenstein").
- **Where it came from.** Until 0.32.0 it drove GitHub Spec Kit's six-phase pipeline. 1.0.0 removed that at the maintainer's decision; do not bring spec-kit back as a dependency or an option.

## Invariants — never change these

An agent never weakens any of these, even when a vague request would be easier to satisfy by doing so. If a request conflicts with one, stop and say which.

1. **No silent inference.** No product or design decision is assumed. When a run mode suppresses a question, the decision is recorded as an `A<n>` assumption, never guessed silently. A prune deletes or merges no test the user did not approve; when its approval is suppressed, nothing is applied.
2. **Maker/checker split.** The agent that produces an artifact never judges it. The reviewer runs in fresh context and is read-only; the verifier uses the product and never edits it. The maker never edits what judges it, and the checkers read the rules as they were before the change.
3. **The plugin never commits.** Every change a run or a prune makes is left for the user to review. Working-tree snapshots write tree objects only — no commit, no ref, and the user's index is never touched. While a run is active, `hooks/run-guard.js` refuses the git commands that commit or that discard uncommitted work.
4. **The user chooses model and effort.** No subagent runs on a model or effort the user did not choose (the headless fallback is recorded as an assumption). Model and effort are passed on every dispatch.
5. **Self-contained, plain questions.** Every question states what is there today and why it matters, in everyday words and with the user's own names for things; internal ids (`F17`, `AC-4`) are only trailing trace tags.
6. **Neutral options.** The plugin never marks an option as recommended or pre-chosen in a question about the product or its design, so the user reads and decides instead of accepting a default without thinking. The one exception is the questions about a role's model and effort, which are about the run: at a role's first use the family question marks one family and the effort question, asked once the family is answered, marks one effort — the rung of the family the user chose — with the word alone, both by the run's level; the question that offers to raise a role's choice marks one option. Haiku is never marked as a family and `max` never is. What each mark rests on — the testbed's measurements, Anthropic's guide where nothing was measured, the project's own earlier runs — is documented in the README, not in the question. This applies to the questions the plugin asks its users — not to how an agent interviews the maintainer (below), where recommending is expected.
7. **State on disk.** `loop-state.md` records flags, decisions, assumptions, findings and gate results; an interrupted run resumes instead of restarting.
8. **Done is proof.** The reviewer's `CLEAN` requires evidence per criterion; the code also requires the real gate (the project's checks) to pass, the test of each criterion to be seen failing under a mutation of what it proves, and each acceptance criterion and the probes of its rules to pass when the product is used. This holds for every size. A prune is done when its checker returns `CLEAN` with evidence per applied entry, the gate passes, no file but the approved tests changed, and each test left as the only proof of a behavior was seen failing under a mutation of that behavior.
9. **What the user typed stays on their machine.** The idea, the user's messages and their answers as typed go only to the private record inside `.git`. Every file a run writes in the project holds the run's neutral restatement — except `goal.md`'s Literals, the exact strings the product must show.

## What the files do not say

No map of the repository is kept here: a list of files goes stale at the next rename and says nothing the tree does not. These are the constraints no single file shows.

- **A `SKILL.md` stays under 5,000 tokens, its most important rules first.** Claude Code keeps only that much of a skill after a compaction, and the orchestrator then works from what was kept. A prune's hard rules keep the numbers of the run's, because the protocols both skills read cite them by number.
- **An agent file is a pointer.** One per role — the reviewer's also runs the refuter and a prune's checker, the implementer's a prune's maker and the author of a run's acceptance tests. A role's rules live in its instructions file in `references/`, so a subagent reads them in one place; the frontmatter only repeats the role's mark in Recommended choices (`model-protocol.md`), for a dispatch that carries no model.
- **Hooks fail open, and act for one session.** Node standard library only. On any doubt a hook allows the stop or emits nothing — it must never hold a session it cannot account for — and it acts only for the session that owns the run; `hooks/run-guard.js` also for the plugin's own subagents, and `hooks/put-back.js` in any session, since the one that left a line broken may never come back. `hooks/run-marker.js` is the one reader of the marker. The guard reads a command's text: it stops a slip and is no security boundary.
- **`scripts/run-temp.js` is the one thing that deletes outside the project.** It deletes only the run's temporary folder, whose path it computes itself — never one read from an argument, a file or the marker — refuses a link in its place and never follows one inside it. A change that makes it take a path from anywhere else is refused. Node standard library only; `hooks/goal-gate.js` loads it.
- **`scripts/mutate.js` is the one thing that changes a user's code without an agent editing it.** It writes down the original before it changes a line and leaves nothing changed however it ends; it writes only inside the checkout it runs in, never to a frozen test, and never follows a link out. A change that lets a line stay broken with no record of it is refused. Node standard library only; `hooks/goal-gate.js` and `hooks/put-back.js` load it.
- **`scripts/check-coherence.js` derives each rule from the files themselves** and copies no list of names, so it cannot drift from what it checks. Node standard library only.
- **`evals/` guards the skills' descriptions** — the requests that must and must not start each skill — and does not replace the testbed. `tests/` holds the cases of the hooks and of the scripts a run launches.

## Design rules

- **One definition, referenced where used.** Define each rule completely in one place; at every point of use put a short reference to it (e.g. "round cap per step D") so the instruction is visible without being copied. Copies drift.
- **Progressive disclosure.** A skill's `SKILL.md` holds what is true for its whole run; what one stage needs lives in that stage's protocol in `references/`. A reference file is linked from a `SKILL.md`, never only from another reference file, and one longer than 100 lines opens with its contents.
- **Variables live in `SKILL.md`.** Claude Code substitutes `${CLAUDE_PLUGIN_ROOT}` and the session id only there. A reference file may write the plugin root variable in a path — each `SKILL.md` says what it stands for — and never the session id.
- **Prompts are English.** The plugin's artifacts and prompts are English, except the product's literals — exact messages, labels, examples — which travel verbatim in the user's language; the plugin talks to its users in their language, in everything they read — each `SKILL.md` defines it (The user's language), and the hooks' messages, English too, name that language.
- **Contracts change deliberately.** Report formats and the `active-run.json` marker change additively when possible; any change to them is at least a minor release and is named in the CHANGELOG.
- **Anthropic's recommendations first.** Where Anthropic's documentation for Claude Code or its models recommends something, the plugin follows it; where it is silent, name the source used instead; where the plugin departs (invariant 1 asks where the docs would let the model decide), say so.
- **Verify claims in the same session.** Anything a prompt states about how Claude Code or a model behaves is checked against the official docs or the installed files before it is written. Quotes carry their source, and a source's advice is applied only at the scope the source states (a tip for one model release stays in that release's guide).
- **A rule says why, and pays for its place.** A rule added to a prompt gives its reason in the same sentence — a model applies a reason to the cases the rule did not foresee, and an order only to the ones it names — and the change that adds it says which rule it replaces, or which failure no rule covered. A patch for one model release's slip goes in that release's guide (CONTRIBUTING.md, item 5), never in the prompts every model reads. What a hook, the coherence check or CI can enforce is enforced there, and the prompt keeps one sentence that says so: a "never" in a prompt is still the model's to follow. (Anthropic, [Rethinking Claude Code best practices](https://claude.dev/blog/rethinking-claude-code-best-practices/).)
- **No slop.** Before finishing, remove: the same rule restated in several places, parentheticals accreted release after release, references to renamed files or tools, claims without a source, quotation marks around text the source does not contain, and dates or numbers nobody verified.

## How a change is made

1. **Decide whether to ask.** An agent fixes typos, broken or stale references, and documentation that disagrees with what the plugin already does, without asking. Everything that changes what the plugin does, asks or decides goes through steps 2–3, however vague or small the request.
2. **Interview the maintainer.** Use `AskUserQuestion` for choices (at most 4 questions per call, the recommended option first, labeled as recommended) and free text for open "why" questions, in as many rounds as it takes. Put every definition a question depends on inside the question text itself — text sent before the call may not be seen.
3. **Show the plan and the draft text**, and get an explicit approval before editing.
4. **Edit, then sweep for coherence.** Grep every concept the change touched across the whole repo — prompts, references, agents, README, CONTRIBUTING, CHANGELOG, manifests, hooks — and update or report each mention. Re-read the full flow of every file you changed.
5. **Verify.**
   - Always: `node scripts/check-coherence.js` passes (it also parses every JSON and runs `node --check` on the hooks and the scripts) and so does `node --test`, the hooks' allow/block cases against sample markers under `tests/`, and the cases of the scripts a run launches; a hook or a script that changes gets its cases there. CI runs both on Linux, Windows and macOS, on every pull request and on `main` (`.github/workflows/ci.yml`): a case that holds only on one system is a fault of the hook or of the case, never a reason to skip it there. A false alarm is fixed in the check, never by bending the repo to it.
   - The testbed is not a release requirement: a run of [uroboros-testbed](https://github.com/NicolasET/uroboros-testbed) happens only when the maintainer asks for one, and is then committed there as `results/<version>/` and linked from the release notes; a run cut short by the account's usage limit is re-run, never published. Without one, the release notes list the new behavior no live run exercised.
6. **Leave the changes uncommitted** until the maintainer asks to release.

## Releasing

- **Version.** Minor when behavior changes: a new capability, a change to what the plugin asks or does, or a contract change. Patch for wording, documentation drift, and bugs that do not change the flow. Major when something a user relies on is removed.
- **Marks.** Changing a rung or a mark of Recommended choices, or what it rests on, is a minor release; a rung marked as measured (`*`) needs the measurements behind it committed in the testbed first (CONTRIBUTING.md, item 6).
- **Files.** Bump `.claude-plugin/plugin.json`; add a dated `## x.y.z — YYYY-MM-DD` section at the top of `CHANGELOG.md` (bold lead per bullet, saying what changed and why); update the README where the behavior is user-visible.
- **Publish.** Commit directly on `main` with the subject `<summary> (x.y.z)` and a short bullet body — no `Co-Authored-By` or `Claude-Session` trailers. Push, create the lightweight tag `vX.Y.Z` and push it, then `gh release create vX.Y.Z --title "X.Y.Z" --latest` with that version's CHANGELOG section as the notes.

## Working with the maintainer

- Talk to the maintainer in Spanish; everything written to the repo stays in English.
- When this file's rules change — an invariant, the process, a design rule — update AGENTS.md in the same change and keep it under 200 lines.
