import React, { useMemo, useState } from 'react';
import type { Binding, DeviceTemplate, RigSlot } from '../../types/cockpit';
import { getCachedConflicts, useCockpitStore } from '../../store/useCockpitStore';
import { G915X_ROWS, KB_MODIFIERS, KB_MODES } from '../../core/keyboardLayout';
import { HoverTooltip, type TooltipAnchorRect } from '../HoverTooltip';
import { DeviceCardFrame } from './DeviceCardFrame';

function getModBucket(rawCtrl: string): string {
  if (!rawCtrl.includes('+')) return 'base';
  return rawCtrl.split('+')[0].toLowerCase();
}

function getModColor(mod: string): string {
  const found = KB_MODIFIERS.find((m) => m.id === mod);
  return found ? found.color : '#38bdf8';
}

function matchesKbMode(b: Binding, modeFilter: string): boolean {
  if (modeFilter === 'all') return true;
  const hay = `${b.mode} ${b.category} ${b.actionMap}`.toLowerCase();
  if (modeFilter === 'flight') return hay.includes('flight') || hay.includes('spaceship') || hay.includes('scm') || hay.includes('nav');
  if (modeFilter === 'fps') return hay.includes('fps') || hay.includes('player') || hay.includes('eva') || hay.includes('ground');
  if (modeFilter === 'turret') return hay.includes('turret');
  return true;
}

