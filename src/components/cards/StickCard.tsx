import React, { useMemo, useState } from 'react';
import type { Binding, DeviceControl, DeviceGroup, DeviceTemplate, RigSlot } from '../../types/cockpit';
import { getCachedConflicts, resolveLearnedCtrl, useCockpitStore } from '../../store/useCockpitStore';
import { getConflictsForControl } from '../../core/scXml';
import { HoverTooltip, type TooltipAnchorRect } from '../HoverTooltip';
import { DeviceCardFrame } from './DeviceCardFrame';

export function shortActionLabel(name: string, density: 'compact' | 'full'): string {
  if (density === 'full') return name;
  return name
    .replace(/^Weapon Group (\d)/i, 'Wpn Grp $1')
    .replace(/^Countermeasure /i, 'CM ')
    .replace(/^Master Mode /i, 'MM ')
    .replace(/^Cycle Hostile /i, 'Hostile ')
    .replace(/^Pin Selected Target\s*\(Slot\s*(\d)\)/i, 'Pin #$1');
}

const ANALOG_AXIS_CTRLS = new Set(['x', 'y', 'z', 'rotx', 'roty', 'rotz', 'slider1', 'slider2']);

function getActivationBadge(b: Binding): { text: string; cls: string } | null {
  if (b.unbind) return { text: 'UNBIND', cls: 'unbind' };
  if (b.activationMode === 'double_tap' || (b.multiTap && b.multiTap >= 2)) {
    return { text: '2×', cls: 'double_tap' };
  }
  if (b.activationMode === 'hold' || b.activationMode === 'delayed_hold' || b.activationMode === 'hold_toggle') {
    return { text: 'HOLD', cls: 'hold' };
  }
  return null;
}

