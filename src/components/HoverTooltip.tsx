import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface TooltipAnchorRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

interface HoverTooltipProps {
  anchor: TooltipAnchorRect | null;
  children: React.ReactNode;
}

const EDGE_PAD = 12;
const GAP = 8;

export const HoverTooltip: React.FC<HoverTooltipProps> = ({ anchor, children }) => {
  const tipRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: -9999,
    top: -9999,
    ready: false,
  });

  useLayoutEffect(() => {
    if (!anchor || !tipRef.current) {
      setPos({ left: -9999, top: -9999, ready: false });
      return;
    }

    const tipRect = tipRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Prefer above the hovered element; flip below if not enough room at top
    let top = anchor.top - tipRect.height - GAP;
    if (top < EDGE_PAD) {
      top = anchor.bottom + GAP;
    }
    if (top + tipRect.height > vh - EDGE_PAD) {
      top = Math.max(EDGE_PAD, vh - tipRect.height - EDGE_PAD);
    }

    // Center horizontally over the hovered element, clamped cleanly inside viewport
    let left = anchor.left + anchor.width / 2 - tipRect.width / 2;
    if (left < EDGE_PAD) {
      left = EDGE_PAD;
    } else if (left + tipRect.width > vw - EDGE_PAD) {
      left = Math.max(EDGE_PAD, vw - tipRect.width - EDGE_PAD);
    }

    setPos({ left: Math.round(left), top: Math.round(top), ready: true });
  }, [anchor, children]);

  if (!anchor || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={tipRef}
      role="tooltip"
      className="hud-tooltip"
      style={{
        left: pos.left,
        top: pos.top,
        opacity: pos.ready ? 1 : 0,
      }}
    >
      {children}
    </div>,
    document.body
  );
};
