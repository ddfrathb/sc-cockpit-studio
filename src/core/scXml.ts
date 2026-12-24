import type {
  ActivationMode,
  Binding,
  BindingConflict,
  CatalogAction,
  DeviceTemplate,
  RigSlot,
  ValidationIssue,
} from '../types/cockpit';

export const UNBIND_CTRL = '__unbind__';

const MOUSE_NATIVE_RE = /^(mouse[1-8]|mwheel_up|mwheel_down|maxis_x|maxis_y|maxis_z)$/;
const EXPLICIT_UNBIND_RE = /^\s*(js\d+|kb1|mouse1)_\s*$/;

export interface ParsedRebindInput {
  js: string;
  ctrl: string;
  rawCtrl: string;
  modifierPrefix: string;
  isUnbind?: boolean;
}

export function formatActionFallbackName(action: string): string {
  return action
    .replace(/^v_/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatBindingInput(b: Binding): string | null {
  if (b.ctrl.startsWith('ghub_')) return null;

  if (b.unbind || b.ctrl === UNBIND_CTRL) {
    if (b.js === 'kb1') return 'kb1_ ';
    if (b.js === 'mouse1') return 'mouse1_ ';
    if (/^js\d+$/.test(b.js)) return `${b.js}_ `;
    return null;
  }

  if (b.js === 'kb1') {
    const raw = b.rawCtrl || b.ctrl;
    if (!raw) return null;
    return raw.startsWith('kb1_') ? raw : `kb1_${raw}`;
  }
  if (b.js === 'mouse1') {
    const raw = (b.rawCtrl || b.ctrl).replace(/^mouse1_/, '');
    if (!raw) return null;
    const bare = raw.replace(/^([a-z0-9_]+)\+/, '');
    if (MOUSE_NATIVE_RE.test(raw) || MOUSE_NATIVE_RE.test(bare)) return raw;
    return `mouse1_${raw}`;
  }
  if (/^js\d+$/.test(b.js)) {
    const raw = b.rawCtrl || b.ctrl;
    if (!raw) return null;
    return raw.startsWith(`${b.js}_`) ? raw : `${b.js}_${raw}`;
  }
  return null;
}

export function parseRebindInput(input: string): ParsedRebindInput | null {
  if (typeof input !== 'string') return null;

  // Explicit Star Citizen unbind: input="js1_ " / input="kb1_ " / input="mouse1_ "
  const unbindMatch = input.match(EXPLICIT_UNBIND_RE);
  if (unbindMatch) {
    return {
      js: unbindMatch[1],
      ctrl: UNBIND_CTRL,
      rawCtrl: '',
      modifierPrefix: '',
      isUnbind: true,
    };
  }

  const trimmed = input.trim();
  if (!trimmed) return null;

  // Native Star Citizen mouse inputs (mouse1..8, mwheel_up/down, maxis_x/y/z)
  const bare = trimmed.replace(/^([a-z0-9_]+)\+/, '');
  if (MOUSE_NATIVE_RE.test(trimmed)) {
    return { js: 'mouse1', ctrl: trimmed, rawCtrl: trimmed, modifierPrefix: '' };
  }
  if (trimmed.startsWith('mouse1_')) {
    const rest = trimmed.slice(7).trim();
    if (!rest) return null;
    return { js: 'mouse1', ctrl: rest, rawCtrl: rest, modifierPrefix: '' };
  }

  // Keyboard kb1_* (supports modifiers like kb1_lalt+n)
  if (trimmed.startsWith('kb1_')) {
    const rest = trimmed.slice(4).trim();
    if (!rest) return null;
    const plus = rest.indexOf('+');
    const mod = plus > 0 ? `[${rest.slice(0, plus).toUpperCase()}]+ ` : '';
    return { js: 'kb1', ctrl: rest, rawCtrl: rest, modifierPrefix: mod };
  }

  // Joystick jsN_* (supports modifiers like js1_rctrl+button4)
  const jsMatch = trimmed.match(/^(js\d+)_(.+)$/);
  if (jsMatch) {
    const js = jsMatch[1];
    const rawCtrl = jsMatch[2].trim();
    if (!rawCtrl) return null;
    const plus = rawCtrl.indexOf('+');
    const mod = plus > 0 ? `[${rawCtrl.slice(0, plus).toUpperCase()}]+ ` : '';
    const ctrl = plus > 0 ? rawCtrl.slice(plus + 1) : rawCtrl;
    return { js, ctrl, rawCtrl, modifierPrefix: mod };
  }

  // Fallback for modified mouse like lalt+mouse4
  if (MOUSE_NATIVE_RE.test(bare)) {
    const plus = trimmed.indexOf('+');
    const mod = plus > 0 ? `[${trimmed.slice(0, plus).toUpperCase()}]+ ` : '';
    return { js: 'mouse1', ctrl: bare, rawCtrl: trimmed, modifierPrefix: mod };
  }

  return null;
}

export function detectDeviceTemplate(
  product: string,
  devices: Record<string, DeviceTemplate>
): string | null {
  const prod = (product || '').trim();
  if (!prod) return null;
  for (const dev of Object.values(devices)) {
    if (!dev.productRegex) continue;
    try {
      if (new RegExp(dev.productRegex, 'i').test(prod)) {
        return dev.id;
      }
    } catch {
      // ignore invalid regex
    }
  }
  return null;
}

export interface ParsedScXmlResult {
  profileName: string;
  label: string;
  rigSlots: RigSlot[];
  bindings: Binding[];
  detectedProducts: Array<{ instance: string; product: string }>;
  rawXml: string;
}

function compareRigSlotJs(a: RigSlot, b: RigSlot): number {
  const ma = a.js.match(/^js(\d+)$/);
  const mb = b.js.match(/^js(\d+)$/);
  if (ma && mb) return parseInt(ma[1], 10) - parseInt(mb[1], 10);
  if (ma) return -1;
  if (mb) return 1;
  return a.js.localeCompare(b.js);
}

export function parseScXml(
  xmlText: string,
  devices: Record<string, DeviceTemplate>,
  catalog: CatalogAction[],
  defaultKbmBindings: Binding[] = [],
  includeKbmDevices = true
): ParsedScXmlResult {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const parseErr = doc.querySelector('parsererror');
  if (parseErr) {
    throw new Error(`Invalid Star Citizen XML: ${parseErr.textContent?.slice(0, 140) || 'parse error'}`);
  }

  const container = doc.querySelector('ActionProfiles') || doc.documentElement;
  const profileName =
    container.getAttribute('profileName') ||
    doc.documentElement.getAttribute('profileName') ||
    'Imported_Profile';
  const uiHeader = container.querySelector('CustomisationUIHeader') || doc.querySelector('CustomisationUIHeader');
  const label = uiHeader?.getAttribute('label') || profileName;

  // Detect joystick hardware instances from <options type="joystick">
  // Only add a slot when Product matches a known device template; empty placeholders
  // (e.g. <options type="joystick" instance="6"/>) and unbound virtual devices (vJoy)
  // are skipped unless actual <rebind> entries reference that jsN slot below.
  const detectedProducts: Array<{ instance: string; product: string }> = [];
  const slotMap = new Map<string, RigSlot>();
  const optEls = Array.from(container.querySelectorAll('options[type="joystick"]'));
  optEls.forEach((el) => {
    const inst = el.getAttribute('instance');
    const product = el.getAttribute('Product') || '';
    if (!inst) return;
    if (product.trim()) {
      detectedProducts.push({ instance: inst, product });
    }
    const matchedTemplateId = detectDeviceTemplate(product, devices);
    const js = `js${inst}`;
    if (matchedTemplateId && !slotMap.has(js)) {
      slotMap.set(js, { js, templateId: matchedTemplateId });
    }
  });

  // Build catalog lookup
  const catMap = new Map<string, CatalogAction>();
  for (const c of catalog) {
    catMap.set(`${c.actionMap}::${c.action}`, c);
  }

  const bindings: Binding[] = [];
  const seenKeyAction = new Set<string>();
  const explicitUnboundActions = new Set<string>();
  const actionMapEls = Array.from(container.querySelectorAll('actionmap'));

  for (const amEl of actionMapEls) {
    const amName = amEl.getAttribute('name') || '';
    if (!amName) continue;
    const actionEls = Array.from(amEl.querySelectorAll('action'));
    for (const actEl of actionEls) {
      const actName = actEl.getAttribute('name') || '';
      if (!actName) continue;
      const rebindEls = Array.from(actEl.querySelectorAll('rebind'));
      for (const rb of rebindEls) {
        const input = rb.getAttribute('input') || '';
        const parsed = parseRebindInput(input);
        if (!parsed) continue;

        if (/^js\d+$/.test(parsed.js) && !slotMap.has(parsed.js)) {
          const idx = parseInt(parsed.js.slice(2), 10) || 1;
          slotMap.set(parsed.js, {
            js: parsed.js,
            templateId: idx % 2 === 1 ? 'vkb_evo_sce_l' : 'vkb_evo_sce_r',
          });
        }

        const rawActMode = rb.getAttribute('activationMode')?.trim();
        const activationMode: ActivationMode | undefined = rawActMode || undefined;
        const rawMultiTap = rb.getAttribute('multiTap')?.trim();
        const parsedTap = rawMultiTap ? Number.parseInt(rawMultiTap, 10) : NaN;
        const multiTap = Number.isFinite(parsedTap) && parsedTap > 0 ? parsedTap : undefined;

        const dedupe = `${parsed.js}::${parsed.isUnbind ? UNBIND_CTRL : parsed.rawCtrl}::${amName}::${actName}::${activationMode || ''}::${multiTap ?? ''}`;
        if (seenKeyAction.has(dedupe)) continue;
        seenKeyAction.add(dedupe);

        if (parsed.isUnbind) {
          explicitUnboundActions.add(`${parsed.js}::${amName}::${actName}`);
        }

        const known = catMap.get(`${amName}::${actName}`);
        const baseName = known ? known.name : formatActionFallbackName(actName);
        const binding: Binding = {
          js: parsed.js,
          ctrl: parsed.ctrl,
          rawCtrl: parsed.rawCtrl,
          actionMap: amName,
          action: actName,
          name: parsed.isUnbind ? baseName : `${parsed.modifierPrefix}${baseName}`,
          category: known ? known.category : 'Utility',
          mode: known ? known.mode : 'General',
          note: known?.desc || '',
          isDefault: false,
        };
        if (activationMode) binding.activationMode = activationMode;
        if (multiTap !== undefined) binding.multiTap = multiTap;
        if (parsed.isUnbind) binding.unbind = true;
        bindings.push(binding);
      }
    }
  }

  // Merge non-conflicting SC 5.0 default keyboard/mouse reference binds
  if (includeKbmDevices && defaultKbmBindings.length > 0) {
    // A default is skipped only when the user already binds the same key within the same
    // actionmap (true conflict) or explicitly unbound that action. Defaults from different
    // actionmaps (e.g. Flight + FPS on mouse1) are all merged so one key can show both.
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

  const rigSlots = Array.from(slotMap.values()).sort(compareRigSlotJs);
  if (includeKbmDevices) {
    if (!rigSlots.some((s) => s.js === 'kb1')) {
      rigSlots.push({ js: 'kb1', templateId: 'logitech_g915x' });
    }
    if (!rigSlots.some((s) => s.js === 'mouse1')) {
      rigSlots.push({ js: 'mouse1', templateId: 'logitech_g502x' });
    }
  }

  return {
    profileName,
    label,
    rigSlots,
    bindings,
    detectedProducts,
    rawXml: xmlText,
  };
}

export interface ExportScXmlOptions {
  target: 'mapping_export' | 'active_game';
  profileName: string;
  includeKbmCustom?: boolean;
  originalRawXml?: string;
}

interface DesiredRebind {
  input: string;
  activationMode?: string;
  multiTap?: number;
}

function escapeXmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isManagedInput(input: string, managedJsSet: Set<string>, includeKbm: boolean): boolean {
  const parsed = parseRebindInput(input);
  if (!parsed) return false;
  if (parsed.js === 'kb1' || parsed.js === 'mouse1') return includeKbm;
  return managedJsSet.has(parsed.js);
}

function formatRebindTag(entry: DesiredRebind): string {
  let attrs = `input="${escapeXmlAttr(entry.input)}"`;
  if (entry.activationMode) {
    attrs += ` activationMode="${escapeXmlAttr(entry.activationMode)}"`;
  }
  if (entry.multiTap !== undefined && Number.isFinite(entry.multiTap) && entry.multiTap > 0) {
    attrs += ` multiTap="${Math.floor(entry.multiTap)}"`;
  }
  return `<rebind ${attrs}/>`;
}

/**
 * True DOM-preserving Star Citizen XML patcher & serializer.
 * When `originalRawXml` is supplied, preserves all `<deviceoptions>`, `<options>` curves,
 * deadzones, saturation, inversions, Tobii/headtracking, gamepad rebinds, and untouched
 * `<actionmap>` blocks verbatim, patching only the `<rebind>` entries for our managed slots
 * while preserving `activationMode`, `multiTap`, and explicit unbinds (`js1_ ` / `kb1_ `).
 */
export function patchScXml(
  bindings: Binding[],
  rigSlots: RigSlot[],
  devices: Record<string, DeviceTemplate>,
  opts: ExportScXmlOptions
): string {
  const isActive = opts.target === 'active_game';
  const effectiveProfileName = isActive ? 'default' : (opts.profileName.trim() || 'CockpitStudio_Custom');
  const includeKbm = opts.includeKbmCustom !== false;

  const jsSlots = rigSlots
    .filter((s) => /^js\d+$/.test(s.js))
    .sort((a, b) => parseInt(a.js.slice(2), 10) - parseInt(b.js.slice(2), 10));
  const managedJsSet = new Set(jsSlots.map((s) => s.js));

  // Filter exportable bindings (never export G HUB virtual keys or untouched default KB/M placeholders)
  const exportable = bindings.filter((b) => {
    if (b.ctrl.startsWith('ghub_')) return false;
    if ((b.js === 'kb1' || b.js === 'mouse1') && b.isDefault && !b.unbind) return false;
    if ((b.js === 'kb1' || b.js === 'mouse1') && !includeKbm) return false;
    return Boolean(formatBindingInput(b));
  });

  // Group desired rebinds by actionMap -> action -> unique (input, activationMode, multiTap)
  const desired = new Map<string, Map<string, Map<string, DesiredRebind>>>();
  for (const b of exportable) {
    const inp = formatBindingInput(b);
    if (!inp) continue;
    const actMode = b.activationMode?.trim() || undefined;
    const multiTap =
      b.multiTap !== undefined && Number.isFinite(b.multiTap) && b.multiTap > 0
        ? Math.floor(b.multiTap)
        : undefined;
    const key = `${inp}::${actMode || ''}::${multiTap ?? ''}`;

    if (!desired.has(b.actionMap)) desired.set(b.actionMap, new Map());
    const actMap = desired.get(b.actionMap)!;
    if (!actMap.has(b.action)) actMap.set(b.action, new Map());
    actMap.get(b.action)!.set(key, {
      input: inp,
      activationMode: actMode,
      multiTap,
    });
  }

  // Case 1: Patch directly onto original DOM so curves/deadzones/Tobii/untouched maps survive 100%
  if (
    opts.originalRawXml &&
    (opts.originalRawXml.includes('<ActionMaps') || opts.originalRawXml.includes('<ActionProfiles'))
  ) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(opts.originalRawXml, 'application/xml');
    if (!doc.querySelector('parsererror')) {
      // Real SC 5.0 Profiles/default/actionmaps.xml wraps content inside <ActionMaps><ActionProfiles ...>,
      // whereas Controls/Mappings/layout_*_exported.xml puts everything directly under <ActionMaps>.
      const container = doc.querySelector('ActionProfiles') || doc.documentElement;
      container.setAttribute('profileName', effectiveProfileName);

      // Update or create <CustomisationUIHeader>
      let header = container.querySelector(':scope > CustomisationUIHeader');
      if (!header) {
        header = doc.createElement('CustomisationUIHeader');
        container.insertBefore(header, container.firstChild);
      }
      header.setAttribute('label', effectiveProfileName);
      if (!header.getAttribute('image')) header.setAttribute('image', '');

      // Ensure every active joystick slot has an <options type="joystick" instance="N"> node
      // without deleting existing child curve/inversion elements inside existing <options>!
      const existingOpts = Array.from(container.querySelectorAll(':scope > options[type="joystick"]'));
      const firstActionMap = container.querySelector(':scope > actionmap');
      for (const sl of jsSlots) {
        const inst = sl.js.slice(2);
        const tmpl = devices[sl.templateId];
        const found = existingOpts.find((o) => o.getAttribute('instance') === inst);
        if (!found && tmpl) {
          const optEl = doc.createElement('options');
          optEl.setAttribute('type', 'joystick');
          optEl.setAttribute('instance', inst);
          if (tmpl.product) {
            optEl.setAttribute('Product', tmpl.product);
          }
          if (firstActionMap) container.insertBefore(optEl, firstActionMap);
          else container.appendChild(optEl);
        }
      }

      // First strip old managed rebinds from existing actionmaps (leaving gp1_* / Tobii / unmanaged untouched)
      const existingActionMaps = new Map<string, Element>();
      for (const amEl of Array.from(container.querySelectorAll(':scope > actionmap'))) {
        const amName = amEl.getAttribute('name') || '';
        if (!amName) continue;
        existingActionMaps.set(amName, amEl);

        for (const actEl of Array.from(amEl.querySelectorAll(':scope > action'))) {
          for (const rb of Array.from(actEl.querySelectorAll(':scope > rebind'))) {
            const inp = rb.getAttribute('input') || '';
            if (isManagedInput(inp, managedJsSet, includeKbm)) {
              actEl.removeChild(rb);
            }
          }
          if (actEl.querySelectorAll(':scope > rebind').length === 0) {
            amEl.removeChild(actEl);
          }
        }
      }

      // Insert desired rebinds back into their actionmap/action elements
      for (const [amName, actMap] of desired.entries()) {
        let amEl = existingActionMaps.get(amName);
        if (!amEl) {
          amEl = doc.createElement('actionmap');
          amEl.setAttribute('name', amName);
          container.appendChild(amEl);
          existingActionMaps.set(amName, amEl);
        }
        for (const [actName, entries] of actMap.entries()) {
          let actEl = Array.from(amEl.querySelectorAll(':scope > action')).find(
            (el) => el.getAttribute('name') === actName
          );
          if (!actEl) {
            actEl = doc.createElement('action');
            actEl.setAttribute('name', actName);
            amEl.appendChild(actEl);
          }
          for (const entry of entries.values()) {
            const rb = doc.createElement('rebind');
            rb.setAttribute('input', entry.input);
            if (entry.activationMode) {
              rb.setAttribute('activationMode', entry.activationMode);
            }
            if (entry.multiTap !== undefined) {
              rb.setAttribute('multiTap', String(entry.multiTap));
            }
            actEl.appendChild(rb);
          }
        }
      }

      // Prune completely empty actionmap shells that had all managed binds removed
      for (const amEl of Array.from(container.querySelectorAll(':scope > actionmap'))) {
        if (amEl.querySelectorAll(':scope > action').length === 0) {
          container.removeChild(amEl);
        }
      }

      const serialized = new XMLSerializer().serializeToString(doc);
      return prettyFormatXml(serialized);
    }
  }

  // Case 2: Clean generation from scratch (e.g., curated starter preset)
  const lines: string[] = [];
  lines.push(
    `<ActionMaps version="1" optionsVersion="2" rebindVersion="2" profileName="${escapeXmlAttr(effectiveProfileName)}">`
  );
  lines.push(
    ` <CustomisationUIHeader label="${escapeXmlAttr(effectiveProfileName)}" description="Exported from Star Citizen Cockpit Studio" image="">`
  );
  lines.push(`  <devices>`);
  lines.push(`   <keyboard instance="1"/>`);
  lines.push(`   <mouse instance="1"/>`);
  for (const sl of jsSlots) {
    lines.push(`   <joystick instance="${escapeXmlAttr(sl.js.slice(2))}"/>`);
  }
  lines.push(`  </devices>`);
  lines.push(`  <categories>`);
  lines.push(`   <category label="@ui_CCSpaceFlight"/>`);
  lines.push(`   <category label="@ui_CCFPS"/>`);
  lines.push(`   <category label="@ui_CCGroundVehicle"/>`);
  lines.push(`  </categories>`);
  lines.push(` </CustomisationUIHeader>`);
  lines.push(` <options type="keyboard" instance="1" Product="Keyboard  {6F1D2B61-D5A0-11CF-BFC7-444553540000}"/>`);
  lines.push(` <options type="mouse" instance="1" Product="Mouse  {6F1D2B60-D5A0-11CF-BFC7-444553540000}"/>`);
  for (const sl of jsSlots) {
    const tmpl = devices[sl.templateId];
    if (!tmpl) continue;
    const prodAttr = tmpl.product ? ` Product="${escapeXmlAttr(tmpl.product)}"` : '';
    lines.push(
      ` <options type="joystick" instance="${escapeXmlAttr(sl.js.slice(2))}"${prodAttr}/>`
    );
  }
  lines.push(` <modifiers />`);

  for (const [amName, actMap] of desired.entries()) {
    lines.push(` <actionmap name="${escapeXmlAttr(amName)}">`);
    for (const [actName, entries] of actMap.entries()) {
      lines.push(`  <action name="${escapeXmlAttr(actName)}">`);
      for (const entry of entries.values()) {
        lines.push(`   ${formatRebindTag(entry)}`);
      }
      lines.push(`  </action>`);
    }
    lines.push(` </actionmap>`);
  }

  lines.push(`</ActionMaps>`);
  return lines.join('\n') + '\n';
}

function prettyFormatXml(raw: string): string {
  // Collapse empty leaf tags (e.g. <rebind input="js1_button1"></rebind>) into self-closing form
  const normalized = raw.replace(
    /<(rebind|options|option|joystick|keyboard|mouse|category|modifiers)(\s+[^>]*)?><\/\1>/g,
    '<$1$2/>'
  );
  // Light, safe indentation without disturbing attributes or self-closing tags
  const compact = normalized.replace(/>\s+</g, '><').trim();
  const tokens = compact.replace(/(>)(<)/g, '$1\n$2').split('\n');
  let depth = 0;
  const out: string[] = [];
  for (const tok of tokens) {
    const t = tok.trim();
    if (!t) continue;
    if (/^<\//.test(t)) {
      depth = Math.max(0, depth - 1);
      out.push(' '.repeat(depth) + t);
    } else if (/^<[^?!].*\/>$/.test(t) || /^<[^>]+>.*<\/[^>]+>$/.test(t) || /^<\?/.test(t) || /^<!--/.test(t)) {
      out.push(' '.repeat(depth) + t);
    } else if (/^</.test(t)) {
      out.push(' '.repeat(depth) + t);
      depth += 1;
    } else {
      out.push(' '.repeat(depth) + t);
    }
  }
  return out.join('\n') + '\n';
}

function extractJsNumber(jsOrNum: string): string | null {
  const m = jsOrNum.trim().match(/^(?:js)?(\d+)$/i);
  return m ? m[1] : null;
}

/**
 * Generates the exact Star Citizen in-game console command to swap two joystick device indices.
 * Example: formatResortDevicesCommand('js1', 'js2') -> 'pp_resortdevices joystick 1 2'
 */
export function formatResortDevicesCommand(jsA: string, jsB: string): string {
  const numA = extractJsNumber(jsA) || '1';
  const numB = extractJsNumber(jsB) || '2';
  return `pp_resortdevices joystick ${numA} ${numB}`;
}

export interface SwapJoystickInstancesResult {
  rigSlots: RigSlot[];
  bindings: Binding[];
  rawXml?: string;
  consoleCommand: string;
}

/**
 * Swaps two joystick instance numbers (e.g. js1 <-> js2) across rigSlots, bindings,
 * and (when provided) the underlying raw XML's `<options type="joystick">`, `<devices>`,
 * and `<rebind>` tags so curves and inversions stay attached to the physical stick.
 */
export function swapJoystickInstances(
  rigSlots: RigSlot[],
  bindings: Binding[],
  jsA: string,
  jsB: string,
  originalRawXml?: string
): SwapJoystickInstancesResult {
  const numA = extractJsNumber(jsA);
  const numB = extractJsNumber(jsB);
  const consoleCommand = formatResortDevicesCommand(jsA, jsB);

  if (!numA || !numB || numA === numB) {
    return {
      rigSlots: rigSlots.map((s) => ({ ...s })),
      bindings: bindings.map((b) => ({ ...b })),
      rawXml: originalRawXml,
      consoleCommand,
    };
  }

  const slotA = `js${numA}`;
  const slotB = `js${numB}`;

  const nextSlots = rigSlots.map((s) => {
    if (s.js === slotA) return { ...s, js: slotB };
    if (s.js === slotB) return { ...s, js: slotA };
    return { ...s };
  });

  const swapRawPrefix = (raw: string | undefined, fromJs: string, toJs: string): string | undefined => {
    if (!raw) return raw;
    if (raw.startsWith(`${fromJs}_`)) return `${toJs}_${raw.slice(fromJs.length + 1)}`;
    return raw;
  };

  const nextBindings = bindings.map((b) => {
    if (b.js === slotA) {
      return { ...b, js: slotB, rawCtrl: swapRawPrefix(b.rawCtrl, slotA, slotB) };
    }
    if (b.js === slotB) {
      return { ...b, js: slotA, rawCtrl: swapRawPrefix(b.rawCtrl, slotB, slotA) };
    }
    return { ...b };
  });

  let nextRawXml = originalRawXml;
  if (originalRawXml && originalRawXml.includes('<ActionMaps')) {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(originalRawXml, 'application/xml');
      if (!doc.querySelector('parsererror')) {
        const root = doc.documentElement;
        for (const opt of Array.from(root.querySelectorAll('options[type="joystick"]'))) {
          const inst = opt.getAttribute('instance');
          if (inst === numA) opt.setAttribute('instance', numB);
          else if (inst === numB) opt.setAttribute('instance', numA);
        }
        for (const dev of Array.from(root.querySelectorAll('CustomisationUIHeader > devices > joystick'))) {
          const inst = dev.getAttribute('instance');
          if (inst === numA) dev.setAttribute('instance', numB);
          else if (inst === numB) dev.setAttribute('instance', numA);
        }
        for (const rb of Array.from(root.querySelectorAll('actionmap > action > rebind'))) {
          const inp = rb.getAttribute('input') || '';
          if (inp.startsWith(`${slotA}_`)) {
            rb.setAttribute('input', `${slotB}_${inp.slice(slotA.length + 1)}`);
          } else if (inp.startsWith(`${slotB}_`)) {
            rb.setAttribute('input', `${slotA}_${inp.slice(slotB.length + 1)}`);
          }
        }
        nextRawXml = prettyFormatXml(new XMLSerializer().serializeToString(doc));
      }
    } catch {
      // keep originalRawXml if XML parsing fails
    }
  }

  return {
    rigSlots: nextSlots,
    bindings: nextBindings,
    rawXml: nextRawXml,
    consoleCommand,
  };
}

export interface ConflictDetectionOptions {
  includeDefaults?: boolean;
}

const EXCLUSIVE_CONTEXT_BY_ACTIONMAP: Record<string, string> = {
  zero_gravity_eva: 'eva',
  vehicle_driver: 'ground_vehicle',
  vehicle_general: 'ground_vehicle',
  player: 'fps',
  turret_movement: 'turret',
  turret_advanced: 'turret',
  spaceship_mining: 'mining',
  spaceship_salvage: 'salvage',
  spaceship_missiles: 'missile',
  spaceship_scanning: 'scan',
  spaceship_quantum: 'quantum',
};

function normalizeActivationSignature(b: Binding): { key: string; label: string } {
  const mode = (b.activationMode || '').trim().toLowerCase();
  const taps = b.multiTap !== undefined && b.multiTap > 1 ? Math.floor(b.multiTap) : 1;
  if (mode) {
    return {
      key: `${mode}:${taps}`,
      label: taps > 1 && mode !== 'double_tap' ? `${mode} (${taps}x)` : mode,
    };
  }
  if (taps > 1) {
    return { key: `double_tap:${taps}`, label: taps === 2 ? 'double_tap' : `multi_tap (${taps}x)` };
  }
  return { key: 'press:1', label: 'press' };
}

function isBuiltInTapHoldSiblingPair(a: Binding, b: Binding): boolean {
  if (a.actionMap !== b.actionMap) return false;
  const pair = [a.action, b.action].sort();
  // Star Citizen natively distinguishes tap (_increase/_decrease) vs hold (_max/_min) on engineering power pips
  if (
    pair[0].endsWith('_increase') &&
    pair[1] === `${pair[0].slice(0, -'_increase'.length)}_max`
  ) {
    return true;
  }
  if (
    pair[0].endsWith('_decrease') &&
    pair[1] === `${pair[0].slice(0, -'_decrease'.length)}_min`
  ) {
    return true;
  }
  return false;
}

function areBindingsInConflictingMode(a: Binding, b: Binding): { conflicts: boolean; modeLabel: string } {
  // Exact duplicate action on the same input/activation always conflicts
  if (a.actionMap === b.actionMap && a.action === b.action) {
    return { conflicts: true, modeLabel: a.mode || 'General' };
  }

  // Built-in SC tap/hold sibling actions (e.g. Weapons Power + and Weapons Power MAX)
  if (isBuiltInTapHoldSiblingPair(a, b)) {
    return { conflicts: false, modeLabel: '' };
  }

  // Mutually exclusive gameplay contexts (e.g. EVA vs Ground Vehicle vs FPS vs Turret vs Mining vs Salvage)
  const ctxA = EXCLUSIVE_CONTEXT_BY_ACTIONMAP[a.actionMap];
  const ctxB = EXCLUSIVE_CONTEXT_BY_ACTIONMAP[b.actionMap];
  if (ctxA && ctxB && ctxA !== ctxB) {
    return { conflicts: false, modeLabel: '' };
  }

  const modeA = (a.mode || 'General').trim();
  const modeB = (b.mode || 'General').trim();
  const normA = modeA.toLowerCase();
  const normB = modeB.toLowerCase();

  if (normA === normB) {
    return { conflicts: true, modeLabel: modeA };
  }

  // If one binding is active across all ship modes ('All'), it collides with Flight/Combat/General
  // (but NOT with exclusive non-ship contexts like FPS/EVA/Ground Vehicle/Turret)
  const shipModes = new Set(['flight', 'combat', 'general', 'all']);
  if ((normA === 'all' && shipModes.has(normB) && !ctxB) || (normB === 'all' && shipModes.has(normA) && !ctxA)) {
    return { conflicts: true, modeLabel: normA === 'all' ? modeB : modeA };
  }

  return { conflicts: false, modeLabel: '' };
}

/**
 * Detects identical hardware inputs bound to conflicting Star Citizen actions in the same mode
 * and activation mode (e.g. two Flight actions on js1_button3 press).
 * Distinct modes (Flight vs Mining vs Turret), distinct modifiers (button4 vs rctrl+button4),
 * distinct activation modes (press vs hold vs double_tap), and explicit unbinds do NOT conflict.
 */
export function detectBindingConflicts(
  bindings: Binding[],
  options: ConflictDetectionOptions = {}
): BindingConflict[] {
  const includeDefaults = options.includeDefaults === true;

  // Bucket by exact formatted input + normalized activation signature
  const buckets = new Map<
    string,
    { js: string; ctrl: string; input: string; activationKey: string; activationLabel: string; items: Binding[] }
  >();

  for (const b of bindings) {
    if (b.unbind || b.ctrl === UNBIND_CTRL || b.ctrl.startsWith('ghub_')) continue;
    if (!includeDefaults && b.isDefault) continue;
    const input = formatBindingInput(b);
    if (!input) continue;

    const act = normalizeActivationSignature(b);
    const bucketKey = `${input}::${act.key}`;
    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = {
        js: b.js,
        ctrl: b.ctrl,
        input,
        activationKey: act.key,
        activationLabel: act.label,
        items: [],
      };
      buckets.set(bucketKey, bucket);
    }
    bucket.items.push(b);
  }

  const conflicts: BindingConflict[] = [];

  for (const bucket of buckets.values()) {
    if (bucket.items.length < 2) continue;

    // Group conflicting items by mode label within this input+activation bucket
    const modeGroups = new Map<string, { items: Set<Binding>; sameActionMap: boolean; exactDupe: boolean }>();

    for (let i = 0; i < bucket.items.length; i++) {
      for (let j = i + 1; j < bucket.items.length; j++) {
        const a = bucket.items[i];
        const b = bucket.items[j];
        const check = areBindingsInConflictingMode(a, b);
        if (!check.conflicts) continue;

        const key = check.modeLabel.toLowerCase();
        let grp = modeGroups.get(key);
        if (!grp) {
          grp = { items: new Set<Binding>(), sameActionMap: false, exactDupe: false };
          modeGroups.set(key, grp);
        }
        grp.items.add(a);
        grp.items.add(b);
        if (a.actionMap === b.actionMap && a.action === b.action) {
          grp.exactDupe = true;
        } else if (a.actionMap === b.actionMap) {
          grp.sameActionMap = true;
        }
      }
    }

    for (const [modeKey, grp] of modeGroups.entries()) {
      const list = Array.from(grp.items);
      const displayMode = list.find((x) => x.mode.toLowerCase() === modeKey)?.mode || list[0].mode || 'General';
      const actionNames = list.map((x) => x.name).join(' & ');
      const severity: 'error' | 'warning' = grp.sameActionMap ? 'error' : 'warning';
      const reason = grp.exactDupe
        ? `Duplicate binding on ${bucket.input} (${bucket.activationLabel}): ${actionNames}`
        : `Multiple ${displayMode} actions share ${bucket.input} (${bucket.activationLabel}): ${actionNames}`;

      conflicts.push({
        id: `${bucket.input}::${bucket.activationKey}::${modeKey}`,
        js: bucket.js,
        ctrl: bucket.ctrl,
        input: bucket.input,
        mode: displayMode,
        activationMode: bucket.activationLabel,
        severity,
        reason,
        bindings: list,
      });
    }
  }

  return conflicts;
}

