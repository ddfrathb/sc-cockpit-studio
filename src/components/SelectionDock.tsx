import React from 'react';
import { useCockpitStore } from '../store/useCockpitStore';

export const SelectionDock: React.FC = () => {
  const {
    selectedKey,
    swapSourceKey,
    bindings,
    rigSlots,
    devices,
    openEditorForControl,
    startSwapControl,
    cancelSwap,
    clearControl,
    deselectControl,
  } = useCockpitStore();

  if (!selectedKey && !swapSourceKey) return null;

  if (swapSourceKey) {
    return (
      <div className="selection-dock">
        <div>
          <div style={{ fontWeight: 800, color: '#fde68a' }}>⇄ Swap Mode Active</div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
            Click any destination button on any controller to swap with <b>{swapSourceKey}</b>.
          </div>
        </div>
        <button className="btn btn-danger" onClick={cancelSwap}>
          Cancel Swap
        </button>
      </div>
    );
  }

  const idx = selectedKey!.indexOf('_');
  const js = selectedKey!.slice(0, idx);
  const ctrl = selectedKey!.slice(idx + 1);
  const slot = rigSlots.find((s) => s.js === js);
  const tmpl = slot ? devices[slot.templateId] : undefined;

  // For keyboard keys, show ALL modifier combos on the same base key in the HUD
  const baseKey = js === 'kb1' && ctrl.includes('+') ? ctrl.split('+')[1] : ctrl;
  const list =
    js === 'kb1'
      ? bindings.filter((b) => {
          if (b.js !== 'kb1') return false;
          const raw = b.rawCtrl || b.ctrl;
          const bBase = raw.includes('+') ? raw.split('+')[1] : raw;
          return bBase === baseKey;
        })
      : bindings.filter((b) => b.js === js && (b.ctrl === ctrl || b.rawCtrl === ctrl));

  return (
    <div className="selection-dock">
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <span className="js-badge">{selectedKey}</span>
          <span style={{ fontWeight: 800, fontSize: 13 }}>{tmpl?.shortName || js}</span>
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>
            ({list.length} {list.length === 1 ? 'binding' : 'bindings'})
          </span>
        </div>
        {list.length === 0 ? (
          <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
            Unbound — double-click or click <b>Edit Binding</b> to assign a Star Citizen action.
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {list.map((b, i) => (
              <span
                key={`${b.actionMap}_${b.action}_${i}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: 'rgba(15, 25, 46, 0.95)',
                  border: '1px solid rgba(56, 189, 248, 0.3)',
                  fontSize: 11.5,
                  fontWeight: 600,
                }}
              >
                <span className={`dot cat-${b.category}`} />
                <span>{b.name}</span>
                <span style={{ fontSize: 10, color: 'var(--muted)' }}>({b.mode})</span>
              </span>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
        <button className="btn btn-primary btn-sm" onClick={() => openEditorForControl(js, ctrl)}>
          ✎ Edit
        </button>
        <button className="btn btn-sm" onClick={() => startSwapControl(js, ctrl)}>
          ⇄ Swap
        </button>
        <button
          className="btn btn-sm btn-danger"
          disabled={list.length === 0}
          onClick={() => clearControl(js, ctrl)}
        >
          Clear
        </button>
        <button className="btn btn-sm btn-ghost" onClick={deselectControl}>
          ✕
        </button>
      </div>
    </div>
  );
};
