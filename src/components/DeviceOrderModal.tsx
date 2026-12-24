import React, { useMemo, useState } from 'react';
import { useCockpitStore } from '../store/useCockpitStore';
import { formatResortDevicesCommand } from '../core/scXml';

async function copyCmd(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const DeviceOrderModal: React.FC = () => {
  const {
    deviceOrderModalOpen,
    setDeviceOrderModalOpen,
    rigSlots,
    devices,
    bindings,
    swapJoystickSlots,
    showToast,
  } = useCockpitStore();

  const jsSlots = useMemo(
    () => rigSlots.filter((s) => /^js\d+$/i.test(s.js)).sort((a, b) => a.js.localeCompare(b.js, undefined, { numeric: true })),
    [rigSlots]
  );

  const [slotA, setSlotA] = useState<string>('js1');
  const [slotB, setSlotB] = useState<string>('js2');
  const [copiedCmd, setCopiedCmd] = useState(false);

  if (!deviceOrderModalOpen) return null;

  const effectiveA = jsSlots.some((s) => s.js === slotA) ? slotA : jsSlots[0]?.js || 'js1';
  const effectiveB =
    jsSlots.some((s) => s.js === slotB && s.js !== effectiveA)
      ? slotB
      : jsSlots.find((s) => s.js !== effectiveA)?.js || 'js2';

  const hasJs1AndJs2 = jsSlots.some((s) => s.js === 'js1') && jsSlots.some((s) => s.js === 'js2');
  const consoleCmd = formatResortDevicesCommand(effectiveA, effectiveB);

  const handleCopyCommand = async (cmd: string) => {
    const ok = await copyCmd(cmd);
    if (ok) {
      setCopiedCmd(true);
      showToast(`Copied console command: ${cmd}`, 'success');
      setTimeout(() => setCopiedCmd(false), 2000);
    } else {
      showToast('Could not copy automatically — highlight and press Ctrl+C.', 'warn');
    }
  };

  const countBinds = (js: string) => bindings.filter((b) => b.js === js && !b.isDefault).length;

  return (
    <div className="modal-backdrop" onClick={() => setDeviceOrderModalOpen(false)}>
      <div className="modal-card" style={{ width: 660 }} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-hdr">
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>🔀 USB Joystick Order &amp; pp_resortdevices</div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              Fix Windows USB shuffling in 1 click — swap joystick IDs in your XML or copy the live Star Citizen console command.
            </div>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={() => setDeviceOrderModalOpen(false)}>
            ✕
          </button>
        </div>

        <div className="drawer-body" style={{ gap: 14 }}>
          {/* Quick 1-Click js1 <-> js2 Banner */}
          {hasJs1AndJs2 && (
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                background: 'linear-gradient(135deg, rgba(245,158,11,0.16), rgba(15,23,42,0.92))',
                border: '1px solid rgba(245,158,11,0.45)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontWeight: 800, fontSize: 13.5, color: '#fde68a' }}>
                  ⚡ Quick HOSAS Fix: Swap js1 ↔ js2
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  Swaps <b>{devices[jsSlots.find((s) => s.js === 'js1')?.templateId || '']?.shortName || 'js1'}</b> and{' '}
                  <b>{devices[jsSlots.find((s) => s.js === 'js2')?.templateId || '']?.shortName || 'js2'}</b> across all bindings, curves, and raw XML.
                </div>
              </div>
              <button
                className="btn btn-amber"
                onClick={() => {
                  swapJoystickSlots('js1', 'js2');
                }}
              >
                ⇄ Swap js1 ↔ js2 Now
              </button>
            </div>
          )}

          {/* Current USB Slots Table */}
          <div>
            <div className="ctrl-group-title">Active Joystick Slots ({jsSlots.length})</div>
            {jsSlots.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--muted)', padding: '8px 0' }}>
                No joystick devices in your rig yet. Add sticks or panels in Cockpit Setup → Hardware Rig.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {jsSlots.map((sl) => {
                  const tmpl = devices[sl.templateId];
                  return (
                    <div
                      key={sl.js}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 10,
                        background: 'rgba(15, 23, 42, 0.85)',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="js-badge">{sl.js}</span>
                          <span style={{ fontWeight: 700, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {tmpl?.shortName || sl.templateId}
                          </span>
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>
                          {tmpl?.brand} • {countBinds(sl.js)} binds
                        </div>
                      </div>
                      <span style={{ fontSize: 10, color: '#7dd3fc', fontFamily: 'monospace' }}>
                        ID #{sl.js.replace(/\D+/g, '')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Custom Pair Swapper */}
          {jsSlots.length >= 2 && (
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div className="ctrl-group-title" style={{ margin: 0 }}>
                Swap Any Two Joystick Slots
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <select
                  className="select"
                  style={{ flex: 1, minWidth: 150 }}
                  value={effectiveA}
                  onChange={(e) => setSlotA(e.target.value)}
                >
                  {jsSlots.map((s) => (
                    <option key={s.js} value={s.js}>
                      {s.js} — {devices[s.templateId]?.shortName || s.templateId}
                    </option>
                  ))}
                </select>
                <span style={{ fontWeight: 900, color: '#fbbf24' }}>⇄</span>
                <select
                  className="select"
                  style={{ flex: 1, minWidth: 150 }}
                  value={effectiveB}
                  onChange={(e) => setSlotB(e.target.value)}
                >
                  {jsSlots.map((s) => (
                    <option key={s.js} value={s.js}>
                      {s.js} — {devices[s.templateId]?.shortName || s.templateId}
                    </option>
                  ))}
                </select>
                <button
                  className="btn btn-primary"
                  disabled={effectiveA === effectiveB}
                  onClick={() => swapJoystickSlots(effectiveA, effectiveB)}
                >
                  ⇄ Swap in XML
                </button>
              </div>

              {/* Live Console Command Box */}
              <div style={{ marginTop: 2 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#93c5fd', marginBottom: 4 }}>
                  In-Game Star Citizen Console Command (fixes live without restarting SC):
                </div>
                <div className="console-cmd-box">
                  <span>{consoleCmd}</span>
                  <button
                    className={`btn btn-sm ${copiedCmd ? 'btn-green' : ''}`}
                    onClick={() => void handleCopyCommand(consoleCmd)}
                  >
                    {copiedCmd ? '✓ Copied' : '📋 Copy'}
                  </button>
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 4 }}>
                  In Star Citizen, press <code>~</code> (tilde) to open the console, paste this command, and press <b>Enter</b>.
                </div>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button className="btn btn-primary" onClick={() => setDeviceOrderModalOpen(false)}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
