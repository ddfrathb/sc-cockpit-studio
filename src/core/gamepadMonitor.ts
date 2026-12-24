import type { DeviceTemplate, RigSlot } from '../types/cockpit';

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
  activeKeys: string[];
  gamepads: ConnectedGamepadInfo[];
  lastEvent: LiveInputEvent | null;
}

export interface GamepadMonitorOptions {
  rigSlots: RigSlot[];
  devices: Record<string, DeviceTemplate>;
  manualOverrides?: Record<number, string>;
  axisThreshold?: number;
  /** Minimum visual latch duration (ms) for fast rotary encoder/momentary pulses (default 350ms) */
  pulseHoldMs?: number;
  onStateChange: (state: GamepadMonitorState) => void;
  /** Optional provider override for testing */
  getGamepads?: () => ArrayLike<Gamepad | null>;
  /** Optional clock override for deterministic latch tests */
  now?: () => number;
}

export interface GamepadMonitorHandle {
  start: () => void;
  stop: () => void;
  isRunning: () => boolean;
  recalibrateAxes: () => void;
  updateRig: (
    rigSlots: RigSlot[],
    devices: Record<string, DeviceTemplate>,
    manualOverrides?: Record<number, string>
  ) => void;
  pollOnce: () => GamepadMonitorState;
}

const DEFAULT_AXIS_CTRLS = ['x', 'y', 'z', 'rotx', 'roty', 'rotz', 'slider1', 'slider2'];

function detectSideHint(id: string): 'left' | 'right' | null {
  if (/(?:\bleft\b|\bl-vpc\b|\bot\s*l\b|\bevo\s+l\b|\b_l\b|\(\s*l\s*\))/i.test(id)) return 'left';
  if (/(?:\bright\b|\br-vpc\b|\bevo\s+r\b|\b_r\b|\(\s*r\s*\))/i.test(id)) return 'right';
  return null;
}

/**
 * Matches a Web Gamepad API `gamepad.id` string to an available joystick slot in `rigSlots`
 * using each template's `productRegex` plus Virpil/VKB/Thrustmaster keyword fallbacks,
 * never double-assigning a `js` slot already present in `usedSlots`.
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

const PANEL1_AXIS_CTRLS = ['slider1', 'slider2'];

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
 * Creates a zero-dependency Web Gamepad API monitor that polls connected USB controllers
 * via `requestAnimationFrame`, calibrates resting axis baselines on connect, and invokes
 * `onStateChange` ONLY when pressed keys or connected gamepads actually change.
 */
export function createGamepadMonitor(opts: GamepadMonitorOptions): GamepadMonitorHandle {
  let rigSlots: RigSlot[] = opts.rigSlots.map((s) => ({ ...s }));
  let devices: Record<string, DeviceTemplate> = opts.devices;
  let manualOverrides: Record<number, string> = { ...(opts.manualOverrides || {}) };
  const axisThreshold = opts.axisThreshold ?? 0.35;
  const pulseHoldMs = opts.pulseHoldMs ?? 350;
  const getGamepads = opts.getGamepads || defaultGetGamepads;
  const getNow = opts.now || (() => Date.now());

  let running = false;
  let rafId: number | null = null;
  let prevKeysSig = '';
  let prevGamepadsSig = '';
  let prevPhysicalKeySet = new Set<string>();
  let lastEvent: LiveInputEvent | null = null;

  // Minimum visual latch expiration timestamp per key (keeps fast 20-40ms rotary encoder clicks visible)
  const latchedUntil = new Map<string, number>();

  // Baseline resting axis values per gamepad index (keyed with id to auto-reset if device changes)
  const axisBaselines = new Map<number, { id: string; values: number[] }>();

  const pollOnce = (): GamepadMonitorState => {
    const rawList = getGamepads() || [];
    const connected: Gamepad[] = [];
    for (let i = 0; i < rawList.length; i++) {
      const gp = rawList[i];
      if (gp && gp.connected !== false) connected.push(gp);
    }

    const usedSlots = new Set<string>();
    const slotByGamepadIndex = new Map<number, RigSlot | null>();

    // First honor explicit user manual overrides
    for (const gp of connected) {
      const overrideJs = manualOverrides[gp.index];
      if (overrideJs) {
        const slot = rigSlots.find((s) => s.js === overrideJs) || null;
        if (slot) {
          usedSlots.add(slot.js);
          slotByGamepadIndex.set(gp.index, slot);
        }
      }
    }

    // Then auto-match remaining connected gamepads
    for (const gp of connected) {
      if (slotByGamepadIndex.has(gp.index)) continue;
      const matched = matchGamepadToSlot(gp.id, rigSlots, devices, usedSlots);
      if (matched) usedSlots.add(matched.js);
      slotByGamepadIndex.set(gp.index, matched);
    }

    const activeKeys: string[] = [];
    const activeKeySet = new Set<string>();
    const physicalKeySet = new Set<string>();
    const gamepads: ConnectedGamepadInfo[] = [];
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

      // Significant axis deflections relative to resting baseline
      for (let i = 0; i < curAxes.length; i++) {
        const val = curAxes[i];
        const rest = base.values[i] ?? 0;
        if (Math.abs(val - rest) > axisThreshold) {
          const ctrl = resolveAxisCtrl(i, tmpl);
          const key = `${slot.js}_${ctrl}`;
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

    // Prune baselines for disconnected gamepads
    const connectedIndices = new Set(connected.map((g) => g.index));
    for (const idx of axisBaselines.keys()) {
      if (!connectedIndices.has(idx)) axisBaselines.delete(idx);
    }

    if (newlyTriggered) {
      lastEvent = newlyTriggered;
    }

    const keysSig = activeKeys.join('|');
    const gamepadsSig = gamepads
      .map((g) => `${g.index}:${g.id}:${g.matchedJs || ''}:${g.buttonCount}:${g.axisCount}`)
      .join('|');

    const state: GamepadMonitorState = {
      activeKeys,
      gamepads,
      lastEvent,
    };

    if (keysSig !== prevKeysSig || gamepadsSig !== prevGamepadsSig) {
      prevKeysSig = keysSig;
      prevGamepadsSig = gamepadsSig;
      prevPhysicalKeySet = physicalKeySet;
      opts.onStateChange(state);
    } else {
      prevPhysicalKeySet = physicalKeySet;
    }

    return state;
  };

  const loop = () => {
    if (!running) return;
    pollOnce();
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(loop);
    }
  };

  const onGamepadEvent = () => {
    if (running) pollOnce();
  };

  const start = () => {
    if (running) return;
    running = true;
    // Reset signatures so initial state is always delivered to subscriber
    prevKeysSig = '__init__';
    prevGamepadsSig = '__init__';
    if (typeof window !== 'undefined') {
      window.addEventListener('gamepadconnected', onGamepadEvent);
      window.addEventListener('gamepaddisconnected', onGamepadEvent);
    }
    pollOnce();
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(loop);
    }
  };

  const stop = () => {
    if (!running) return;
    running = false;
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('gamepadconnected', onGamepadEvent);
      window.removeEventListener('gamepaddisconnected', onGamepadEvent);
    }
    axisBaselines.clear();
    latchedUntil.clear();
    prevPhysicalKeySet = new Set();
    prevKeysSig = '';
    prevGamepadsSig = '';
  };

  const recalibrateAxes = () => {
    axisBaselines.clear();
    if (running) pollOnce();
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
    if (running) pollOnce();
  };

  return {
    start,
    stop,
    isRunning: () => running,
    recalibrateAxes,
    updateRig,
    pollOnce,
  };
}
