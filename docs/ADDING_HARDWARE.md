# Adding New Hardware Templates to Star Citizen Cockpit Studio

This guide walks through adding a new joystick, throttle, control panel, pedal set, keyboard, or mouse to `src/data/devices.json` so it renders cleanly, supports Live USB highlighting, and translates bindings automatically across brands.

## 1. Device Template Schema (`src/types/cockpit.ts`)

Every entry in `src/data/devices.json` is keyed by a lowercase snake_case `id` (e.g., `vkb_gunfighter_scg_l`, `tm_warthog_stick`, `vkb_trudder_mk5`) and conforms to `DeviceTemplate`:

```jsonc
{
  "my_brand_stick_r": {
    "id": "my_brand_stick_r",
    "name": "Brand Model Stick (Right)",
    "shortName": "Model (R)",
    "brand": "Brand",
    "side": "right",               // "left" | "right" | "panel" | "pedals" | "keyboard" | "mouse"
    "kind": "stick",               // "stick" | "panel1" | "pedals" | "keyboard" | "mouse"
    "imageKey": "my_brand_stick_r",// basename of public/assets/<imageKey>.png, or null for imageless card
    "mirrorPins": false,           // false = pins authored directly on this photo (recommended for dedicated photos)
    "product": "Brand Model Stick {GUID}",
    "productRegex": "brand.*model", // case-insensitive regex used by parseScXml & Live USB auto-matching
    "pins": [
      { "id": "p_trig", "label": "T", "x": 42, "y": 28, "groupId": "trigger" }
    ],
    "axes": [
      { "ctrl": "x", "label": "X Axis", "role": "right_axis_x" },
      { "ctrl": "y", "label": "Y Axis", "role": "right_axis_y" },
      { "ctrl": "rotz", "label": "Twist (RotZ)", "role": "right_axis_twist" }
    ],
    "outerGroups": [
      {
        "id": "trigger",
        "title": "Trigger",
        "layout": "row2",          // "hat" | "row2" | "row3" | "auto"
        "controls": [
          { "ctrl": "button1", "label": "Stage 1", "pinId": "p_trig", "role": "right_trigger_1" },
          { "ctrl": "button2", "label": "Stage 2", "pinId": "p_trig", "role": "right_trigger_2" }
        ]
      }
    ],
    "innerGroups": [
      {
        "id": "top_hat",
        "title": "Top 5-Way Hat",
        "layout": "hat",
        "controls": [
          { "ctrl": "button3", "label": "Up", "pos": "up", "pinId": "p_hat1", "role": "right_top_hat_up" },
          { "ctrl": "button4", "label": "Right", "pos": "right", "pinId": "p_hat1", "role": "right_top_hat_right" },
          { "ctrl": "button5", "label": "Down", "pos": "down", "pinId": "p_hat1", "role": "right_top_hat_down" },
          { "ctrl": "button6", "label": "Left", "pos": "left", "pinId": "p_hat1", "role": "right_top_hat_left" },
          { "ctrl": "button7", "label": "Press", "pos": "press", "pinId": "p_hat1", "role": "right_top_hat_press" }
        ]
      }
    ]
  }
}
```

### Field Notes
- **`ctrl`**: Must match the exact Star Citizen input suffix after `jsN_` (e.g., `button1`..`button128`, `hat1_up`/`hat1_down`/`hat1_left`/`hat1_right`, `x`, `y`, `z`, `rotx`, `roty`, `rotz`, `slider1`, `slider2`).
- **`pos`**: Required for `"layout": "hat"` controls (`"up" | "left" | "press" | "right" | "down"`).
- **`productRegex`**: Tested case-insensitively against `<options type="joystick" Product="...">` in SC XML and against DirectInput/Web Gamepad device names. Make it specific enough not to collide with sibling models (e.g., differentiate Left vs Right or Omni Throttle vs standard EVO).

## 2. Photo, Pin Coordinates & `mirrorPins`

1. **Image file**: Place a clean transparent or dark-friendly PNG in `public/assets/<imageKey>.png` (target ~400–800 px on the longest side, kept lightweight for web/installer bundle size).
2. **Pin coordinates (`x`, `y`)**: Percentages (`0`–`100`) measured from the top-left of the image container (`x: 0` = left edge, `y: 0` = top edge).
3. **`mirrorPins`**:
   - When authoring pins directly on a dedicated photo, set `"mirrorPins": false`.
   - Leave `mirrorPins` unset only when intentionally reusing a mirrored opposite-hand photo layout.
