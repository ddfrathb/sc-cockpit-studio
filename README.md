# Star Citizen 5.0 Cockpit Studio

A universal, offline-first visual keybind editor, cross-hardware ergonomic translator, and Star Citizen 5.0 XML profile manager. Built for HOSAS, HOTAS, pedals, control panels, and keyboard/mouse pilots who want a faster, clearer way to manage keybinds than the in-game menu.

## Download Windows Installer (.exe / .msi)

The easiest way for Star Citizen pilots and friends to run Cockpit Studio alongside the game — **no Node.js, no terminal, and no browser permissions required**:

1. Open the repository's **Releases** page on GitHub (or download the latest build artifact from the **Actions → Release Windows Installer** workflow).
2. Download and run either the **`.exe` (NSIS Setup)** or **`.msi` (Windows Installer)** package.
3. Launch **Star Citizen Cockpit Studio** from the Start Menu or Desktop shortcut:
   - Automatically discovers your `LIVE`, `PTU`, `EPTU`, and `HOTFIX` installations across drives `C:`–`Z:` and RSI Launcher settings.
   - Includes a native Windows folder picker if you keep Star Citizen in a custom directory.
   - Saves directly to `Profiles/default/actionmaps.xml` (with automatic timestamped `.bak` backups) or `Controls/Mappings/`, and opens folders directly in Windows Explorer.

---

## Highlights

- **Three Ways to Run — Native Windows App, Instant Web App, or Local Node Launcher**:
  - **Native Windows Installer (`.exe` / `.msi`):** Standalone Tauri v2 desktop app (~10 MB) using Windows WebView2 — zero Node.js required, instant auto-discovery of `LIVE`/`PTU`/`EPTU`/`HOTFIX`, native folder picker, and Explorer integration.
  - **Web App (Instant):** Open the hosted GitHub Pages app in any browser. Drag-and-drop any `.xml` profile, edit visually, and download — or connect your `StarCitizen` folder directly in Chrome/Edge.
  - **Local Companion Launcher (`Start_Cockpit_Studio.bat`):** Run directly from a git clone via a zero-dependency localhost-only Node bridge in standalone Chrome/Edge `--app=` desktop window mode.
- **True DOM-Preserving Star Citizen 5.0 XML Patcher**:
  - Edits only the `<action>` / `<rebind>` entries you touch while preserving your `<deviceoptions>` (deadzones, saturation), `<options>` curves (`exponent`, inversions), Tobii / headtracking, gamepad binds, and untouched actionmaps verbatim.
  - Preserves `activationMode` (`press`, `hold`, `double_tap`, etc.), `multiTap`, and explicit SC unbinds (`js1_ ` / `kb1_ `).
- **Safe Automatic Backups**:
  - `Profiles/default/actionmaps.xml` is locked to `profileName="default"` and protected from accidental rename or deletion.
  - Every write to `actionmaps.xml` automatically creates a timestamped `.bak` backup in `Profiles/default/` first.
