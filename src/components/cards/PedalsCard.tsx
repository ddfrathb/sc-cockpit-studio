import React, { useMemo } from 'react';
import type { Binding, DeviceTemplate, RigSlot } from '../../types/cockpit';
import { useCockpitStore } from '../../store/useCockpitStore';
import { DeviceCardFrame } from './DeviceCardFrame';
import { ControlNode } from './StickCard';

export const PedalsCard: React.FC<{ slot: RigSlot; tmpl: DeviceTemplate }> = ({ slot, tmpl }) => {
  const { bindings } = useCockpitStore();

  const byCtrl = useMemo(() => {
    const m = new Map<string, Binding[]>();
    for (const b of bindings) {
      if (b.js !== slot.js || b.unbind) continue;
      if (!m.has(b.ctrl)) m.set(b.ctrl, []);
      m.get(b.ctrl)!.push(b);
    }
    return m;
  }, [bindings, slot.js]);

  const imgSrc = tmpl.imageKey ? `./assets/${tmpl.imageKey}.png` : './assets/pedals.png';

  return (
    <DeviceCardFrame slot={slot} tmpl={tmpl}>
      <div className="pedals-body">
        <img src={imgSrc} alt={tmpl.name} />
        <div className="ctrl-stack">
          <div className="ctrl-group-title">Pedal Axes</div>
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
    </DeviceCardFrame>
  );
};
