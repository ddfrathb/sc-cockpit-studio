import { describe, expect, it } from 'vitest';
import devicesJson from '../../data/devices.json';
import startersJson from '../../data/starters.json';
import { getAllDeviceControls, translateSlotBindings } from '../roleTranslator';
import { UNBIND_CTRL } from '../scXml';
import type { Binding, DeviceTemplate } from '../../types/cockpit';

const DEVICES = devicesJson as unknown as Record<string, DeviceTemplate>;

describe('Hardware definitions and cross-hardware translator', () => {
  it('defines dedicated hotspot pins for Black, Red, and Pinky buttons on Virpil Alpha L & R', () => {
    for (const id of ['vpc_alpha_l', 'vpc_alpha_r', 'vpc_alpha_prime_l', 'vpc_alpha_prime_r']) {
      const dev = DEVICES[id];
      const pinIds = dev.pins.map((p) => p.id);
      expect(pinIds).toContain('black');
      expect(pinIds).toContain('red');
      expect(pinIds).toContain('pinky');
      const blackPin = dev.pins.find((p) => p.id === 'black')!;
      expect(blackPin.ctrl).toBeTruthy();
      expect(blackPin.groupId).toBe('top');
    }
    // Virpil Alpha L/R live-verified Side Switch, Left Pyramid Hat, and Right Castle Hat mappings
    const getGroup = (devId: string, grpId: string) =>
      [...DEVICES[devId].outerGroups, ...DEVICES[devId].innerGroups].find((g) => g.id === grpId)!;

    for (const id of ['vpc_alpha_l', 'vpc_alpha_r']) {
      const side = getGroup(id, 'side').controls;
      expect(side.map((c) => `${c.label}:${c.ctrl}`)).toEqual(['Up:button29', 'Press:button28', 'Down:button30']);
    }

    const leftPyr = getGroup('vpc_alpha_l', 'pyr').controls;
    expect(leftPyr.find((c) => c.pos === 'left')?.ctrl).toBe('button12');
    expect(leftPyr.find((c) => c.pos === 'right')?.ctrl).toBe('button10');

    const rightPyr = getGroup('vpc_alpha_r', 'pyr').controls;
    expect(rightPyr.find((c) => c.pos === 'left')?.ctrl).toBe('button10');
    expect(rightPyr.find((c) => c.pos === 'right')?.ctrl).toBe('button12');

    const rightCas = getGroup('vpc_alpha_r', 'cas').controls;
    expect(rightCas.find((c) => c.pos === 'left')?.ctrl).toBe('button16');
    expect(rightCas.find((c) => c.pos === 'right')?.ctrl).toBe('button18');

    // pvp_virpil_full starter has no stale js4_button19 / js4_button20 dev bindings
    const virpilBinds = startersJson.profiles.pvp_virpil_full.bindings;
    expect(virpilBinds.some((b) => b.js === 'js4' && (b.ctrl === 'button19' || b.ctrl === 'button20'))).toBe(false);
  });

  it('includes all 12 original devices plus 4 universal community hardware templates with zero personal data', () => {
    const requiredIds = [
      'vkb_evo_sce_l',
      'vkb_evo_sce_r',
      'vpc_alpha_l',
      'vpc_alpha_r',
      'vpc_alpha_prime_l',
      'vpc_alpha_prime_r',
      'vpc_panel_1',
      'vpc_ace_torq',
      'tm_t16000m_l',
      'tm_t16000m_r',
      'logitech_g915x',
      'logitech_g502x',
      'vkb_evo_ot_l',
      'vpc_cm3_throttle',
      'generic_keyboard',
      'generic_mouse',
      'vkb_gunfighter_scg_l',
      'tm_warthog_stick',
      'vkb_trudder_mk5',
    ];
    for (const id of requiredIds) {
      expect(DEVICES[id], `Missing device template: ${id}`).toBeDefined();
    }

    // Generic 5-Button Mouse must contain ONLY native SC controls (zero G HUB virtual controls)
    const genericMouseCtrls = getAllDeviceControls(DEVICES.generic_mouse).map((c) => c.ctrl);
    expect(genericMouseCtrls).toContain('mouse1');
    expect(genericMouseCtrls).toContain('mouse2');
    expect(genericMouseCtrls).toContain('mouse3');
    expect(genericMouseCtrls).toContain('mouse4');
    expect(genericMouseCtrls).toContain('mouse5');
    expect(genericMouseCtrls).toContain('mwheel_up');
    expect(genericMouseCtrls).toContain('mwheel_down');
    expect(genericMouseCtrls.some((c) => c.startsWith('ghub_'))).toBe(false);

    // Generic 104-Key Keyboard must NOT expose Logitech G-keys
    expect((DEVICES.generic_keyboard as unknown as Record<string, unknown>).gKeys).toBeUndefined();

    // Zero local drive paths or user home directories in devices.json or starters.json
    const combinedRaw = JSON.stringify(devicesJson) + JSON.stringify(startersJson);
    expect(combinedRaw).not.toMatch(/[A-Z]:\\\\|Users\\\\|\/home\//i);
  });

  it('validates starter profiles reference existing rig presets and device templates', () => {
    expect(startersJson.rigPresets.hosas_vkb_omni).toBeDefined();
    expect(startersJson.profiles.pvp_vkb_omni).toBeDefined();

    for (const preset of Object.values(startersJson.rigPresets)) {
      for (const slot of preset.slots) {
        expect(DEVICES[slot.templateId], `Unknown template ${slot.templateId} in preset ${preset.id}`).toBeDefined();
      }
    }
    for (const profile of Object.values(startersJson.profiles)) {
      const rigKey = (profile as { rigPresetId?: string }).rigPresetId;
      expect(rigKey && (startersJson.rigPresets as Record<string, unknown>)[rigKey]).toBeTruthy();
    }
  });

  it('translates Virpil Constellation Alpha bindings ergonomically to VKB Gladiator NXT EVO', () => {
    const sampleBinds: Binding[] = [
      { js: 'js1', ctrl: 'button3', rawCtrl: 'button3', actionMap: 'spaceship_movement', action: 'v_afterburner', name: 'Boost', category: 'Flight', mode: 'Flight' },
      { js: 'js1', ctrl: 'button13', rawCtrl: 'button13', actionMap: 'spaceship_movement', action: 'v_ifcs_vector_decoupling_toggle', name: 'Decoupled', category: 'Flight', mode: 'Flight' },
      { js: 'js1', ctrl: 'z', rawCtrl: 'z', actionMap: 'spaceship_movement', action: 'v_strafe_vertical', name: 'Strafe Up/Down', category: 'Flight', mode: 'Flight' },
    ];

    const res = translateSlotBindings(sampleBinds, 'js1', DEVICES.vpc_alpha_l, DEVICES.vkb_evo_sce_l);
    expect(res.mappedCount).toBe(3);
    expect(res.unmappedBindings.length).toBe(0);
    // Virpil Stage 1 Trigger (button3) -> VKB Stage 1 Trigger (button1)
    expect(res.bindings.find((b) => b.action === 'v_afterburner')?.ctrl).toBe('button1');
    // Virpil Black Button (button13) -> VKB B1 Index (button4)
    expect(res.bindings.find((b) => b.action === 'v_ifcs_vector_decoupling_toggle')?.ctrl).toBe('button4');
    // Virpil Z Twist (z) -> VKB Z Twist (rotz)
    expect(res.bindings.find((b) => b.action === 'v_strafe_vertical')?.ctrl).toBe('rotz');
  });

  it('translates VKB EVO Left bindings ergonomically to Virpil CM3 Throttle and preserves activationMode/multiTap/unbinds', () => {
    const sampleBinds: Binding[] = [
      {
        js: 'js1',
        ctrl: 'button1',
        rawCtrl: 'button1',
        actionMap: 'spaceship_movement',
        action: 'v_afterburner',
        name: 'Boost',
        category: 'Flight',
        mode: 'Flight',
        activationMode: 'hold',
      },
      {
        js: 'js1',
        ctrl: 'button11',
        rawCtrl: 'rctrl+button11',
        actionMap: 'spaceship_power',
        action: 'v_engineering_assignment_reset',
        name: '[RCTRL]+ Reset Power',
        category: 'Power',
        mode: 'All',
        activationMode: 'double_tap',
        multiTap: 2,
      },
      {
        js: 'js1',
        ctrl: UNBIND_CTRL,
        rawCtrl: '',
        actionMap: 'spaceship_movement',
        action: 'v_autoland',
        name: 'Autoland',
        category: 'Flight',
        mode: 'Flight',
        unbind: true,
      },
    ];

    const res = translateSlotBindings(sampleBinds, 'js1', DEVICES.vkb_evo_sce_l, DEVICES.vpc_cm3_throttle);
    expect(res.mappedCount).toBe(2);
    expect(res.unmappedBindings.length).toBe(0);

    const boost = res.bindings.find((b) => b.action === 'v_afterburner')!;
    expect(boost.ctrl).toBe('button11'); // left_trigger_1 -> CM3 Pinky Switch
    expect(boost.activationMode).toBe('hold');

    const pwr = res.bindings.find((b) => b.action === 'v_engineering_assignment_reset')!;
    expect(pwr.ctrl).toBe('button1'); // left_top_hat_up -> CM3 Upper Thumb Hat Up
    expect(pwr.rawCtrl).toBe('rctrl+button1');
    expect(pwr.activationMode).toBe('double_tap');
    expect(pwr.multiTap).toBe(2);

    const unbind = res.bindings.find((b) => b.action === 'v_autoland')!;
    expect(unbind.unbind).toBe(true);
    expect(unbind.ctrl).toBe(UNBIND_CTRL);
  });

  it('translates Logitech G502 X native mouse buttons cleanly to Generic 5-Button Mouse', () => {
    const mouseBinds: Binding[] = [
      { js: 'mouse1', ctrl: 'mouse4', rawCtrl: 'mouse4', actionMap: 'default', action: 'voip_pushtotalk', name: 'VOIP PTT', category: 'Utility', mode: 'All' },
      { js: 'mouse1', ctrl: 'mwheel_up', rawCtrl: 'mwheel_up', actionMap: 'spaceship_movement', action: 'v_ifcs_speed_limiter_up', name: 'Speed +', category: 'Flight', mode: 'Flight' },
    ];
    const res = translateSlotBindings(mouseBinds, 'mouse1', DEVICES.logitech_g502x, DEVICES.generic_mouse);
    expect(res.mappedCount).toBe(2);
    expect(res.unmappedBindings.length).toBe(0);
    expect(res.bindings.find((b) => b.action === 'voip_pushtotalk')?.ctrl).toBe('mouse4');
  });

  it('translates Virpil Alpha L/R and ACE-Torq bindings onto VKB Gunfighter SCG L, HOTAS Warthog, and VKB T-Rudder Mk.V', () => {
    // Verify no invented Product GUIDs on VKB Gunfighter / T-Rudder, and confirmed Warthog GUID
    expect(DEVICES.vkb_gunfighter_scg_l.product).toBe('');
    expect(DEVICES.vkb_trudder_mk5.product).toBe('');
    expect(DEVICES.tm_warthog_stick.product).toContain('{0402044F-0000-0000-0000-504944564944}');
    expect(DEVICES.vkb_gunfighter_scg_l.imageKey).toBe('vkb_gunfighter_scg_l');
    expect(DEVICES.tm_warthog_stick.imageKey).toBe('tm_warthog_stick');
    expect(DEVICES.vkb_trudder_mk5.imageKey).toBe('vkb_trudder_mk5');
    expect(DEVICES.vkb_gunfighter_scg_l.mirrorPins).toBe(false);
    expect(DEVICES.tm_warthog_stick.mirrorPins).toBe(false);
    expect(DEVICES.vkb_trudder_mk5.mirrorPins).toBe(false);
    expect(DEVICES.vkb_trudder_mk5.pins.length).toBe(0);

    // Every pin on Gunfighter & Warthog must point to a real groupId and (when set) real ctrl in its template
    for (const id of ['vkb_gunfighter_scg_l', 'tm_warthog_stick']) {
      const dev = DEVICES[id];
      expect(dev.pins.length).toBeGreaterThan(0);
      const groups = [...dev.outerGroups, ...dev.innerGroups];
      for (const pin of dev.pins) {
        const targetGrpId = pin.groupId || pin.id;
        const grp = groups.find((g) => g.id === targetGrpId);
        expect(grp, `Missing group ${targetGrpId} for pin ${pin.id} on ${id}`).toBeDefined();
        if (pin.ctrl) {
          expect(
            grp!.controls.some((c) => c.ctrl === pin.ctrl),
            `Missing ctrl ${pin.ctrl} in group ${targetGrpId} on ${id}`
          ).toBe(true);
        }
      }
    }

    // VKB T-Rudder Mk.V has a single rudder axis and no physical toe brakes
    expect(DEVICES.vkb_trudder_mk5.axes.length).toBe(1);
    expect(DEVICES.vkb_trudder_mk5.axes[0].verified).toBe(false);

    // Virpil Alpha Left -> VKB Gunfighter SCG Left
    const virpilLeftBinds: Binding[] = [
      { js: 'js1', ctrl: 'button3', rawCtrl: 'button3', actionMap: 'spaceship_movement', action: 'v_afterburner', name: 'Boost', category: 'Flight', mode: 'Flight' },
      { js: 'js1', ctrl: 'button9', rawCtrl: 'button9', actionMap: 'spaceship_power', action: 'v_engineering_assignment_weapons_increase', name: 'Wpn +', category: 'Power', mode: 'All' },
      { js: 'js1', ctrl: 'button31', rawCtrl: 'button31', actionMap: 'spaceship_movement', action: 'v_space_brake', name: 'Brake', category: 'Flight', mode: 'Flight' },
      { js: 'js1', ctrl: 'z', rawCtrl: 'z', actionMap: 'spaceship_movement', action: 'v_strafe_vertical', name: 'Strafe Up/Dn', category: 'Flight', mode: 'Flight' },
    ];
    const gfRes = translateSlotBindings(virpilLeftBinds, 'js1', DEVICES.vpc_alpha_l, DEVICES.vkb_gunfighter_scg_l);
    expect(gfRes.mappedCount).toBe(4);
    expect(gfRes.unmappedBindings.length).toBe(0);
    expect(gfRes.bindings.find((b) => b.action === 'v_afterburner')?.ctrl).toBe('button1');
    expect(gfRes.bindings.find((b) => b.action === 'v_engineering_assignment_weapons_increase')?.ctrl).toBe('button11');
    expect(gfRes.bindings.find((b) => b.action === 'v_space_brake')?.ctrl).toBe('button5');
    expect(gfRes.bindings.find((b) => b.action === 'v_strafe_vertical')?.ctrl).toBe('rotz');

    // Virpil Alpha Right -> Thrustmaster HOTAS Warthog Stick
    const virpilRightBinds: Binding[] = [
      { js: 'js2', ctrl: 'button3', rawCtrl: 'button3', actionMap: 'spaceship_weapons', action: 'v_weapon_preset_attack', name: 'Fire 1', category: 'Weapons', mode: 'Combat' },
      { js: 'js2', ctrl: 'button4', rawCtrl: 'button4', actionMap: 'spaceship_weapons', action: 'v_weapon_preset_fire_guns1', name: 'Fire 2', category: 'Weapons', mode: 'Combat' },
      { js: 'js2', ctrl: 'button7', rawCtrl: 'button7', actionMap: 'spaceship_missiles', action: 'v_weapon_toggle_launch_missile', name: 'Missile', category: 'Missiles', mode: 'Missile' },
      { js: 'js2', ctrl: 'button9', rawCtrl: 'button9', actionMap: 'spaceship_targeting_advanced', action: 'v_target_cycle_hostile_reset', name: 'Nearest Hostile', category: 'Targeting', mode: 'Combat' },
      { js: 'js2', ctrl: 'button23', rawCtrl: 'button23', actionMap: 'spaceship_defensive', action: 'v_shield_reset_level', name: 'Reset Shields', category: 'Defenses', mode: 'Combat' },
    ];
    const whRes = translateSlotBindings(virpilRightBinds, 'js2', DEVICES.vpc_alpha_r, DEVICES.tm_warthog_stick);
    expect(whRes.mappedCount).toBe(5);
    expect(whRes.unmappedBindings.length).toBe(0);
    expect(whRes.bindings.find((b) => b.action === 'v_weapon_preset_attack')?.ctrl).toBe('button1');
    expect(whRes.bindings.find((b) => b.action === 'v_weapon_preset_fire_guns1')?.ctrl).toBe('button6');
    expect(whRes.bindings.find((b) => b.action === 'v_weapon_toggle_launch_missile')?.ctrl).toBe('button2');
    expect(whRes.bindings.find((b) => b.action === 'v_target_cycle_hostile_reset')?.ctrl).toBe('button7');
    expect(whRes.bindings.find((b) => b.action === 'v_shield_reset_level')?.ctrl).toBe('button19');

    // Virpil ACE-Torq Pedals -> VKB T-Rudder Mk.V
    const pedalBinds: Binding[] = [
      { js: 'js3', ctrl: 'z', rawCtrl: 'z', actionMap: 'spaceship_movement', action: 'v_roll', name: 'Roll', category: 'Flight', mode: 'Flight' },
    ];
    const trRes = translateSlotBindings(pedalBinds, 'js3', DEVICES.vpc_ace_torq, DEVICES.vkb_trudder_mk5);
    expect(trRes.mappedCount).toBe(1);
    expect(trRes.bindings[0].ctrl).toBe('z');

    // Starter preset gunfighter_warthog_trudder exists and has translated bindings
    expect((startersJson.rigPresets as Record<string, unknown>).gunfighter_warthog_trudder).toBeDefined();
    expect((startersJson.profiles as Record<string, { bindings: unknown[] }>).gunfighter_warthog_trudder.bindings.length).toBeGreaterThan(20);
  });
});
