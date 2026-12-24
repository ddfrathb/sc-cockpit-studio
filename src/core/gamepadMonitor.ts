import type { DeviceTemplate, RigSlot } from '../types/cockpit';

export type GamepadBackend = 'directinput' | 'web_gamepad';

export interface NativeAxes {
  x?: number | null;
  y?: number | null;
  z?: number | null;
  rotx?: number | null;
  roty?: number | null;
  rotz?: number | null;
  slider1?: number | null;
  slider2?: number | null;
}

export interface NativeGamepadDevice {
  index: number;
  id: string;
  name: string;
  buttonCount: number;
  axisCount: number;
  pressedButtons: number[];
  axes: NativeAxes;
  povHats: string[];
}

export interface NativeInputSnapshot {
  backend: 'directinput';
  devices: NativeGamepadDevice[];
}

export interface ConnectedGamepadInfo {
  index: number;
  id: string;
  buttonCount: number;
  axisCount: number;
  matchedJs: string | null;
  matchedName: string | null;
}

export interface LiveInputEvent {
  js: string;
  ctrl: string;
  key: string;
  rawLabel: string;
  gamepadId: string;
  gamepadIndex: number;
  ts: number;
}

export interface GamepadMonitorState {
  backend: GamepadBackend;
  activeKeys: string[];
  gamepads: ConnectedGamepadInfo[];
  lastEvent: LiveInputEvent | null;
  /** Quantized integer axis readouts (-100..100) keyed by `${js}_${ctrl}` */
  axisValues: Record<string, number>;
}

export interface GamepadMonitorOptions {
  rigSlots: RigSlot[];
  devices: Record<string, DeviceTemplate>;
  manualOverrides?: Record<number, string>;
  axisThreshold?: number;
  /** Minimum visual latch duration (ms) for fast rotary encoder/momentary pulses (default 350ms) */
  pulseHoldMs?: number;
  /** Polling interval (ms) for native DirectInput invoke loop (default 33ms / ~30Hz) */
  nativePollIntervalMs?: number;
  onStateChange: (state: GamepadMonitorState) => void;
  /** Optional provider override for Web Gamepad API testing */
  getGamepads?: () => ArrayLike<Gamepad | null>;
  /** Optional provider override for Native DirectInput testing */
  pollNative?: () => Promise<NativeInputSnapshot>;
  /** Optional provider override for Native DirectInput USB re-enumeration testing */
  refreshNative?: () => Promise<number>;
  /** Optional clock override for deterministic latch tests */
  now?: () => number;
}

export interface GamepadMonitorHandle {
  start: () => void;
  stop: () => void;
  isRunning: () => boolean;
  recalibrateAxes: () => void;
  refreshDevices: () => Promise<number>;
  updateRig: (
    rigSlots: RigSlot[],
    devices: Record<string, DeviceTemplate>,
    manualOverrides?: Record<number, string>
  ) => void;
  pollOnce: () => GamepadMonitorState;
  pollNativeOnce: () => Promise<GamepadMonitorState>;
}

const DEFAULT_AXIS_CTRLS = ['x', 'y', 'z', 'rotx', 'roty', 'rotz', 'slider1', 'slider2'];
const PANEL1_AXIS_CTRLS = ['slider1', 'slider2'];
const NATIVE_AXIS_KEYS: Array<keyof NativeAxes> = ['x', 'y', 'z', 'rotx', 'roty', 'rotz', 'slider1', 'slider2'];

function quantizeAxis(val: number): number {
  const q = Math.round(Math.max(-1, Math.min(1, val)) * 100);
  return Object.is(q, -0) ? 0 : q;
}

function hasSignificantAxisChange(
  prev: Record<string, number>,
  next: Record<string, number>
): boolean {
  const prevKeys = Object.keys(prev);
  const nextKeys = Object.keys(next);
  if (prevKeys.length !== nextKeys.length) return true;
  for (const key of nextKeys) {
    if (!(key in prev)) return true;
    const p = prev[key];
    const n = next[key];
    if (Math.abs(n - p) >= 2) return true;
    if ((p < 0 && n >= 0) || (p > 0 && n <= 0)) return true;
  }
  return false;
}

