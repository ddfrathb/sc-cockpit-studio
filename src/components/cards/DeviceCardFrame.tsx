import React, { useState } from 'react';
import type { DeviceTemplate, RigSlot } from '../../types/cockpit';
import { useCockpitStore } from '../../store/useCockpitStore';
import { buildTileGridStyle, getVisualOrderedSlots } from '../../core/layoutEngine';

interface DeviceCardFrameProps {
  slot: RigSlot;
  tmpl: DeviceTemplate;
  headerExtras?: React.ReactNode;
  children: React.ReactNode;
}

export const DeviceCardFrame: React.FC<DeviceCardFrameProps> = ({
  slot,
  tmpl,
  headerExtras,
  children,
}) => {
  const {
    rigSlots,
    devices,
    layoutMode,
    cardLayouts,
    focusedJs,
    toggleFocusJs,
    swapCardsVisually,
    setCardLayoutOption,
    setWizardOpen,
  } = useCockpitStore();

  const [menuOpen, setMenuOpen] = useState(false);
  const [dragOverFrom, setDragOverFrom] = useState<string | null>(null);

  const ordered = getVisualOrderedSlots(rigSlots, devices, layoutMode, cardLayouts);
  const idx = ordered.findIndex((s) => s.js === slot.js);
  const prevSlot = idx > 0 ? ordered[idx - 1] : null;
  const nextSlot = idx >= 0 && idx < ordered.length - 1 ? ordered[idx + 1] : null;
  const isFocused = focusedJs === slot.js;
  const cl = cardLayouts[slot.js] || { colSpan: 4 };
  const tileStyle = buildTileGridStyle(slot.js, layoutMode, cardLayouts, focusedJs, rigSlots, devices);

  const dragSourceName = dragOverFrom
    ? devices[rigSlots.find((s) => s.js === dragOverFrom)?.templateId || '']?.shortName || dragOverFrom
    : '';

  return (
    <div
      className={`device-tile ${dragOverFrom ? 'drag-over' : ''}`}
      style={tileStyle}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/sc-slot-js', slot.js);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => {
        const src = e.dataTransfer.types.includes('text/sc-slot-js');
        if (src) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          setDragOverFrom('card');
        }
      }}
      onDragLeave={() => setDragOverFrom(null)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOverFrom(null);
        const srcJs = e.dataTransfer.getData('text/sc-slot-js');
        if (srcJs && srcJs !== slot.js) {
          swapCardsVisually(srcJs, slot.js);
        }
      }}
    >
      {dragOverFrom && (
        <div className="drop-swap-overlay">
          <div className="drop-swap-pill">
            ⇄ Drop to Swap with {dragSourceName || tmpl.shortName}
          </div>
        </div>
      )}
      <section className="device-card">
        <div className="device-header">
          <div className="device-title">
            <span className="drag-handle" title="Drag onto another card to swap positions">
              ⋮⋮
            </span>
            <span className="js-badge">{slot.js}</span>
            <span className="brand-tag">{tmpl.brand}</span>
            <h2 title={tmpl.name}>{tmpl.name}</h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {headerExtras}
            <div className="pop-wrap">
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => setMenuOpen((o) => !o)}
                title="Card width & placement options"
              >
                ◫
              </button>
              {menuOpen && (
                <div className="popover" style={{ minWidth: 230 }} onMouseLeave={() => setMenuOpen(false)}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#7dd3fc', marginBottom: 6 }}>
                    Card Width ({tmpl.shortName})
                  </div>
                  <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
                    {[
                      { label: '1/3', span: 4 },
                      { label: '1/2', span: 6 },
                      { label: '2/3', span: 8 },
                      { label: 'Full', span: 12 },
                    ].map((opt) => (
                      <button
                        key={opt.span}
                        className={`btn btn-sm ${cl.colSpan === opt.span ? 'btn-active' : ''}`}
                        onClick={() => {
                          setCardLayoutOption(slot.js, { colSpan: opt.span });
                          setMenuOpen(false);
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 4 }}>
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        setMenuOpen(false);
                        setWizardOpen(true);
                      }}
                    >
                      ✨ Layout Wizard
                    </button>
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={() => {
                        setCardLayoutOption(slot.js, { hidden: true });
                        setMenuOpen(false);
                      }}
                    >
                      Hide
                    </button>
                  </div>
                </div>
              )}
            </div>
            <button
              className={`btn btn-sm btn-ghost ${isFocused ? 'btn-active' : ''}`}
              onClick={() => toggleFocusJs(slot.js)}
              title={isFocused ? 'Show all controllers' : 'Focus only this controller'}
            >
              {isFocused ? '⤡ All' : '⤢'}
            </button>
            <button
              className="btn btn-sm btn-ghost"
              disabled={!prevSlot}
              onClick={() => prevSlot && swapCardsVisually(slot.js, prevSlot.js)}
              title={prevSlot ? `Swap with ${devices[prevSlot.templateId]?.shortName || prevSlot.js}` : 'Already first'}
            >
              ◀
            </button>
            <button
              className="btn btn-sm btn-ghost"
              disabled={!nextSlot}
              onClick={() => nextSlot && swapCardsVisually(slot.js, nextSlot.js)}
              title={nextSlot ? `Swap with ${devices[nextSlot.templateId]?.shortName || nextSlot.js}` : 'Already last'}
            >
              ▶
            </button>
          </div>
        </div>
        {children}
      </section>
    </div>
  );
};
