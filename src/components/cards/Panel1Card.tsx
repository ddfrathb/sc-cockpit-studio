import React, { useMemo, useState } from 'react';
import type { Binding, DeviceTemplate, RigSlot } from '../../types/cockpit';
import { useCockpitStore } from '../../store/useCockpitStore';
import { DeviceCardFrame } from './DeviceCardFrame';
import { ControlNode } from './StickCard';

const PANEL1_ZONES = [
  {
    id: 't12',
    title: 'Guarded Toggles (T1 / T2)',
    layout: 'row2',
    controls: [
      { ctrl: 'button13', label: 'T1 Up' },
      { ctrl: 'button14', label: 'T1 Dn' },
      { ctrl: 'button15', label: 'T2 Up' },
      { ctrl: 'button16', label: 'T2 Dn' },
    ],
  },
  {
    id: 't34',
    title: 'Upper Toggles (T3 / T4)',
    layout: 'row2',
    controls: [
      { ctrl: 'button17', label: 'T3 Up' },
      { ctrl: 'button18', label: 'T3 Dn' },
      { ctrl: 'button19', label: 'T4 Up' },
      { ctrl: 'button20', label: 'T4 Dn' },
    ],
  },
  {
    id: 'b16',
    title: 'LED Pushbuttons (B1–B6)',
    layout: 'row3',
    controls: [
      { ctrl: 'button1', label: 'B1' },
      { ctrl: 'button2', label: 'B2' },
      { ctrl: 'button3', label: 'B3' },
      { ctrl: 'button4', label: 'B4' },
      { ctrl: 'button5', label: 'B5' },
      { ctrl: 'button6', label: 'B6' },
    ],
  },
  {
    id: 'b712',
    title: 'LED Pushbuttons (B7–B12)',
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
    layout: 'row2',
    controls: [
      { ctrl: 'slider1', label: 'A1 Dial' },
      { ctrl: 'slider2', label: 'A2 Dial' },
    ],
  },
  {
    id: 't510',
    title: 'Lower Toggles (T5–T7)',
    layout: 'row3',
    controls: [
      { ctrl: 'button21', label: 'T5 Up' },
      { ctrl: 'button22', label: 'T5 Dn' },
      { ctrl: 'button23', label: 'T6 Up' },
      { ctrl: 'button24', label: 'T6 Dn' },
      { ctrl: 'button25', label: 'T7 Up' },
      { ctrl: 'button26', label: 'T7 Dn' },
    ],
  },
  {
    id: 'enc',
    title: 'Rotary Encoders (E1 / E2)',
    layout: 'row3',
    controls: [
      { ctrl: 'button27', label: 'E1 Press' },
      { ctrl: 'button28', label: 'E1 CCW' },
      { ctrl: 'button29', label: 'E1 CW' },
      { ctrl: 'button30', label: 'E2 Press' },
      { ctrl: 'button31', label: 'E2 CCW' },
      { ctrl: 'button32', label: 'E2 CW' },
    ],
  },
];

export const Panel1Card: React.FC<{ slot: RigSlot; tmpl: DeviceTemplate }> = ({ slot, tmpl }) => {
  const { bindings, selectedKey } = useCockpitStore();
  const [showPhoto, setShowPhoto] = useState(true);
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

  return (
    <DeviceCardFrame
      slot={slot}
      tmpl={tmpl}
      headerExtras={
        <button className="btn btn-sm btn-ghost" onClick={() => setShowPhoto((v) => !v)}>
          {showPhoto ? '🖼️ Hide Photo' : '🖼️ Show Photo'}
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

        <div className="ctrl-row2">
          {PANEL1_ZONES.map((z) => (
            <div
              key={z.id}
              id={`p1-${slot.js}-${z.id}`}
              className={`ctrl-group ${hlZone === z.id ? 'group-hl' : ''}`}
              onMouseEnter={() => setHlZone(z.id)}
              onMouseLeave={() => setHlZone(null)}
            >
              <div className="ctrl-group-title">{z.title}</div>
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
            </div>
          ))}
        </div>
      </div>
    </DeviceCardFrame>
  );
};
