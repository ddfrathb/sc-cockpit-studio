import React, { useMemo, useState } from 'react';
import type { Binding, DeviceControl, DeviceTemplate, RigSlot } from '../../types/cockpit';
import { useCockpitStore } from '../../store/useCockpitStore';
import { DeviceCardFrame } from './DeviceCardFrame';
import { ControlNode } from './StickCard';

export interface Panel1Zone {
  id: string;
  title: string;
  column: 'left' | 'right';
  layout: 'row2' | 'row3' | 'guarded2' | 'rockers2' | 'toggles6' | 'encoders3';
  controls: DeviceControl[];
}

export const PANEL1_ZONES: Panel1Zone[] = [
  // ==================== LEFT COLUMN ====================
  {
    id: 't12',
    title: 'Guarded Toggles (T1 / T2)',
    column: 'left',
    layout: 'guarded2',
    controls: [
      { ctrl: 'button14', label: '▲ T1 Up (Armed)' },
      { ctrl: 'button13', label: '▼ T1 Safe' },
      { ctrl: 'button16', label: '▲ T2 Up (Armed)' },
      { ctrl: 'button15', label: '▼ T2 Safe' },
    ],
  },
  {
    id: 't34',
    title: 'Upper Rockers (T3 / T4)',
    column: 'left',
    layout: 'rockers2',
    controls: [
      { ctrl: 'button17', label: '◀ T3 Left' },
      { ctrl: 'button18', label: '▶ T3 Right' },
      { ctrl: 'button19', label: '◀ T4 Left' },
      { ctrl: 'button20', label: '▶ T4 Right' },
    ],
  },
  {
    id: 'b16',
    title: 'LED Pushbuttons (B1–B6)',
    column: 'left',
    layout: 'row2',
    controls: [
      { ctrl: 'button1', label: 'B1' },
      { ctrl: 'button2', label: 'B2' },
      { ctrl: 'button3', label: 'B3' },
      { ctrl: 'button4', label: 'B4' },
      { ctrl: 'button5', label: 'B5' },
      { ctrl: 'button6', label: 'B6' },
    ],
  },

  // ==================== RIGHT COLUMN ====================
  {
    id: 'b712',
    title: 'LED Pushbuttons (B7–B12)',
    column: 'right',
    layout: 'row3',
    controls: [
      { ctrl: 'button7', label: 'B7' },
      { ctrl: 'button8', label: 'B8' },
      { ctrl: 'button9', label: 'B9' },
      { ctrl: 'button10', label: 'B10' },
      { ctrl: 'button11', label: 'B11' },
      { ctrl: 'button12', label: 'B12' },
    ],
  },
  {
    id: 'dials',
    title: 'Analog Dials (A1 / A2)',
    column: 'right',
    layout: 'row2',
    controls: [
      { ctrl: 'slider1', label: 'A1 Dial' },
      { ctrl: 'slider2', label: 'A2 Dial' },
    ],
  },
  {
    id: 't510',
    title: 'Lower Metal Toggles (T5–T10)',
    column: 'right',
    layout: 'toggles6',
    controls: [
      { ctrl: 'button22', label: '▲ T5 Up' },
      { ctrl: 'button21', label: '▼ T5 Dn' },
      { ctrl: 'button24', label: '▲ T6 Up' },
      { ctrl: 'button23', label: '▼ T6 Dn' },
      { ctrl: 'button26', label: '▲ T7 Up' },
      { ctrl: 'button25', label: '▼ T7 Dn' },
      { ctrl: 'button28', label: '▲ T8 Up' },
      { ctrl: 'button27', label: '▼ T8 Dn' },
      { ctrl: 'button30', label: '▲ T9 Up' },
      { ctrl: 'button29', label: '▼ T9 Dn' },
      { ctrl: 'button32', label: '▲ T10 Up' },
      { ctrl: 'button31', label: '▼ T10 Dn' },
    ],
  },
  {
    id: 'enc',
    title: 'Bottom Rotary Encoders (E1–E3)',
    column: 'right',
    layout: 'encoders3',
    controls: [
      { ctrl: 'button35', label: '↻ E1 CW' },
      { ctrl: 'button34', label: '↺ E1 CCW' },
      { ctrl: 'button33', label: '● E1 Press' },
      { ctrl: 'button38', label: '↻ E2 CW' },
      { ctrl: 'button37', label: '↺ E2 CCW' },
      { ctrl: 'button36', label: '● E2 Press' },
      { ctrl: 'button41', label: '↻ E3 CW' },
      { ctrl: 'button40', label: '↺ E3 CCW' },
      { ctrl: 'button39', label: '● E3 Press' },
    ],
  },
];

