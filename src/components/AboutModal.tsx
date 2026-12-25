import React from 'react';
import { useCockpitStore } from '../store/useCockpitStore';

export const SccsLogoSvg: React.FC<{ size?: number }> = ({ size = 34 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    style={{ display: 'block', flexShrink: 0 }}
  >
    <defs>
      <linearGradient id="sccsBg" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#0e2a4a" />
        <stop offset="100%" stopColor="#06101f" />
      </linearGradient>
      <linearGradient id="sccsAccent" x1="8" y1="6" x2="32" y2="34" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#7dd3fc" />
        <stop offset="100%" stopColor="#0284c7" />
      </linearGradient>
    </defs>

    {/* Outer Cockpit HUD Frame */}
    <rect x="1.5" y="1.5" width="37" height="37" rx="9" fill="url(#sccsBg)" stroke="#38bdf8" strokeOpacity="0.65" strokeWidth="1.5" />

    {/* Corner Reticle Ticks */}
    <path d="M7 11V7H11" stroke="#38bdf8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.7" />
    <path d="M29 7H33V11" stroke="#38bdf8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.7" />
    <path d="M7 29V33H11" stroke="#38bdf8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.7" />
    <path d="M29 33H33V29" stroke="#38bdf8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.7" />

    {/* Outer Flight Reticle Ring */}
    <circle cx="20" cy="19" r="10.5" stroke="url(#sccsAccent)" strokeWidth="1.5" strokeDasharray="11 5" />

    {/* Stylized Flight Stick / Cockpit Grip Vector */}
    <path
      d="M20 9.5L24.5 16.5L22.2 25.5H17.8L15.5 16.5L20 9.5Z"
      fill="#38bdf8"
      fillOpacity="0.18"
      stroke="#7dd3fc"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    {/* Stick Base Arc */}
    <path d="M13.5 28.5C15.4 26.8 24.6 26.8 26.5 28.5" stroke="#38bdf8" strokeWidth="1.6" strokeLinecap="round" />

    {/* Crosshair Axis Ticks */}
    <line x1="8.5" y1="19" x2="12.5" y2="19" stroke="#38bdf8" strokeWidth="1.4" strokeLinecap="round" />
    <line x1="27.5" y1="19" x2="31.5" y2="19" stroke="#38bdf8" strokeWidth="1.4" strokeLinecap="round" />

    {/* Center Target Lock Dot */}
    <circle cx="20" cy="18.2" r="2.1" fill="#fbbf24" />
  </svg>
);

export const AboutModal: React.FC = () => {
  const {
    aboutModalOpen,
    setAboutModalOpen,
    reopenOnboarding,
    updateInfo,
    checkingUpdate,
    checkForUpdates,
    openExternalReleaseUrl,
  } = useCockpitStore();
  const appVersion =
    ((import.meta as unknown as { env?: { VITE_APP_VERSION?: string } }).env?.VITE_APP_VERSION) || 'v1.0.12';

  if (!aboutModalOpen) return null;

  return (
    <div className="modal-backdrop" onClick={() => setAboutModalOpen(false)}>
      <div className="modal-card" style={{ width: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-hdr">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <SccsLogoSvg size={48} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 17, fontWeight: 900 }}>Star Citizen Cockpit Studio — SCCS</span>
                <span className="js-badge">{appVersion}</span>
                {updateInfo?.updateAvailable ? (
                  <button
                    className="btn btn-sm btn-amber"
                    onClick={() => void openExternalReleaseUrl(updateInfo.installerUrl || updateInfo.releaseUrl)}
                  >
                    ⬆ Download {updateInfo.latestVersion} Installer
                  </button>
                ) : (
                  <button
                    className="btn btn-sm"
                    disabled={checkingUpdate}
                    onClick={() => void checkForUpdates(false)}
                  >
                    {checkingUpdate
                      ? 'Checking…'
                      : updateInfo
                        ? '✓ Up to date'
                        : '↻ Check for Updates'}
                  </button>
                )}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
                Universal Star Citizen 5.0 HOSAS, HOTAS, Panel, Pedals &amp; KB/M Keybind Studio
              </div>
            </div>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={() => setAboutModalOpen(false)}>
            ✕
          </button>
        </div>

        <div className="drawer-body" style={{ gap: 12 }}>
          <div
            style={{
              padding: 12,
              borderRadius: 10,
              background: 'rgba(14, 165, 233, 0.08)',
              border: '1px solid rgba(56, 189, 248, 0.28)',
              fontSize: 12,
              lineHeight: 1.5,
              color: '#cbd5e1',
            }}
          >
            Visual cockpit layout editor, ergonomic hardware rig translator, conflict detector, USB joystick
            order tool (<code>pp_resortdevices</code>), and curve-preserving Star Citizen 5.0 XML manager.
            100% offline and private — all keybinds stay on your PC.
          </div>

          {/* MIT License Summary */}
          <div
            style={{
              padding: 11,
              borderRadius: 10,
              background: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid var(--border)',
            }}
          >
            <div className="ctrl-group-title" style={{ marginBottom: 4 }}>
              📜 MIT License (Source Code)
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.5 }}>
              The original source code of Star Citizen Cockpit Studio (SCCS) is open-source software licensed
              under the <b>MIT License</b>. You are free to use, modify, and distribute the source code in
              accordance with the root <code>LICENSE</code> and <code>NOTICE</code> files.
            </div>
          </div>

          {/* CIG Made by the Community Fan Content Disclaimer */}
          <div
            style={{
              padding: 11,
              borderRadius: 10,
              background: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid var(--border)',
            }}
          >
            <div className="ctrl-group-title" style={{ marginBottom: 4 }}>
              🚀 Made by the Community — Unofficial Star Citizen Fan Project
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.5 }}>
              This is an unofficial Star Citizen fan project (&ldquo;Made by the Community&rdquo;) and is not
              affiliated with, endorsed, or sponsored by Cloud Imperium Games or Roberts Space Industries.
              Star Citizen&reg;, Roberts Space Industries&reg;, and Cloud Imperium&reg; are registered
              trademarks of Cloud Imperium Rights LLC.
            </div>
          </div>

          {/* Hardware Imagery & Trademarks Notice */}
          <div
            style={{
              padding: 11,
              borderRadius: 10,
              background: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid var(--border)',
            }}
          >
            <div className="ctrl-group-title" style={{ marginBottom: 4 }}>
              🎛️ Hardware Imagery &amp; Trademarks Notice
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.5 }}>
              Hardware reference photos and brand/product trademarks (including <b>VIRPIL Controls</b>,{' '}
              <b>VKB</b>, <b>Thrustmaster</b>, and <b>Logitech</b>) remain the property of their respective
              owners. They are used strictly for non-commercial community reference to help players visualize
              their controls and will be removed promptly upon request.
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              paddingTop: 6,
              borderTop: '1px solid rgba(56,189,248,0.14)',
            }}
          >
            <button
              className="btn"
              onClick={() => {
                setAboutModalOpen(false);
                reopenOnboarding();
              }}
            >
              🚀 Open Quick Start Wizard
            </button>
            <button className="btn btn-primary" onClick={() => setAboutModalOpen(false)}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