export function getConflictsForControl(
  conflicts: BindingConflict[],
  js: string,
  ctrl: string
): BindingConflict[] {
  return conflicts.filter(
    (c) => c.js === js && (c.ctrl === ctrl || c.bindings.some((b) => b.ctrl === ctrl || b.rawCtrl === ctrl))
  );
}

export function validateScExport(
  bindings: Binding[],
  rigSlots: RigSlot[],
  opts: ExportScXmlOptions
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const slotSet = new Set(rigSlots.map((s) => s.js));

  if (opts.target === 'active_game' && opts.profileName !== 'default') {
    issues.push({
      level: 'info',
      message: 'Active LIVE/PTU actionmaps.xml automatically enforces profileName="default".',
    });
  }

  if (opts.target === 'mapping_export' && !/^[A-Za-z0-9._-]+$/.test(opts.profileName.trim())) {
    issues.push({
      level: 'warning',
      message: 'Profile name contains spaces or special characters; filename will be sanitized for Star Citizen.',
    });
  }

  // Check duplicate exact (actionMap, action, input, activationMode, multiTap)
  const seen = new Set<string>();
  let dupes = 0;
  let orphanSlots = 0;
  let customCount = 0;

  for (const b of bindings) {
    if ((b.isDefault && !b.unbind) || b.ctrl.startsWith('ghub_')) continue;
    customCount++;
    if (!slotSet.has(b.js)) orphanSlots++;
    const inp = formatBindingInput(b);
    if (!inp) continue;
    const key = `${b.actionMap}::${b.action}::${inp}::${b.activationMode || ''}::${b.multiTap ?? ''}`;
    if (seen.has(key)) dupes++;
    seen.add(key);
  }

  if (customCount === 0) {
    issues.push({
      level: 'warning',
      message: 'No custom bindings are present in this export.',
    });
  }
  if (dupes > 0) {
    issues.push({
      level: 'warning',
      message: `${dupes} duplicate input/action pair(s) will be automatically deduplicated on export.`,
    });
  }
  if (orphanSlots > 0) {
    issues.push({
      level: 'warning',
      message: `${orphanSlots} binding(s) reference a device slot not currently in your active Hardware Rig.`,
    });
  }

  const conflicts = detectBindingConflicts(bindings);
  const errorConflicts = conflicts.filter((c) => c.severity === 'error');
  if (errorConflicts.length > 0) {
    issues.push({
      level: 'warning',
      message: `${errorConflicts.length} same-mode input conflict(s) detected — review highlighted buttons before flying.`,
    });
  }

  return issues;
}