interface TauriGlobal {
  core?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

function getTauriInvoke(): (<T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>) | null {
  if (typeof window === 'undefined') return null;
  const tauri = (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;
  return typeof tauri?.core?.invoke === 'function' ? tauri.core.invoke : null;
}

function detectSideHint(id: string): 'left' | 'right' | null {
  if (/(?:\bleft\b|\bl-vpc\b|\bot\s*l\b|\bevo\s+l\b|\b_l\b|\(\s*l\s*\))/i.test(id)) return 'left';
  if (/(?:\bright\b|\br-vpc\b|\bevo\s+r\b|\b_r\b|\(\s*r\s*\))/i.test(id)) return 'right';
  return null;
}

/**
 * Matches a controller `id` string (Web Gamepad API or DirectInput `<ProductName> {<GUID>}`)
 * to an available joystick slot in `rigSlots` using each template's `productRegex` plus
 * Virpil/VKB/Thrustmaster keyword fallbacks, never double-assigning a slot in `usedSlots`.
 */
export function matchGamepadToSlot(
  gamepadId: string,
  rigSlots: RigSlot[],
  devices: Record<string, DeviceTemplate>,
  usedSlots: Set<string>
): RigSlot | null {
  const id = (gamepadId || '').trim();
  if (!id) return null;

  const candidates = rigSlots.filter((s) => /^js\d+$/.test(s.js) && !usedSlots.has(s.js));
  if (candidates.length === 0) return null;

  const sideHint = detectSideHint(id);

  // Pass 1: Direct productRegex match from devices.json (prefer matching side if multiple match, e.g. T.16000M)
  const regexMatches: RigSlot[] = [];
  for (const slot of candidates) {
    const tmpl = devices[slot.templateId];
    if (!tmpl?.productRegex) continue;
    try {
      if (new RegExp(tmpl.productRegex, 'i').test(id)) {
        regexMatches.push(slot);
      }
    } catch {
      // ignore invalid regex
    }
  }
  if (regexMatches.length === 1) return regexMatches[0];
  if (regexMatches.length > 1) {
    if (sideHint) {
      const sideMatch = regexMatches.find((s) => devices[s.templateId]?.side === sideHint);
      if (sideMatch) return sideMatch;
    }
    return regexMatches[0];
  }

  // Pass 2: Brand + kind + side keyword fallback
  const lower = id.toLowerCase();
  const brandHint =
    lower.includes('vpc') || lower.includes('virpil')
      ? 'virpil'
      : lower.includes('vkb')
        ? 'vkb'
        : lower.includes('t.16000') || lower.includes('t16000') || lower.includes('thrustmaster')
          ? 'thrustmaster'
          : null;

  const isPanel = /panel/i.test(id);
  const isPedal = /pedal|torq|rudder|crosswind/i.test(id);
  const isThrottle = /throttle|cm[23]|omni/i.test(id);

  let bestSlot: RigSlot | null = null;
  let bestScore = 0;

  for (const slot of candidates) {
    const tmpl = devices[slot.templateId];
    if (!tmpl) continue;
    let score = 0;

    if (brandHint && tmpl.brand.toLowerCase() === brandHint) score += 4;
    if (isPanel && tmpl.kind === 'panel1') score += 6;
    if (isPedal && tmpl.kind === 'pedals') score += 6;
    if (isThrottle && /throttle|omni/i.test(tmpl.name)) score += 5;
    if (sideHint && tmpl.side === sideHint) score += 3;

    // Avoid cross-kind mismatches (e.g. pedals matching a stick)
    if (isPanel && tmpl.kind !== 'panel1') score = 0;
    if (isPedal && tmpl.kind !== 'pedals') score = 0;

    if (score > bestScore) {
      bestScore = score;
      bestSlot = slot;
    }
  }

  return bestScore >= 4 ? bestSlot : null;
}

function resolveAxisCtrl(axisIndex: number, tmpl: DeviceTemplate | undefined): string {
  if (tmpl && (tmpl.kind === 'panel1' || tmpl.kind === 'pedals')) {
    const declared = tmpl.axes?.[axisIndex]?.ctrl;
    if (declared) return declared;
    if (tmpl.kind === 'panel1' && PANEL1_AXIS_CTRLS[axisIndex]) {
      return PANEL1_AXIS_CTRLS[axisIndex];
    }
  }
  return DEFAULT_AXIS_CTRLS[axisIndex] || `axis${axisIndex + 1}`;
}

function defaultGetGamepads(): ArrayLike<Gamepad | null> {
  if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
    return navigator.getGamepads();
  }
  return [];
}

/**
 * Creates a zero-dependency live USB controller monitor that automatically uses Native Windows
 * DirectInput 8 (128 buttons, exact SC axes, POV hats) inside the Tauri Windows Desktop App,
 * and falls back cleanly to the browser Web Gamepad API (`navigator.getGamepads()`).
 */
export function createGamepadMonitor(opts: GamepadMonitorOptions): GamepadMonitorHandle {
  let rigSlots: RigSlot[] = opts.rigSlots.map((s) => ({ ...s }));
  let devices: Record<string, DeviceTemplate> = opts.devices;
  let manualOverrides: Record<number, string> = { ...(opts.manualOverrides || {}) };
  const axisThreshold = opts.axisThreshold ?? 0.35;
  const pulseHoldMs = opts.pulseHoldMs ?? 350;
  const nativePollIntervalMs = opts.nativePollIntervalMs ?? 33;
  const getGamepads = opts.getGamepads || defaultGetGamepads;
  const getNow = opts.now || (() => Date.now());

  const getNativePoller = (): (() => Promise<NativeInputSnapshot>) | null => {
    if (opts.pollNative) return opts.pollNative;
    const invoke = getTauriInvoke();
    return invoke ? () => invoke<NativeInputSnapshot>('poll_native_directinput') : null;
  };

  const getNativeRefresher = (): (() => Promise<number>) | null => {
    if (opts.refreshNative) return opts.refreshNative;
    const invoke = getTauriInvoke();
    return invoke ? () => invoke<number>('refresh_native_directinput') : null;
  };

  let running = false;
  let activeBackend: GamepadBackend = getNativePoller() ? 'directinput' : 'web_gamepad';
  let nativeFailed = false;
  let rafId: number | null = null;
  let nativeTimerId: ReturnType<typeof setTimeout> | null = null;
  let nativePollInFlight = false;

  let prevBackend: GamepadBackend | null = null;
  let prevKeysSig = '';
  let prevGamepadsSig = '';
  let prevEmittedAxisValues: Record<string, number> = {};
  let prevPhysicalKeySet = new Set<string>();
  let lastEvent: LiveInputEvent | null = null;

  // Minimum visual latch expiration timestamp per key (keeps fast 20-40ms rotary encoder clicks visible)
  const latchedUntil = new Map<string, number>();

  // Resting axis baselines per gamepad index
  const axisBaselines = new Map<number, { id: string; values: number[] }>();
  const nativeAxisBaselines = new Map<number, { id: string; values: Record<string, number> }>();

  const finalizeState = (
    backend: GamepadBackend,
    activeKeys: string[],
    activeKeySet: Set<string>,
    physicalKeySet: Set<string>,
    gamepads: ConnectedGamepadInfo[],
    axisValues: Record<string, number>,
    newlyTriggered: LiveInputEvent | null,
    now: number
  ): GamepadMonitorState => {
    // Keep fast rotary encoder / momentary button pulses visibly lit until their latch expires
    for (const [key, expiresAt] of latchedUntil.entries()) {
      if (expiresAt > now) {
        if (!activeKeySet.has(key)) {
          activeKeySet.add(key);
          activeKeys.push(key);
        }
      } else {
        latchedUntil.delete(key);
      }
    }

    if (newlyTriggered) {
      lastEvent = newlyTriggered;
    }

    const keysSig = activeKeys.join('|');
    const gamepadsSig = gamepads
      .map((g) => `${g.index}:${g.id}:${g.matchedJs || ''}:${g.buttonCount}:${g.axisCount}`)
      .join('|');
    const axesChanged = hasSignificantAxisChange(prevEmittedAxisValues, axisValues);

    const state: GamepadMonitorState = {
      backend,
      activeKeys,
      gamepads,
      lastEvent,
      axisValues,
    };

    if (backend !== prevBackend || keysSig !== prevKeysSig || gamepadsSig !== prevGamepadsSig || axesChanged) {
      prevBackend = backend;
      prevKeysSig = keysSig;
      prevGamepadsSig = gamepadsSig;
      prevEmittedAxisValues = { ...axisValues };
      prevPhysicalKeySet = physicalKeySet;
      opts.onStateChange(state);
    } else {
      prevPhysicalKeySet = physicalKeySet;
    }

    return state;
  };

  const resolveSlotsForDevices = <T extends { index: number; id: string }>(
    list: T[]
  ): Map<number, RigSlot | null> => {
    const usedSlots = new Set<string>();
    const slotByIndex = new Map<number, RigSlot | null>();

    // First honor explicit user manual overrides
    for (const dev of list) {
      const overrideJs = manualOverrides[dev.index];
      if (overrideJs) {
        const slot = rigSlots.find((s) => s.js === overrideJs) || null;
        if (slot) {
          usedSlots.add(slot.js);
          slotByIndex.set(dev.index, slot);
        }
      }
    }

    // Then auto-match remaining connected devices
    for (const dev of list) {
      if (slotByIndex.has(dev.index)) continue;
      const matched = matchGamepadToSlot(dev.id, rigSlots, devices, usedSlots);
      if (matched) usedSlots.add(matched.js);
      slotByIndex.set(dev.index, matched);
    }

    return slotByIndex;
  };

  const processNativeSnapshot = (snapshot: NativeInputSnapshot): GamepadMonitorState => {
    const list = Array.isArray(snapshot?.devices) ? snapshot.devices : [];
    const slotByIndex = resolveSlotsForDevices(list);

    const activeKeys: string[] = [];
    const activeKeySet = new Set<string>();
    const physicalKeySet = new Set<string>();
    const gamepads: ConnectedGamepadInfo[] = [];
    const axisValues: Record<string, number> = {};
    let newlyTriggered: LiveInputEvent | null = null;
    const now = getNow();

    for (const dev of list) {
      const slot = slotByIndex.get(dev.index) || null;
      const tmpl = slot ? devices[slot.templateId] : undefined;

      gamepads.push({
        index: dev.index,
        id: dev.id || dev.name,
        buttonCount: dev.buttonCount || 0,
        axisCount: dev.axisCount || 0,
        matchedJs: slot ? slot.js : null,
        matchedName: tmpl ? tmpl.shortName : null,
      });

      // Calibrate native axis resting baselines on first sight of this device
      const axesObj = dev.axes || {};
      let base = nativeAxisBaselines.get(dev.index);
      if (!base || base.id !== dev.id) {
        const initial: Record<string, number> = {};
        for (const axisKey of NATIVE_AXIS_KEYS) {
          const v = axesObj[axisKey];
          if (typeof v === 'number' && Number.isFinite(v)) {
            initial[axisKey] = v;
          }
        }
        base = { id: dev.id, values: initial };
        nativeAxisBaselines.set(dev.index, base);
      }

      if (!slot) continue;
      const displayName = tmpl ? tmpl.shortName : dev.name || dev.id;

      // 1-indexed DirectInput buttons (1..=128)
      for (const btnNum of dev.pressedButtons || []) {
        if (!Number.isFinite(btnNum) || btnNum < 1) continue;
        const ctrl = `button${Math.floor(btnNum)}`;
        const key = `${slot.js}_${ctrl}`;
        physicalKeySet.add(key);
        if (!prevPhysicalKeySet.has(key)) {
          if (pulseHoldMs > 0) latchedUntil.set(key, now + pulseHoldMs);
          if (!newlyTriggered) {
            newlyTriggered = {
              js: slot.js,
              ctrl,
              key,
              rawLabel: `${displayName} → ${key}`,
              gamepadId: dev.id || dev.name,
              gamepadIndex: dev.index,
              ts: now,
            };
          }
        }
        if (!activeKeySet.has(key)) {
          activeKeySet.add(key);
          activeKeys.push(key);
        }
      }

      // DirectInput POV Hats (hat1_up / hat1_right / hat1_down / hat1_left, etc.)
      for (const hatCtrl of dev.povHats || []) {
        if (!hatCtrl) continue;
        const key = `${slot.js}_${hatCtrl}`;
        physicalKeySet.add(key);
        if (!prevPhysicalKeySet.has(key)) {
          if (pulseHoldMs > 0) latchedUntil.set(key, now + pulseHoldMs);
          if (!newlyTriggered) {
            newlyTriggered = {
              js: slot.js,
              ctrl: hatCtrl,
              key,
              rawLabel: `${displayName} → ${key}`,
              gamepadId: dev.id || dev.name,
              gamepadIndex: dev.index,
              ts: now,
            };
          }
        }
        if (!activeKeySet.has(key)) {
          activeKeySet.add(key);
          activeKeys.push(key);
        }
      }

      // Exact DirectInput axes (x, y, z, rotx, roty, rotz, slider1, slider2)
      for (const axisKey of NATIVE_AXIS_KEYS) {
        const val = axesObj[axisKey];
        if (typeof val !== 'number' || !Number.isFinite(val)) continue;
        const key = `${slot.js}_${axisKey}`;
        axisValues[key] = quantizeAxis(val);
        if (base.values[axisKey] === undefined) {
          base.values[axisKey] = val;
        }
        const rest = base.values[axisKey];
        if (Math.abs(val - rest) > axisThreshold) {
          physicalKeySet.add(key);
          if (!prevPhysicalKeySet.has(key) && !newlyTriggered) {
            newlyTriggered = {
              js: slot.js,
              ctrl: axisKey,
              key,
              rawLabel: `${displayName} → ${key}`,
              gamepadId: dev.id || dev.name,
              gamepadIndex: dev.index,
              ts: now,
            };
          }
          if (!activeKeySet.has(key)) {
            activeKeySet.add(key);
            activeKeys.push(key);
          }
        }
      }
    }

    // Prune baselines for disconnected DirectInput devices
    const connectedIndices = new Set(list.map((d) => d.index));
    for (const idx of nativeAxisBaselines.keys()) {
      if (!connectedIndices.has(idx)) nativeAxisBaselines.delete(idx);
    }

    activeBackend = 'directinput';
    return finalizeState('directinput', activeKeys, activeKeySet, physicalKeySet, gamepads, axisValues, newlyTriggered, now);
  };

  const pollOnce = (): GamepadMonitorState => {
    const rawList = getGamepads() || [];
    const connected: Gamepad[] = [];
    for (let i = 0; i < rawList.length; i++) {
      const gp = rawList[i];
      if (gp && gp.connected !== false) connected.push(gp);
    }

    const slotByGamepadIndex = resolveSlotsForDevices(connected);

    const activeKeys: string[] = [];
    const activeKeySet = new Set<string>();
    const physicalKeySet = new Set<string>();
    const gamepads: ConnectedGamepadInfo[] = [];
    const axisValues: Record<string, number> = {};
    let newlyTriggered: LiveInputEvent | null = null;
    const now = getNow();

    for (const gp of connected) {
      const slot = slotByGamepadIndex.get(gp.index) || null;
      const tmpl = slot ? devices[slot.templateId] : undefined;

      gamepads.push({
        index: gp.index,
        id: gp.id,
        buttonCount: gp.buttons?.length || 0,
        axisCount: gp.axes?.length || 0,
        matchedJs: slot ? slot.js : null,
        matchedName: tmpl ? tmpl.shortName : null,
      });

      // Calibrate axis resting baseline on first observation of this gamepad
      const curAxes = Array.from(gp.axes || []);
      let base = axisBaselines.get(gp.index);
      if (!base || base.id !== gp.id || base.values.length !== curAxes.length) {
        base = { id: gp.id, values: [...curAxes] };
        axisBaselines.set(gp.index, base);
      }

      if (!slot) continue;
      const displayName = tmpl ? tmpl.shortName : gp.id;

      // 1-indexed Star Citizen buttons: iterate ALL reported buttons (no 32-button cap)
      const buttons = gp.buttons || [];
      for (let i = 0; i < buttons.length; i++) {
        const btn = buttons[i];
        if (!btn) continue;
        if (btn.pressed || btn.value > 0.5) {
          const ctrl = `button${i + 1}`;
          const key = `${slot.js}_${ctrl}`;
          physicalKeySet.add(key);
          if (!prevPhysicalKeySet.has(key)) {
            if (pulseHoldMs > 0) {
              latchedUntil.set(key, now + pulseHoldMs);
            }
            if (!newlyTriggered) {
              newlyTriggered = {
                js: slot.js,
                ctrl,
                key,
                rawLabel: `${displayName} → ${key}`,
                gamepadId: gp.id,
                gamepadIndex: gp.index,
                ts: now,
              };
            }
          }
          if (!activeKeySet.has(key)) {
            activeKeySet.add(key);
            activeKeys.push(key);
          }
        }
      }

      // Significant axis deflections relative to resting baseline + quantized -100..100 live readouts
      for (let i = 0; i < curAxes.length; i++) {
        const val = curAxes[i];
        if (typeof val !== 'number' || !Number.isFinite(val)) continue;
        const ctrl = resolveAxisCtrl(i, tmpl);
        const key = `${slot.js}_${ctrl}`;
        axisValues[key] = quantizeAxis(val);
        const rest = base.values[i] ?? 0;
        if (Math.abs(val - rest) > axisThreshold) {
          physicalKeySet.add(key);
          if (!prevPhysicalKeySet.has(key) && !newlyTriggered) {
            newlyTriggered = {
              js: slot.js,
              ctrl,
              key,
              rawLabel: `${displayName} → ${key}`,
              gamepadId: gp.id,
              gamepadIndex: gp.index,
              ts: now,
            };
          }
          if (!activeKeySet.has(key)) {
            activeKeySet.add(key);
            activeKeys.push(key);
          }
        }
      }
    }

    // Prune baselines for disconnected gamepads
    const connectedIndices = new Set(connected.map((g) => g.index));
    for (const idx of axisBaselines.keys()) {
      if (!connectedIndices.has(idx)) axisBaselines.delete(idx);
    }

    activeBackend = 'web_gamepad';
    return finalizeState('web_gamepad', activeKeys, activeKeySet, physicalKeySet, gamepads, axisValues, newlyTriggered, now);
  };

  const pollNativeOnce = async (): Promise<GamepadMonitorState> => {
    const poller = !nativeFailed ? getNativePoller() : null;
    if (!poller) {
      return pollOnce();
    }
    try {
      const snapshot = await poller();
      return processNativeSnapshot(snapshot);
    } catch {
      // Automatically fall back to browser Web Gamepad API if native DirectInput is unavailable
      nativeFailed = true;
      nativeAxisBaselines.clear();
      return pollOnce();
    }
  };

  const webLoop = () => {
    if (!running || activeBackend !== 'web_gamepad') return;
    pollOnce();
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(webLoop);
    }
  };

