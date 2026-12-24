import React, { useMemo } from 'react';
import type { Binding, DeviceTemplate, RigSlot } from '../../types/cockpit';
import { resolveLearnedCtrl, useCockpitStore } from '../../store/useCockpitStore';
import { DeviceCardFrame } from './DeviceCardFrame';
import { ControlNode } from './StickCard';

export const PedalsCard: React.FC<{ slot: RigSlot; tmpl: DeviceTemplate }> = ({ slot, tmpl }) => {
  const { bindings, learnedControls, customizedDevices } = useCockpitStore();
  const isDeviceCustomized = Boolean(customizedDevices[tmpl.id]);

  const byCtrl = useMemo(() => {
    const m = new Map<string, Binding[]>();
    for (const b of bindings) {
      if (b.js !== slot.js || b.unbind) continue;
      if (!m.has(b.ctrl)) m.set(b.ctrl, []);
      m.get(b.ctrl)!.push(b);
    }
    return m;
  }, [bindings, slot.js]);

  const imgSrc = tmpl.imageKey ? `./assets/${tmpl.imageKey}.png` : null;

  return (
    <DeviceCardFrame slot={slot} tmpl={tmpl}>
      <div className="pedals-body">
        {imgSrc ? (
          <img src={imgSrc} alt={tmpl.name} />
        ) : (
          <div className="hardware-fallback-badge">
            <div style={{ fontSize: 28 }}>🦶</div>
            <div style={{ fontWeight: 800, fontSize: 12, color: '#e0f2fe' }}>{tmpl.shortName}</div>
            <div style={{ fontSize: 10, color: 'var(--muted)' }}>{tmpl.brand}</div>
          </div>
        )}
        <div className="ctrl-stack">
          <div className="ctrl-group-title">Pedal Axes</div>
          {(tmpl.axes || []).map((a) => {
            const effectiveCtrl = resolveLearnedCtrl(learnedControls, tmpl.id, a.ctrl);
            const isLearned = Boolean(learnedControls[tmpl.id]?.[a.ctrl]);
            return (
              <ControlNode
                key={a.ctrl}
                js={slot.js}
                ctrl={effectiveCtrl}
                label={a.label}
                verified={(a as { verified?: boolean }).verified}
                isLearned={isLearned}
                deviceCustomized={isDeviceCustomized}
                bindings={byCtrl.get(effectiveCtrl) || []}
              />
            );
          })}
        </div>
      </div>
    </DeviceCardFrame>
  );
};