export const ControlNode: React.FC<{
  js: string;
  ctrl: string;
  label: string;
  bindings: Binding[];
  guardedLift?: boolean;
  verified?: boolean;
  isLearned?: boolean;
  deviceCustomized?: boolean;
  onHover?: (on: boolean) => void;
}> = ({ js, ctrl, label, bindings, guardedLift, verified, isLearned, deviceCustomized, onHover }) => {
  const {
    bindings: allBindings,
    selectedKey,
    searchQuery,
    categoryFilter,
    showConflictsOnly,
    labelDensity,
    selectControl,
    openEditorForControl,
  } = useCockpitStore();

  const key = `${js}_${ctrl}`;
  const isAnalogAxis = ANALOG_AXIS_CTRLS.has(ctrl);
  const isLivePressed = useCockpitStore(
    (s) => s.liveActiveKeys.includes(key) || s.liveKbmActiveKeys.includes(key)
  );
  const isSeenLive = useCockpitStore((s) => Boolean(s.seenLiveKeys[key]));
  const liveUsbEnabled = useCockpitStore((s) => s.liveUsbEnabled);
  const liveAxisVal = useCockpitStore((s) => (isAnalogAxis ? s.liveAxisValues[key] : undefined));
  const liveUsbBackend = useCockpitStore((s) => s.liveUsbBackend);
  const showUnverified = Boolean(deviceCustomized) && verified === false && !isLearned && !isSeenLive;
  const isSelected = selectedKey === key;
  const q = searchQuery.trim().toLowerCase();
  const [hoverAnchor, setHoverAnchor] = useState<TooltipAnchorRect | null>(null);
  const btnNumMatch = /^button(\d+)$/i.exec(ctrl);
  const isOver32BtnInWeb =
    liveUsbBackend === 'web_gamepad' && btnNumMatch !== null && parseInt(btnNumMatch[1], 10) > 32;

  const nodeConflicts = useMemo(
    () => getConflictsForControl(getCachedConflicts(allBindings), js, ctrl),
    [allBindings, js, ctrl]
  );
  const hasConflict = nodeConflicts.length > 0;

  const matchesSearch =
    !q ||
    label.toLowerCase().includes(q) ||
    ctrl.toLowerCase().includes(q) ||
    bindings.some(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.action.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q)
    );
  const matchesCat = categoryFilter === 'All' || bindings.some((b) => b.category === categoryFilter);
  const hasFilter = Boolean(q) || categoryFilter !== 'All' || showConflictsOnly;
  const matched = showConflictsOnly
    ? hasConflict && matchesSearch && matchesCat
    : hasFilter && matchesSearch && matchesCat && bindings.length > 0;
  const dimmed = hasFilter && !matched;

  const isGhub = ctrl.startsWith('ghub_');
  const allDefault = bindings.length > 0 && (js === 'kb1' || js === 'mouse1') && bindings.every((b) => b.isDefault);

  const cls = [
    'node',
    bindings.length === 0 ? 'unbound' : '',
    guardedLift ? 'guarded-lift' : '',
    hasConflict ? 'conflict' : '',
    isSelected ? 'selected' : '',
    isLivePressed ? 'live-pressed' : '',
    matched ? 'matched' : '',
    dimmed ? 'dimmed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <div
        className={cls}
        onClick={(e) => {
          if (e.detail > 1) return; // Never deselect on 2nd click of dblclick
          selectControl(js, ctrl, false);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          openEditorForControl(js, ctrl);
        }}
        onMouseEnter={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHoverAnchor({
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          });
          onHover?.(true);
        }}
        onMouseLeave={() => {
          setHoverAnchor(null);
          onHover?.(false);
        }}
      >
        <div className="node-top">
          <span>{label}</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            {showUnverified && (
              <span className="unverified-tag" title="Unverified button number — test with Live Input or Learn">
                ⚠
              </span>
            )}
            {guardedLift && <span className="guarded-tag">GUARD</span>}
            {hasConflict && <span className="conflict-badge">⚠️</span>}
            {isGhub ? (
              <span className="ghub-tag">G HUB</span>
            ) : allDefault ? (
              <span className="def-tag">DEF</span>
            ) : (
              <span className="node-btn-id">{ctrl.replace('button', 'B').replace('mouse', 'M').replace('mwheel_', 'W-')}</span>
            )}
          </span>
        </div>
        <div>
          {bindings.length === 0 ? (
            <div className="act-line" style={{ color: 'var(--muted)', fontSize: 10, fontWeight: 500 }}>
              Unbound
            </div>
          ) : (
            <>
              {bindings.slice(0, 2).map((b, idx) => {
                const badge = getActivationBadge(b);
                return (
                  <div className="act-line" key={`${b.actionMap}_${b.action}_${idx}`}>
                    <span className={`dot cat-${b.category}`} />
                    <span className="act-txt">{shortActionLabel(b.name, labelDensity)}</span>
                    {badge && <span className={`act-mode-tag ${badge.cls}`}>{badge.text}</span>}
                  </div>
                );
              })}
              {bindings.length > 2 && <span className="more-binds-pill">+{bindings.length - 2} more</span>}
            </>
          )}
        </div>
        {isAnalogAxis && liveUsbEnabled && liveAxisVal !== undefined && (() => {
          const clamped = Math.max(-100, Math.min(100, liveAxisVal));
          const leftPct = clamped < 0 ? 50 + clamped / 2 : 50;
          const widthPct = Math.abs(clamped) / 2;
          const formatted = clamped > 0 ? `+${clamped}` : `${clamped}`;
          return (
            <div className="axis-meter" aria-label={`Live axis value ${formatted}`}>
              <div className="axis-meter-labels">
                <span>-100</span>
                <span className={`axis-meter-val ${Math.abs(clamped) >= 5 ? 'active' : ''}`}>{formatted}</span>
                <span>+100</span>
              </div>
              <div className="axis-meter-track">
                <div className="axis-meter-zero" />
                {widthPct > 0 && (
                  <div
                    className="axis-meter-fill"
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  />
                )}
              </div>
            </div>
          );
        })()}
      </div>

      <HoverTooltip anchor={hoverAnchor}>
        <div className="hud-tooltip-hdr">
          <span className="hud-tooltip-title">{label}</span>
          <span className="js-badge">{key}</span>
        </div>
        {bindings.length === 0 ? (
          <div className="hud-tooltip-meta">Unbound — click to select, double-click to edit.</div>
        ) : (
          <div className="hud-tooltip-list">
            {bindings.map((b, idx) => {
              const badge = getActivationBadge(b);
              return (
                <div key={`${b.actionMap}_${b.action}_${idx}`} className="hud-tooltip-row">
                  <span className={`dot cat-${b.category}`} style={{ marginTop: 4 }} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                      <span>{b.name}</span>
                      {badge && <span className={`act-mode-tag ${badge.cls}`}>{badge.text}</span>}
                    </div>
                    <div className="hud-tooltip-meta">
                      {b.category} • {b.mode}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {isGhub && (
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
        {showUnverified && (
          <div
            style={{
              marginTop: 6,
              padding: '5px 7px',
              borderRadius: 6,
              background: 'rgba(245, 158, 11, 0.14)',
              border: '1px solid rgba(245, 158, 11, 0.45)',
              color: '#fde68a',
              fontSize: 10.5,
              lineHeight: 1.35,
            }}
          >
            ⚠ unverified — test with Live Input or double-click and use <b>🎯 Learn</b> to record its real button number.
          </div>
        )}
        {isOver32BtnInWeb && (
          <div
            style={{
              marginTop: 6,
              padding: '5px 7px',
              borderRadius: 6,
              background: 'rgba(245, 158, 11, 0.14)',
              border: '1px solid rgba(245, 158, 11, 0.4)',
              color: '#fde68a',
              fontSize: 10.5,
              lineHeight: 1.35,
            }}
          >
            ℹ️ Browser live-press is capped at 32 buttons — install the Windows Desktop App for native 128-button DirectInput 8.
          </div>
        )}
        {hasConflict && (
          <div className="hud-tooltip-conflict">
            ⚠️ {nodeConflicts.map((c) => c.reason).join('; ')}
          </div>
        )}
      </HoverTooltip>
    </>
  );
};

export const StickCard: React.FC<{ slot: RigSlot; tmpl: DeviceTemplate }> = ({ slot, tmpl }) => {
  const { bindings, selectedKey, selectControl, learnedControls, customizedDevices } = useCockpitStore();
  const isDeviceCustomized = Boolean(customizedDevices[tmpl.id]);
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);
  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);

  const byCtrl = useMemo(() => {
    const m = new Map<string, Binding[]>();
    for (const b of bindings) {
      if (b.js !== slot.js || b.unbind) continue;
      if (!m.has(b.ctrl)) m.set(b.ctrl, []);
      m.get(b.ctrl)!.push(b);
    }
    return m;
  }, [bindings, slot.js]);

  const isL = tmpl.side === 'left';
  const imgSrc = tmpl.imageKey ? `./assets/${tmpl.imageKey}.png` : null;

  const renderGroup = (g: DeviceGroup) => {
    const isHl = hoveredGroupId === g.id;
    const renderCtrl = (c: DeviceControl) => {
      const pinId = c.pinId || g.id;
      const effectiveCtrl = resolveLearnedCtrl(learnedControls, tmpl.id, c.ctrl);
      const isLearned = Boolean(learnedControls[tmpl.id]?.[c.ctrl]);
      return (
        <ControlNode
          key={c.ctrl}
          js={slot.js}
          ctrl={effectiveCtrl}
          label={c.label}
          verified={(c as DeviceControl & { verified?: boolean }).verified}
          isLearned={isLearned}
          deviceCustomized={isDeviceCustomized}
          bindings={byCtrl.get(effectiveCtrl) || []}
          onHover={(on) => {
            setHoveredPinId(on ? pinId : null);
            setHoveredGroupId(on ? g.id : null);
          }}
        />
      );
    };

    return (
      <div key={g.id} id={`grp-${slot.js}-${g.id}`} className={`ctrl-group ${isHl ? 'group-hl' : ''}`}>
        <div className="ctrl-group-title">{g.title}</div>
        {g.layout === 'hat' ? (
          <div className="hat-cross">
            {g.controls.map((c) => (
              <div key={c.ctrl} className={c.pos ? `hat-${c.pos}` : ''}>
                {renderCtrl(c)}
              </div>
            ))}
          </div>
        ) : (
          <div className={g.layout === 'row3' ? 'ctrl-row3' : 'ctrl-row2'}>
            {g.controls.map(renderCtrl)}
          </div>
        )}
      </div>
    );
  };

  const outerEls = (tmpl.outerGroups || []).map(renderGroup);
  const innerEls = (tmpl.innerGroups || []).map(renderGroup);

  return (
    <DeviceCardFrame slot={slot} tmpl={tmpl}>
      <div className="stick-grid">
        <div className="stick-col">{isL ? outerEls : innerEls}</div>

        <div className="stick-visual-col">
          {imgSrc ? (
            <div className={`stick-photo-wrap ${tmpl.brand === 'Virpil' ? 'tall' : ''}`}>
              <img src={imgSrc} alt={tmpl.name} />
              {(tmpl.pins || []).map((p) => {
                const mirrorOpt = (tmpl as DeviceTemplate & { mirrorPins?: boolean }).mirrorPins;
                const shouldMirror =
                  mirrorOpt !== undefined
                    ? mirrorOpt
                    : (tmpl.brand === 'Virpil' || tmpl.brand === 'VKB') && !isL;
                const px = shouldMirror ? 100 - p.x : p.x;
                const targetGrpId = p.groupId || p.id;
                const grp = [...(tmpl.outerGroups || []), ...(tmpl.innerGroups || [])].find((g) => g.id === targetGrpId);
                const hasSel = p.ctrl
                  ? selectedKey === `${slot.js}_${p.ctrl}`
                  : Boolean(grp?.controls.some((c) => selectedKey === `${slot.js}_${c.ctrl}`));
                const isActive = hasSel || hoveredPinId === p.id;

                return (
                  <div
                    key={p.id}
                    className={`hotspot ${isActive ? 'active-pin' : ''}`}
                    style={{ left: `${px}%`, top: `${p.y}%` }}
                    onMouseEnter={() => {
                      setHoveredPinId(p.id);
                      setHoveredGroupId(targetGrpId);
                    }}
                    onMouseLeave={() => {
                      setHoveredPinId(null);
                      setHoveredGroupId(null);
                    }}
                    onClick={() => {
                      if (p.ctrl) selectControl(slot.js, p.ctrl, false);
                      document.getElementById(`grp-${slot.js}-${targetGrpId}`)?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'nearest',
                      });
                    }}
                    title={p.label}
                  >
                    <span className={`hotspot-label ${px > 55 ? 'flip-left' : ''}`}>{p.label}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="hardware-fallback-badge">
              <div style={{ fontSize: 30 }}>
                {tmpl.id.toLowerCase().includes('throttle') || tmpl.name.toLowerCase().includes('throttle') ? '🎚️' : '🕹️'}
              </div>
              <div style={{ fontWeight: 800, fontSize: 12, color: '#e0f2fe' }}>{tmpl.shortName}</div>
              <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                {tmpl.brand} • {tmpl.side.toUpperCase()}
              </div>
            </div>
          )}

          <div style={{ width: '100%' }} className="ctrl-stack">
            <div className="ctrl-group-title" style={{ marginBottom: 2 }}>
              {tmpl.id.toLowerCase().includes('throttle') ? 'Throttle & Analog Axes' : 'Axes'}
            </div>
            {(tmpl.axes || []).map((a) => {
              const effectiveCtrl = resolveLearnedCtrl(learnedControls, tmpl.id, a.ctrl);
              const isLearned = Boolean(learnedControls[tmpl.id]?.[a.ctrl]);
              return (
                <ControlNode
                  key={a.ctrl}
                  js={slot.js}
                  ctrl={effectiveCtrl}
                  label={a.label}
                  verified={(a as DeviceControl & { verified?: boolean }).verified}
                  isLearned={isLearned}
                  deviceCustomized={isDeviceCustomized}
                  bindings={byCtrl.get(effectiveCtrl) || []}
                />
              );
            })}
          </div>
        </div>

        <div className="stick-col">{isL ? innerEls : outerEls}</div>
      </div>
    </DeviceCardFrame>
  );
};
