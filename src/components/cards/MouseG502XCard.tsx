import React, { useMemo, useState } from 'react';
import type { Binding, DeviceTemplate, RigSlot } from '../../types/cockpit';
import { useCockpitStore } from '../../store/useCockpitStore';
import { G502X_SVG } from '../../core/g502xSvg';
import { DeviceCardFrame } from './DeviceCardFrame';
import { ControlNode } from './StickCard';
import { KB_MODES, matchesInputMode } from '../../core/keyboardLayout';

const GENERIC_MOUSE_SVG = `<svg viewBox="0 0 180 280" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:100%;display:block;filter:drop-shadow(0 10px 18px rgba(0,0,0,0.65));">
  <defs>
    <linearGradient id="genMouseBody" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#222a3a"/>
      <stop offset="60%" stop-color="#141a26"/>
      <stop offset="100%" stop-color="#0a0e17"/>
    </linearGradient>
    <linearGradient id="genMouseBtn" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#2b364d"/>
      <stop offset="100%" stop-color="#171f2e"/>
    </linearGradient>
  </defs>
  <rect x="34" y="16" width="112" height="248" rx="54" fill="url(#genMouseBody)" stroke="#3b4d6d" stroke-width="2"/>
  <path d="M40,86 C40,36 62,22 86,20 L86,104 L40,104 Z" fill="url(#genMouseBtn)" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="1.4"/>
  <path d="M94,20 C118,22 140,36 140,86 L140,104 L94,104 Z" fill="url(#genMouseBtn)" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="1.4"/>
  <rect x="83" y="42" width="14" height="40" rx="6" fill="#0f172a" stroke="#38bdf8" stroke-width="1.5"/>
  <line x1="86" y1="52" x2="94" y2="52" stroke="#38bdf8" stroke-width="1" stroke-opacity="0.6"/>
  <line x1="86" y1="60" x2="94" y2="60" stroke="#38bdf8" stroke-width="1" stroke-opacity="0.6"/>
  <line x1="86" y1="68" x2="94" y2="68" stroke="#38bdf8" stroke-width="1" stroke-opacity="0.6"/>
  <rect x="29" y="106" width="9" height="28" rx="3" fill="#1d4ed8" fill-opacity="0.7" stroke="#60a5fa" stroke-width="1.2"/>
  <rect x="29" y="138" width="9" height="28" rx="3" fill="#1d4ed8" fill-opacity="0.55" stroke="#60a5fa" stroke-width="1.2"/>
  <text x="90" y="232" text-anchor="middle" fill="#64748b" font-size="9" font-weight="800" font-family="Segoe UI, sans-serif">5-BTN MOUSE</text>
</svg>`;

export const MouseG502XCard: React.FC<{ slot: RigSlot; tmpl: DeviceTemplate }> = ({ slot, tmpl }) => {
  const { bindings, selectedKey, kbModeFilter, setKbModeFilter, liveKbmActiveKeys } = useCockpitStore();
  const [hlGroup, setHlGroup] = useState<string | null>(null);

  const byCtrl = useMemo(() => {
    const m = new Map<string, Binding[]>();
    for (const b of bindings) {
      if (b.js !== slot.js || b.unbind) continue;
      if (!matchesInputMode(b, kbModeFilter)) continue;
      if (!m.has(b.ctrl)) m.set(b.ctrl, []);
      m.get(b.ctrl)!.push(b);
    }
    return m;
  }, [bindings, slot.js, kbModeFilter]);

  const groups = [...(tmpl.outerGroups || []), ...(tmpl.innerGroups || [])];
  const mouseSvg = tmpl.id === 'logitech_g502x' ? G502X_SVG : GENERIC_MOUSE_SVG;

  return (
    <DeviceCardFrame slot={slot} tmpl={tmpl}>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', padding: '8px 10px 0' }}>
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
      <div className="mouse-grid">
        <div className="mouse-svg-wrap">
          <div dangerouslySetInnerHTML={{ __html: mouseSvg }} style={{ width: '100%', height: '100%' }} />
          {(tmpl.pins || []).map((p) => {
            const grp = groups.find((g) => g.id === (p.groupId || p.id));
            const hasSel = Boolean(grp?.controls.some((c) => selectedKey === `${slot.js}_${c.ctrl}`));
            const hasLive = Boolean(grp?.controls.some((c) => liveKbmActiveKeys.includes(`${slot.js}_${c.ctrl}`)));
            const isAct = hasSel || hasLive || hlGroup === (p.groupId || p.id);
            return (
              <div
                key={p.id}
                className={`hotspot ${hasLive ? 'pulse-pin' : isAct ? 'active-pin' : ''}`}
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
                onMouseEnter={() => setHlGroup(p.groupId || p.id)}
                onMouseLeave={() => setHlGroup(null)}
                title={p.label}
              >
                <span className={`hotspot-label ${p.x > 55 ? 'flip-left' : ''}`}>{p.label}</span>
              </div>
            );
          })}
        </div>

        <div className="ctrl-stack">
          {(tmpl.axes || []).length > 0 && (
            <div className="ctrl-group">
              <div className="ctrl-group-title">Mouse Movement (Look / Pitch / Yaw)</div>
              <div className="ctrl-row2">
                {(tmpl.axes || []).map((a) => (
                  <ControlNode
                    key={a.ctrl}
                    js={slot.js}
                    ctrl={a.ctrl}
                    label={a.label}
                    bindings={byCtrl.get(a.ctrl) || []}
                  />
                ))}
              </div>
            </div>
          )}
          {groups.map((g) => (
            <div
              key={g.id}
              className={`ctrl-group ${hlGroup === g.id ? 'group-hl' : ''}`}
              onMouseEnter={() => setHlGroup(g.id)}
              onMouseLeave={() => setHlGroup(null)}
            >
              <div className="ctrl-group-title">{g.title}</div>
              <div className="ctrl-row2">
                {g.controls.map((c) => (
                  <ControlNode
                    key={c.ctrl}
                    js={slot.js}
                    ctrl={c.ctrl}
                    label={c.label}
                    bindings={byCtrl.get(c.ctrl) || []}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </DeviceCardFrame>
  );
};
