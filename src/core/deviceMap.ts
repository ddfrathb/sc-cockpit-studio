import type { Binding, DeviceTemplate, RigSlot } from '../types/cockpit';

export interface SccsDeviceMap {
  format: 'sccs_device_map';
  version: 1;
  templateId: string;
  learned: Record<string, string>;
}

export type DeviceMapParseResult =
  | { ok: true; data: SccsDeviceMap }
  | { ok: false; error: string };

/**
 * Collects every valid control ID defined on a device template.
 */
export function getTemplateControlIds(tmpl: DeviceTemplate): Set<string> {
  const ids = new Set<string>();
  for (const g of [...(tmpl.outerGroups || []), ...(tmpl.innerGroups || [])]) {
    for (const c of g.controls || []) {
      ids.add(c.ctrl);
    }
  }
  for (const a of tmpl.axes || []) {
    ids.add(a.ctrl);
  }
  if (tmpl.kind === 'panel1') {
    for (let i = 1; i <= 41; i++) ids.add(`button${i}`);
    ids.add('slider1');
    ids.add('slider2');
  }
  return ids;
}

/**
 * Serializes a clean, strictly-scoped shareable device map containing ONLY
 * format, version, templateId, and learned overrides (zero bindings, paths, or PII).
 */
export function serializeDeviceMap(templateId: string, learned: Record<string, string>): string {
  const cleanLearned: Record<string, string> = {};
  for (const [k, v] of Object.entries(learned)) {
    if (typeof k === 'string' && typeof v === 'string' && k.trim() && v.trim()) {
      cleanLearned[k] = v;
    }
  }
  const payload: SccsDeviceMap = {
    format: 'sccs_device_map',
    version: 1,
    templateId,
    learned: cleanLearned,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Strictly parses and validates an imported `.sccs-devicemap.json` payload.
 * Rejects malformed JSON, wrong format/version, unknown templateId, or any unknown control ID.
 */
export function parseAndValidateDeviceMap(
  jsonText: string,
  devices: Record<string, DeviceTemplate>
): DeviceMapParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'Invalid device map: file is not valid JSON.' };
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid device map: root must be a JSON object.' };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.format !== 'sccs_device_map') {
    return { ok: false, error: 'Invalid device map: expected format "sccs_device_map".' };
  }
  if (obj.version !== 1) {
    return { ok: false, error: `Unsupported device map version: ${String(obj.version)}.` };
  }
  if (typeof obj.templateId !== 'string' || !obj.templateId.trim()) {
    return { ok: false, error: 'Invalid device map: missing templateId.' };
  }

  const tmpl = devices[obj.templateId];
  if (!tmpl) {
    return { ok: false, error: `Unknown device template "${obj.templateId}" in device map.` };
  }

  if (!obj.learned || typeof obj.learned !== 'object' || Array.isArray(obj.learned)) {
    return { ok: false, error: 'Invalid device map: "learned" must be an object mapping control IDs.' };
  }

  const entries = Object.entries(obj.learned as Record<string, unknown>);
  if (entries.length === 0) {
    return { ok: false, error: 'Invalid device map: "learned" contains no control overrides.' };
  }

  const validControls = getTemplateControlIds(tmpl);
  const cleanLearned: Record<string, string> = {};

  for (const [key, val] of entries) {
    if (typeof val !== 'string' || !val.trim()) {
      return { ok: false, error: `Invalid device map: override for "${key}" must be a non-empty string.` };
    }
    if (!validControls.has(key)) {
      return { ok: false, error: `Invalid device map: unknown control "${key}" for ${tmpl.shortName}.` };
    }
    if (!validControls.has(val)) {
      return { ok: false, error: `Invalid device map: unknown target control "${val}" for ${tmpl.shortName}.` };
    }
    cleanLearned[key] = val;
  }

  return {
    ok: true,
    data: {
      format: 'sccs_device_map',
      version: 1,
      templateId: obj.templateId,
      learned: cleanLearned,
    },
  };
}

/**
 * Single shared path for applying learned control overrides (used by Learn mode and Device Map import)
 * and migrating existing bindings on matching rig slots from their previous effective control to the new one.
 */
export function applyLearnedControlOverrides(
  bindings: Binding[],
  rigSlots: RigSlot[],
  currentLearned: Record<string, Record<string, string>>,
  templateId: string,
  incomingLearned: Record<string, string>,
  mode: 'merge' | 'replace'
): {
  learnedControls: Record<string, Record<string, string>>;
  bindings: Binding[];
  migratedCount: number;
} {
  const prevMap = currentLearned[templateId] || {};
  const nextMap: Record<string, string> =
    mode === 'replace' ? { ...incomingLearned } : { ...prevMap, ...incomingLearned };

  const nextLearnedControls: Record<string, Record<string, string>> = {
    ...currentLearned,
    [templateId]: nextMap,
  };

  // Build prevEffective -> nextEffective map across all affected default controls
  const allDefaultCtrls = new Set([...Object.keys(prevMap), ...Object.keys(nextMap)]);
  const ctrlMigration = new Map<string, string>();
  for (const defCtrl of allDefaultCtrls) {
    const prevEff = prevMap[defCtrl] || defCtrl;
    const nextEff = nextMap[defCtrl] || defCtrl;
    if (prevEff !== nextEff) {
      ctrlMigration.set(prevEff, nextEff);
    }
  }

  const matchingJsSlots = new Set(rigSlots.filter((sl) => sl.templateId === templateId).map((sl) => sl.js));
  let migratedCount = 0;

  const nextBindings =
    ctrlMigration.size === 0 || matchingJsSlots.size === 0
      ? bindings
      : bindings.map((b) => {
          if (!matchingJsSlots.has(b.js)) return b;
          const mapped = ctrlMigration.get(b.ctrl);
          if (!mapped) return b;
          migratedCount += 1;
          return { ...b, ctrl: mapped, rawCtrl: mapped, isDefault: false };
        });

  return {
    learnedControls: nextLearnedControls,
    bindings: nextBindings,
    migratedCount,
  };
}
