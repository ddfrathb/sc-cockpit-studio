import type { Binding, DeviceControl, DeviceTemplate } from '../types/cockpit';

export function getAllDeviceControls(tmpl: DeviceTemplate | undefined): DeviceControl[] {
  if (!tmpl) return [];
  const out: DeviceControl[] = [...(tmpl.axes || [])];
  for (const g of tmpl.outerGroups || []) out.push(...g.controls);
  for (const g of tmpl.innerGroups || []) out.push(...g.controls);
  return out;
}

export interface TranslationResult {
  bindings: Binding[];
  mappedCount: number;
  unmappedBindings: Binding[];
}

/**
 * Ergonomically translates bindings for a given `js` slot from one hardware template
 * (e.g. Virpil Constellation Alpha) to another (e.g. VKB Gladiator NXT EVO SCE) using
 * canonical ergonomic roles (`left_top_hat_up`, `right_trigger_1`, `left_axis_x`, etc.).
 */
export function translateSlotBindings(
  allBindings: Binding[],
  jsSlot: string,
  oldTemplate: DeviceTemplate | undefined,
  newTemplate: DeviceTemplate | undefined
): TranslationResult {
  if (!oldTemplate || !newTemplate || oldTemplate.id === newTemplate.id) {
    return { bindings: allBindings, mappedCount: 0, unmappedBindings: [] };
  }

  // Map old ctrl -> canonical role
  const oldCtrlToRole = new Map<string, string>();
  for (const c of getAllDeviceControls(oldTemplate)) {
    if (c.role) oldCtrlToRole.set(c.ctrl, c.role);
  }

  // Map canonical role -> new ctrl
  const newRoleToCtrl = new Map<string, string>();
  const newValidCtrls = new Set<string>();
  for (const c of getAllDeviceControls(newTemplate)) {
    newValidCtrls.add(c.ctrl);
    if (c.role && !newRoleToCtrl.has(c.role)) {
      newRoleToCtrl.set(c.role, c.ctrl);
    }
  }

  let mappedCount = 0;
  const unmappedBindings: Binding[] = [];
  const nextBindings: Binding[] = [];

  for (const b of allBindings) {
    if (b.js !== jsSlot) {
      nextBindings.push(b);
      continue;
    }

    // Explicit SC unbinds are device-level (not tied to a physical button index) — preserve directly
    if (b.unbind || b.ctrl === '__unbind__') {
      nextBindings.push(b);
      continue;
    }

    const role = oldCtrlToRole.get(b.ctrl);
    const targetCtrl = role ? newRoleToCtrl.get(role) : undefined;

    if (targetCtrl) {
      // Preserve any modifier prefix (e.g. rctrl+button14 -> rctrl+button8)
      let nextRaw = targetCtrl;
      if (b.rawCtrl && b.rawCtrl.includes('+')) {
        const prefix = b.rawCtrl.slice(0, b.rawCtrl.indexOf('+') + 1);
        nextRaw = prefix + targetCtrl;
      }
      nextBindings.push({
        ...b,
        ctrl: targetCtrl,
        rawCtrl: nextRaw,
      });
      mappedCount++;
    } else if (!role && newValidCtrls.has(b.ctrl)) {
      nextBindings.push(b);
      mappedCount++;
    } else {
      unmappedBindings.push(b);
    }
  }

  return { bindings: nextBindings, mappedCount, unmappedBindings };
}
