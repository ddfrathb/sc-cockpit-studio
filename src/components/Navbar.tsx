import React, { useRef, useState } from 'react';
import { useCockpitStore } from '../store/useCockpitStore';
import { SccsLogoSvg } from './AboutModal';

export const Navbar: React.FC = () => {
  const {
    managedProfiles,
    activeProfileId,
    selectProfile,
    importXmlText,
    undoStack,
    redoStack,
    undo,
    redo,
    layoutMode,
    setLayoutMode,
    setWizardOpen,
    setSetupDrawerTab,
    setExportModalOpen,
    setShareModalOpen,
    setDeviceOrderModalOpen,
    setPrintModalOpen,
    setAboutModalOpen,
    reopenOnboarding,
    localBridgeAvailable,
    connectedFolderName,
    connectedFolderPath,
    discoveredInstalls,
    availableChannels,
    activeChannel,
    scFolderScanState,
    scannedFileCount,
    connectGameFolder,
    exportCockpitBundle,
    savePersonalPreset,
    switchChannel,
    selectInstallRoot,
    openGameFolder,
    quickSaveToLive,
    rigSlots,
    bindings,
    devices,
    liveUsbEnabled,
    liveUsbBackend,
    liveUsbAutoSelect,
    liveGamepads,
    liveLastEvent,
    liveGamepadOverrides,
    setLiveUsbEnabled,
    setLiveUsbAutoSelect,
    setLiveGamepadOverride,
    recalibrateLiveUsbAxes,
    refreshLiveUsbDevices,
    updateInfo,
    openExternalReleaseUrl,
  } = useCockpitStore();

  const [profOpen, setProfOpen] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [localOpen, setLocalOpen] = useState(false);
  const [usbOpen, setUsbOpen] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [savingPresetMode, setSavingPresetMode] = useState(false);
  const [quickSaving, setQuickSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const activeProf = managedProfiles.find((p) => p.id === activeProfileId);
  const myProfiles = managedProfiles.filter((p) => p.sourceType !== 'starter' || p.id === activeProfileId);
  const has32BtnCapDevice =
    liveGamepads.some((gp) => {
      if (gp.buttonCount !== 32) return false;
      const matchedSlot = gp.matchedJs ? rigSlots.find((s) => s.js === gp.matchedJs) : null;
      const tmpl = matchedSlot ? devices[matchedSlot.templateId] : null;
      if (tmpl?.kind === 'panel1') return true;
      const totalCtrls =
        (tmpl?.outerGroups || []).reduce((acc, g) => acc + g.controls.length, 0) +
        (tmpl?.innerGroups || []).reduce((acc, g) => acc + g.controls.length, 0);
      return totalCtrls > 32;
    }) ||
    rigSlots.some((s) => {
      const tmpl = devices[s.templateId];
      if (!tmpl) return false;
      if (tmpl.kind === 'panel1') return true;
      const totalCtrls =
        (tmpl.outerGroups || []).reduce((acc, g) => acc + g.controls.length, 0) +
        (tmpl.innerGroups || []).reduce((acc, g) => acc + g.controls.length, 0);
      return totalCtrls > 32;
    });
  const closeAllMenus = () => {
    setProfOpen(false);
    setLayoutOpen(false);
    setLocalOpen(false);
    setUsbOpen(false);
  };

  return (
    <header className="navbar">
      <div className="brand">
        <button
          type="button"
          className="brand-btn"
          onClick={() => {
            closeAllMenus();
            setAboutModalOpen(true);
          }}
          title="About Star Citizen Cockpit Studio"
        >
          <SccsLogoSvg size={34} />
          <div style={{ minWidth: 0, textAlign: 'left' }}>
            <div className="brand-title">Star Citizen Cockpit Studio</div>
            <div className="brand-sub">
              {connectedFolderName
                ? `📂 ${connectedFolderName} (${activeChannel})`
                : 'Universal 5.0 Keybind & Hardware Manager'}
            </div>
          </div>
        </button>

        {/* Local Mode Connected / Web Mode Status Pill + Quick Folder Switcher */}
        <div className="pop-wrap" style={{ marginLeft: 4 }}>
          {localBridgeAvailable && connectedFolderName ? (
            <button
              className="mode-pill local"
              onClick={() => {
                setLocalOpen((o) => !o);
                setProfOpen(false);
                setLayoutOpen(false);
              }}
              title={`Desktop App active (${connectedFolderPath || connectedFolderName}). Click to switch channel or folder.`}
            >
              <span className="mode-dot" />
              <span>⚡ Desktop App</span>
              <span style={{ opacity: 0.85, fontFamily: 'monospace' }}>({activeChannel})</span>
              <span style={{ opacity: 0.7 }}>▾</span>
            </button>
          ) : connectedFolderName ? (
            <button
              className="mode-pill web"
              onClick={() => {
                setLocalOpen((o) => !o);
                setProfOpen(false);
                setLayoutOpen(false);
              }}
              title="Connected via Browser Folder Access. Click to switch channel."
            >
              <span>📂 {activeChannel} Connected</span>
              <span style={{ opacity: 0.7 }}>▾</span>
            </button>
          ) : (
            <button
              className="mode-pill web"
              onClick={() => {
                closeAllMenus();
                setSetupDrawerTab('xmls');
              }}
              title="Running in Web Mode. Click to connect your Star Citizen folder or drop an XML."
            >
              <span>🌐 Web Mode</span>
            </button>
          )}

          {localOpen && connectedFolderName && (
            <div className="popover" style={{ left: 0, right: 'auto', minWidth: 300 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#86efac', textTransform: 'uppercase', marginBottom: 4 }}>
                {localBridgeAvailable ? '⚡ Desktop App (Native)' : '📂 Connected SC Folder'}
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', wordBreak: 'break-all', marginBottom: 8 }}>
                {connectedFolderPath || connectedFolderName}
              </div>

              {/* Channel Switcher */}
              {availableChannels.length > 0 && (
                <div style={{ marginBottom: 8 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: '#94a3b8', marginBottom: 4 }}>GAME CHANNEL</div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {availableChannels.map((ch) => (
                      <button
                        key={ch}
                        className={`chip ${activeChannel === ch ? 'active' : ''}`}
                        onClick={() => {
                          setLocalOpen(false);
                          void switchChannel(ch);
                        }}
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Discovered SC Install Switcher (Local Mode) */}
              {discoveredInstalls.length > 1 && (
                <div style={{ marginBottom: 8 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: '#94a3b8', marginBottom: 4 }}>
                    DETECTED INSTALLS ({discoveredInstalls.length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {discoveredInstalls.map((inst) => {
                      const isCur = inst.rootPath === connectedFolderPath;
                      return (
                        <button
                          key={inst.rootPath}
                          className={`cluster-pill ${isCur ? 'active' : ''}`}
                          onClick={() => {
                            setLocalOpen(false);
                            void selectInstallRoot(inst.rootPath);
                          }}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {inst.label}
                          </span>
                          {isCur && <span>✓</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  gap: 6,
                  paddingTop: 8,
                  borderTop: '1px solid rgba(56,189,248,0.16)',
                  flexWrap: 'wrap',
                }}
              >
                {localBridgeAvailable && (
                  <button
                    className="btn btn-sm"
                    onClick={() => {
                      setLocalOpen(false);
                      void openGameFolder('mappings');
                    }}
                  >
                    📂 Open Mappings
                  </button>
                )}
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    setLocalOpen(false);
                    setSetupDrawerTab('xmls');
                  }}
                >
                  Manage XMLs →
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="nav-right">
        {/* Simplified "My Cockpit" Profile Switcher Popover */}
        <div className="pop-wrap">
          <button
            className="btn"
            onClick={() => {
              setProfOpen((o) => !o);
              setLayoutOpen(false);
              setLocalOpen(false);
              setUsbOpen(false);
            }}
            title="Switch between your Star Citizen game files or import an XML"
          >
            <span>
              {activeProf?.id.startsWith('personal_')
                ? '★'
                : activeProf?.locked
                  ? '🔒'
                  : activeProf?.sourceType === 'shared'
                    ? '🔗'
                    : '🚀'}
            </span>
            <span style={{ maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {activeProf?.sourceType === 'starter' ? 'My Cockpit' : activeProf?.label || 'My Cockpit'}
            </span>
            {activeProf?.dirty && <span style={{ color: '#fbbf24' }}>●</span>}
            <span style={{ opacity: 0.6 }}>▾</span>
          </button>

          {profOpen && (
            <div className="popover" style={{ minWidth: 340 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 800, color: '#7dd3fc', textTransform: 'uppercase' }}>
                  My Cockpit &amp; Game Files
                </span>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setProfOpen(false);
                    fileRef.current?.click();
                  }}
                >
                  ＋ Open XML…
                </button>
              </div>

              {/* 3-Pillar Mini-Summary */}
              <div
                style={{
                  padding: '7px 9px',
                  borderRadius: 8,
                  background: 'rgba(6, 11, 22, 0.85)',
                  border: '1px solid rgba(56, 189, 248, 0.2)',
                  fontSize: 10.5,
                  lineHeight: 1.45,
                  marginBottom: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <div>
                  <b>Keybinds:</b> {bindings.filter((b) => !b.isDefault).length} custom • <b>Rig:</b> {rigSlots.length}{' '}
                  devices ({layoutMode === 'physical' ? 'Physical' : layoutMode})
                </div>
                <div style={{ color: 'var(--muted)' }}>
                  <b>SC Folder:</b>{' '}
                  {scFolderScanState === 'scanned' && connectedFolderName
                    ? `🟢 ${connectedFolderName} (${activeChannel} • ${scannedFileCount} XMLs)`
                    : scFolderScanState === 'empty' && connectedFolderName
                      ? `🟡 ${connectedFolderName} (${activeChannel} • 0 XMLs)`
                      : '⚪ Not connected — no SC files scanned yet'}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 230, overflowY: 'auto' }}>
                {myProfiles.map((p) => {
                  const isAct = p.id === activeProfileId;
                  const isPersonal = p.id.startsWith('personal_');
                  return (
                    <button
                      key={p.id}
                      className={`cluster-pill ${isAct ? 'active' : ''}`}
                      onClick={() => {
                        selectProfile(p.id);
                        setProfOpen(false);
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {isPersonal ? '★ ' : p.locked ? '🔒 ' : p.sourceType === 'starter' ? '🚀 ' : p.sourceType === 'shared' ? '🔗 ' : '📄 '}
                          {p.label}
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                          {p.relPath} {p.dirty ? '• Unsaved edits' : ''}
                        </div>
                      </div>
                      {isAct && <span style={{ color: '#fbbf24', fontWeight: 800 }}>✓</span>}
                    </button>
                  );
                })}
              </div>

              {/* Save Personal Preset (localStorage, pinned at top) */}
              {savingPresetMode ? (
                <div style={{ display: 'flex', gap: 5, marginTop: 8 }}>
                  <input
                    className="input"
                    style={{ flex: 1, padding: '4px 8px' }}
                    placeholder="Preset name (e.g. My Virpil Rig)"
                    value={presetNameInput}
                    onChange={(e) => setPresetNameInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        savePersonalPreset(presetNameInput || activeProf?.label || 'My Cockpit');
                        setPresetNameInput('');
                        setSavingPresetMode(false);
                        setProfOpen(false);
                      }
                    }}
                    autoFocus
                  />
                  <button
                    className="btn btn-sm btn-amber"
                    onClick={() => {
                      savePersonalPreset(presetNameInput || activeProf?.label || 'My Cockpit');
                      setPresetNameInput('');
                      setSavingPresetMode(false);
                      setProfOpen(false);
                    }}
                  >
                    Save
                  </button>
                  <button className="btn btn-sm btn-ghost" onClick={() => setSavingPresetMode(false)}>
                    ✕
                  </button>
                </div>
              ) : (
                <button
                  className="btn btn-sm btn-amber"
                  style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}
                  onClick={() => {
                    setPresetNameInput(activeProf?.label || 'My Cockpit');
                    setSavingPresetMode(true);
                  }}
                >
                  ★ Save Personal Preset (Pinned Locally)
                </button>
              )}
              <div
                style={{
                  marginTop: 8,
                  paddingTop: 8,
                  borderTop: '1px solid rgba(56,189,248,0.16)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 6,
                  flexWrap: 'wrap',
                }}
              >
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    setProfOpen(false);
                    if (connectedFolderName) setSetupDrawerTab('xmls');
                    else void connectGameFolder();
                  }}
                >
                  {connectedFolderName ? '📂 Manage SC Folder' : '📂 Connect SC Folder'}
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setProfOpen(false);
                    exportCockpitBundle();
                  }}
                >
                  💾 Save Bundle
                </button>
                <button
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    setProfOpen(false);
                    reopenOnboarding();
                  }}
                >
                  🚀 Switch Starter
                </button>
              </div>
            </div>
          )}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".xml"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const txt = await file.text();
            importXmlText(file.name, txt, 'imported');
            e.target.value = '';
          }}
        />

        <div className="nav-divider" />

        {/* Undo / Redo */}
        <button
          className="btn btn-ghost"
          disabled={undoStack.length === 0}
          onClick={undo}
          title={undoStack.length ? `Undo: ${undoStack[undoStack.length - 1].desc}` : 'Nothing to undo'}
        >
          ↶
        </button>
        <button
          className="btn btn-ghost"
          disabled={redoStack.length === 0}
          onClick={redo}
          title={redoStack.length ? `Redo: ${redoStack[redoStack.length - 1].desc}` : 'Nothing to redo'}
        >
          ↷
        </button>

        {/* Layout Selector */}
        <div className="pop-wrap">
          <button
            className="btn"
            onClick={() => {
              setLayoutOpen((o) => !o);
              setProfOpen(false);
              setLocalOpen(false);
            }}
          >
            ◫ Layout ▾
          </button>
          {layoutOpen && (
            <div className="popover" style={{ minWidth: 230 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#7dd3fc', marginBottom: 6 }}>DESK LAYOUT</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {(
                  [
                    ['physical', '🖥️ Full Physical Desk'],
                    ['cols2', '▥ 2 Columns'],
                    ['cols3', '▤ 3 Columns'],
                  ] as const
                ).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    className={`cluster-pill ${layoutMode === mode ? 'active' : ''}`}
                    onClick={() => {
                      setLayoutMode(mode);
                      setLayoutOpen(false);
                    }}
                  >
                    <span>{lbl}</span>
                    {layoutMode === mode && <span>✓</span>}
                  </button>
                ))}
              </div>
              <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(56,189,248,0.16)' }}>
                <button
                  className="btn btn-primary"
                  style={{ width: '100%', justifyContent: 'center' }}
                  onClick={() => {
                    setLayoutOpen(false);
                    setWizardOpen(true);
                  }}
                >
                  ✨ Open Layout Wizard
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Live USB Controller / Gamepad Monitor */}
        <div className="pop-wrap">
          <button
            className={`btn ${liveUsbEnabled ? 'btn-active' : ''}`}
            style={
              liveUsbEnabled
                ? { borderColor: '#34d399', background: 'rgba(16, 185, 129, 0.18)', color: '#a7f3d0' }
                : undefined
            }
            onClick={() => {
              const next = !usbOpen;
              closeAllMenus();
              setUsbOpen(next);
              if (next && !liveUsbEnabled) {
                setLiveUsbEnabled(true);
              }
            }}
            title={
              liveUsbBackend === 'directinput'
                ? 'Live USB Input — Native DirectInput 8 (all 128 buttons, matches Star Citizen)'
                : 'Live USB Input — Web Gamepad API (32-button browser limit; install Windows Desktop App for 128-button DirectInput 8)'
            }
          >
            {liveUsbEnabled && <span className="mode-dot" />}
            <span>🎮 Live Input{liveUsbEnabled ? ` (${liveGamepads.length})` : ''}</span>
          </button>

          {usbOpen && (
            <div className="popover" style={{ minWidth: 345 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 800, color: '#6ee7b7', textTransform: 'uppercase' }}>
                  🎮 Live Input Monitor (USB + KB/M)
                </span>
                <div style={{ display: 'flex', gap: 4 }}>
                  {liveUsbEnabled && (
                    <button
                      className="btn btn-sm"
                      onClick={recalibrateLiveUsbAxes}
                      title="Recalibrate resting positions for throttles, dials, and pedals"
                    >
                      🎯 Zero Axes
                    </button>
                  )}
                  <button
                    className={`btn btn-sm ${liveUsbEnabled ? 'btn-danger' : 'btn-green'}`}
                    onClick={() => setLiveUsbEnabled(!liveUsbEnabled)}
                  >
                    {liveUsbEnabled ? 'Pause' : 'Start'}
                  </button>
                </div>
              </div>

              {/* Backend Status Pill + Scan USB (Native DirectInput) */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 6,
                  marginBottom: 8,
                  flexWrap: 'wrap',
                }}
              >
                {liveUsbBackend === 'directinput' ? (
                  <span className="mode-pill local" style={{ padding: '2px 8px', fontSize: 10.5, cursor: 'default' }}>
                    <span className="mode-dot" />
                    ⚡ Native DirectInput (128-btn)
                  </span>
                ) : (
                  <span className="mode-pill web" style={{ padding: '2px 8px', fontSize: 10.5, cursor: 'default' }}>
                    🌐 Browser Gamepad API (32-btn cap)
                  </span>
                )}
                {liveUsbEnabled && liveUsbBackend === 'directinput' && (
                  <button
                    className="btn btn-sm"
                    onClick={() => void refreshLiveUsbDevices()}
                    title="Re-scan plugged-in Windows DirectInput USB controllers"
                  >
                    ↻ Scan USB
                  </button>
                )}
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  fontSize: 11.5,
                  cursor: 'pointer',
                  marginBottom: 8,
                }}
              >
                <input
                  type="checkbox"
                  checked={liveUsbAutoSelect}
                  onChange={(e) => setLiveUsbAutoSelect(e.target.checked)}
                />
                <span>
                  <b>Auto-Select on Press</b>{' '}
                  <span style={{ color: 'var(--muted)', fontSize: 10.5 }}>
                    (pauses while Binding Drawer is open; ignores LMB/RMB/Scroll)
                  </span>
                </span>
              </label>

              {/* Last Pressed Readout */}
              <div className="console-cmd-box" style={{ marginBottom: 8, fontSize: 11 }}>
                {liveLastEvent ? (
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {liveLastEvent.rawLabel} → <b>{liveLastEvent.key}</b>
                  </span>
                ) : (
                  <span style={{ color: 'var(--muted)' }}>
                    Press any physical button, toggle, or pedal…
                  </span>
                )}
              </div>

              {/* Connected Gamepads & Slot Override */}
              <div style={{ fontSize: 10.5, fontWeight: 700, color: '#94a3b8', marginBottom: 4 }}>
                DETECTED USB CONTROLLERS ({liveGamepads.length})
              </div>
              {liveGamepads.length === 0 ? (
                <div style={{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.4 }}>
                  No USB controllers awake yet. Press any button on a stick, throttle, or panel to wake browser/WebView2 Gamepad detection.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 220, overflowY: 'auto' }}>
                  {liveGamepads.map((gp) => (
                    <div
                      key={gp.index}
                      style={{
                        padding: '6px 8px',
                        borderRadius: 8,
                        background: 'rgba(15, 23, 42, 0.88)',
                        border: '1px solid rgba(56, 189, 248, 0.2)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 700,
                            fontSize: 11,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={gp.id}
                        >
                          #{gp.index + 1} {gp.matchedName || gp.id}
                        </div>
                        <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>
                          {gp.buttonCount} btns • {gp.axisCount} axes
                        </div>
                      </div>
                      <select
                        className="select"
                        style={{ padding: '2px 5px', fontSize: 10.5, flexShrink: 0 }}
                        value={liveGamepadOverrides[gp.index] ?? ''}
                        onChange={(e) => setLiveGamepadOverride(gp.index, e.target.value)}
                        title="Override which Star Citizen js slot this USB controller highlights"
                      >
                        <option value="">Auto ({gp.matchedJs || 'unmatched'})</option>
                        {rigSlots
                          .filter((sl) => /^js\d+$/i.test(sl.js))
                          .map((sl) => (
                            <option key={sl.js} value={sl.js}>
                              {sl.js} — {devices[sl.templateId]?.shortName || sl.templateId}
                            </option>
                          ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}

              {/* 32-Button Browser Cap Notice & Native Windows Desktop App Install Guidance */}
              {liveUsbBackend === 'web_gamepad' && has32BtnCapDevice && (
                <div
                  style={{
                    marginTop: 8,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'rgba(245, 158, 11, 0.12)',
                    border: '1px solid rgba(245, 158, 11, 0.42)',
                    fontSize: 10.5,
                    color: '#fde68a',
                    lineHeight: 1.42,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div>
                    ℹ️ <b>32-Button Browser Limit:</b> Web browsers cap USB controllers at 32 buttons (buttons 33+ like
                    E1–E3 still export cleanly to Star Citizen, they just can&apos;t light up in a browser).
                  </div>
                  <div style={{ color: '#e2e8f0' }}>
                    <b>Install Native Windows App:</b> Download the Windows <code>.exe</code>/<code>.msi</code>{' '}
                    installer from GitHub Releases for native 128-button DirectInput 8 support matching Star Citizen.
                  </div>
                  <a
                    href="https://github.com/ddfrathb/sc-cockpit-studio/releases"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-sm btn-amber"
                    style={{ textDecoration: 'none', alignSelf: 'flex-start' }}
                  >
                    ⬇ Download Windows Installer (Releases) ↗
                  </a>
                </div>
              )}
            </div>
          )}
        </div>

        <button
          className="btn"
          onClick={() => {
            closeAllMenus();
            setDeviceOrderModalOpen(true);
          }}
          title="Swap js1 ↔ js2 USB joystick order & copy pp_resortdevices console command"
        >
          🔀 USB Order
        </button>
        <button
          className="btn"
          onClick={() => {
            closeAllMenus();
            setSetupDrawerTab('xmls');
          }}
        >
          ⚙️ Setup
        </button>
        <button
          className="btn"
          onClick={() => {
            closeAllMenus();
            setShareModalOpen(true);
          }}
          title="Copy live #share link or Discord Markdown summary"
        >
          🔗 Share
        </button>
        <button
          className="btn btn-ghost"
          onClick={() => {
            closeAllMenus();
            setPrintModalOpen(true);
          }}
          title="Printable quick-reference sheets"
        >
          🖨️
        </button>

        {/* Update Available Pill (GitHub Releases) */}
        {updateInfo?.updateAvailable && (
          <button
            className="btn btn-amber btn-sm"
            onClick={() => void openExternalReleaseUrl(updateInfo.installerUrl || updateInfo.releaseUrl)}
            title="Download the latest Windows installer from GitHub Releases"
          >
            ⬆ Update {updateInfo.latestVersion}
          </button>
        )}

        {/* One-Click Save to LIVE when Local Mode is connected */}
        {localBridgeAvailable && connectedFolderName && (
          <button
            className="btn btn-green"
            disabled={quickSaving}
            onClick={async () => {
              setQuickSaving(true);
              try {
                await quickSaveToLive();
              } finally {
                setQuickSaving(false);
              }
            }}
            title={`Write directly to ${activeChannel} Profiles/default/actionmaps.xml (creates automatic .bak backup)`}
          >
            {quickSaving ? 'Saving…' : `⚡ Save to ${activeChannel}`}
          </button>
        )}

        <button
          className="btn btn-primary"
          onClick={() => {
            closeAllMenus();
            setExportModalOpen(true);
          }}
        >
          💾 Export XML
        </button>
      </div>
    </header>
  );
};
