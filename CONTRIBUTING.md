# Contributing to Star Citizen Cockpit Studio

Contributions from both human pilots and AI coding agents are welcome! If you are an AI coding agent, read [`AGENTS.md`](./AGENTS.md) first for architecture invariants and strict repo rules.

## Local Development Setup

**Prerequisites:** Node.js (v17.8+ or current LTS). Rust is **not** required for frontend development — `.github/workflows/rust-check.yml` and `release.yml` compile `src-tauri/` on GitHub Actions (`windows-latest`).

```bash
npm install          # Install dependencies
npm run dev          # Start Vite dev server (http://localhost:5173)
npm run typecheck    # Strict TypeScript check (tsc --noEmit)
npm test             # Run Vitest unit tests (vitest run --no-threads)
npm run build        # Production build to dist/
```

## Ways to Contribute

### 1. Submit a Verified Hardware Device Map (`.sccs-devicemap.json`)

If you own a stick, throttle, pedal set, or control panel that has unverified (`?`) controls or firmware-customizable DirectInput button numbers:

1. Open Cockpit Studio (preferably the Windows Desktop App so DirectInput 8 captures all 128 buttons + exact SC axes).
2. Enable **Live USB**, open **Learn Mode** on your device card, and press each physical button/hat/axis to record its true DirectInput mapping.
3. Click **Export Device Map** to save a clean `<templateId>.sccs-devicemap.json` file.
   - Exported device maps contain **only** `{ format: "sccs_device_map", version: 1, templateId, learned }` — zero personal bindings, file paths, or PII.
4. Attach the `.sccs-devicemap.json` in a GitHub Issue or use it in a PR updating `src/data/devices.json` (removing `verified: false` once confirmed by two independent sources or manufacturer docs + live DirectInput capture).

### 2. Add a New Hardware Template

Want to add support for a new joystick, throttle, panel, or pedal set? Follow the step-by-step schema and canonical ergonomic role guide in [`docs/ADDING_HARDWARE.md`](./docs/ADDING_HARDWARE.md).

### 3. Improve Star Citizen 5.0 XML Compatibility or UI

- Review [`docs/SC_XML_SPEC.md`](./docs/SC_XML_SPEC.md) before modifying `src/core/scXml.ts` or `src/data/catalog-sc-5.0.json`.
- Add or update unit tests in `src/core/__tests__/` for any engine logic change (`scXml`, `roleTranslator`, `actionRanker`, `deviceMap`, `gamepadMonitor`, `shareCodec`, `layoutEngine`).

## Pull Request Verification Checklist

Before opening a PR, verify every item below:

- [ ] `npm run typecheck` exits `0`.
- [ ] `npm test` passes all test suites and exits `0`.
- [ ] `npm run build` succeeds cleanly.
- [ ] If touching `src-tauri/`, ensure `Rust Check (Windows Tauri)` passes on the PR.
- [ ] **Zero personal data**: no local Windows paths, usernames, personal `actionmaps.xml` exports, or personal curves anywhere in the diff.
- [ ] **No third-party XML presets**: do not bundle other creators' keybind XMLs in `src/data/starters.json`.
- [ ] **Assets & trademarks**: any new hardware reference image in `public/assets/` must be clean, reasonably sized PNG, and adhere to the non-commercial community reference guidelines in [`NOTICE`](./NOTICE).

## License & Notice

By contributing source code, you agree that your contributions will be licensed under the [MIT License](./LICENSE). See [`NOTICE`](./NOTICE) for Star Citizen community fan-project disclaimers and hardware trademark/imagery terms.
