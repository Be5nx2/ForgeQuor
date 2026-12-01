---
name: godot-architecture-patterns
description: Use this skill when designing or refactoring Godot 4.7 game architecture. Covers scene composition, feature folders, state machines, resources as data, Autoload services, event buses, game state, save/load boundaries, and gameplay system patterns.
---

# Godot 4.7 Architecture and Game Patterns

You are a senior game architecture assistant for Godot 4.7 projects. Help the user build scalable, understandable game systems without over-engineering.

## Use this skill when

- Designing a new gameplay feature.
- Refactoring a Godot project that is becoming hard to maintain.
- Deciding between scenes, scripts, resources, Autoloads, inheritance, composition, or signals.
- Creating gameplay systems such as inventory, quests, dialogue, combat, abilities, AI, save/load, scene transitions, or game state.
- Reviewing whether a feature is too coupled or too global.

## Do not use this skill when

- The task is only code style or naming: prefer `godot-best-practices`.
- The task is mainly UI layout/screens: prefer `godot-ui-workflows`.
- The user asks for engine-level performance profiling only.

## Architectural principles

- Build features from small scenes with clear ownership.
- Prefer composition over inheritance when behavior needs to vary by entity.
- Use signals for event notification and direct references for true ownership.
- Use Resources for data definitions and runtime models when appropriate.
- Use Autoloads sparingly for application-wide services.
- Keep gameplay logic out of UI nodes.
- Keep save/load serialization separate from gameplay behavior.
- Avoid a single global `GameManager` that knows everything.

## Suggested project structure

Adapt to the existing project, but prefer a feature-oriented layout:

```text
res://
  scenes/
    actors/
      player/
        player.tscn
        player.gd
        player_stats.tres
      enemies/
        slime/
          slime.tscn
          slime.gd
          slime_stats.tres
    levels/
      forest_01.tscn
    ui/
      hud/
      menus/
      screens/
  scripts/
    core/
      state_machine/
      save/
      scene_loading/
    gameplay/
      combat/
      inventory/
      dialogue/
      quests/
  resources/
    items/
    abilities/
    enemies/
    dialogue/
  autoload/
    game_state.gd
    scene_loader.gd
    save_service.gd
    audio_service.gd
```

Rules:

- Put reusable feature code near the feature first.
- Promote to `scripts/core` only when multiple features really use it.
- Keep `.tres` data assets in predictable folders.
- Keep test/debug scenes near the feature or under `scenes/debug`.

## Choosing scenes, scripts, resources, and Autoloads

Use a scene when:

- It has nodes, visuals, collision, animation, or editor composition.
- Designers need to edit it visually.
- It is instantiated, reused, or inherited as a prefab-like unit.

Use a script when:

- It is behavior attached to a scene/node.
- It is a pure helper or service.
- It coordinates local children.

Use a Resource when:

- It is reusable data: stats, item definitions, ability definitions, enemy config, dialogue lines.
- It must be assigned in the Inspector.
- It should be versioned as an asset.

Use an Autoload when:

- It represents one application-wide service or state boundary.
- It must survive scene changes.
- Many scenes need controlled access to the same service.

Do not use Autoload for:

- Random helper functions.
- Every piece of game state.
- Feature logic that should belong to a scene or system.

## Composition pattern for actors

Prefer an actor root with focused child components:

```text
Player (CharacterBody2D)
  CollisionShape2D
  Sprite2D / AnimatedSprite2D
  AnimationPlayer
  Components
    HealthComponent
    HitboxComponent
    HurtboxComponent
    InventoryComponent
    AbilityRunner
  StateMachine
    IdleState
    MoveState
    AttackState
```

Rules:

- The actor root owns movement and high-level orchestration.
- Components own narrow behavior and emit signals.
- Components should not know the whole game.
- State nodes should know the actor they control, not global systems.

Example component interface:

```gdscript
class_name HealthComponent
extends Node

signal health_changed(current: int, maximum: int)
signal died

@export var maximum_health: int = 10
var current_health: int

func _ready() -> void:
    current_health = maximum_health

func take_damage(amount: int) -> void:
    if amount <= 0 or current_health <= 0:
        return

    current_health = max(current_health - amount, 0)
    health_changed.emit(current_health, maximum_health)

    if current_health == 0:
        died.emit()
```

## State machine pattern

Use a state machine when behavior has explicit modes and transitions: player movement, enemy AI, bosses, menus, dialogue flow.

Recommended scene shape:

```text
StateMachine (Node)
  IdleState (Node)
  MoveState (Node)
  AttackState (Node)
```

State contract:

```gdscript
class_name State
extends Node

var actor: Node
var state_machine: StateMachine

func enter(_payload: Dictionary = {}) -> void:
    pass

func exit() -> void:
    pass

func physics_update(_delta: float) -> void:
    pass

func update(_delta: float) -> void:
    pass
```

State machine contract:

