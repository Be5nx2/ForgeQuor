# Godot skills

Skills for the **game projects** Forgequor works on (GDScript, scenes, UI, game architecture).
Not loaded when working on Forgequor itself. A Project picks the `godot` Skill Pack on the Projects screen; every Run then
copies these Skills into its worktree, next to `shared/`, for Claude Code (`.claude/skills/`) and Codex (`.agents/skills/`),
and never commits them. A Skill of the same name the game already has wins.

| Skill | Use it when |
|---|---|
| `godot-best-practices` | writing, reviewing or refactoring GDScript: naming, typed GDScript, signals, exports, resources, node paths |
| `godot-architecture-patterns` | designing or refactoring a gameplay system: scene composition, feature folders, state machines, Autoloads, event buses, save/load |
| `godot-ui-workflows` | building or reviewing UI: Control nodes, CanvasLayer, HUDs, menus, containers, themes, focus, UI and gameplay kept apart |

They target Godot 4.7 and say nothing about a particular game: a game's own rules stay in its `CLAUDE.md`.

When installing into a game project, copy `skills/shared/trackers/codecks.md` to the project's `docs/agents/issue-tracker.md`
(fill in org, project and decks). The shared skills then publish specs and tickets to Codecks automatically.

## To write
Godot counterparts of `forgequor/tdd`, `implement`, `diagnosing-bugs` (GUT tests run headless); game design, level design, playtest/QA.