4. **Imageless templates**: Set `"imageKey": null` and `"pins": []` if no clean photo is available yet — `StickCard` / `PedalsCard` will render a clean structured control layout automatically.
5. **Asset & trademark hygiene**: Hardware product photos in `public/assets/*.png` are covered by the non-commercial community reference notice in [`NOTICE`](../NOTICE). Do not include watermarked or commercial stock images.

## 3. Unverified Controls (`verified: false`) & Learn Mode

If a device's default DirectInput button or axis numbering is firmware-configurable (e.g., VKBDevCfg / VPC Configuration Tool) or has not yet been confirmed by two independent sources (manufacturer docs + live DirectInput 8 capture):

- Add `"verified": false` on the affected `DeviceControl` entries in `src/data/devices.json`.
- Cockpit Studio displays a subtle unverified indicator and lets owners calibrate those controls interactively with **Learn Mode** (using Live USB DirectInput 8 or Web Gamepad).
- Owners can export their verified mapping as `<templateId>.sccs-devicemap.json` (validated strictly by `src/core/deviceMap.ts` — format `"sccs_device_map"`, version `1`, zero PII or bindings) and share it in a PR/Issue to promote controls to verified.

## 4. Canonical Ergonomic `role` Names

`src/core/roleTranslator.ts` uses canonical `role` strings to automatically translate bindings when a pilot switches hardware (e.g., Virpil ↔ VKB ↔ Thrustmaster). Always reuse these exact role names (prefix `left_` or `right_` for handed sticks/throttles):

| Category | Canonical `role` Values |
| --- | --- |
| **Primary Axes** | `left_axis_x`, `left_axis_y`, `left_axis_twist`, `left_throttle_axis`, `left_slider_axis`, `left_mini_x`, `left_mini_y` (and `right_*` equivalents) |
| **Triggers & Brake** | `left_trigger_1`, `left_trigger_2`, `left_flip_up`, `left_flip_down`, `left_brake_btn` (and `right_*`) |
| **Grip Face Buttons** | `left_red_btn`, `left_black_btn`, `left_pinky_btn`, `left_mini_press` (and `right_*`) |
| **Top 5-Way Hat** | `left_top_hat_up`, `left_top_hat_right`, `left_top_hat_down`, `left_top_hat_left`, `left_top_hat_press` (and `right_*`) |
| **Mid 5-Way Hat** | `left_mid_hat_up`, `left_mid_hat_right`, `left_mid_hat_down`, `left_mid_hat_left`, `left_mid_hat_press` (and `right_*`) |
| **Thumb 5-Way Hat** | `left_thumb_hat_up`, `left_thumb_hat_right`, `left_thumb_hat_down`, `left_thumb_hat_left`, `left_thumb_hat_press` (and `right_*`) |
| **POV Hat** | `left_pov_up`, `left_pov_right`, `left_pov_down`, `left_pov_left` (and `right_*`) |
| **Side / Scroll / Encoders** | `left_side_fwd`, `left_side_back`, `left_side_press`, `left_scroll_up`, `left_scroll_down`, `left_scroll_press`, `left_scroll_deep`, `left_enc1_cw`, `left_enc1_ccw`, `left_enc1_push`, `left_enc2_cw`, `left_enc2_ccw`, `left_enc2_push` (and `right_*`) |
| **Base Buttons & Switches** | `left_base_f1`, `left_base_f2`, `left_base_f3`, `left_base_b5`, `left_base_b6`, `left_base_sw_up`, `left_base_sw_down` (and `right_*`) |
| **Pedals** | `pedal_roll` |
| **Mouse** | `mouse_1`..`mouse_5`, `mouse_wheel_up`, `mouse_wheel_down`, `mouse_x`, `mouse_y` |

## 5. Optional: Add a Rig Preset

To expose a new hardware pairing in the Rig Switcher, add an entry under `rigPresets` in `src/data/starters.json`:

```json
"my_custom_rig": {
  "id": "my_custom_rig",
  "label": "My Brand HOSAS",
  "slots": [
    { "js": "js1", "templateId": "my_brand_stick_l" },
    { "js": "js2", "templateId": "my_brand_stick_r" }
  ]
}
```

## 6. Verify Your Changes

```bash
npm run typecheck
npm test
npm run build
```

Confirm your new template:
- Parses cleanly when matched by `productRegex`
- Translates bindings cleanly via `translateSlotBindings` (`src/core/__tests__/roleTranslator.test.ts`)
- Renders without pin clipping or console warnings in `npm run dev`
