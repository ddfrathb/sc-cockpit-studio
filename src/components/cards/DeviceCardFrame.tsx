import React, { useState } from 'react';
import { createPortal } from 'react-dom';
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
    draggingCardJs,
    dragOverCardJs,
    setCardDragState,
    toggleFocusJs,
    swapCardsVisually,
    setCardLayoutOption,
    setWizardOpen,
  } = useCockpitStore();

  const [menuOpen, setMenuOpen] = useState(false);
  const [ghostPos, setGhostPos] = useState<{ x: number; y: number } | null>(null);

  const ordered = getVisualOrderedSlots(rigSlots, devices, layoutMode, cardLayouts);
  const idx = ordered.findIndex((s) => s.js === slot.js);
  const prevSlot = idx > 0 ? ordered[idx - 1] : null;
  const nextSlot = idx >= 0 && idx < ordered.length - 1 ? ordered[idx + 1] : null;
  const isFocused = focusedJs === slot.js;
  const cl = cardLayouts[slot.js] || { colSpan: 4 };
  const tileStyle = buildTileGridStyle(slot.js, layoutMode, cardLayouts, focusedJs, rigSlots, devices);

  const isDraggingSelf = draggingCardJs === slot.js;
  const isDragTarget = Boolean(draggingCardJs && draggingCardJs !== slot.js && dragOverCardJs === slot.js);

  const dragSourceName = draggingCardJs
    ? devices[rigSlots.find((s) => s.js === draggingCardJs)?.templateId || '']?.shortName || draggingCardJs
    : '';

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isFocused) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button, select, input, a')) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;

    const onMove = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        active = true;
        document.body.classList.add('card-dragging');
        setCardDragState(slot.js, null);
      }

      setGhostPos({ x: ev.clientX, y: ev.clientY });

      const els = document.elementsFromPoint(ev.clientX, ev.clientY);
      const hitTile = els.find(
        (el): el is HTMLElement => el instanceof HTMLElement && Boolean(el.dataset.slotJs)
      );
      const hitJs = hitTile?.dataset.slotJs;
      const nextOver = hitJs && hitJs !== slot.js ? hitJs : null;
      setCardDragState(slot.js, nextOver);
    };

    const finish = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      document.body.classList.remove('card-dragging');

      if (active) {
        const overJs = useCockpitStore.getState().dragOverCardJs;
        setGhostPos(null);
        setCardDragState(null, null);
        if (ev.type === 'pointerup' && overJs && overJs !== slot.js) {
          swapCardsVisually(slot.js, overJs);
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };

  return (
    <div
      className={`device-tile ${isDragTarget ? 'drag-over' : ''} ${isDraggingSelf ? 'is-dragging' : ''}`}
      data-slot-js={slot.js}
      style={tileStyle}
    >
      {isDragTarget && (
        <div className="drop-swap-overlay">
          <div className="drop-swap-pill">
            ⇄ Drop to Swap with {dragSourceName || tmpl.shortName}
          </div>
        </div>
      )}

      {isDraggingSelf && ghostPos && typeof document !== 'undefined' &&
        createPortal(
          <div
            className="drag-ghost-pill"
            style={{ left: ghostPos.x + 14, top: ghostPos.y + 14 }}
          >
            ⋮⋮ Moving {tmpl.shortName}
          </div>,
          document.body
        )}

      <section className="device-card">
        <div className="device-header">
          <div
            className="device-title drag-title-zone"
            onPointerDown={handleHeaderPointerDown}
            title="Click and drag onto another controller card to swap positions"
          >
            <span className="drag-handle">⋮⋮</span>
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
