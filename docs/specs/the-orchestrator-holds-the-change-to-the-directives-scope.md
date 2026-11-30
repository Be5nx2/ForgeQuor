# The Orchestrator holds the change to the Directives' scope

Source: Dogfood Note observed on Run #11, grilled on 2026-11-30 (three rounds). Vocabulary: `GLOSSARY.md` (Autopilot, Orchestrator, Directives, Gate, Delegated Decision, Run, Base branch, Review Brief, Hand-back). Extends `docs/specs/autopilot.md` (user story #27a appended there). Recorded as roadmap item `ap-10`.

## Problem Statement

On Run #11, the Directives said "Display only: do not change what the Runner emits or what is stored". The change touched `src/forge/orchestrator.ts`, `src/forge/step.ts`, and `src/forge/types.ts`. The Orchestrator approved the final Gate without noting the violation, because its brief told it only _where_ the diff was — it never saw the list of changed files placed next to the Directives it was supposed to hold. The Orchestrator cannot check scope constraints it has not been shown.

## Solution

Forgequor computes the list of files the Run's branch changed against its Base branch and injects it into the Orchestrator's brief at `final` and `review` Gates when the Run has non-empty Directives. A scope-check instruction follows the list, telling the Orchestrator to compare each touched file — and the nature of the change — against every scope constraint in the Directives, and to reject (or hand back) when a file falls outside them. When Directives are empty, the brief is byte-identical to today.

## User Stories

_These stories extend `docs/specs/autopilot.md`. Story #27a is added after #27 under "Deciding each Gate"._

27a. As the human, I want the Orchestrator to compare the list of files the change touches against the scope constraints in my Directives at a final Gate and at a Consolidator disagreement Gate, and to reject with Feedback naming the file and the Directive it breaks (or hand back when the Review Brief convincingly justifies the deviation), so that a change that violates my declared scope is never silently approved.

For completeness, the full set of stories this spec covers:

1. As the human, I want the Orchestrator's brief at `final` and `review` Gates to list every file the change touches (from `git diff --name-only` against the Run's Base branch, computed read-only by Forgequor), so that the Orchestrator can compare them against the scope constraints in my Directives rather than deciding without that information.

2. As the human, I want that list to appear right after the Directives block in the Orchestrator's brief, so that the connection between the files and the constraints is obvious.

3. As the human, I want the brief to carry a scope-check instruction that tells the Orchestrator explicitly: compare the touched files and the nature of the change against every scope constraint in the Directives; when a file or the nature of the change falls outside a scope constraint, reject with Feedback naming the file and the Directive it breaks; when the Review Brief convincingly justifies the deviation, hand back (no_recommendation) with that justification as the recommendation rather than rejecting; never approve silently past a Directive; and in all cases name each Directive checked in the reasoning.

4. As the human, I want `(none)` shown as the file list when the worktree has no changed files against the Base branch, so that the Orchestrator knows the branch is clean rather than reading the absence of the section as an incomplete brief.

5. As the human, I want a Run launched without Directives (or with Directives left blank) to receive a brief that is byte-identical to today at every Gate kind, so that nothing changes for the way I work without Autopilot or without scope constraints.

6. As the human, I want `conversation`, `spec`, `asset`, and `escalation` Gates to be unchanged, so that the new block appears only at the Gates that review a completed change.

7. As the human, I want Forgequor to never change any file in the worktree while computing the file list, so that the read-only guarantee of the Orchestrator's brief is not weakened.

8. As the human, I want the file list to be computed from the same Base branch the worktree started from, so that the Orchestrator sees only the Run's own changes, not unrelated history.

## Implementation Decisions

### New workspace function

A new exported async function `changedFilesInRun(worktreePath, baseBranch)` is added to `src/forge/workspace.ts`. It runs `git diff --name-only` with NUL-separated output (to handle filenames with spaces) against `origin/<baseBranch>...HEAD` in the worktree. It returns the files sorted alphabetically. On a git error, an empty worktree, or a clean branch it returns an empty array — never throws, so the brief always renders and the Run always proceeds. The caller renders `(none)` when the array is empty.

The `.forgequor/` directory is excluded from every worktree by the local git exclude file (see `excludeFromGit` in `workspace.ts`), so it never appears in `git diff --name-only`. No filter is needed in the new function.

When `worktree_path` is `null` (the worktree has been removed or was never set), the new block is omitted entirely — the same pattern the existing code follows for the Review Brief.

### Change to `briefing()` in `src/forge/orchestrator.ts`

The `briefing()` function already receives the row (which carries `kind`, `directives`, `worktree_path`, `base_branch` and `default_branch`). It inserts a new block at index 1 of its `parts[]` array — after the Directives entry at index 0, before the Run+Task entry. The entry is `null` (and filtered out by the existing `parts.filter(Boolean)`) when any of these is true: the Gate kind is not `final` or `review`; `autopilot.directives` is falsy (empty string or absent); `row.worktree_path` is null.

The block text has two parts:

1. **The file list header and entries:**
   ```
   Files this change touches:
   - <path>
   - <path>
   ```
   or `(none)` when the array is empty.

