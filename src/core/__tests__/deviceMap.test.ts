import { describe, expect, it } from 'vitest';
import devicesJson from '../../data/devices.json';
import type { Binding, DeviceTemplate, RigSlot } from '../../types/cockpit';
import {
  applyLearnedControlOverrides,
  parseAndValidateDeviceMap,
  serializeDeviceMap,
} from '../deviceMap';

const DEVICES = devicesJson as unknown as Record<string, DeviceTemplate>;

describe('deviceMap export, validation & migration', () => {
  it('exports strictly scoped JSON (only format, version, templateId, learned) and round-trips cleanly', () => {
    const json = serializeDeviceMap('vkb_gunfighter_scg_l', {
      button6: 'button9',
      button11: 'button14',
    });
    const raw = JSON.parse(json) as Record<string, unknown>;
    expect(Object.keys(raw).sort()).toEqual(['format', 'learned', 'templateId', 'version']);

    const parsed = parseAndValidateDeviceMap(json, DEVICES);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data).toEqual({
        format: 'sccs_device_map',
        version: 1,
        templateId: 'vkb_gunfighter_scg_l',
        learned: { button6: 'button9', button11: 'button14' },
      });
    }
  });

  it('rejects malformed JSON, wrong format/version, unknown templates, and unknown controls', () => {
    expect(parseAndValidateDeviceMap('{bad json', DEVICES).ok).toBe(false);
    expect(
      parseAndValidateDeviceMap(
        JSON.stringify({ format: 'wrong', version: 1, templateId: 'vkb_gunfighter_scg_l', learned: { button6: 'button9' } }),
        DEVICES
      ).ok
    ).toBe(false);
    expect(
      parseAndValidateDeviceMap(
        JSON.stringify({ format: 'sccs_device_map', version: 2, templateId: 'vkb_gunfighter_scg_l', learned: { button6: 'button9' } }),
        DEVICES
      ).ok
    ).toBe(false);
    expect(
      parseAndValidateDeviceMap(
        JSON.stringify({ format: 'sccs_device_map', version: 1, templateId: 'nonexistent_stick', learned: { button1: 'button2' } }),
        DEVICES
      ).ok
    ).toBe(false);
    expect(
      parseAndValidateDeviceMap(
        JSON.stringify({ format: 'sccs_device_map', version: 1, templateId: 'vkb_gunfighter_scg_l', learned: { button999: 'button9' } }),
        DEVICES
      ).ok
    ).toBe(false);
    expect(
      parseAndValidateDeviceMap(
        JSON.stringify({ format: 'sccs_device_map', version: 1, templateId: 'vkb_gunfighter_scg_l', learned: { button6: 'button999' } }),
        DEVICES
      ).ok
    ).toBe(false);
    expect(
      parseAndValidateDeviceMap(
        JSON.stringify({ format: 'sccs_device_map', version: 1, templateId: 'vkb_gunfighter_scg_l', learned: {} }),
        DEVICES
      ).ok
    ).toBe(false);
  });

  it('migrates existing bindings cleanly on merge and replace', () => {
    const rigSlots: RigSlot[] = [{ js: 'js1', templateId: 'vkb_gunfighter_scg_l' }];
    const bindings: Binding[] = [
      {
        js: 'js1',
        ctrl: 'button6',
        rawCtrl: 'button6',
        actionMap: 'spaceship_movement',
        action: 'v_boost',
        name: 'Boost',
        category: 'Flight',
        mode: 'Flight',
      },
    ];

    const res1 = applyLearnedControlOverrides(bindings, rigSlots, {}, 'vkb_gunfighter_scg_l', { button6: 'button9' }, 'replace');
    expect(res1.migratedCount).toBe(1);
    expect(res1.bindings[0].ctrl).toBe('button9');
    expect(res1.learnedControls.vkb_gunfighter_scg_l).toEqual({ button6: 'button9' });

    // Merge keeps button6->button9 and adds button11->button12
    const res2 = applyLearnedControlOverrides(
      res1.bindings,
      rigSlots,
      res1.learnedControls,
      'vkb_gunfighter_scg_l',
      { button11: 'button12' },
      'merge'
    );
    expect(res2.learnedControls.vkb_gunfighter_scg_l).toEqual({ button6: 'button9', button11: 'button12' });
    expect(res2.bindings[0].ctrl).toBe('button9');

    // Replace with only button11->button12 reverts button6 back from button9 -> button6
    const res3 = applyLearnedControlOverrides(
      res1.bindings,
      rigSlots,
      res1.learnedControls,
      'vkb_gunfighter_scg_l',
      { button11: 'button12' },
      'replace'
    );
    expect(res3.learnedControls.vkb_gunfighter_scg_l).toEqual({ button11: 'button12' });
    expect(res3.bindings[0].ctrl).toBe('button6');
  });
});
