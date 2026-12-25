# AGENTS.md — AI Coding Agent & Integrator Guide

This file is the canonical technical entrypoint for AI coding agents and automated contributors working in **Star Citizen Cockpit Studio (SCCS)**.

## 1. Project Overview

Star Citizen Cockpit Studio is an offline-first visual keybind editor, cross-hardware ergonomic translator, and Star Citizen 5.0 XML profile manager that ships in two forms from one codebase:

- **Native Windows Desktop App (`.exe` / `.msi`)**: Tauri v2 wrapper (`src-tauri/`) with Windows DirectInput 8 live controller polling (128 buttons + exact SC axes + POV hats), auto-discovery of Star Citizen `LIVE`/`PTU`/`EPTU`/`HOTFIX` installs, native folder picker, Explorer integration, and automatic `.bak` backups.
- **Hosted Web App (GitHub Pages)**: Static React 18 + TypeScript + Zustand + Vite bundle (`dist/`) with drag-and-drop XML import/download, Chrome/Edge File System Access API folder integration, and Web Gamepad API fallback.

## 2. Repository Map

| Path | Responsibility |
| --- | --- |
| `src/types/cockpit.ts` | Shared TypeScript interfaces (`DeviceTemplate`, `DeviceControl`, `Binding`, `RigSlot`, `ManagedXmlProfile`, `BindingConflict`, `ShareableProfilePayload`, etc.) |
| `src/core/scXml.ts` | Star Citizen 5.0 XML parser, DOM-preserving patcher (`parseScXml`, `patchScXml`), joystick instance swapper (`swapJoystickInstances`, `formatResortDevicesCommand`), and conflict detector (`detectBindingConflicts`) |
| `src/core/roleTranslator.ts` | Cross-hardware ergonomic binding translator (`translateSlotBindings`) matching canonical `role` IDs |
| `src/core/actionRanker.ts` | Smart action priority ranker (`rankActionsForControl`, `getMissingEssentialsCount`, `ESSENTIAL_SC_ACTIONS`) |
| `src/core/deviceMap.ts` | Strict `.sccs-devicemap.json` serializer & validator (`serializeDeviceMap`, `parseAndValidateDeviceMap`) for hardware Learn overrides |
| `src/core/fsAdapter.ts` | Hybrid filesystem layer (`TauriFsAdapter` via `window.__TAURI__.core.invoke` + `BrowserFsAdapter` fallback) |
| `src/core/gamepadMonitor.ts` | Unified live USB controller monitor (Tauri DirectInput 8 primary, Web Gamepad API fallback) |
| `src/core/shareCodec.ts` | Compact URL-safe `sc5_` share code encoder/decoder and Discord Markdown summary formatter |
| `src/core/layoutEngine.ts` | 12-column physical desk layout engine and collision resolver |
| `src/core/keyboardLayout.ts` | Keyboard layout definitions and shared KB/Mouse mode filter (`KB_MODES`, `matchesInputMode`) |
| `src/core/__tests__/*.test.ts` | Vitest unit test suites (pure logic, jsdom environment) |
| `src/data/devices.json` | Universal hardware templates, pins, axes, control groups, and canonical ergonomic `role` mappings |
| `src/data/catalog-sc-5.0.json` | Star Citizen 5.0 action catalog (`actionMap`, `action`, `name`, `category`, `mode`) |
| `src/data/starters.json` | Clean starter profiles (`defaultProfileId: "pvp_virpil_full"`), rig presets, and default KB/M bindings |
| `src/store/useCockpitStore.ts` | Zustand global state store (profiles, undo/redo, layout, live USB monitor, localStorage personal presets) |
| `src/components/` | React UI components (`Navbar`, `EditorDrawer`, `SetupDrawer`, `ExportModal`, `ShareModal`, `DeviceOrderModal`, `AboutModal`, `cards/*`) |
| `public/assets/*.png` | Hardware reference imagery (see `NOTICE` for non-commercial trademark/asset rules) |
| `src-tauri/` | Tauri v2 Rust backend: `src/lib.rs` (8 filesystem/dialog commands + DirectInput commands), `src/dinput.rs` (Windows DirectInput 8 poller), `tauri.conf.json`, `capabilities/default.json`, `icons/` |
| `.github/workflows/` | `ci.yml` (Ubuntu Node 26 LTS), `pages.yml` (GitHub Pages deploy), `rust-check.yml` (`cargo check` on `windows-latest`), `release.yml` (version-synced `.exe`/`.msi` release builds) |
| `docs/` | Deep technical references: [`ADDING_HARDWARE.md`](./docs/ADDING_HARDWARE.md) and [`SC_XML_SPEC.md`](./docs/SC_XML_SPEC.md) |

## 3. Non-Negotiable Star Citizen 5.0 XML Invariants

When modifying `src/core/scXml.ts` or any XML import/export path, **never** break these invariants (see [`docs/SC_XML_SPEC.md`](./docs/SC_XML_SPEC.md) for full details):

1. **Both root shapes must parse and round-trip cleanly**:
   - Active game file (`Profiles/default/actionmaps.xml`) uses `<ActionMaps><ActionProfiles profileName="default">...</ActionProfiles></ActionMaps>` (or direct `<ActionMaps>`).
   - Named exports (`Controls/Mappings/layout_<Name>_exported.xml`) use `<ActionMaps version="1" ...>`.
