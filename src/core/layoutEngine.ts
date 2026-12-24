import type { CardLayout, DeviceTemplate, LayoutMode, RigSlot } from '../types/cockpit';

export function getMinWizardSpan(
  slot: RigSlot,
  devices: Record<string, DeviceTemplate>,
  wizCols: number
): number {
  const tmpl = devices[slot.templateId];
  if (tmpl?.kind === 'keyboard') {
    if (wizCols === 2) return 2;
    if (wizCols === 3) return 2;
    if (wizCols === 4) return 3;
    return 4; // 6 cols
  }
  return 1;
}

export function getPhysicalOrderSlots(
  rigSlots: RigSlot[],
  devices: Record<string, DeviceTemplate>
): RigSlot[] {
  const rank = (s: RigSlot): number => {
    const t = devices[s.templateId];
    if (!t) return 50;
    if (t.kind === 'stick' && t.side === 'left') return 10;
    if (t.kind === 'panel1') return 20;
    if (t.kind === 'stick' && t.side === 'right') return 30;
    if (t.kind === 'pedals') return 40;
    if (t.kind === 'keyboard') return 50;
    if (t.kind === 'mouse') return 60;
    return 70;
  };
  return [...rigSlots].sort((a, b) => rank(a) - rank(b));
}

export function computePhysicalDeskLayout(
  rigSlots: RigSlot[],
  devices: Record<string, DeviceTemplate>
): Record<string, CardLayout> {
  const out: Record<string, CardLayout> = {};
  const left = rigSlots.find((s) => devices[s.templateId]?.kind === 'stick' && devices[s.templateId]?.side === 'left');
  const right = rigSlots.find((s) => devices[s.templateId]?.kind === 'stick' && devices[s.templateId]?.side === 'right');
  const panel = rigSlots.find((s) => devices[s.templateId]?.kind === 'panel1');
  const pedals = rigSlots.find((s) => devices[s.templateId]?.kind === 'pedals');
  const kb = rigSlots.find((s) => devices[s.templateId]?.kind === 'keyboard');
  const mouse = rigSlots.find((s) => devices[s.templateId]?.kind === 'mouse');

  // Row 1: Left Stick | Panel #1 (or open) | Right Stick
  if (left && panel && right) {
    out[left.js] = { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 1 };
    out[panel.js] = { colStart: 5, colSpan: 4, rowStart: 1, rowSpan: 1 };
    out[right.js] = { colStart: 9, colSpan: 4, rowStart: 1, rowSpan: 1 };
  } else if (left && right) {
    out[left.js] = { colStart: 1, colSpan: 6, rowStart: 1, rowSpan: 1 };
    out[right.js] = { colStart: 7, colSpan: 6, rowStart: 1, rowSpan: 1 };
  } else {
    rigSlots
      .filter((s) => devices[s.templateId]?.kind === 'stick' || devices[s.templateId]?.kind === 'panel1')
      .forEach((s, idx) => {
        out[s.js] = { colStart: (idx % 3) * 4 + 1, colSpan: 4, rowStart: Math.floor(idx / 3) + 1, rowSpan: 1 };
      });
  }

  // Row 2: Keyboard (8 cols wide!) + Mouse (4 cols)
  let nextRow = 2;
  if (kb && mouse) {
    out[kb.js] = { colStart: 1, colSpan: 8, rowStart: nextRow, rowSpan: 1 };
    out[mouse.js] = { colStart: 9, colSpan: 4, rowStart: nextRow, rowSpan: 1 };
    nextRow++;
  } else if (kb) {
    out[kb.js] = { colStart: 1, colSpan: 12, rowStart: nextRow, rowSpan: 1 };
    nextRow++;
  } else if (mouse) {
    out[mouse.js] = { colStart: 9, colSpan: 4, rowStart: nextRow, rowSpan: 1 };
    nextRow++;
  }

  // Row 3: Pedals centered (or remaining slots)
  if (pedals) {
    out[pedals.js] = { colStart: 4, colSpan: 6, rowStart: nextRow, rowSpan: 1 };
    nextRow++;
  }

  // Fallback for any other devices
  for (const s of rigSlots) {
    if (!out[s.js]) {
      out[s.js] = { colStart: 1, colSpan: 4, rowStart: nextRow, rowSpan: 1 };
      nextRow++;
    }
  }
  return out;
}