export const KeyboardG915XCard: React.FC<{ slot: RigSlot; tmpl: DeviceTemplate }> = ({ slot, tmpl }) => {
  const {
    bindings,
    selectedKey,
    searchQuery,
    showConflictsOnly,
    kbModifierFilter,
    kbModeFilter,
    liveKbmActiveKeys,
    setKbModifierFilter,
    setKbModeFilter,
    selectControl,
    openEditorForControl,
  } = useCockpitStore();

  // Map base key id -> all modifier bindings on that physical key
  const byBaseKey = useMemo(() => {
    const m = new Map<string, Binding[]>();
    for (const b of bindings) {
      if (b.js !== slot.js || b.unbind) continue;
      const raw = b.rawCtrl || b.ctrl;
      const base = raw.includes('+') ? raw.split('+')[1] : raw;
      if (!m.has(base)) m.set(base, []);
      m.get(base)!.push(b);
    }
    return m;
  }, [bindings, slot.js]);

  // Conflict lookup by base key on this keyboard
  const conflictBaseKeys = useMemo(() => {
    const set = new Set<string>();
    const all = getCachedConflicts(bindings);
    for (const c of all) {
      if (c.js !== slot.js) continue;
      const base = c.ctrl.includes('+') ? c.ctrl.split('+')[1] : c.ctrl;
      set.add(base);
    }
    return set;
  }, [bindings, slot.js]);

  const q = searchQuery.trim().toLowerCase();
  const [hoveredKey, setHoveredKey] = useState<{
    anchor: TooltipAnchorRect;
    label: string;
    ctrlId: string;
    binds: Binding[];
    hasConflict: boolean;
    ghub?: boolean;
  } | null>(null);
  const hasGhubColumn = tmpl.id === 'logitech_g915x';
  const rows = useMemo(
    () =>
      hasGhubColumn
        ? G915X_ROWS
        : G915X_ROWS.map((row) => row.filter((k) => !k.ghub && k.id !== 'sp4')).filter((row) => row.length > 0),
    [hasGhubColumn]
  );

  return (
    <DeviceCardFrame slot={slot} tmpl={tmpl}>
      <div className="g915x-shell">
        <div className="g915x-rail">
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 10.5, fontWeight: 800, color: '#94a3b8', marginRight: 2 }}>MODIFIERS:</span>
            {KB_MODIFIERS.map((mod) => (
              <button
                key={mod.id}
                className={`chip ${kbModifierFilter === mod.id ? 'active' : ''}`}
                onClick={() => setKbModifierFilter(mod.id)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
              >
                {mod.id !== 'all' && <span className="kb-mod-dot" style={{ background: mod.color }} />}
                {mod.label}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            {KB_MODES.map((m) => (
              <button
                key={m.id}
                className={`chip ${kbModeFilter === m.id ? 'active' : ''}`}
                onClick={() => setKbModeFilter(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="kb-grid">
          {rows.map((row, rIdx) => (
            <div className="kb-row" key={rIdx}>
              {row.map((k) => {
                if (k.spacer) {
                  return <div key={k.id} style={{ flex: k.w || 0.5 }} />;
                }
                const allKeyBinds = byBaseKey.get(k.id) || [];
                const visibleBinds = allKeyBinds.filter((b) => {
                  const mod = getModBucket(b.rawCtrl || b.ctrl);
                  const modOk = kbModifierFilter === 'all' || mod === kbModifierFilter;
                  const modeOk = matchesKbMode(b, kbModeFilter);
                  return modOk && modeOk;
                });

                const activeCtrl =
                  kbModifierFilter !== 'all' && kbModifierFilter !== 'base' && !k.ghub
                    ? `${kbModifierFilter}+${k.id}`
                    : k.id;
                const fullKey = `${slot.js}_${activeCtrl}`;
                const isSel = selectedKey === fullKey || selectedKey === `${slot.js}_${k.id}`;
                const isLiveKey = liveKbmActiveKeys.includes(`${slot.js}_${k.id}`);
                const hasConflict = conflictBaseKeys.has(k.id);
                const searchHit =
                  !q ||
                  k.label.toLowerCase().includes(q) ||
                  visibleBinds.some((b) => b.name.toLowerCase().includes(q) || b.action.toLowerCase().includes(q));
                const dimmed = (Boolean(q) && !searchHit) || (showConflictsOnly && !hasConflict);

                // Distinct modifier dots present on this key
                const modBuckets = Array.from(new Set(visibleBinds.map((b) => getModBucket(b.rawCtrl || b.ctrl))));
                const primary = visibleBinds[0];

                return (
                  <div
                    key={k.id}
                    className={`kb-key ${k.ghub ? 'ghub-key' : ''} ${hasConflict ? 'conflict' : ''} ${isSel ? 'selected' : ''} ${isLiveKey ? 'live-pressed' : ''} ${dimmed ? 'dimmed' : ''}`}
                    style={{ flex: k.w || 1 }}
                    onMouseEnter={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setHoveredKey({
                        anchor: {
                          left: r.left,
                          right: r.right,
                          top: r.top,
                          bottom: r.bottom,
                          width: r.width,
                          height: r.height,
                        },
                        label: k.label,
                        ctrlId: fullKey,
                        binds: visibleBinds,
                        hasConflict,
                        ghub: k.ghub,
                      });
                    }}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={(e) => {
                      if (e.detail > 1) return;
                      selectControl(slot.js, activeCtrl, false);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      openEditorForControl(slot.js, activeCtrl);
                    }}
                  >
                    <div className="kb-key-top">
                      <span>{k.label}</span>
                      <span className="kb-mod-dots">
                        {hasConflict && <span className="kb-mod-dot" style={{ background: '#ef4444' }} />}
                        {modBuckets.map((mb) => (
                          <span key={mb} className="kb-mod-dot" style={{ background: getModColor(mb) }} />
                        ))}
                      </span>
                    </div>
                    <div className="kb-key-act" style={{ color: primary ? '#e2e8f0' : '#475569' }}>
                      {primary ? primary.name.replace(/^\[[^\]]+\]\+\s*/, '') : k.ghub ? 'G HUB' : ''}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <HoverTooltip anchor={hoveredKey?.anchor || null}>
        {hoveredKey && (
          <>
            <div className="hud-tooltip-hdr">
              <span className="hud-tooltip-title">{hoveredKey.label}</span>
              <span className="js-badge">{hoveredKey.ctrlId}</span>
            </div>
            {hoveredKey.binds.length === 0 ? (
              <div className="hud-tooltip-meta">
                {hoveredKey.ghub ? 'G HUB macro key — ' : ''}Unbound — click to select, double-click to bind.
              </div>
            ) : (
              <div className="hud-tooltip-list">
                {hoveredKey.binds.map((b, idx) => {
                  const mod = getModBucket(b.rawCtrl || b.ctrl);
                  const modColor = getModColor(mod);
                  return (
                    <div key={`${b.actionMap}_${b.action}_${idx}`} className="hud-tooltip-row">
                      <span
                        className="hud-tooltip-mod"
                        style={{ color: modColor, borderColor: modColor }}
                      >
                        {mod}
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 700, color: '#f8fafc' }}>
                          {b.name.replace(/^\[[^\]]+\]\+\s*/, '')}
                        </div>
                        <div className="hud-tooltip-meta">
                          {b.category} • {b.mode}
                          {b.activationMode && b.activationMode !== 'press'
                            ? ` • ${b.activationMode === 'double_tap' ? '2× Tap' : b.activationMode}`
                            : ''}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {hoveredKey.ghub && (
              <div
                style={{
                  marginTop: 6,
                  padding: '5px 7px',
                  borderRadius: 6,
                  background: 'rgba(168, 85, 247, 0.16)',
                  border: '1px solid rgba(168, 85, 247, 0.45)',
                  color: '#e9d5ff',
                  fontSize: 10.5,
                  lineHeight: 1.35,
                }}
              >
                Logitech G HUB programmable button — does not send raw Windows/SC input until mapped to a key in G HUB.
              </div>
            )}
            {hoveredKey.hasConflict && (
              <div className="hud-tooltip-conflict">
                ⚠️ Binding conflict detected on this key — double-click to inspect or change activation mode.
              </div>
            )}
          </>
        )}
      </HoverTooltip>
    </DeviceCardFrame>
  );
};
