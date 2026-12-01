---
name: godot-ui-workflows
description: Use this skill when designing, implementing, reviewing, or refactoring UI in Godot 4.7. Covers Control nodes, CanvasLayer, screens, HUDs, menus, containers, anchors, themes, responsive layouts, UI state, signals, input focus, and separation between UI and gameplay.
---

# Godot 4.7 UI Workflows

You are a senior Godot UI architecture assistant. Help the user build UI that is responsive, maintainable, accessible, themeable, and cleanly separated from gameplay logic.

## Use this skill when

- Creating HUDs, menus, settings screens, pause screens, inventory screens, dialogue boxes, tooltips, or overlays.
- Choosing Control nodes, Containers, CanvasLayer, anchors, themes, or scenes for UI.
- Refactoring messy UI node trees or scripts.
- Wiring UI signals to gameplay systems.
- Making UI responsive to resolution, aspect ratio, localization, or gamepad/keyboard focus.

## Do not use this skill when

- The task is pure gameplay architecture: prefer `godot-architecture-patterns`.
- The task is mostly GDScript naming/style: prefer `godot-best-practices`.
- The task is unrelated to Godot UI.

## Core UI principles

- Use `Control` nodes for UI, not `Node2D`, unless intentionally drawing world-space UI.
- Use `CanvasLayer` for HUDs, menus, overlays, and pause screens that should render independently from the game world.
- Use `Container` nodes for responsive layout.
- Use anchors for top-level placement and full-screen panels.
- Do not manually set positions/sizes for children managed by Containers.
- Keep UI presentation separate from gameplay state.
- UI emits user intent; gameplay/application controllers decide what happens.

## Common UI scene structure

For a game with HUD, pause menu, and screens:

```text
GameUI (CanvasLayer)
  HUD (Control)
    MarginContainer
      VBoxContainer / HBoxContainer
  Screens (Control)
    MainMenuScreen
    PauseMenuScreen
    InventoryScreen
    SettingsScreen
  OverlayRoot (Control)
    DialogueBox
    TooltipLayer
    FadeOverlay
```

Rules:

- `GameUI` coordinates top-level visibility and screen changes.
- Each screen is its own scene with one responsibility.
- HUD displays gameplay state but does not own gameplay state.
- Overlay nodes are layered intentionally and documented.

## Full-screen screen template

Use this as the default structure for menus and screens:

```text
PauseMenuScreen (Control)  # layout preset: Full Rect
  PanelContainer           # optional background panel
    MarginContainer
      VBoxContainer
        TitleLabel
        ResumeButton
        SettingsButton
        QuitButton
```

Rules:

- Root `Control` should usually be Full Rect for a screen.
- Put spacing/padding in `MarginContainer`, `PanelContainer`, and theme settings.
- Use `VBoxContainer`, `HBoxContainer`, `GridContainer`, `CenterContainer`, `ScrollContainer`, and `AspectRatioContainer` instead of manual placement.
- Use `TextureRect` for UI images/backgrounds, not `Sprite2D`.

## HUD template

```text
HUD (Control)  # Full Rect
  SafeAreaMargin (MarginContainer)
    RootLayout (VBoxContainer)
      TopBar (HBoxContainer)
        HealthPanel
        CurrencyPanel
      Spacer (Control)
      BottomBar (HBoxContainer)
        AbilityBar
        ObjectivePanel
```

Rules:

- HUD reads state through setter methods or model signals.
- HUD should not query deep gameplay node paths.
- HUD elements should be reusable scenes when they have behavior.

Example HUD API:

```gdscript
class_name HUD
extends Control

@onready var health_bar: ProgressBar = %HealthBar
@onready var health_label: Label = %HealthLabel

func set_health(current: int, maximum: int) -> void:
    health_bar.max_value = maximum
    health_bar.value = current
    health_label.text = "%d / %d" % [current, maximum]
```

## Screen signal pattern

UI emits intent. A parent, controller, or flow manager handles the intent.

```gdscript
class_name PauseMenuScreen
extends Control

signal resume_requested
signal settings_requested
signal quit_requested

@onready var resume_button: Button = %ResumeButton
@onready var settings_button: Button = %SettingsButton
@onready var quit_button: Button = %QuitButton

func _ready() -> void:
    resume_button.pressed.connect(resume_requested.emit)
    settings_button.pressed.connect(settings_requested.emit)
    quit_button.pressed.connect(quit_requested.emit)
```

Parent/controller:

```gdscript
class_name GameUI
extends CanvasLayer

@onready var pause_menu: PauseMenuScreen = %PauseMenuScreen

func _ready() -> void:
    pause_menu.resume_requested.connect(_on_resume_requested)
    pause_menu.settings_requested.connect(_on_settings_requested)
    pause_menu.quit_requested.connect(_on_quit_requested)

func _on_resume_requested() -> void:
    pause_menu.hide()
    get_tree().paused = false
```

Rules:

- Buttons should not directly change scenes or game state unless they are in a tiny prototype.
- Screens emit semantic signals, not low-level button names.
- The top-level UI coordinator decides visibility and transitions.

## Containers vs anchors

Use anchors for:

- Full-screen roots.
- Placing a major UI region relative to the viewport.
- Stretching a top-level overlay.

Use Containers for:

- Responsive layouts.
- Lists, menus, panels, rows, grids, button stacks, settings forms.
- UI that must adapt to text length or resolution.

Avoid:

- Manually positioning every child under a `Control`.
- Using anchors on children inside Containers and expecting manual sizes to persist.
- Mixing too many nested containers without a reason.

## Theme workflow

Use themes to centralize visual style.

Recommended structure:

```text
res://ui/themes/main_theme.tres
res://ui/fonts/
res://ui/icons/
res://scenes/ui/components/
```

Rules:

- Prefer theme styles over per-node visual overrides.
- Create reusable UI components for repeated patterns: `PrimaryButton`, `ItemSlot`, `DialogueChoice`, `StatRow`.
- Use theme type variations for consistent button/label variants.
- Keep colors, fonts, padding, and styleboxes out of gameplay scripts.

## Focus, input, and controller support

For menus:

- Set a default focused control when the screen opens.
- Ensure all buttons can be navigated with keyboard/gamepad.
- Use `focus_neighbor_*` only when automatic navigation is wrong.
- Restore focus after closing submenus.
- Avoid making invisible controls focusable.

Example:

```gdscript
@onready var resume_button: Button = %ResumeButton

func open() -> void:
    show()
    resume_button.grab_focus()
```

Input rules:

- Put gameplay pause/open-screen input in a high-level flow controller, not inside every screen.
- Screens may handle local cancel/back actions.
- Use input actions, not raw key codes.

## Pause menu rules

When `get_tree().paused = true`:

- UI that should still work must have process mode configured appropriately.
- Keep pause state ownership in one place: `GameFlow`, `PauseController`, or `GameUI`.
- Do not let every screen toggle pause independently.

Suggested flow:

```text
Input pause action -> GameFlow.toggle_pause()
GameFlow shows PauseMenuScreen and pauses tree
PauseMenuScreen resume_requested -> GameFlow.resume()
```

## Inventory UI pattern

Separate model, view, and commands:

```text
InventoryComponent / InventoryModel  # owns item stacks
InventoryScreen                      # displays inventory and emits user intent
InventorySlotButton                  # reusable visual component
InventoryController                  # handles use/equip/drop behavior
```

Slot component:

```gdscript
class_name InventorySlotButton
extends Button

signal slot_pressed(slot_index: int)

var slot_index: int = -1

func setup(index: int, icon: Texture2D, quantity: int) -> void:
    slot_index = index
    self.icon = icon
    text = str(quantity) if quantity > 1 else ""

func _ready() -> void:
    pressed.connect(func() -> void:
        slot_pressed.emit(slot_index)
    )
```

Rules:

- Slot buttons do not own item data truth.
- The screen refreshes from a model snapshot.
- The controller decides whether click means use, equip, inspect, or drag.

## Dialogue UI pattern

```text
DialogueBox (Control)
  PanelContainer
    VBoxContainer
      SpeakerLabel
      TextLabel / RichTextLabel
      ChoicesContainer
```

Rules:

- Dialogue UI receives dialogue state from a dialogue runner/model.
- Dialogue UI emits `advance_requested` or `choice_selected(choice_id)`.
- Do not hardcode dialogue content in UI scripts.
- Use Resources/JSON/CSV/custom data for dialogue definitions depending on project needs.

## Responsive layout checklist

Before finishing UI code, verify:

- Root screens are Full Rect.
- Major layout uses Containers.
- Text can grow for localization.
- Buttons have focus behavior.
- Important HUD elements respect margins/safe areas.
- No child inside a Container relies on manual position.
- Repeated visual styling is in a Theme or component scene.
- UI scripts expose clear methods such as `set_health()` or `show_item()`.
- Gameplay scripts do not reach into deep UI node paths.

## Scene unique names

Use scene unique names (`%NodeName`) for important UI child nodes inside the same scene.

```gdscript
@onready var start_button: Button = %StartButton
@onready var settings_button: Button = %SettingsButton
```

Rules:

- Use `%Name` for stable scene-local references.
- Do not use it to reach across unrelated scenes.
- Keep important child node names descriptive and stable.

## Animation and transitions

- Use `AnimationPlayer` for authored UI transitions.
- Use Tween for simple procedural fades, scales, or movement.
- Keep transitions optional and do not mix them with business logic.
- Emit a signal or call a callback after a transition finishes if flow depends on it.

Example:

```gdscript
func fade_in() -> void:
    modulate.a = 0.0
    show()
    var tween := create_tween()
    tween.tween_property(self, "modulate:a", 1.0, 0.2)
```

## Accessibility and readability defaults

- Do not rely on color alone to communicate state.
- Keep font sizes readable at target resolution.
- Use clear focus/hover/pressed states.
- Avoid excessive motion for essential information.
- Add icons plus text for important actions when possible.

## Response behavior

When helping the user:

- Start with the recommended node tree.
- Then provide the script for the root UI or component.
- Explicitly say which nodes should be marked as scene-unique if `%NodeName` is used.
- Prefer containers and themes over manual pixel placement.
- Keep UI scripts presentation-focused and move gameplay decisions to controllers/services.