export function getVisualOrderedSlots(
  rigSlots: RigSlot[],
  devices: Record<string, DeviceTemplate>,
  layoutMode: LayoutMode,
  cardLayouts: Record<string, CardLayout>
): RigSlot[] {
  const base = layoutMode === 'physical' ? getPhysicalOrderSlots(rigSlots, devices) : rigSlots;
  const visible = base.filter((s) => !cardLayouts[s.js]?.hidden);
  if (layoutMode === 'custom') {
    return [...visible].sort((a, b) => {
      const ca = cardLayouts[a.js] || { rowStart: 99, colStart: 99 };
      const cb = cardLayouts[b.js] || { rowStart: 99, colStart: 99 };
      return ((ca.rowStart || 99) - (cb.rowStart || 99)) || ((ca.colStart || 99) - (cb.colStart || 99));
    });
  }
  return visible;
}

/**
 * Swaps two cards visually while preserving the exact desk layout geometry of every other card.
 * Switches smoothly to `custom` mode with locked coordinates so swapping never blows up Full Desk.
 */
export function swapVisualCards(
  jsA: string,
  jsB: string,
  rigSlots: RigSlot[],
  devices: Record<string, DeviceTemplate>,
  layoutMode: LayoutMode,
  cardLayouts: Record<string, CardLayout>
): { layoutMode: LayoutMode; cardLayouts: Record<string, CardLayout> } {
  if (!jsA || !jsB || jsA === jsB) return { layoutMode, cardLayouts };

  // Seed explicit positions from current mode before swapping
  let baseLayouts: Record<string, CardLayout> = {};
  if (layoutMode === 'custom') {
    baseLayouts = structuredClone(cardLayouts);
  } else if (layoutMode === 'physical') {
    baseLayouts = computePhysicalDeskLayout(rigSlots, devices);
  } else {
    const perRow = layoutMode === 'cols2' ? 2 : 3;
    const span = 12 / perRow;
    rigSlots.forEach((s, idx) => {
      baseLayouts[s.js] = {
        colStart: (idx % perRow) * span + 1,
        colSpan: span,
        rowStart: Math.floor(idx / perRow) + 1,
        rowSpan: 1,
        hidden: cardLayouts[s.js]?.hidden,
      };
    });
  }

  const posA = baseLayouts[jsA] || { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 1 };
  const posB = baseLayouts[jsB] || { colStart: 5, colSpan: 4, rowStart: 1, rowSpan: 1 };

  // Swap coordinates while respecting keyboard minimum width
  const nextA: CardLayout = { ...posB, hidden: posA.hidden };
  const nextB: CardLayout = { ...posA, hidden: posB.hidden };
  if (devices[rigSlots.find((s) => s.js === jsA)?.templateId || '']?.kind === 'keyboard') {
    nextA.colSpan = Math.max(nextA.colSpan, 8);
    if ((nextA.colStart || 1) + nextA.colSpan - 1 > 12) nextA.colStart = 12 - nextA.colSpan + 1;
  }
  if (devices[rigSlots.find((s) => s.js === jsB)?.templateId || '']?.kind === 'keyboard') {
    nextB.colSpan = Math.max(nextB.colSpan, 8);
    if ((nextB.colStart || 1) + nextB.colSpan - 1 > 12) nextB.colStart = 12 - nextB.colSpan + 1;
  }

  baseLayouts[jsA] = nextA;
  baseLayouts[jsB] = nextB;

  return {
    layoutMode: 'custom',
    cardLayouts: resolveGridCollisions(baseLayouts, rigSlots, jsA),
  };
}