- **Universal Hardware Support & Ergonomic Translator**:
  - Supports **Virpil** (Constellation Alpha / Alpha Prime L & R, VPC Control Panel #1, VPC MongoosT-50CM3 Throttle, ACE-Torq Rudder Pedals), **VKB** (Gladiator NXT EVO SCE L & R, Omni Throttle Left), **Thrustmaster** (T.16000M FCS L & R), **Logitech G915 X / G502 X**, plus **Generic 104-Key Keyboard** and **Generic 5-Button Mouse**.
  - Swap sticks (e.g. Virpil ↔ VKB ↔ Thrustmaster) and automatically translate bindings by physical hand/button role.
- **Built for SC 5.0 Pilots**:
  - **USB Joystick Re-order Tool:** Swap `js1 ↔ js2` (or any two joystick slots) in one click when Windows shuffles USB IDs, complete with copyable `pp_resortdevices joystick X Y` console command.
  - **Conflict Detection:** Spot colliding inputs in the same flight/FPS mode and activation mode at a glance.
  - **One-Click Share Links & Discord Summaries:** Share your build via compact `#share=...` URLs or pasteable Discord Markdown cards.
  - **Desk Layout Wizard & Focus Mode:** Arrange cards on a 12-column physical desk layout, print a clean cheat sheet, or focus a single device full-width.

---

## Quick Start

### Option 1: Hosted Web App (Instant — No Install)

1. Open the hosted Cockpit Studio URL in **Chrome, Edge, Firefox, or Brave**.
2. Choose a clean Star Citizen 5.0 starter profile, **drag & drop** your existing `.xml` anywhere onto the page (including BuzZz Killer's or any other creator's 5.0 XMLs — SCCS does not bundle third-party presets, so simply drop your downloaded `.xml` directly into the app), or (in Chrome/Edge) click **Connect SC Folder** and select your `StarCitizen` install directory.
3. Edit bindings, check conflicts, and either **Save directly** to your connected folder or **Download `.xml`**.

### Option 2: Local Desktop Mode on Windows (Recommended)

Local Desktop Mode runs everything locally on `127.0.0.1` (localhost-only, zero telemetry, zero Electron bloat) and unlocks automatic Star Citizen folder detection across `LIVE`, `PTU`, `EPTU`, and `HOTFIX`.

**Prerequisite:** [Node.js](https://nodejs.org/) (v17.8+ or current LTS).

1. Clone or download this repository.
2. Double-click **`launcher\Start_Cockpit_Studio.bat`** (or run `npm run start:local` from a terminal).
   - On first run, the launcher automatically installs dependencies and builds `dist/` if needed.
   - It auto-discovers Star Citizen installs from `%APPDATA%\rsilauncher` and drives `C:` through `Z:`.
   - It starts the localhost-only bridge on `http://127.0.0.1:4173` (or the next free port) and opens Edge/Chrome in standalone desktop window mode.
3. Look for the green **Local Mode Connected** badge in the top bar:
   - Switch between **LIVE / PTU / EPTU / HOTFIX** with one click.
   - Save straight to **`Profiles/default/actionmaps.xml`** (with automatic `.bak` backup) or export named profiles to **`Controls/Mappings/`**.
   - Open your `Profiles/default` or `Controls/Mappings` folder directly in Windows Explorer.

> **Security & Privacy:** The local bridge binds strictly to `127.0.0.1`, validates `Host` and `Origin` headers to block cross-site requests, enforces strict filename and path-traversal checks, and only reads/writes `.xml` files inside your selected Star Citizen `Profiles/default` and `Controls/Mappings` directories.

---

## How to Load Your Profile in Star Citizen 5.0

### Method A — Save to `Controls/Mappings/` (Recommended for Named Profiles)

1. In Cockpit Studio, click **Save / Export** and choose **Mapping Export (`Controls/Mappings/layout_<Name>_exported.xml`)**.
   - If you downloaded the `.xml` in Web Mode, copy it to:
     ```text
     <StarCitizen>\<LIVE|PTU|EPTU>\user\client\0\Controls\Mappings\
     ```
2. Launch Star Citizen 5.0 (if the game is already running and your profile doesn't appear, restart it so the list refreshes).
3. Open **Options → Keybindings → Advanced Controls Customization → Control Profiles** (labelled **Controls → Control Profiles** in some builds).
4. Select your exported profile name, map each device column (Keyboard, Mouse, Joystick 1, Joystick 2, etc.), and click **Load**.

### Method B — Save Directly to Active `actionmaps.xml`

1. Close Star Citizen first so the game doesn't overwrite your file on exit.
2. In Cockpit Studio, click **Save / Export** and choose **Active Game File (`Profiles/default/actionmaps.xml`)**.
   - Cockpit Studio automatically backs up your previous file as `actionmaps.xml.<timestamp>.bak` in the same folder before writing.
3. Launch Star Citizen — your updated bindings are active immediately.

### Fixing Swapped Joysticks (`js1` / `js2`)

If Windows swapped your left and right sticks after a reboot or USB hub change:
1. Open the **USB Device Order** tool in Cockpit Studio to swap `js1 ↔ js2` inside your profile, **or**
2. In Star Citizen, press `` ` `` (tilde) to open the console and run the command shown in Cockpit Studio:
   ```text
   pp_resortdevices joystick 1 2
   ```

---

## Development

```bash
npm install            # Install dev dependencies
npm run dev            # Start Vite dev server
npm run typecheck      # Run TypeScript type check
npm test               # Run Vitest unit test suite
npm run build          # Typecheck + production bundle in dist/
npm run start:local    # Start the local companion bridge serving dist/
```

### Local Companion Bridge Options

`launcher/sc-cockpit-bridge.mjs` uses zero external dependencies and accepts optional flags/environment variables:

- `--port=4173` / `SC_BRIDGE_PORT=4173` — Preferred localhost port (auto-increments if busy)
- `--sc-root="C:\Program Files\Roberts Space Industries\StarCitizen"` / `SC_INSTALL_ROOT=...` — Pin a specific Star Citizen folder
- `--no-open` / `SC_BRIDGE_NO_OPEN=1` — Start the server without opening a browser window

---

## Maintainers: Building & Cutting a Windows Release

The native Tauri v2 Windows `.exe` (NSIS) and `.msi` installers are built automatically in GitHub Actions on `windows-latest` via `.github/workflows/release.yml` — no local Rust toolchain is required.

- **Publish a tagged GitHub Release (recommended):**
  ```bash
  git tag v1.0.0
  git push origin v1.0.0
  ```
  GitHub Actions builds, tests, bundles the `.exe` and `.msi` installers, and attaches them to the `v1.0.0` GitHub Release.
- **On-demand installer build (no tag):**
  Open **Actions → Release Windows Installer → Run workflow** on GitHub to build and download the `.exe` / `.msi` installer artifacts directly from the workflow run.

---

## Architecture Notes

- **Hybrid Filesystem Layer (`src/core/fsAdapter.ts`):** All disk I/O flows through a single `FsAdapter` interface that automatically selects `TauriFsAdapter` (native Windows `.exe`/`.msi` via `window.__TAURI__.core.invoke`), `LocalBridgeFsAdapter` (`Start_Cockpit_Studio.bat` localhost bridge), or `BrowserFsAdapter` (File System Access API + download fallback on the web).
- **Zero Personal Data:** This repository ships only clean, original Star Citizen 5.0 starter profiles and generic device templates.

## Legal, Trademarks & Community Disclaimer

- **Unofficial Fan Project ("Made by the Community"):** Star Citizen Cockpit Studio (SCCS) is an unofficial Star Citizen community tool and is **not** affiliated with, endorsed by, or sponsored by the Cloud Imperium group of companies. Star Citizen®, Roberts Space Industries®, and Cloud Imperium® are registered trademarks of Cloud Imperium Rights LLC.
- **Hardware Product Imagery & Third-Party Trademarks:** Hardware reference imagery in `public/assets/*.png` and brand/product names (including VIRPIL Controls, VKB, Thrustmaster, and Logitech) remain the trademarks and property of their respective owners. They are used strictly for non-commercial community reference and will be updated or removed promptly upon request.
- See [`NOTICE`](./NOTICE) for full attribution and trademark details.

## License

Original source code is licensed under the [MIT License](./LICENSE). See [`NOTICE`](./NOTICE) for third-party trademarks and reference imagery terms.
