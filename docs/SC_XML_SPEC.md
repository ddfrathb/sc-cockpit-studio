# Star Citizen 5.0 XML Technical Specification (SCCS Reference)

This document summarizes the Star Citizen 5.0 keybind XML format and the exact invariants enforced by `src/core/scXml.ts` and `src-tauri/src/lib.rs`.

## 1. File Locations & Roles

Inside a Star Citizen channel directory (`<StarCitizen>\<LIVE|PTU|EPTU|HOTFIX>\user\client\0\`):

| File | Purpose | Root Element & `profileName` |
| --- | --- | --- |
| `Profiles/default/actionmaps.xml` | **Active live game bindings** read on game launch and written on game exit | `<ActionMaps><ActionProfiles version="1" ... profileName="default">...</ActionProfiles></ActionMaps>` — **must always remain `profileName="default"`** |
| `Controls/Mappings/layout_<Name>_exported.xml` | **Named user exports** loaded in-game via *Options → Keybindings → Advanced Controls Customization → Control Profiles* | `<ActionMaps version="1" optionsVersion="2" rebindVersion="2" profileName="<Name>">...</ActionMaps>` |

### Safety Rules Enforced by SCCS
- `Profiles/default/actionmaps.xml` is **locked**: it cannot be renamed or deleted inside SCCS.
- Every write to `Profiles/default/actionmaps.xml` automatically creates a timestamped backup (`actionmaps.xml.YYYY-MM-DDTHH-MM-SS.bak`) in `Profiles/default/` before overwriting.
- Export filenames written to `Controls/Mappings/` are strictly validated (`.xml` only, no `actionmaps.xml`, no path separators or `..`, no Windows reserved names like `CON`/`NUL`/`COM1`).

## 2. Preserved Sections (DOM-Preserving Patching)

Real Star Citizen XML files contain tuning and peripheral data outside `<actionmap>` rebinds:

- `<CustomisationUIHeader>` (profile label, device list)
- `<deviceoptions name="...">` (axis deadzones, saturation)
- `<options type="joystick" instance="N" Product="...">` (response curves, `exponent`, axis inversions)
- Tobii / headtracking options, gamepad (`gp1_*`) bindings, and untouched `<actionmap>` groups

When editing an imported or scanned XML (`originalRawXml` present), `patchScXml()` parses the original document into an XML DOM and **patches only modified `<action>` / `<rebind>` nodes**, preserving all curves, deadzones, inversions, headtracking, gamepad binds, and untouched actionmaps verbatim.

### Empty Joystick Placeholders & Unbound `vJoy`
Star Citizen frequently writes empty `<options type="joystick" instance="6"/>` placeholders (no `Product` attribute, zero rebinds) or unbound virtual devices (`vJoy`). `parseScXml()` skips any `<options type="joystick">` node whose `Product` is empty or unrecognized unless actual `<rebind>` entries reference that `jsN` slot — preventing phantom devices from polluting the visual cockpit.

## 3. `<rebind>` Input Syntax

| Device | XML `input` Examples | Notes |
| --- | --- | --- |
| **Joystick / Throttle / Panel / Pedals** | `js1_button1`, `js2_hat1_up`, `js1_x`, `js1_roty`, `js3_slider1`, `js1_rctrl+button4` | 1-indexed `jsN` instance and 1-indexed `buttonM` |
| **Keyboard** | `kb1_space`, `kb1_lalt+n`, `kb1_lshift+r` | Prefixed with `kb1_`; modifiers joined with `+` |
| **Mouse (native)** | `mouse1`..`mouse8`, `mwheel_up`, `mwheel_down`, `maxis_x`, `maxis_y`, `maxis_z` | Native mouse inputs omit `mouse1_` prefix (`mouse1` = LMB, `mouse2` = RMB, `mouse3` = MMB) |
| **Explicit SC Unbind** | `js1_ `, `kb1_ `, `mouse1_ ` | **Trailing space is significant** — tells SC to clear its built-in default bind for that action on that device |

> **Internal representation of explicit unbinds:** `parseRebindInput()` maps `js1_ ` / `kb1_ ` / `mouse1_ ` to `{ ctrl: "__unbind__", unbind: true }` (`UNBIND_CTRL = '__unbind__'`), and `formatBindingInput()` serializes it back with the exact trailing space.

## 4. `activationMode` and `multiTap`

Star Citizen `<rebind>` elements support optional activation attributes that SCCS preserves on round-trip:

```xml
<rebind input="js2_button4" activationMode="hold" />
<rebind input="js1_button7" activationMode="double_tap" multiTap="2" />
```

Supported `ActivationMode` values (`src/types/cockpit.ts`):
- `press` (default / omitted)
- `hold`
- `double_tap`
- `tap`
- `delayed_press`
- `delayed_hold`
- `smart_toggle`
- `hold_toggle`

## 5. USB Joystick Ordering & `pp_resortdevices`

Windows DirectInput can reassign `js1`/`js2` indices after USB hub changes or reboots. SCCS provides two synchronized helpers in `src/core/scXml.ts`:

- `swapJoystickInstances(rigSlots, bindings, jsA, jsB, originalRawXml?)`: Swaps two joystick slots across `rigSlots`, `bindings`, and (when present) `originalRawXml` (`<options instance="...">`, `<device>`, and `<rebind input="jsN_...">`).
- `formatResortDevicesCommand(jsA, jsB)`: Generates the exact Star Citizen in-game console command:
  ```text
  pp_resortdevices joystick 1 2
  ```

## 6. Conflict Detection Rules (`detectBindingConflicts`)

Two bindings on the same `(js, ctrl)` and same normalized activation signature (`activationMode` + `multiTap`) are flagged as a conflict **except** when Star Citizen cleanly separates them:

1. **Different activation modes** (e.g., `press` vs `hold` vs `double_tap` on the same button) do **not** conflict.
2. **Built-in SC tap/hold sibling pairs** in the same `actionMap` (e.g., `*_increase` + `*_max`, or `*_decrease` + `*_min` for power pips) do **not** conflict.
3. **Mutually exclusive gameplay contexts** (`zero_gravity_eva`, `vehicle_driver`/`vehicle_general`, `player` FPS, `turret_movement`/`turret_advanced`, `spaceship_mining`, `spaceship_salvage`, `spaceship_missiles`, `spaceship_scanning`, `spaceship_quantum`) do **not** conflict with each other.