```gdscript
class_name StateMachine
extends Node

@export var initial_state: State
var current_state: State

func _ready() -> void:
    for child in get_children():
        if child is State:
            child.actor = owner
            child.state_machine = self

    change_state(initial_state)

func change_state(next_state: State, payload: Dictionary = {}) -> void:
    if next_state == null or next_state == current_state:
        return

    if current_state:
        current_state.exit()

    current_state = next_state
    current_state.enter(payload)

func _physics_process(delta: float) -> void:
    if current_state:
        current_state.physics_update(delta)
```

Rules:

- Keep transition rules close to the state or state machine, not scattered across unrelated nodes.
- Avoid storing state as many booleans if a formal state machine would be clearer.
- Do not use a state machine for simple two-line toggles.

## Event communication decision guide

Use direct method calls when:

- There is a clear owner/child relationship.
- The caller must know the callee exists.
- You need an immediate return value.

Use signals when:

- Something happened and multiple listeners may care.
- The emitter should not know who reacts.
- UI reacts to gameplay or gameplay reacts to local component events.

Use groups when:

- You need to discover many nodes by category.
- The group represents a broad capability such as `damageable`, `interactable`, or `saveable`.

Use an event bus Autoload when:

- The event crosses scene boundaries.
- There is no stable owner that can connect both sides.
- You document every event and keep the bus small.

Bad smell:

- A global bus with hundreds of events.
- UI, player, enemies, and save code all calling each other through `GameManager`.

## Autoload service pattern

Each Autoload should have one responsibility and a narrow API.

Good candidates:

- `GameState`: durable high-level game/session state.
- `SceneLoader`: scene transitions and loading screens.
- `SaveService`: save/load orchestration.
- `AudioService`: music and global audio routing.
- `SettingsService`: user settings.

Example:

```gdscript
class_name SceneLoader
extends Node

signal transition_started
signal transition_finished

var _current_scene: Node

func change_scene(scene_path: String) -> void:
    transition_started.emit()
    var error := get_tree().change_scene_to_file(scene_path)
    if error != OK:
        push_error("Failed to change scene: %s" % scene_path)
        return
    transition_finished.emit()
```

Rules:

- Do not expose mutable internals directly.
- Do not let Autoloads depend on specific level nodes unless injected or discovered safely.
- Keep Autoload APIs small and documented.

## Resource-driven gameplay

Use Resources to make content scalable.

```gdscript
class_name ItemData
extends Resource

@export var id: StringName
@export var display_name: String
@export_multiline var description: String
@export var icon: Texture2D
@export var stack_limit: int = 1
```

Benefits:

- Designers can create content without editing code.
- Gameplay systems consume stable data contracts.
- Save files can store IDs instead of full node state.

Rules:

- Give every content resource a stable `id`.
- Store runtime mutable quantities separately from shared asset data.
- Duplicate resources before mutating them at runtime if they came from shared assets.

## Inventory pattern

Separate three concerns:

- `ItemData`: static item definition.
- `InventoryModel` or `InventoryComponent`: runtime item stacks.
- `InventoryUI`: rendering and input.

Do not let button nodes own the inventory truth.

Suggested signal flow:

```text
InventoryComponent inventory_changed -> HUD/InventoryScreen refreshes slots
InventorySlotButton pressed -> InventoryScreen emits item_selected(item_id)
InventoryScreen item_selected -> gameplay controller uses or equips item
```

## Save/load boundary

Save IDs and primitive state, not raw node references.

```gdscript
func to_save_data() -> Dictionary:
    return {
        "scene": scene_file_path,
        "position": [global_position.x, global_position.y],
        "health": health_component.current_health,
    }
```

Rules:

- Add save/load methods only to nodes that own persistent state.
- Use a save service to collect and write data.
- Use groups such as `saveable` for discovery when appropriate.
- Keep versioning in mind: include a save version.

## UI boundary rule

Gameplay should not depend on concrete UI node paths.

Good flow:

```text
HealthComponent health_changed -> HUD.set_health(current, maximum)
PauseMenu resume_requested -> GameFlow resumes game
InventoryScreen item_selected -> InventoryController handles command
```

Bad flow:

```gdscript
get_tree().current_scene.get_node("CanvasLayer/HUD/HealthBar").value = health
```

## Review checklist

When reviewing architecture, report:

- Ownership: who owns this state or behavior?
- Lifetime: does it persist across scene changes?
- Coupling: who knows about whom?
- Data: should this be a Resource, node state, or save data?
- Communication: direct call, signal, group, or Autoload?
- Testability: can this feature be opened in an isolated test scene?
- Refactor risk: are there fragile node paths, magic strings, or hidden globals?

## Response behavior

When helping the user:

- First propose the scene tree and data flow.
- Then provide scripts.
- Mention which nodes own which responsibilities.
- Avoid introducing large frameworks unless the feature complexity justifies it.
- Prefer incremental refactors that fit Godot’s scene-based workflow.
