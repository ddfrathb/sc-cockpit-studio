import React, { useEffect, useState } from 'react';
import { useCockpitStore } from '../store/useCockpitStore';
import { computePhysicalDeskLayout, resolveGridCollisions } from '../core/layoutEngine';
import type { CardLayout } from '../types/cockpit';

export const LayoutWizardModal: React.FC = () => {
  const {
    wizardOpen,
    setWizardOpen,
    rigSlots,
    devices,
    cardLayouts,
    layoutMode,
    savedLayouts,
    applyWizardLayouts,
    saveNamedLayout,
    applySavedLayout,
  } = useCockpitStore();

  const [draft, setDraft] = useState<Record<string, CardLayout>>({});
  const [selectedJs, setSelectedJs] = useState<string | null>(null);
  const [saveName, setSaveName] = useState('');

  useEffect(() => {
    if (!wizardOpen) return;
    const seed =
      layoutMode === 'custom'
        ? structuredClone(cardLayouts)
        : computePhysicalDeskLayout(rigSlots, devices);
    setDraft(resolveGridCollisions(seed, rigSlots));
    setSelectedJs(rigSlots[0]?.js || null);
  }, [wizardOpen, layoutMode, cardLayouts, rigSlots, devices]);

  if (!wizardOpen) return null;

  const updateDraft = (js: string, patch: Partial<CardLayout>) => {
    const isKb = devices[rigSlots.find((s) => s.js === js)?.templateId || '']?.kind === 'keyboard';
    const nextPatch = { ...patch };
    if (isKb && nextPatch.colSpan && nextPatch.colSpan < 8) {
      nextPatch.colSpan = 8; // Protect full-size G915 X keyboard from crunching
    }
    const next = {
      ...draft,
      [js]: { ...(draft[js] || { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 1 }), ...nextPatch },
    };
    setDraft(resolveGridCollisions(next, rigSlots, js));
  };

  const swapInDraft = (jsA: string, jsB: string) => {
    if (jsA === jsB) return;
    const a = draft[jsA];
    const b = draft[jsB];
    if (!a || !b) return;
    const next = {
      ...draft,
      [jsA]: { ...b, hidden: a.hidden },
      [jsB]: { ...a, hidden: b.hidden },
    };
    setDraft(resolveGridCollisions(next, rigSlots, jsA));
  };

  const activeCl = selectedJs ? draft[selectedJs] : null;
  const activeTmpl = selectedJs ? devices[rigSlots.find((s) => s.js === selectedJs)?.templateId || ''] : null;

  return (
    <div className="modal-backdrop" onClick={() => setWizardOpen(false)}>
      <div className="modal-card" style={{ width: 880 }} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-hdr">
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>✨ Desk Layout Wizard</div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              Drag any controller tile onto another to swap, or adjust size (`1/3`, `1/2`, `2/3 Wide`, `Full`, `Tall 2x`).
            </div>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={() => setWizardOpen(false)}>
            ✕
          </button>
        </div>

        <div className="drawer-body" style={{ gap: 12 }}>
          {/* Quick Presets + Saved Layouts */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                className="btn btn-sm"
                onClick={() => setDraft(computePhysicalDeskLayout(rigSlots, devices))}
              >
                🖥️ Reset to Full Physical Desk
              </button>
              {savedLayouts.map((sl) => (
                <button
                  key={sl.id}
                  className="btn btn-sm btn-amber"
                  onClick={() => {
                    applySavedLayout(sl.id);
                    setWizardOpen(false);
                  }}
                >
                  ★ {sl.name}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 5 }}>
              <input
                className="input"
                style={{ width: 170, padding: '4px 8px' }}
                placeholder="Save layout as..."
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
              />
              <button
                className="btn btn-sm"
                onClick={() => {
                  if (!saveName.trim()) return;
                  applyWizardLayouts(draft);
                  saveNamedLayout(saveName);
                  setSaveName('');
                }}
              >
                Save Name
              </button>
            </div>
          </div>

          {/* Live 12-Column Visual Mini-Grid Preview */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(12, minmax(0, 1fr))',
              gap: 8,
              padding: 12,
              borderRadius: 12,
              background: 'rgba(6, 10, 20, 0.9)',
              border: '1px solid var(--border)',
              minHeight: 220,
            }}
          >
            {rigSlots
              .filter((s) => !draft[s.js]?.hidden)
              .map((s) => {
                const cl = draft[s.js] || { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 1 };
                const tmpl = devices[s.templateId];
                const isSel = selectedJs === s.js;
                return (
                  <div
                    key={s.js}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('text/wiz-js', s.js)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const src = e.dataTransfer.getData('text/wiz-js');
                      if (src) swapInDraft(src, s.js);
                    }}
                    onClick={() => setSelectedJs(s.js)}
                    style={{
                      gridColumn: `${cl.colStart || 1} / span ${cl.colSpan || 4}`,
                      gridRow: `${cl.rowStart || 1} / span ${cl.rowSpan || 1}`,
                      padding: '10px 10px',
                      borderRadius: 10,
                      cursor: 'grab',
                      background: isSel ? 'rgba(245, 158, 11, 0.2)' : 'rgba(15, 25, 46, 0.92)',
                      border: `1.5px solid ${isSel ? 'var(--amber)' : 'rgba(56, 189, 248, 0.35)'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 4,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="js-badge">{s.js}</span>
                      <span style={{ fontSize: 10, color: 'var(--muted)' }}>
                        {cl.colSpan}/12 • R{cl.rowStart}
                      </span>
                    </div>
                    <div style={{ fontWeight: 800, fontSize: 12 }}>{tmpl?.shortName || s.js}</div>
                  </div>
                );
              })}
          </div>

          {/* Selected Controller Controls */}
          {selectedJs && activeCl && (
            <div
              style={{
                padding: 10,
                borderRadius: 10,
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid var(--border)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontWeight: 800, fontSize: 13 }}>
                  Editing: {activeTmpl?.shortName || selectedJs} ({selectedJs})
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {activeTmpl?.kind === 'keyboard'
                    ? 'Keyboard minimum width is locked to 2/3 (8 cols) so keys stay crisp and readable.'
                    : 'Choose tile width, row, or click another tile to swap.'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                {[
                  { label: '1/3', span: 4 },
                  { label: '1/2', span: 6 },
                  { label: '2× Wide (2/3)', span: 8 },
                  { label: 'Full', span: 12 },
                ].map((opt) => (
                  <button
                    key={opt.span}
                    className={`btn btn-sm ${activeCl.colSpan === opt.span ? 'btn-primary' : ''}`}
                    disabled={activeTmpl?.kind === 'keyboard' && opt.span < 8}
                    onClick={() => updateDraft(selectedJs, { colSpan: opt.span })}
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  className={`btn btn-sm ${(activeCl.rowSpan || 1) === 2 ? 'btn-amber' : ''}`}
                  onClick={() => updateDraft(selectedJs, { rowSpan: (activeCl.rowSpan || 1) === 2 ? 1 : 2 })}
                >
                  {(activeCl.rowSpan || 1) === 2 ? '✓ Tall 2x' : 'Tall 2x'}
                </button>
                <select
                  className="select"
                  style={{ padding: '4px 6px' }}
                  value={activeCl.rowStart || 1}
                  onChange={(e) => updateDraft(selectedJs, { rowStart: parseInt(e.target.value, 10) })}
                >
                  {[1, 2, 3, 4, 5].map((r) => (
                    <option key={r} value={r}>
                      Row {r}
                    </option>
                  ))}
                </select>
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() => updateDraft(selectedJs, { hidden: !activeCl.hidden })}
                >
                  {activeCl.hidden ? '👁 Show' : 'Hide'}
                </button>
              </div>
            </div>
          )}

          {/* Hidden Tiles Bar */}
          {rigSlots.some((s) => draft[s.js]?.hidden) && (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>Hidden controllers:</span>
              {rigSlots
                .filter((s) => draft[s.js]?.hidden)
                .map((s) => (
                  <button
                    key={s.js}
                    className="btn btn-sm"
                    onClick={() => updateDraft(s.js, { hidden: false })}
                  >
                    👁 Restore {devices[s.templateId]?.shortName || s.js}
                  </button>
                ))}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 6 }}>
            <button className="btn" onClick={() => setWizardOpen(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={() => applyWizardLayouts(draft)}>
              Apply Layout
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
