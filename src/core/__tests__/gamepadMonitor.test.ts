import { describe, expect, it, vi } from 'vitest';
import devicesJson from '../../data/devices.json';
import {
  createGamepadMonitor,
  matchGamepadToSlot,
  type GamepadMonitorState,
  type NativeInputSnapshot,
} from '../gamepadMonitor';
import type { DeviceTemplate, RigSlot } from '../../types/cockpit';

const DEVICES = devicesJson as unknown as Record<string, DeviceTemplate>;

function mockGamepad(opts: {
  index: number;
  id: string;
  buttons?: Array<{ pressed: boolean; value?: number }>;
  axes?: number[];
}): Gamepad {
  const buttons = (opts.buttons || []).map((b) => ({
    pressed: b.pressed,
    touched: b.pressed,
    value: b.value ?? (b.pressed ? 1 : 0),
  }));
  return {
    index: opts.index,
    id: opts.id,
    connected: true,
    buttons,
    axes: opts.axes || [],
    mapping: '',
    timestamp: Date.now(),
    hapticActuators: [],
    vibrationActuator: null as unknown as GamepadHapticActuator,
  } as unknown as Gamepad;
}

describe('Live USB Gamepad / Controller Monitor (gamepadMonitor)', () => {
  const virpilFullRig: RigSlot[] = [
    { js: 'js2', templateId: 'vpc_alpha_l' },
    { js: 'js4', templateId: 'vpc_panel_1' },
    { js: 'js5', templateId: 'vpc_alpha_r' },
    { js: 'js3', templateId: 'vpc_ace_torq' },
    { js: 'kb1', templateId: 'logitech_g915x' },
    { js: 'mouse1', templateId: 'logitech_g502x' },
  ];

  const vkbRig: RigSlot[] = [
    { js: 'js1', templateId: 'vkb_evo_sce_l' },
    { js: 'js2', templateId: 'vkb_evo_sce_r' },
  ];

  it('matches Virpil Alpha L/R, VPC Panel #1, ACE-Torq Pedals, and VKB EVO L/R without double-assigning slots', () => {
    const used = new Set<string>();

    const left = matchGamepadToSlot('LEFT VPC Stick WarBRD (Vendor: 3344 Product: 80d3)', virpilFullRig, DEVICES, used);
    expect(left?.js).toBe('js2');
    used.add(left!.js);

    const right = matchGamepadToSlot('RIGHT VPC Stick WarBRD (Vendor: 3344 Product: 40d4)', virpilFullRig, DEVICES, used);
    expect(right?.js).toBe('js5');
    used.add(right!.js);

    const panel = matchGamepadToSlot('VPC Control Panel #1 (Vendor: 3344 Product: 0259)', virpilFullRig, DEVICES, used);
    expect(panel?.js).toBe('js4');
    used.add(panel!.js);

    const pedals = matchGamepadToSlot('VPC ACE-Torq Pedals (Vendor: 3344 Product: 0198)', virpilFullRig, DEVICES, used);
    expect(pedals?.js).toBe('js3');
    used.add(pedals!.js);

    // Second identical Virpil Left must not double-assign js2
    const dupLeft = matchGamepadToSlot('LEFT VPC Stick WarBRD (Vendor: 3344 Product: 80d3)', virpilFullRig, DEVICES, used);
    expect(dupLeft).toBeNull();

    // VKB EVO L & R matching
    const vkbUsed = new Set<string>();
    const vkbL = matchGamepadToSlot('VKBsim Gladiator EVO L (Vendor: 231d Product: 0201)', vkbRig, DEVICES, vkbUsed);
    expect(vkbL?.js).toBe('js1');
    vkbUsed.add(vkbL!.js);

    const vkbR = matchGamepadToSlot('VKBsim Gladiator EVO R (Vendor: 231d Product: 0200)', vkbRig, DEVICES, vkbUsed);
    expect(vkbR?.js).toBe('js2');
  });

  it('tracks 1-indexed buttons, calibrates resting axes/dials to avoid spam, and only emits onStateChange on actual changes', () => {
    const changes: GamepadMonitorState[] = [];
    const onStateChange = vi.fn((st: GamepadMonitorState) => changes.push(st));
    let nowMs = 1_000;

    // Resting Panel #1 has analog dials parked at -1.0 and +0.9 (must NOT trigger on initial baseline!)
    let currentGamepads: Array<Gamepad | null> = [
      mockGamepad({
        index: 0,
        id: 'VPC Control Panel #1 (Vendor: 3344 Product: 0259)',
        buttons: Array.from({ length: 41 }, () => ({ pressed: false })),
        axes: [-1.0, 0.9],
      }),
    ];

    const monitor = createGamepadMonitor({
      rigSlots: virpilFullRig,
      devices: DEVICES,
      onStateChange,
      now: () => nowMs,
      getGamepads: () => currentGamepads,
    });

    // Poll 1: initial connect + baseline calibration -> 0 active keys, 1 matched gamepad, quantized axisValues
    const s1 = monitor.pollOnce();
    expect(s1.gamepads.length).toBe(1);
    expect(s1.gamepads[0].matchedJs).toBe('js4');
    expect(s1.activeKeys).toEqual([]);
    expect(s1.axisValues).toEqual({ js4_slider1: -100, js4_slider2: 90 });
    expect(onStateChange).toHaveBeenCalledTimes(1);

    // Poll 2: identical resting state -> NO extra onStateChange call!
    monitor.pollOnce();
    expect(onStateChange).toHaveBeenCalledTimes(1);

    // Sub-threshold 1% analog jitter (-0.99 vs -1.00) -> NO redundant onStateChange call!
    currentGamepads = [
      mockGamepad({
        index: 0,
        id: 'VPC Control Panel #1 (Vendor: 3344 Product: 0259)',
        buttons: Array.from({ length: 41 }, () => ({ pressed: false })),
        axes: [-0.99, 0.9],
      }),
    ];
    monitor.pollOnce();
    expect(onStateChange).toHaveBeenCalledTimes(1);

    // Poll 3: press physical T5 Up (button22 -> 0-based index 21)
    const pressedBtns = Array.from({ length: 41 }, (_, idx) => ({ pressed: idx === 21 }));
    currentGamepads = [
      mockGamepad({
        index: 0,
        id: 'VPC Control Panel #1 (Vendor: 3344 Product: 0259)',
        buttons: pressedBtns,
        axes: [-1.0, 0.9],
      }),
    ];
    const s3 = monitor.pollOnce();
    expect(s3.activeKeys).toEqual(['js4_button22']);
    expect(s3.lastEvent?.js).toBe('js4');
    expect(s3.lastEvent?.ctrl).toBe('button22');
    expect(s3.lastEvent?.key).toBe('js4_button22');
    expect(onStateChange).toHaveBeenCalledTimes(2);

    // Poll 4: holding same button -> NO redundant re-render
    monitor.pollOnce();
    expect(onStateChange).toHaveBeenCalledTimes(2);

    // Poll 5: turn A1 analog dial significantly away from resting -1.0 baseline (to -0.2, delta = 0.8 > 0.35)
    // (Use a clock advancing past the 350ms pulse latch so button22 has expired)
    currentGamepads = [
      mockGamepad({
        index: 0,
        id: 'VPC Control Panel #1 (Vendor: 3344 Product: 0259)',
        buttons: Array.from({ length: 41 }, () => ({ pressed: false })),
        axes: [-0.2, 0.9],
      }),
    ];
    nowMs += 400;
    const s5 = monitor.pollOnce();
    expect(s5.activeKeys).toEqual(['js4_slider1']);
    expect(s5.lastEvent?.ctrl).toBe('slider1');
    expect(s5.axisValues).toEqual({ js4_slider1: -20, js4_slider2: 90 });
    expect(onStateChange).toHaveBeenCalledTimes(3);

    // Recalibrate axes -> -0.2 becomes new resting baseline -> activeKeys clears
    monitor.recalibrateAxes();
    const s6 = monitor.pollOnce();
    expect(s6.activeKeys).toEqual([]);
    expect(onStateChange).toHaveBeenCalledTimes(4);
  });

  it('latches fast rotary encoder pulses for 350ms and iterates beyond 32 buttons (button33..button41)', () => {
    const onStateChange = vi.fn();
    let nowMs = 10_000;
    let currentGamepads: Array<Gamepad | null> = [
      mockGamepad({
        index: 0,
        id: 'VPC Control Panel #1 (Vendor: 3344 Product: 0259)',
        buttons: Array.from({ length: 41 }, () => ({ pressed: false })),
        axes: [0, 0],
      }),
    ];

    const monitor = createGamepadMonitor({
      rigSlots: virpilFullRig,
      devices: DEVICES,
      pulseHoldMs: 350,
      now: () => nowMs,
      onStateChange,
      getGamepads: () => currentGamepads,
    });

    // Initial connect reports full 41 buttons
    const init = monitor.pollOnce();
    expect(init.gamepads[0].buttonCount).toBe(41);
    expect(init.activeKeys).toEqual([]);

    // Brief 20ms click on E3 CW (button41 -> index 40, beyond 32-button DirectInput cap!)
    currentGamepads = [
      mockGamepad({
        index: 0,
        id: 'VPC Control Panel #1 (Vendor: 3344 Product: 0259)',
        buttons: Array.from({ length: 41 }, (_, i) => ({ pressed: i === 40 })),
        axes: [0, 0],
      }),
    ];
    const pressed = monitor.pollOnce();
    expect(pressed.activeKeys).toEqual(['js4_button41']);
    expect(pressed.lastEvent?.ctrl).toBe('button41');

    // Physically released 25ms later -> still visibly latched!
    nowMs += 25;
    currentGamepads = [
      mockGamepad({
        index: 0,
        id: 'VPC Control Panel #1 (Vendor: 3344 Product: 0259)',
        buttons: Array.from({ length: 41 }, () => ({ pressed: false })),
        axes: [0, 0],
      }),
    ];
    const latched = monitor.pollOnce();
    expect(latched.activeKeys).toEqual(['js4_button41']);

    // After 350ms latch expires -> clears cleanly
    nowMs += 350;
    const cleared = monitor.pollOnce();
    expect(cleared.activeKeys).toEqual([]);
  });

  it('supports manualOverrides via updateRig when Windows names two identical sticks identically', () => {
    const onStateChange = vi.fn();
    const currentGamepads: Array<Gamepad | null> = [
      mockGamepad({
        index: 0,
        id: 'Generic USB Joystick',
        buttons: [{ pressed: true }],
        axes: [0, 0],
      }),
    ];

    const monitor = createGamepadMonitor({
      rigSlots: vkbRig,
      devices: DEVICES,
      onStateChange,
      getGamepads: () => currentGamepads,
    });

    // Unrecognized generic name does not auto-hijack a slot
    const before = monitor.pollOnce();
    expect(before.gamepads[0].matchedJs).toBeNull();
    expect(before.activeKeys).toEqual([]);

    // User manually assigns gamepad index 0 -> js2
    monitor.updateRig(vkbRig, DEVICES, { 0: 'js2' });
    const after = monitor.pollOnce();
    expect(after.gamepads[0].matchedJs).toBe('js2');
    expect(after.activeKeys).toEqual(['js2_button1']);
    expect(after.lastEvent?.key).toBe('js2_button1');
  });

  it('supports Native DirectInput 128-button mode (button34/button41, POV hats, exact SC axes, 350ms latch, and refreshDevices)', async () => {
    const onStateChange = vi.fn();
    let nowMs = 20_000;
    let snapshot: NativeInputSnapshot = {
      backend: 'directinput',
      devices: [
        {
          index: 0,
          id: 'VPC Control Panel #1  {02593344-0000-0000-0000-504944564944}',
          name: 'VPC Control Panel #1',
          buttonCount: 41,
          axisCount: 2,
          pressedButtons: [],
          axes: { slider1: -1.0, slider2: 0.8 },
          povHats: [],
        },
        {
          index: 1,
          id: 'LEFT VPC Stick WarBRD  {80D33344-0000-0000-0000-504944564944}',
          name: 'LEFT VPC Stick WarBRD',
          buttonCount: 31,
          axisCount: 5,
          pressedButtons: [],
          axes: { x: 0, y: 0, z: 0 },
          povHats: [],
        },
      ],
    };

    const refreshNative = vi.fn(async () => 2);
    const monitor = createGamepadMonitor({
      rigSlots: virpilFullRig,
      devices: DEVICES,
      pulseHoldMs: 350,
      now: () => nowMs,
      onStateChange,
      pollNative: async () => snapshot,
      refreshNative,
    });

    // Initial poll calibrates resting slider1=-1.0, slider2=0.8, x/y/z=0 without false positives
    const s1 = await monitor.pollNativeOnce();
    expect(s1.backend).toBe('directinput');
    expect(s1.gamepads.length).toBe(2);
    expect(s1.gamepads[0].matchedJs).toBe('js4');
    expect(s1.gamepads[0].buttonCount).toBe(41);
    expect(s1.gamepads[1].matchedJs).toBe('js2');
    expect(s1.activeKeys).toEqual([]);
    expect(s1.axisValues).toEqual({
      js4_slider1: -100,
      js4_slider2: 80,
      js2_x: 0,
      js2_y: 0,
      js2_z: 0,
    });

    // Trigger Panel #1 E1 CW (button34) + E3 CW (button41) + Left Stick POV hat1_up + slider1 & x deflection
    snapshot = {
      backend: 'directinput',
      devices: [
        {
          ...snapshot.devices[0],
          pressedButtons: [34, 41],
          axes: { slider1: -0.1, slider2: 0.8 },
        },
        {
          ...snapshot.devices[1],
          pressedButtons: [],
          axes: { x: 0.85, y: 0, z: 0 },
          povHats: ['hat1_up'],
        },
      ],
    };
    const s2 = await monitor.pollNativeOnce();
    expect(s2.backend).toBe('directinput');
    expect(s2.activeKeys).toContain('js4_button34');
    expect(s2.activeKeys).toContain('js4_button41');
    expect(s2.activeKeys).toContain('js4_slider1');
    expect(s2.activeKeys).toContain('js2_hat1_up');
    expect(s2.activeKeys).toContain('js2_x');
    expect(s2.axisValues.js4_slider1).toBe(-10);
    expect(s2.axisValues.js2_x).toBe(85);

    // Release rotary encoders 30ms later -> button34, button41, hat1_up remain latched for 350ms
    nowMs += 30;
    snapshot = {
      backend: 'directinput',
      devices: [
        { ...snapshot.devices[0], pressedButtons: [], axes: { slider1: -1.0, slider2: 0.8 } },
        { ...snapshot.devices[1], pressedButtons: [], axes: { x: 0, y: 0, z: 0 }, povHats: [] },
      ],
    };
    const s3 = await monitor.pollNativeOnce();
    expect(s3.activeKeys).toContain('js4_button34');
    expect(s3.activeKeys).toContain('js4_button41');
    expect(s3.activeKeys).toContain('js2_hat1_up');

    // After 350ms latch expires -> all cleared
    nowMs += 350;
    const s4 = await monitor.pollNativeOnce();
    expect(s4.activeKeys).toEqual([]);

    // refreshDevices calls native DirectInput re-enumeration
    const count = await monitor.refreshDevices();
    expect(refreshNative).toHaveBeenCalledTimes(1);
    expect(count).toBe(2);
  });

  it('falls back cleanly to web_gamepad if native DirectInput poll throws', async () => {
    const onStateChange = vi.fn();
    const monitor = createGamepadMonitor({
      rigSlots: vkbRig,
      devices: DEVICES,
      onStateChange,
      pollNative: async () => {
        throw new Error('DirectInput is only available on Windows');
      },
      getGamepads: () => [
        mockGamepad({
          index: 0,
          id: 'VKBsim Gladiator EVO L (Vendor: 231d Product: 0201)',
          buttons: [{ pressed: true }],
          axes: [0, 0],
        }),
      ],
    });

    const res = await monitor.pollNativeOnce();
    expect(res.backend).toBe('web_gamepad');
    expect(res.activeKeys).toEqual(['js1_button1']);
  });
});