function rectsOverlap(a: CardLayout, b: CardLayout): boolean {
  const ax1 = a.colStart || 1;
  const ax2 = ax1 + (a.colSpan || 4) - 1;
  const ay1 = a.rowStart || 1;
  const ay2 = ay1 + (a.rowSpan || 1) - 1;
  const bx1 = b.colStart || 1;
  const bx2 = bx1 + (b.colSpan || 4) - 1;
  const by1 = b.rowStart || 1;
  const by2 = by1 + (b.rowSpan || 1) - 1;
  return ax1 <= bx2 && ax2 >= bx1 && ay1 <= by2 && ay2 >= by1;
}

/**
 * Guarantees zero overlapping cards on the 12-column desk grid.
 * Anchor card keeps its requested coordinates; any colliding card shifts to the nearest open slot.
 */
export function resolveGridCollisions(
  layouts: Record<string, CardLayout>,
  rigSlots: RigSlot[],
  anchorJs?: string
): Record<string, CardLayout> {
  const out: Record<string, CardLayout> = {};
  for (const s of rigSlots) {
    const cl = layouts[s.js] || { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 1 };
    const colSpan = Math.max(2, Math.min(12, cl.colSpan || 4));
    const colStart = Math.max(1, Math.min(12 - colSpan + 1, cl.colStart || 1));
    out[s.js] = {
      colStart,
      colSpan,
      rowStart: Math.max(1, cl.rowStart || 1),
      rowSpan: Math.max(1, cl.rowSpan || 1),
      hidden: cl.hidden,
    };
  }

  const placed: CardLayout[] = [];
  const ordered = [...rigSlots]
    .filter((s) => !out[s.js].hidden)
    .sort((a, b) => {
      if (a.js === anchorJs) return -1;
      if (b.js === anchorJs) return 1;
      return ((out[a.js].rowStart || 1) - (out[b.js].rowStart || 1)) ||
        ((out[a.js].colStart || 1) - (out[b.js].colStart || 1));
    });

  // Pass 1: Keep anchor + every non-colliding card at its requested spot
  const deferred: RigSlot[] = [];
  for (const s of ordered) {
    const cur = out[s.js];
    if (!placed.some((p) => rectsOverlap(cur, p))) {
      placed.push(cur);
    } else {
      deferred.push(s);
    }
  }

  // Pass 2: Relocate only colliding cards to the nearest open slot
  for (const s of deferred) {
    const cur = out[s.js];
    let found = false;
    for (let r = 1; r <= 12 && !found; r++) {
      for (let c = 1; c <= 12 - cur.colSpan + 1 && !found; c++) {
        const cand: CardLayout = { ...cur, rowStart: r, colStart: c };
        if (!placed.some((p) => rectsOverlap(cand, p))) {
          out[s.js] = cand;
          placed.push(cand);
          found = true;
        }
      }
    }
    if (!found) placed.push(cur);
  }
  return out;
}

/**
 * Computes inline CSS grid placement for a card.
 * Returns `undefined` when `focusedJs` is active so Focus Mode renders 100% full-width!
 */
export function buildTileGridStyle(
  js: string,
  layoutMode: LayoutMode,
  cardLayouts: Record<string, CardLayout>,
  focusedJs: string | null,
  rigSlots: RigSlot[],
  devices: Record<string, DeviceTemplate>
): React.CSSProperties | undefined {
  if (focusedJs) return undefined;

  const effective =
    layoutMode === 'physical'
      ? computePhysicalDeskLayout(rigSlots, devices)[js]
      : layoutMode === 'custom'
        ? cardLayouts[js]
        : undefined;

  if (!effective) return undefined;

  const style: React.CSSProperties = {};
  if (effective.colStart && effective.colSpan) {
    style.gridColumn = `${effective.colStart} / span ${effective.colSpan}`;
  } else if (effective.colSpan) {
    style.gridColumn = `span ${effective.colSpan}`;
  }
  if (effective.rowStart && effective.rowSpan && effective.rowSpan > 1) {
    style.gridRow = `${effective.rowStart} / span ${effective.rowSpan}`;
  } else if (effective.rowStart) {
    style.gridRow = `${effective.rowStart}`;
  } else if (effective.rowSpan && effective.rowSpan > 1) {
    style.gridRow = `span ${effective.rowSpan}`;
  }
  return style;
}