export const Panel1Card: React.FC<{ slot: RigSlot; tmpl: DeviceTemplate }> = ({ slot, tmpl }) => {
  const { bindings, selectedKey } = useCockpitStore();
  const [showPhoto, setShowPhoto] = useState(false);
  const [hlZone, setHlZone] = useState<string | null>(null);

  const byCtrl = useMemo(() => {
    const m = new Map<string, Binding[]>();
    for (const b of bindings) {
      if (b.js !== slot.js || b.unbind) continue;
      if (!m.has(b.ctrl)) m.set(b.ctrl, []);
      m.get(b.ctrl)!.push(b);
    }
    return m;
  }, [bindings, slot.js]);

  const leftZones = PANEL1_ZONES.filter((z) => z.column === 'left');
  const rightZones = PANEL1_ZONES.filter((z) => z.column === 'right');

  const renderZoneControls = (z: Panel1Zone) => {
    if (z.layout === 'guarded2') {
      // Side-by-side T1 | T2 stacks (Up Armed over Safe)
      const pairs: [DeviceControl, DeviceControl][] = [];
      for (let i = 0; i < z.controls.length; i += 2) {
        pairs.push([z.controls[i], z.controls[i + 1]]);
      }
      return (
        <div className="ctrl-row2" style={{ gap: 6 }}>
          {pairs.map(([up, dn]) => (
            <div key={up.ctrl} className="ctrl-stack" style={{ gap: 4 }}>
              <ControlNode
                js={slot.js}
                ctrl={up.ctrl}
                label={up.label}
                guardedLift
                bindings={byCtrl.get(up.ctrl) || []}
              />
              <ControlNode
                js={slot.js}
                ctrl={dn.ctrl}
                label={dn.label}
                bindings={byCtrl.get(dn.ctrl) || []}
              />
            </div>
          ))}
        </div>
      );
    }

    if (z.layout === 'rockers2') {
      // Side-by-side T3 | T4 columns directly beneath T1 | T2, each with horizontal ◀ Left | ▶ Right pair
      const pairs: [DeviceControl, DeviceControl][] = [];
      for (let i = 0; i < z.controls.length; i += 2) {
        pairs.push([z.controls[i], z.controls[i + 1]]);
      }
      return (
        <div className="ctrl-row2" style={{ gap: 8 }}>
          {pairs.map(([leftCtrl, rightCtrl]) => (
            <div
              key={leftCtrl.ctrl}
              className="ctrl-row2"
              style={{
                gap: 4,
                padding: 4,
                borderRadius: 7,
                background: 'rgba(6, 11, 22, 0.55)',
                border: '1px solid rgba(56, 189, 248, 0.14)',
              }}
            >
              <ControlNode
                js={slot.js}
                ctrl={leftCtrl.ctrl}
                label={leftCtrl.label}
                bindings={byCtrl.get(leftCtrl.ctrl) || []}
              />
              <ControlNode
                js={slot.js}
                ctrl={rightCtrl.ctrl}
                label={rightCtrl.label}
                bindings={byCtrl.get(rightCtrl.ctrl) || []}
              />
            </div>
          ))}
        </div>
      );
    }

    if (z.layout === 'toggles6') {
      // 3 columns × 2 rows of vertical metal toggle pairs (T5–T7 top row, divider, T8–T10 bottom row)
      const pairs: [DeviceControl, DeviceControl][] = [];
      for (let i = 0; i < z.controls.length; i += 2) {
        pairs.push([z.controls[i], z.controls[i + 1]]);
      }
      const topRow = pairs.slice(0, 3);
      const bottomRow = pairs.slice(3, 6);
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="ctrl-row3" style={{ gap: 6 }}>
            {topRow.map(([up, dn]) => (
              <div key={up.ctrl} className="ctrl-stack" style={{ gap: 4 }}>
                <ControlNode js={slot.js} ctrl={up.ctrl} label={up.label} bindings={byCtrl.get(up.ctrl) || []} />
                <ControlNode js={slot.js} ctrl={dn.ctrl} label={dn.label} bindings={byCtrl.get(dn.ctrl) || []} />
              </div>
            ))}
          </div>
          <div style={{ height: 1, background: 'rgba(56, 189, 248, 0.2)', margin: '1px 0' }} />
          <div className="ctrl-row3" style={{ gap: 6 }}>
            {bottomRow.map(([up, dn]) => (
              <div key={up.ctrl} className="ctrl-stack" style={{ gap: 4 }}>
                <ControlNode js={slot.js} ctrl={up.ctrl} label={up.label} bindings={byCtrl.get(up.ctrl) || []} />
                <ControlNode js={slot.js} ctrl={dn.ctrl} label={dn.label} bindings={byCtrl.get(dn.ctrl) || []} />
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (z.layout === 'encoders3') {
      // 3 rotary encoder columns (E1 | E2 | E3), each stacking CW / CCW / Press
      const cols: DeviceControl[][] = [];
      for (let i = 0; i < z.controls.length; i += 3) {
        cols.push(z.controls.slice(i, i + 3));
      }
      return (
        <div className="ctrl-row3" style={{ gap: 6 }}>
          {cols.map((tri, idx) => (
            <div key={idx} className="ctrl-stack" style={{ gap: 4 }}>
              {tri.map((c) => (
                <ControlNode key={c.ctrl} js={slot.js} ctrl={c.ctrl} label={c.label} bindings={byCtrl.get(c.ctrl) || []} />
              ))}
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className={z.layout === 'row3' ? 'ctrl-row3' : 'ctrl-row2'}>
        {z.controls.map((c) => (
          <ControlNode
            key={c.ctrl}
            js={slot.js}
            ctrl={c.ctrl}
            label={c.label}
            bindings={byCtrl.get(c.ctrl) || []}
          />
        ))}
      </div>
    );
  };

  const renderZoneCard = (z: Panel1Zone) => (
    <div
      key={z.id}
      id={`p1-${slot.js}-${z.id}`}
      className={`ctrl-group ${hlZone === z.id ? 'group-hl' : ''}`}
      onMouseEnter={() => setHlZone(z.id)}
      onMouseLeave={() => setHlZone(null)}
    >
      <div className="ctrl-group-title">{z.title}</div>
      {renderZoneControls(z)}
    </div>
  );

  return (
    <DeviceCardFrame
      slot={slot}
      tmpl={tmpl}
      headerExtras={
        <button className="btn btn-sm btn-ghost" onClick={() => setShowPhoto((v) => !v)}>
          {showPhoto ? '🖼️ Hide Photo' : '🖼️ Reference Photo'}
        </button>
      }
    >
      <div className="panel1-body">
        {showPhoto && (
          <div className="panel1-photo-box">
            <div className="panel1-photo-wrap">
              <img src="./assets/panel1.png" alt="VPC Control Panel #1" />
              {(tmpl.pins || []).map((p) => {
                const z = PANEL1_ZONES.find((x) => x.id === p.id);
                const hasSel = Boolean(z?.controls.some((c) => selectedKey === `${slot.js}_${c.ctrl}`));
                const isAct = hasSel || hlZone === p.id;
                return (
                  <div
                    key={p.id}
                    className={`hotspot ${isAct ? 'active-pin' : ''}`}
                    style={{ left: `${p.x}%`, top: `${p.y}%` }}
                    onMouseEnter={() => setHlZone(p.id)}
                    onMouseLeave={() => setHlZone(null)}
                    onClick={() =>
                      document.getElementById(`p1-${slot.js}-${p.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                    }
                    title={p.label}
                  >
                    <span className={`hotspot-label ${p.x > 55 ? 'flip-left' : ''}`}>{p.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* True 2-Column Physical VPC Control Panel #1 Faceplate */}
        <div className="panel1-faceplate">
          <div className="panel1-col">{leftZones.map(renderZoneCard)}</div>
          <div className="panel1-col">{rightZones.map(renderZoneCard)}</div>
        </div>
      </div>
    </DeviceCardFrame>
  );
};
