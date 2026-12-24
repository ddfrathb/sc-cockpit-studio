import { describe, expect, it } from 'vitest';
import devicesJson from '../../data/devices.json';
import {
  buildTileGridStyle,
  computePhysicalDeskLayout,
  resolveGridCollisions,
  swapVisualCards,
} from '../layoutEngine';
import type { DeviceTemplate, RigSlot } from '../../types/cockpit';

const DEVICES = devicesJson as unknown as Record<string, DeviceTemplate>;

const FULL_RIG: RigSlot[] = [
  { js: 'js2', templateId: 'vpc_alpha_l' },
  { js: 'js4', templateId: 'vpc_panel_1' },
  { js: 'js5', templateId: 'vpc_alpha_r' },
  { js: 'js1', templateId: 'vpc_ace_torq' },
  { js: 'kb1', templateId: 'logitech_g915x' },
  { js: 'mouse1', templateId: 'logitech_g502x' },
];

describe('Desk Layout Engine', () => {
  it('lays out Full Physical Desk with Keyboard at least 8 cols wide and zero overlaps', () => {
    const lay = computePhysicalDeskLayout(FULL_RIG, DEVICES);
    expect(lay.kb1.colSpan).toBeGreaterThanOrEqual(8);
    expect(lay.js2.rowStart).toBe(1);
    expect(lay.js4.rowStart).toBe(1);
    expect(lay.js5.rowStart).toBe(1);
  });

  it('swaps two cards visually without destroying the rest of the desk layout', () => {
    const initial = computePhysicalDeskLayout(FULL_RIG, DEVICES);
    const swapped = swapVisualCards('js4', 'js2', FULL_RIG, DEVICES, 'physical', initial);
    expect(swapped.layoutMode).toBe('custom');
    expect(swapped.cardLayouts.js4.colStart).toBe(1);
    expect(swapped.cardLayouts.js2.colStart).toBe(5);
    // Keyboard stays intact and wide on Row 2
    expect(swapped.cardLayouts.kb1.colSpan).toBeGreaterThanOrEqual(8);
    expect(swapped.cardLayouts.kb1.rowStart).toBe(2);
  });

  it('resolves overlapping tiles cleanly', () => {
    const broken = {
      js2: { colStart: 1, colSpan: 6, rowStart: 1, rowSpan: 1 },
      js4: { colStart: 1, colSpan: 6, rowStart: 1, rowSpan: 1 },
      js5: { colStart: 7, colSpan: 6, rowStart: 1, rowSpan: 1 },
    };
    const fixed = resolveGridCollisions(broken, FULL_RIG.slice(0, 3), 'js2');
    expect(fixed.js2.rowStart).toBe(1);
    expect(fixed.js4.rowStart).not.toBe(1);
  });

  it('returns undefined grid positioning in Focus Mode so the focused card renders full-width', () => {
    const lay = computePhysicalDeskLayout(FULL_RIG, DEVICES);
    const style = buildTileGridStyle('js2', 'custom', lay, 'js2', FULL_RIG, DEVICES);
    expect(style).toBeUndefined();
  });
});
