import type {
  ActivationMode,
  Binding,
  CatalogAction,
  DeviceTemplate,
  RigSlot,
  ShareableProfilePayload,
} from '../types/cockpit';
import { UNBIND_CTRL, formatActionFallbackName } from './scXml';

export const SHARE_CODE_PREFIX = 'sc5_';

export interface EncodeShareInput {
  label: string;
  rigSlots: RigSlot[];
  bindings: Binding[];
}

export interface DiscordSummaryInput {
  label: string;
  rigSlots: RigSlot[];
  bindings: Binding[];
  devices: Record<string, DeviceTemplate>;
  shareCode?: string;
  shareUrl?: string;
}

// Compact wire representation for URL-safe `#share=sc5_...` codes
type WireBindingTuple = [
  js: string,
  ctrl: string,
  amIdx: number,
  action: string,
  rawCtrl?: string,
  activationMode?: string,
  multiTap?: number,
  unbind?: 1,
];

interface WireShareV1 {
  v: 1;
  l: string;
  r: Array<[string, string]>;
  m: string[];
  b: WireBindingTuple[];
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

function trimTrailingUndefined(tuple: unknown[]): WireBindingTuple {
  const copy = [...tuple];
  while (copy.length > 4 && copy[copy.length - 1] === undefined) {
    copy.pop();
  }
  return copy as WireBindingTuple;
}

/**
 * Encodes a clean Star Citizen 5.0 profile (label, rigSlots, and non-default custom bindings)
 * into a compact URL-safe `sc5_...` share code suitable for `#share=...` URLs and Discord.
 */
export function encodeShareProfile(input: EncodeShareInput): string {
  const label = (input.label || 'Shared SC 5.0 Profile').trim().slice(0, 120);
  const rigSlots: Array<[string, string]> = (input.rigSlots || [])
    .filter((s) => Boolean(s?.js) && Boolean(s?.templateId))
    .map((s) => [s.js, s.templateId]);

  const amIndexMap = new Map<string, number>();
  const actionMaps: string[] = [];
  const wireBindings: WireBindingTuple[] = [];
  const seen = new Set<string>();

  for (const b of input.bindings || []) {
    if (!b || b.ctrl.startsWith('ghub_')) continue;
    if (b.isDefault && !b.unbind) continue;

    const isUnbind = Boolean(b.unbind || b.ctrl === UNBIND_CTRL);
    const ctrl = isUnbind ? UNBIND_CTRL : b.ctrl;
    const rawCtrl = isUnbind ? '' : b.rawCtrl && b.rawCtrl !== ctrl ? b.rawCtrl : undefined;
    const actMode = b.activationMode?.trim() || undefined;
    const multiTap =
      b.multiTap !== undefined && Number.isFinite(b.multiTap) && b.multiTap > 0
        ? Math.floor(b.multiTap)
        : undefined;

    const dedupe = `${b.js}::${rawCtrl || ctrl}::${b.actionMap}::${b.action}::${actMode || ''}::${multiTap ?? ''}::${isUnbind ? 1 : 0}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);

    let amIdx = amIndexMap.get(b.actionMap);
    if (amIdx === undefined) {
      amIdx = actionMaps.length;
      amIndexMap.set(b.actionMap, amIdx);
      actionMaps.push(b.actionMap);
    }

    wireBindings.push(
      trimTrailingUndefined([
        b.js,
        ctrl,
        amIdx,
        b.action,
        rawCtrl,
        actMode,
        multiTap,
        isUnbind ? 1 : undefined,
      ])
    );
  }

  const wire: WireShareV1 = {
    v: 1,
    l: label,
    r: rigSlots,
    m: actionMaps,
    b: wireBindings,
  };

  const json = JSON.stringify(wire);
  const bytes = new TextEncoder().encode(json);
  return `${SHARE_CODE_PREFIX}${bytesToBase64Url(bytes)}`;
}

/**
 * Extracts a `sc5_...` share code from a full URL, a `#share=...` hash fragment,
 * or a raw pasted share code string (e.g. from Discord).
 */
export function extractShareCodeFromHash(hashOrUrl: string): string | null {
  if (!hashOrUrl || typeof hashOrUrl !== 'string') return null;
  const trimmed = hashOrUrl.trim();
  if (!trimmed) return null;

  const hashMatch = trimmed.match(/(?:^|[#?&])share=(sc5_[A-Za-z0-9_-]+)/);
  if (hashMatch) return hashMatch[1];

  const directMatch = trimmed.match(/\b(sc5_[A-Za-z0-9_-]+)\b/);
  if (directMatch) return directMatch[1];

  return null;
}

/**
 * Decodes a `sc5_...` share code (or `#share=sc5_...` URL/hash) back into a full
 * `ShareableProfilePayload`, hydrating human-readable labels, categories, and modes from `catalog`.
 */
export function decodeShareProfile(
  codeOrUrl: string,
  catalog: CatalogAction[] = [],
  defaultKbmBindings: Binding[] = []
): ShareableProfilePayload {
  const code = extractShareCodeFromHash(codeOrUrl);
  if (!code || !code.startsWith(SHARE_CODE_PREFIX)) {
    throw new Error('Invalid share code: expected a "sc5_" Star Citizen 5.0 profile code.');
  }

  const payloadB64 = code.slice(SHARE_CODE_PREFIX.length);
  if (!payloadB64) {
    throw new Error('Invalid share code: empty payload.');
  }

  let parsed: WireShareV1;
  try {
    const bytes = base64UrlToBytes(payloadB64);
    const json = new TextDecoder().decode(bytes);
    parsed = JSON.parse(json) as WireShareV1;
  } catch {
    throw new Error('Invalid share code: unable to decode profile data.');
  }

  if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.r) || !Array.isArray(parsed.m) || !Array.isArray(parsed.b)) {
    throw new Error('Invalid share code: unsupported or corrupted profile format.');
  }

  const catMap = new Map<string, CatalogAction>();
  for (const c of catalog) {
    catMap.set(`${c.actionMap}::${c.action}`, c);
  }

  const rigSlots: RigSlot[] = parsed.r
    .filter((entry): entry is [string, string] => Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string')
    .map(([js, templateId]) => ({ js, templateId }));

  const bindings: Binding[] = [];
  const explicitUnboundActions = new Set<string>();

  for (const tuple of parsed.b) {
    if (!Array.isArray(tuple) || tuple.length < 4) continue;
    const [js, ctrl, amIdx, action, rawCtrlOpt, actModeOpt, multiTapOpt, unbindFlag] = tuple;
    const actionMap = parsed.m[amIdx];
    if (typeof js !== 'string' || typeof ctrl !== 'string' || typeof actionMap !== 'string' || typeof action !== 'string') {
      continue;
    }

    const isUnbind = unbindFlag === 1 || ctrl === UNBIND_CTRL;
    const rawCtrl = isUnbind ? '' : typeof rawCtrlOpt === 'string' && rawCtrlOpt ? rawCtrlOpt : ctrl;
    const plus = rawCtrl.indexOf('+');
    const modPrefix = !isUnbind && plus > 0 ? `[${rawCtrl.slice(0, plus).toUpperCase()}]+ ` : '';

    const known = catMap.get(`${actionMap}::${action}`);
    const baseName = known ? known.name : formatActionFallbackName(action);

    const binding: Binding = {
      js,
      ctrl: isUnbind ? UNBIND_CTRL : ctrl,
      rawCtrl,
      actionMap,
      action,
      name: isUnbind ? baseName : `${modPrefix}${baseName}`,
      category: known ? known.category : 'Utility',
      mode: known ? known.mode : 'General',
      note: known?.desc || '',
      isDefault: false,
    };

    if (typeof actModeOpt === 'string' && actModeOpt.trim()) {
      binding.activationMode = actModeOpt.trim() as ActivationMode;
    }
    if (typeof multiTapOpt === 'number' && Number.isFinite(multiTapOpt) && multiTapOpt > 0) {
      binding.multiTap = Math.floor(multiTapOpt);
    }
    if (isUnbind) {
      binding.unbind = true;
      explicitUnboundActions.add(`${js}::${actionMap}::${action}`);
    }

    bindings.push(binding);
  }

  // Optionally merge non-conflicting default KB/M reference binds
  if (defaultKbmBindings.length > 0) {
    const boundKeyAction = new Set(
      bindings
        .filter((b) => (b.js === 'kb1' || b.js === 'mouse1') && !b.unbind)
        .map((b) => `${b.js}_${b.rawCtrl || b.ctrl}::${b.actionMap}`)
    );
    for (const def of defaultKbmBindings) {
      const key = `${def.js}_${def.rawCtrl || def.ctrl}::${def.actionMap}`;
      const unbindKey = `${def.js}::${def.actionMap}::${def.action}`;
      if (!boundKeyAction.has(key) && !explicitUnboundActions.has(unbindKey)) {
        bindings.push({ ...def, isDefault: true });
      }
    }
  }

  return {
    version: 1,
    label: typeof parsed.l === 'string' && parsed.l.trim() ? parsed.l.trim() : 'Shared SC 5.0 Profile',
    rigSlots,
    bindings,
  };
}

/**
 * Builds a shareable `#share=sc5_...` URL for the given profile.
 */
export function buildShareUrl(input: EncodeShareInput, baseUrl?: string): string {
  const code = encodeShareProfile(input);
  const rawBase =
    baseUrl !== undefined
      ? baseUrl
      : typeof window !== 'undefined' && window.location
        ? `${window.location.origin}${window.location.pathname}`
        : '';
  const cleanBase = rawBase.split('#')[0];
  return `${cleanBase}#share=${code}`;
}

/**
 * Generates a clean Discord-ready Markdown summary of a Star Citizen 5.0 cockpit profile
 * with hardware rig listing, category breakdown, key highlights, and optional share link/code.
 */
export function formatDiscordSummary(input: DiscordSummaryInput): string {
  const customBindings = (input.bindings || []).filter(
    (b) => !b.ctrl.startsWith('ghub_') && (!b.isDefault || b.unbind)
  );
  const activeBindings = customBindings.filter((b) => !b.unbind);
  const unbindCount = customBindings.filter((b) => b.unbind).length;

  const lines: string[] = [];
  lines.push(`## 🚀 Star Citizen 5.0 Cockpit Profile — ${input.label || 'Custom Setup'}`);
  lines.push('');

  // Hardware Rig
  lines.push('**Hardware Rig:**');
  for (const sl of input.rigSlots || []) {
    const tmpl = input.devices[sl.templateId];
    const count = activeBindings.filter((b) => b.js === sl.js).length;
    const devLabel = tmpl ? tmpl.name : sl.templateId;
    lines.push(`- \`${sl.js.toUpperCase()}\` — **${devLabel}** (${count} custom binds)`);
  }

  // Category Breakdown
  const byCat = new Map<string, number>();
  for (const b of activeBindings) {
    byCat.set(b.category, (byCat.get(b.category) || 0) + 1);
  }
  if (byCat.size > 0) {
    lines.push('');
    const summary = Array.from(byCat.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([cat, count]) => `${cat}: **${count}**`)
      .join(' · ');
    lines.push(`**Custom Bindings (${activeBindings.length} total${unbindCount ? `, ${unbindCount} explicit unbinds` : ''}):** ${summary}`);
  }

  // Primary flight axes & combat trigger highlights
  const highlights = activeBindings.filter((b) =>
    [
      'v_pitch',
      'v_yaw',
      'v_roll',
      'v_strafe_lateral',
      'v_strafe_vertical',
      'v_strafe_longitudinal',
      'v_afterburner',
      'v_space_brake',
      'v_ifcs_vector_decoupling_toggle',
      'v_master_mode_cycle',
      'v_master_mode_cycle_long',
      'v_weapon_preset_attack',
      'v_attack1_group1',
    ].includes(b.action)
  );
  if (highlights.length > 0) {
    lines.push('');
    lines.push('**Key Flight & Combat Controls:**');
    for (const b of highlights.slice(0, 12)) {
      const modeTag =
        b.activationMode && b.activationMode !== 'press'
          ? ` _(${b.activationMode}${b.multiTap && b.multiTap > 1 ? ` ${b.multiTap}x` : ''})_`
          : b.multiTap && b.multiTap > 1
            ? ` _(double-tap ${b.multiTap}x)_`
            : '';
      lines.push(`- **${b.name}:** \`${b.js}_${b.rawCtrl || b.ctrl}\`${modeTag}`);
    }
  }

  if (input.shareUrl) {
    lines.push('');
    lines.push(`🔗 **Open in SC Cockpit Studio:** ${input.shareUrl}`);
  } else if (input.shareCode) {
    lines.push('');
    lines.push('📋 **Import Share Code (SC Cockpit Studio):**');
    lines.push(`\`\`\`\n${input.shareCode}\n\`\`\``);
  }

  return lines.join('\n');
}