2. **Active game file lock**: `Profiles/default/actionmaps.xml` MUST always emit `profileName="default"`, cannot be renamed or deleted from the app, and MUST create a timestamped `.bak` backup before overwriting.
3. **DOM-preserving patching**: `patchScXml` edits ONLY modified `<action>`/`<rebind>` nodes on the original XML DOM when `originalRawXml` is present. It MUST preserve `<deviceoptions>` (deadzones, saturation), `<options>` curves (`exponent`, inversions), Tobii/headtracking, gamepad binds, and untouched `<actionmap>` blocks verbatim.
4. **Attributes & explicit unbinds**: Preserve `activationMode` (`press`, `hold`, `double_tap`, etc.) and `multiTap` on `<rebind>`, and support explicit SC unbinds (`input="js1_ "`, `input="kb1_ "`, `input="mouse1_ "` with trailing space; internal `ctrl: "__unbind__"`, `unbind: true`).
5. **Empty placeholders & unbound virtual devices**: Skip empty `<options type="joystick" instance="N"/>` nodes (no `Product`, no bindings) and unbound `vJoy` devices during `parseScXml` — never guess a VKB/Virpil template for an empty slot.

## 4. Hardware Templates & Canonical `role` Contract

- Every device in `src/data/devices.json` conforms to `DeviceTemplate` in `src/types/cockpit.ts`.
- Cross-hardware translation (`src/core/roleTranslator.ts`) maps bindings between sticks/throttles/pedals strictly by canonical ergonomic `role` strings (e.g., `left_trigger_1`, `right_top_hat_up`, `pedal_roll`). Keep role names consistent with [`docs/ADDING_HARDWARE.md`](./docs/ADDING_HARDWARE.md).
- If a control's default DirectInput numbering is user-configurable or not yet confirmed by two independent sources, mark `verified: false` on that `DeviceControl`. Users can calibrate locally with Learn mode and export/import strictly validated `.sccs-devicemap.json` files (`src/core/deviceMap.ts`).

## 5. Live USB Input Architecture (DirectInput 8 vs Web Gamepad)

- **Native Windows (Tauri v2)**: `src-tauri/src/dinput.rs` polls Windows DirectInput 8 (`IDirectInputDevice8W` / `DIJOYSTATE2`) on a dedicated background thread, reading up to **128 buttons**, exact named SC axes (`x`, `y`, `z`, `rotx`, `roty`, `rotz`, `slider1`, `slider2`), and 4-way/8-way POV hats. `src/core/gamepadMonitor.ts` invokes it at ~30 Hz when `window.__TAURI__.core.invoke` is available.
- **Web Browser Fallback**: Outside Tauri, `src/core/gamepadMonitor.ts` automatically falls back to `navigator.getGamepads()` (Web Gamepad API, typically capped at 32 buttons by Chromium/Windows) with automatic resting-axis baseline calibration and rotary-encoder pulse latching.
- **Tauri v2 frontend bridge**: `tauri.conf.json` sets `app.withGlobalTauri: true`, so `src/core/fsAdapter.ts` and `src/core/gamepadMonitor.ts` call `window.__TAURI__.core.invoke(...)` directly with zero extra `@tauri-apps/*` npm dependencies. Remember Tauri v2 auto-maps JS `camelCase` arg keys to Rust `snake_case` parameters.

## 6. Strict Zero-Personal-Data & Legal Hygiene

- **ZERO personal data** may ever be committed to any file in this repo (source, JSON data, tests, docs, or workflows): no local user paths, no personal drive letters/handles/usernames, no personal `actionmaps.xml` dumps or custom curves.
- **No third-party XML preset redistribution**: Do not bundle creator XMLs (e.g., BuzZz Killer profiles). Players drag-and-drop third-party XMLs locally.
- **Trademarks & imagery**: `LICENSE` (MIT) covers original source code; `NOTICE` documents the unofficial Star Citizen ("Made by the Community") disclaimer and non-commercial reference status of hardware imagery in `public/assets/*.png`.

## 7. Verification & Release Commands

Always run these before finishing a task or opening a PR:

```bash
npm run typecheck    # TypeScript strict check (tsc --noEmit)
npm test             # Vitest suite (vitest run --no-threads — safe on Node 17.8 and Node 26 LTS)
npm run build        # Typecheck + production Vite bundle in dist/
```

- **Rust check (if modifying `src-tauri/`)**: Verified on `windows-latest` via `.github/workflows/rust-check.yml` (`cargo check --manifest-path src-tauri/Cargo.toml`).
- **Cutting a Windows `.exe` / `.msi` release**:
  ```bash
  git tag v1.0.x
  git push origin v1.0.x
  ```
  `.github/workflows/release.yml` automatically syncs the tag SemVer into `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `VITE_APP_VERSION`, then builds and publishes the NSIS `.exe` and WiX `.msi` installers on GitHub Releases.
- **CI runtime**: All 4 workflows run on **Node 26 LTS** and **Node 24-native GitHub Actions** (`checkout@v7`, `setup-node@v7`, `configure-pages@v6`, `upload-pages-artifact@v5`, `deploy-pages@v5`, `upload-artifact@v7`, `tauri-action@v1`, `rust-cache@v2`). Keep Vite/Vitest dependency upgrades coordinated with local Node compatibility.