  const startWebLoop = () => {
    activeBackend = 'web_gamepad';
    if (typeof window !== 'undefined') {
      window.addEventListener('gamepadconnected', onGamepadEvent);
      window.addEventListener('gamepaddisconnected', onGamepadEvent);
    }
    pollOnce();
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(webLoop);
    }
  };

  const scheduleNativeLoop = () => {
    if (!running) return;
    nativeTimerId = setTimeout(async () => {
      if (!running) return;
      if (!nativePollInFlight) {
        nativePollInFlight = true;
        try {
          await pollNativeOnce();
        } finally {
          nativePollInFlight = false;
        }
      }
      if (!running) return;
      if (nativeFailed) {
        startWebLoop();
      } else {
        scheduleNativeLoop();
      }
    }, nativePollIntervalMs);
  };

  const onGamepadEvent = () => {
    if (running && activeBackend === 'web_gamepad') pollOnce();
  };

  const start = () => {
    if (running) return;
    running = true;
    nativeFailed = false;
    prevBackend = null;
    prevKeysSig = '__init__';
    prevGamepadsSig = '__init__';

    if (getNativePoller()) {
      activeBackend = 'directinput';
      nativePollInFlight = true;
      void pollNativeOnce()
        .finally(() => {
          nativePollInFlight = false;
        })
        .then(() => {
          if (!running) return;
          if (nativeFailed) {
            startWebLoop();
          } else {
            scheduleNativeLoop();
          }
        });
    } else {
      startWebLoop();
    }
  };

  const stop = () => {
    if (!running) return;
    running = false;
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (nativeTimerId !== null) {
      clearTimeout(nativeTimerId);
      nativeTimerId = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('gamepadconnected', onGamepadEvent);
      window.removeEventListener('gamepaddisconnected', onGamepadEvent);
    }
    axisBaselines.clear();
    nativeAxisBaselines.clear();
    latchedUntil.clear();
    prevPhysicalKeySet = new Set();
    prevEmittedAxisValues = {};
    prevBackend = null;
    prevKeysSig = '';
    prevGamepadsSig = '';
  };

  const recalibrateAxes = () => {
    axisBaselines.clear();
    nativeAxisBaselines.clear();
    if (running) {
      if (activeBackend === 'directinput' && !nativeFailed) {
        void pollNativeOnce();
      } else {
        pollOnce();
      }
    }
  };

  const refreshDevices = async (): Promise<number> => {
    const refresher = !nativeFailed ? getNativeRefresher() : null;
    if (refresher) {
      try {
        const count = await refresher();
        nativeAxisBaselines.clear();
        prevGamepadsSig = '__refreshed__';
        if (running) await pollNativeOnce();
        return count;
      } catch {
        // Fall through to Web Gamepad poll
      }
    }
    prevGamepadsSig = '__refreshed__';
    const state = pollOnce();
    return state.gamepads.length;
  };

  const updateRig = (
    nextSlots: RigSlot[],
    nextDevices: Record<string, DeviceTemplate>,
    nextOverrides?: Record<number, string>
  ) => {
    rigSlots = nextSlots.map((s) => ({ ...s }));
    devices = nextDevices;
    if (nextOverrides !== undefined) {
      manualOverrides = { ...nextOverrides };
    }
    prevGamepadsSig = '__rig_updated__';
    if (running) {
      if (activeBackend === 'directinput' && !nativeFailed) {
        void pollNativeOnce();
      } else {
        pollOnce();
      }
    }
  };

  return {
    start,
    stop,
    isRunning: () => running,
    recalibrateAxes,
    refreshDevices,
    updateRig,
    pollOnce,
    pollNativeOnce,
  };
}
