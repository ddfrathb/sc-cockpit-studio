import { describe, expect, it } from 'vitest';
import devicesJson from '../../data/devices.json';
import catalogJson from '../../data/catalog-sc-5.0.json';
import {
  SHARE_CODE_PREFIX,
  buildShareUrl,
  decodeShareProfile,
  encodeShareProfile,
  extractShareCodeFromHash,
  formatDiscordSummary,
} from '../shareCodec';
import { UNBIND_CTRL } from '../scXml';
import type { Binding, CatalogAction, DeviceTemplate, RigSlot } from '../../types/cockpit';

const DEVICES = devicesJson as unknown as Record<string, DeviceTemplate>;
const CATALOG = catalogJson as unknown as CatalogAction[];

describe('Shareable Star Citizen 5.0 profile codec (shareCodec)', () => {
  const sampleRig: RigSlot[] = [
    { js: 'js1', templateId: 'vkb_evo_ot_l' },
    { js: 'js2', templateId: 'vkb_evo_sce_r' },
    { js: 'kb1', templateId: 'generic_keyboard' },
    { js: 'mouse1', templateId: 'generic_mouse' },
  ];

  const sampleBindings: Binding[] = [
    {
      js: 'js1',
      ctrl: 'y',
      rawCtrl: 'y',
      actionMap: 'spaceship_movement',
      action: 'v_strafe_longitudinal',
      name: 'Strafe Forward / Back',
      category: 'Flight',
      mode: 'Flight',
      isDefault: false,
    },
    {
      js: 'js2',
      ctrl: 'button3',
      rawCtrl: 'button3',
      actionMap: 'spaceship_movement',
      action: 'v_master_mode_cycle_long',
      name: 'Master Mode Toggle (SCM ↔ NAV)',
      category: 'Flight',
      mode: 'Flight',
      activationMode: 'hold',
      isDefault: false,
    },
    {
      js: 'js1',
      ctrl: 'button8',
      rawCtrl: 'rctrl+button8',
      actionMap: 'spaceship_movement',
      action: 'v_toggle_landing_system',
      name: '[RCTRL]+ Landing Gear Toggle',
      category: 'Flight',
      mode: 'Flight',
      activationMode: 'double_tap',
      multiTap: 2,
      isDefault: false,
    },
    {
      js: 'kb1',
      ctrl: UNBIND_CTRL,
      rawCtrl: '',
      actionMap: 'seat_general',
      action: 'v_eject',
      name: 'Eject',
      category: 'Utility',
      mode: 'All',
      unbind: true,
      isDefault: false,
    },
    // Should be stripped automatically on encode (default KB/M + G HUB virtual)
    {
      js: 'kb1',
      ctrl: 'w',
      rawCtrl: 'w',
      actionMap: 'player',
      action: 'moveforward',
      name: 'Move Forward',
      category: 'Ground/EVA',
      mode: 'Ground/EVA',
      isDefault: true,
    },
    {
      js: 'mouse1',
      ctrl: 'ghub_g8',
      rawCtrl: 'ghub_g8',
      actionMap: 'default',
      action: 'custom_macro',
      name: 'G HUB Macro',
      category: 'Utility',
      mode: 'All',
      isDefault: false,
    },
  ];

  it('encodes and decodes a full profile round-trip into a compact URL-safe sc5_ code', () => {
    const code = encodeShareProfile({
      label: '🚀 PvP Omni Throttle — 5.0',
      rigSlots: sampleRig,
      bindings: sampleBindings,
    });

    expect(code.startsWith(SHARE_CODE_PREFIX)).toBe(true);
    // Strict URL-safe base64url alphabet (no +, /, =, or whitespace)
    expect(code).toMatch(/^sc5_[A-Za-z0-9_-]+$/);

    const decoded = decodeShareProfile(code, CATALOG);
    expect(decoded.version).toBe(1);
    expect(decoded.label).toBe('🚀 PvP Omni Throttle — 5.0');
    expect(decoded.rigSlots).toEqual(sampleRig);
    // Default KB bind and G HUB bind were stripped, leaving 4 custom entries
    expect(decoded.bindings.length).toBe(4);

    const throttle = decoded.bindings.find((b) => b.action === 'v_strafe_longitudinal')!;
    expect(throttle.js).toBe('js1');
    expect(throttle.ctrl).toBe('y');
    expect(throttle.name).toBe('Strafe Forward / Back');
    expect(throttle.category).toBe('Flight');

    const mmHold = decoded.bindings.find((b) => b.action === 'v_master_mode_cycle_long')!;
    expect(mmHold.activationMode).toBe('hold');

    const landing = decoded.bindings.find((b) => b.action === 'v_toggle_landing_system')!;
    expect(landing.rawCtrl).toBe('rctrl+button8');
    expect(landing.name).toContain('[RCTRL]+');
    expect(landing.activationMode).toBe('double_tap');
    expect(landing.multiTap).toBe(2);

    const ejectUnbind = decoded.bindings.find((b) => b.action === 'v_eject')!;
    expect(ejectUnbind.unbind).toBe(true);
    expect(ejectUnbind.ctrl).toBe(UNBIND_CTRL);
  });

  it('builds and parses #share=... URLs and rejects invalid share codes', () => {
    const url = buildShareUrl(
      {
        label: 'Squadron Share',
        rigSlots: sampleRig,
        bindings: sampleBindings,
      },
      'https://example.github.io/sc-cockpit-studio/'
    );

    expect(url).toMatch(/^https:\/\/example\.github\.io\/sc-cockpit-studio\/#share=sc5_[A-Za-z0-9_-]+$/);

    const extractedFromUrl = extractShareCodeFromHash(url);
    expect(extractedFromUrl?.startsWith('sc5_')).toBe(true);

    const extractedFromHash = extractShareCodeFromHash(`#share=${extractedFromUrl}`);
    expect(extractedFromHash).toBe(extractedFromUrl);

    const decodedFromUrl = decodeShareProfile(url, CATALOG);
    expect(decodedFromUrl.label).toBe('Squadron Share');
    expect(decodedFromUrl.rigSlots.length).toBe(4);

    expect(extractShareCodeFromHash('#other=123')).toBeNull();
    expect(() => decodeShareProfile('invalid_code', CATALOG)).toThrow(/Invalid share code/);
    expect(() => decodeShareProfile('sc5_!!!notbase64!!!', CATALOG)).toThrow(/Invalid share code/);
  });

  it('formats a clean Discord-ready Markdown build summary', () => {
    const shareUrl = buildShareUrl(
      { label: 'VKB Omni PvP', rigSlots: sampleRig, bindings: sampleBindings },
      'https://example.github.io/sc-cockpit-studio/'
    );

    const md = formatDiscordSummary({
      label: 'VKB Omni PvP',
      rigSlots: sampleRig,
      bindings: sampleBindings,
      devices: DEVICES,
      shareUrl,
    });

    expect(md).toContain('Star Citizen 5.0 Cockpit Profile — VKB Omni PvP');
    expect(md).toContain('VKB Gladiator NXT EVO Omni Throttle (Left)');
    expect(md).toContain('VKB Gladiator NXT EVO SCE (Right)');
    expect(md).toContain('1 explicit unbinds');
    expect(md).toContain('_(hold)_');
    expect(md).toContain(shareUrl);
  });
});
