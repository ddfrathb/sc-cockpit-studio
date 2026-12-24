import React, { useRef } from 'react';
import { useCockpitStore } from '../store/useCockpitStore';
import { activeFsAdapter } from '../core/fsAdapter';

export const OnboardingModal: React.FC = () => {
  const {
    showOnboarding,
    dismissOnboarding,
    connectGameFolder,
    importXmlText,
    managedProfiles,
    devices,
    localBridgeAvailable,
    connectedFolderName,
    activeChannel,
  } = useCockpitStore();
  const fileRef = useRef<HTMLInputElement>(null);

  if (!showOnboarding) return null;

  const starterProfiles = managedProfiles
    .filter((p) => p.sourceType === 'starter')
    .sort((a, b) => {
      if (a.id === 'pvp_virpil_full') return -1;
      if (b.id === 'pvp_virpil_full') return 1;
      return 0;
    });

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ width: 700 }}>
        <div className="drawer-hdr">
          <div>
            <div style={{ fontSize: 18, fontWeight: 900 }}>🚀 Welcome to Star Citizen Cockpit Studio</div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
              Connect your Star Citizen folder, drop any <code>.xml</code> anywhere on the screen, or pick a 5.0 starter rig.
            </div>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={() => dismissOnboarding()}>
            Skip
          </button>
        </div>

        <div className="drawer-body" style={{ gap: 14 }}>
          {/* Option A: Connect Live Game Folder (or Local Mode Auto-Connected Banner) */}
          <div
            style={{
              padding: 14,
              borderRadius: 12,
              background: localBridgeAvailable
                ? 'linear-gradient(135deg, rgba(34,197,94,0.16), rgba(15,23,42,0.9))'
                : 'linear-gradient(135deg, rgba(14,165,233,0.16), rgba(15,23,42,0.9))',
              border: `1px solid ${localBridgeAvailable ? 'rgba(34,197,94,0.5)' : 'rgba(56,189,248,0.45)'}`,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: '1 1 320px' }}>
              <div style={{ fontWeight: 800, fontSize: 14 }}>
                {localBridgeAvailable && connectedFolderName
                  ? `⚡ Desktop App Connected: ${connectedFolderName} (${activeChannel})`
                  : '📂 Connect Your Star Citizen Folder (Recommended)'}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>
                Auto-detects <b>LIVE / PTU / EPTU</b>, scans <code>actionmaps.xml</code> &amp; all exports, preserves
                curves/deadzones/activation modes, and creates <code>.bak</code> backups before writing.
              </div>
              <div style={{ fontSize: 10.5, color: '#cbd5e1', marginTop: 6, lineHeight: 1.4 }}>
                <b>Where to point:</b> <code>C:\Program Files\Roberts Space Industries\StarCitizen</code> (or{' '}
                <code>D:\...\StarCitizen</code>, <b>LIVE</b>, <b>PTU</b>, or <b>user\client\0</b> — SCCS finds{' '}
                <code>actionmaps.xml</code> &amp; <code>Controls\Mappings\*.xml</code> automatically). Just want one file?
                Click <b>Import XML</b> or drag-and-drop any <code>.xml</code> onto the window.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              {localBridgeAvailable && connectedFolderName ? (
                <button className="btn btn-green" onClick={() => dismissOnboarding()}>
                  Open My {activeChannel} Rig →
                </button>
              ) : (
                <button
                  className="btn btn-primary"
                  disabled={!activeFsAdapter.isSupported()}
                  onClick={async () => {
                    await connectGameFolder();
                    dismissOnboarding();
                  }}
                >
                  Connect Folder
                </button>
              )}
              <button className="btn" onClick={() => fileRef.current?.click()}>
                Import XML
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xml"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  importXmlText(f.name, await f.text(), 'imported');
                  dismissOnboarding();
                }}
              />
            </div>
          </div>

          {/* Option B: Clean Starter Rigs (dynamically includes all starters from starters.json) */}
          <div>
            <div className="ctrl-group-title" style={{ marginBottom: 8 }}>
              Or Start With a Clean Curated 5.0 Starter Profile
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {starterProfiles.map((sp) => {
                const isDefaultRig = sp.id === 'pvp_virpil_full';
                const icon = sp.id.includes('virpil')
                  ? '🎛️'
                  : sp.id.includes('omni') || sp.id.includes('throttle')
                    ? '🎚️'
                    : '🕹️';
                const hwList = sp.rigSlots
                  .map((s) => devices[s.templateId]?.shortName)
                  .filter(Boolean)
                  .join(' • ');
                return (
                  <button
                    key={sp.id}
                    className={`cluster-pill ${isDefaultRig ? 'active' : ''}`}
                    style={{
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      padding: 11,
                      gap: 4,
                      gridColumn: isDefaultRig ? '1 / -1' : undefined,
                    }}
                    onClick={() => dismissOnboarding(sp.id)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontWeight: 800, fontSize: 13 }}>
                      <span>
                        {icon} {sp.label}
                      </span>
                      {isDefaultRig && <span className="js-badge">DEFAULT FULL DESK</span>}
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--muted)', lineHeight: 1.35 }}>
                      {hwList} • {sp.bindings.filter((b) => !b.isDefault).length} custom binds
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ fontSize: 11, color: 'var(--muted)', textAlign: 'center' }}>
            100% offline &amp; private — zero personal keybinds or local paths are bundled. Drag &amp; drop any 5.0 <code>.xml</code> (including community exports) anytime.
          </div>
        </div>
      </div>
    </div>
  );
};