2. **The scope-check instruction** (which must carry all five elements in substance):
   - (a) compare the touched-files list _and the nature of the change_ against every scope constraint in the Directives;
   - (b) when a file or the nature of the change falls outside a scope constraint, reject with Feedback naming the file and the Directive it breaks;
   - (c) exception: when the Review Brief convincingly justifies the deviation, hand back (no_recommendation) with that justification as the recommendation rather than rejecting;
   - (d) never approve silently past a Directive;
   - (e) the reasoning must name each Directive checked.

   If any element is missing or softened, the instruction does not meet the requirement.

The scope instruction is per-gate text in `briefing()`, not in the static `INSTRUCTIONS` constant. `INSTRUCTIONS` is the system prompt shared by every Gate kind; this instruction only applies at `final` and `review` Gates with non-empty Directives.

### Instructed, not enforced

Forgequor does not parse the Orchestrator's reasoning to verify it mentioned the Directives or checked each file. Scope guarding is by instruction and the Orchestrator's judgment. This is consistent with how the Orchestrator already holds other constraints (the Directives, the caps, the read-only rule). The rationale — simpler, no false-positive rejection risk — is noted in a brief comment at the new block in `briefing()` and in this spec. No ADR is raised for ap-10; if one is wanted it is a separate follow-up.

### No filter for `.forgequor/` files

The Run Notes directory is excluded from every worktree at creation time via the git local exclude mechanism. `git diff --name-only` never lists those files. No filter is added to `changedFilesInRun`.

### Docs to update as part of the Developer's work

- **`ROADMAP.md`**: add `ap-10` under `### Autopilot`, after `ap-09` (not ticked), with its acceptance line.
- **`docs/specs/autopilot.md`**: append user story #27a after #27 (line 60), under "Deciding each Gate", in the same voice as the other stories there.
- **`CHANGELOG.md`**: add one line under `### Added` in `## [Unreleased]`.

## Testing Decisions

A good test drives the Forge interface (`createForge`) with real git and PostgreSQL, temporary bare-remote repositories, and the scripted Orchestrator Runner. It asserts on what the human could observe: in this case, the prompt text given to the Orchestrator. The tests do not assert on internal call order or the structure of `briefing()`'s `parts` array.

The three tests are added to `tests/forge/autopilot.test.ts`, using the existing `createRepoWithBareRemote`, `withOrchestrator`, and `isOrchestrator` harness helpers (see `tests/harness/`). Each test uses a temporary repository as the other tests in that file do.

### Test 1 — file list and scope instruction present

Setup: a final Gate with non-empty Directives; the scripted Developer writes and commits a file before the Gate opens.

Assert: the Orchestrator's prompt (captured from `claude.steps`) contains the filename and all five elements of the scope instruction ((a) through (e)).

The scripted Orchestrator approves; the test does not need to assert on the Gate decision, only on `call!.prompt`.

### Test 2 — absent when Directives are empty

Setup: a final Gate with Directives left at the default empty string.

Assert: the Orchestrator's prompt does not contain the file list section or the scope instruction text.

The scripted Orchestrator approves; asserts only on `call!.prompt`.

### Test 3 — `(none)` when the branch is clean

Setup: a final Gate with non-empty Directives; the scripted Developer commits nothing beyond the base (the branch is clean against the Base branch when the Gate opens).

Assert: the Orchestrator's prompt contains `(none)` where the file list would be, and still carries the scope instruction.

The scripted Orchestrator approves; asserts only on `call!.prompt`.

### Prior art

- `tests/forge/autopilot.test.ts`: same scripted-Orchestrator harness, same temporary repository pattern, same `call!.prompt` assertion style.
- `tests/forge/workspace.ts`: tests for workspace functions (not needed for this change, since `changedFilesInRun` is exercised indirectly through the briefing assertions).

## Out of Scope

- Changes to `conversation`, `spec`, `asset`, or `escalation` Gate briefings.
- An ADR for the instructed-not-enforced decision (captured here and in the roadmap acceptance; a standalone ADR is a separate follow-up if wanted).
- Any UI change. The file list is part of the Orchestrator's brief only, never shown in the Run detail.
- Parsing or verifying the Orchestrator's reasoning to confirm it checked the Directives.
- Filtering `.forgequor/` files from the diff output (they are already excluded from every worktree by the local exclude file).

## Further Notes

- The scope instruction text is part of the briefing, not the system `INSTRUCTIONS`. The system instructions are shared across every Gate kind; the per-gate text in `briefing()` is where gate-kind-specific guidance already lives (see the `review` kind's disagreement line and the `conversation` kind's answering guidance).
- "Right after the Directives" is literal: the new block is at index 1, between the Directives entry and the Run+Task entry. The Directives text itself is not modified.
- The Base branch used for `git diff` is `row.base_branch ?? row.default_branch`, the same expression already used in the diff reference at the bottom of the brief.
- Three edge cases decided in the grilling: (1) when Directives are empty the whole block is omitted, not just the instruction — the file list exists only to serve scope checking; (2) when the branch is clean, `(none)` is shown and the instruction still appears — absence of the section must not be read as an incomplete brief; (3) `.forgequor/` files need no filter because they are already git-excluded from every worktree.
