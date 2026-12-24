import React, { useMemo, useRef, useState } from 'react';
import { useCockpitStore } from '../store/useCockpitStore';
import { activeFsAdapter } from '../core/fsAdapter';

export const SetupDrawer: React.FC = () => {
  const {
    setupDrawerTab,
    setSetupDrawerTab,
    managedProfiles,
    activeProfileId,
    selectProfile,
    importXmlText,
    duplicateProfile,
    renameProfile,
    deleteProfile,
    localBridgeAvailable,
    connectedFolderName,
    connectedFolderPath,
    discoveredInstalls,
    availableChannels,
    activeChannel,
    connectGameFolder,
    selectInstallRoot,
    switchChannel,
    openGameFolder,
    rigPresets,
    rigSlots,
    devices,
    switchRigPreset,
    swapSlotTemplate,
    changeSlotJs,
    swapJoystickSlots,
    setDeviceOrderModalOpen,
    addRigSlot,
    removeRigSlot,
    bindings,
    originalSnapshot,
    revertToOriginal,
    changeLog,
    exportChangeLog,
    reopenOnboarding,
  } = useCockpitStore();

  const [addTemplateId, setAddTemplateId] = useState('vkb_evo_sce_l');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  // Live diff summary vs Original Snapshot
  const diffStats = useMemo(() => {
    const origSet = new Set(
      originalSnapshot.bindings
        .filter((b) => !b.isDefault)
        .map((b) => `${b.js}::${b.rawCtrl || b.ctrl}::${b.actionMap}::${b.action}::${b.activationMode || ''}`)
    );
    const curSet = new Set(
      bindings
        .filter((b) => !b.isDefault)
        .map((b) => `${b.js}::${b.rawCtrl || b.ctrl}::${b.actionMap}::${b.action}::${b.activationMode || ''}`)
    );
    let added = 0;
    let removed = 0;
    for (const k of curSet) if (!origSet.has(k)) added++;
    for (const k of origSet) if (!curSet.has(k)) removed++;
    return { added, removed, total: added + removed };
  }, [bindings, originalSnapshot]);

  if (!setupDrawerTab) return null;

  const curRigSig = rigSlots.map((s) => s.templateId).sort().join('|');
  const hasJs1AndJs2 = rigSlots.some((s) => s.js === 'js1') && rigSlots.some((s) => s.js === 'js2');
  const myProfiles = managedProfiles.filter((p) => p.sourceType !== 'starter' || p.id === activeProfileId);

  return (
    <div className="setup-backdrop" onClick={() => setSetupDrawerTab(null)}>
      <aside className="setup-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-hdr">
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>⚙️ Cockpit Setup</div>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>
              Game XMLs &amp; Folder • Hardware Rig Translator • Change Log &amp; Revert
            </div>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={() => setSetupDrawerTab(null)}>
            ✕
          </button>
        </div>

        {/* 3-Tab Switcher */}
        <div style={{ display: 'flex', gap: 6, padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
          {(
            [
              ['xmls', `📁 My Profile & SC Folder (${myProfiles.length})`],
              ['rig', `🎛️ Hardware Rig (${rigSlots.length})`],
              ['log', `📜 Change Log (${changeLog.length})`],
            ] as const
          ).map(([id, lbl]) => (
            <button
              key={id}
              className={`btn btn-sm ${setupDrawerTab === id ? 'btn-primary' : ''}`}
              onClick={() => setSetupDrawerTab(id)}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="drawer-body">
          {/* TAB 1: GAME XMLS & FOLDER CONNECTION */}
          {setupDrawerTab === 'xmls' && (
            <>
              <div
                style={{
                  background: localBridgeAvailable
                    ? 'rgba(34, 197, 94, 0.1)'
                    : 'rgba(14, 165, 233, 0.1)',
                  border: `1px solid ${localBridgeAvailable ? 'rgba(34, 197, 94, 0.45)' : 'rgba(56, 189, 248, 0.35)'}`,
                  borderRadius: 10,
                  padding: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <div style={{ fontWeight: 800, fontSize: 12.5 }}>
                    {localBridgeAvailable
                      ? '⚡ Desktop App — Auto-Connected SC Install'
                      : '📂 Star Citizen Game Folder (LIVE / PTU / EPTU)'}
                  </div>
                  {localBridgeAvailable && (
                    <span className="mode-pill local" style={{ padding: '2px 7px', fontSize: 10, cursor: 'default' }}>
                      <span className="mode-dot" />
                      Desktop App
                    </span>
                  )}
                </div>

                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 8 }}>
                  {connectedFolderName ? (
                    <>
                      Connected to <b>{connectedFolderPath || connectedFolderName}</b>. Writes to active{' '}
                      <code>actionmaps.xml</code> automatically create a timestamped <code>.bak</code> backup.
                    </>
                  ) : (
                    <>
                      Pick your StarCitizen folder (or drag-and-drop any <code>.xml</code> anywhere on the app), or use
                      the Windows Desktop App for zero-prompt auto-detection across all drives.
                    </>
                  )}
                </div>

                {/* Discovered Installs Switcher (Local Mode) */}
                {discoveredInstalls.length > 1 && (
                  <div style={{ marginBottom: 8 }}>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: '#86efac', marginBottom: 4 }}>
                      SWITCH DETECTED SC INSTALL ({discoveredInstalls.length}):
                    </div>
                    <select
                      className="select"
                      style={{ width: '100%' }}
                      value={connectedFolderPath || ''}
                      onChange={(e) => void selectInstallRoot(e.target.value)}
                    >
                      {discoveredInstalls.map((inst) => (
                        <option key={inst.rootPath} value={inst.rootPath}>
                          {inst.label} ({inst.channels.join(', ')})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={!activeFsAdapter.isSupported()}
                    onClick={() => void connectGameFolder()}
                  >
                    📂 {connectedFolderName ? 'Change SC Folder' : 'Connect SC Folder'}
                  </button>
                  {localBridgeAvailable && connectedFolderName && (
                    <button
                      className="btn btn-sm"
                      onClick={() => void openGameFolder('mappings')}
                    >
                      📂 Open Mappings Folder
                    </button>
                  )}
                  <button className="btn btn-sm" onClick={() => fileRef.current?.click()}>
                    ＋ Import Single XML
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
                      e.target.value = '';
                    }}
                  />
                </div>

                {connectedFolderName && availableChannels.length > 0 && (
                  <div style={{ display: 'flex', gap: 5, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>Channel:</span>
                    {availableChannels.map((ch) => (
                      <button
                        key={ch}
                        className={`chip ${activeChannel === ch ? 'active' : ''}`}
                        onClick={() => void switchChannel(ch)}
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                <div className="ctrl-group-title" style={{ margin: 0 }}>
                  Your Cockpit Files &amp; Exports
                </div>
                <button
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    setSetupDrawerTab(null);
                    reopenOnboarding();
                  }}
                >
                  🚀 Switch Hardware Starter
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {myProfiles.map((p) => {
                  const isAct = p.id === activeProfileId;
                  return (
                    <div
                      key={p.id}
                      style={{
                        padding: 9,
                        borderRadius: 10,
                        background: isAct ? 'rgba(245, 158, 11, 0.12)' : 'rgba(15, 23, 42, 0.85)',
                        border: `1px solid ${isAct ? 'var(--amber)' : 'rgba(56,189,248,0.18)'}`,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <div style={{ minWidth: 0 }}>
                          {renamingId === p.id ? (
                            <div style={{ display: 'flex', gap: 4 }}>
                              <input
                                className="input"
                                value={renameVal}
                                onChange={(e) => setRenameVal(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    renameProfile(p.id, renameVal);
                                    setRenamingId(null);
                                  }
                                }}
                                autoFocus
                              />
                              <button
                                className="btn btn-sm btn-primary"
                                onClick={() => {
                                  renameProfile(p.id, renameVal);
                                  setRenamingId(null);
                                }}
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                              {p.locked ? '🔒 ' : p.sourceType === 'starter' ? '⭐ ' : p.sourceType === 'shared' ? '🔗 ' : '📄 '}
                              {p.label}
                              {p.dirty && <span style={{ color: '#fbbf24', marginLeft: 5 }}>• modified</span>}
                            </div>
                          )}
                          <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                            {p.relPath} • {p.bindings.filter((b) => !b.isDefault).length} custom binds
                            {p.rawXml ? ' • Curves preserved ✓' : ''}
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                          {!isAct && (
                            <button className="btn btn-sm btn-primary" onClick={() => selectProfile(p.id)}>
                              Load
                            </button>
                          )}
                          <button className="btn btn-sm" onClick={() => duplicateProfile(p.id)} title="Duplicate as export profile">
                            ⧉
                          </button>
                          {!p.locked && p.sourceType !== 'starter' && (
                            <>
                              <button
                                className="btn btn-sm"
                                onClick={() => {
                                  setRenamingId(p.id);
                                  setRenameVal(p.label);
                                }}
                                title="Rename export profile"
                              >
                                ✎
                              </button>
                              <button className="btn btn-sm btn-danger" onClick={() => deleteProfile(p.id)} title="Remove">
                                ✕
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* TAB 2: HARDWARE RIG & ERGONOMIC TRANSLATOR */}
          {setupDrawerTab === 'rig' && (
            <>
              {/* USB Joystick Order / pp_resortdevices Quick Tool */}
              <div
                style={{
                  padding: 10,
                  borderRadius: 10,
                  background: 'rgba(245, 158, 11, 0.1)',
                  border: '1px solid rgba(245, 158, 11, 0.38)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, fontSize: 12.5, color: '#fde68a' }}>
                    🔀 USB Joystick Order / pp_resortdevices
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                    Windows shuffled your sticks? Swap <code>js1 ↔ js2</code> or copy the SC console command.
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  {hasJs1AndJs2 && (
                    <button className="btn btn-sm btn-amber" onClick={() => swapJoystickSlots('js1', 'js2')}>
                      ⇄ Swap js1 ↔ js2
                    </button>
                  )}
                  <button
                    className="btn btn-sm"
                    onClick={() => {
                      setSetupDrawerTab(null);
                      setDeviceOrderModalOpen(true);
                    }}
                  >
                    Open Tool
                  </button>
                </div>
              </div>

              <div className="ctrl-group-title">Quick Hardware Presets (Auto-Translates Binds)</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {Object.values(rigPresets).map((rp) => {
                  const sig = rp.slots.map((s) => s.templateId).sort().join('|');
                  const match = sig === curRigSig;
                  return (
                    <button
                      key={rp.id}
                      className={`cluster-pill ${match ? 'active' : ''}`}
                      style={{ flexDirection: 'column', alignItems: 'flex-start', padding: 8 }}
                      onClick={() => switchRigPreset(rp.id)}
                    >
                      <span style={{ fontWeight: 800 }}>
                        {rp.label} {match ? '✓' : ''}
                      </span>
                      <span style={{ fontSize: 10, color: 'var(--muted)' }}>
                        {rp.slots.map((s) => devices[s.templateId]?.shortName).join(' • ')}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="ctrl-group-title" style={{ marginTop: 6 }}>
                Active Controller Slots (Swap Any Stick to Translate Live)
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {rigSlots.map((sl, idx) => (
                  <div
                    key={`${sl.js}_${idx}`}
                    style={{
                      padding: 8,
                      borderRadius: 10,
                      background: 'rgba(15, 23, 42, 0.85)',
                      border: '1px solid var(--border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="js-badge">{sl.js}</span>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <select
                          className="select"
                          style={{ padding: '3px 6px' }}
                          value={sl.js}
                          onChange={(e) => changeSlotJs(idx, e.target.value)}
                        >
                          {['js1', 'js2', 'js3', 'js4', 'js5', 'js6', 'js7', 'js8', 'kb1', 'mouse1'].map((j) => (
                            <option key={j} value={j}>
                              {j}
                            </option>
                          ))}
                        </select>
                        <button className="btn btn-sm btn-danger" onClick={() => removeRigSlot(idx)}>
                          Remove
                        </button>
                      </div>
                    </div>
                    <select
                      className="select"
                      value={sl.templateId}
                      onChange={(e) => swapSlotTemplate(idx, e.target.value)}
                    >
                      {Object.values(devices).map((d) => (
                        <option key={d.id} value={d.id}>
                          [{d.brand}] {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                <select
                  className="select"
                  style={{ flex: 1 }}
                  value={addTemplateId}
                  onChange={(e) => setAddTemplateId(e.target.value)}
                >
                  {Object.values(devices).map((d) => (
                    <option key={d.id} value={d.id}>
                      [{d.brand}] {d.name}
                    </option>
                  ))}
                </select>
                <button className="btn btn-primary" onClick={() => addRigSlot(addTemplateId)}>
                  ＋ Add Device
                </button>
              </div>
            </>
          )}

          {/* TAB 3: CHANGE LOG & ORIGINAL SNAPSHOT REVERT */}
          {setupDrawerTab === 'log' && (
            <>
              <div
                style={{
                  padding: 10,
                  borderRadius: 10,
                  background: 'rgba(245, 158, 11, 0.08)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, fontSize: 12.5 }}>Original Profile Snapshot</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                    {diffStats.total === 0
                      ? 'Matches original loaded snapshot (0 changes).'
                      : `+${diffStats.added} added, -${diffStats.removed} removed since load.`}
                  </div>
                </div>
                <button
                  className="btn btn-sm btn-amber"
                  disabled={diffStats.total === 0}
                  onClick={revertToOriginal}
                >
                  ↺ Revert to Original
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="ctrl-group-title" style={{ margin: 0 }}>
                  Session Telemetry Log ({changeLog.length})
                </span>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button className="btn btn-sm" onClick={() => exportChangeLog('log')}>
                    ⬇ .log
                  </button>
                  <button className="btn btn-sm" onClick={() => exportChangeLog('json')}>
                    ⬇ .json
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {changeLog.map((e) => (
                  <div
                    key={e.id}
                    style={{
                      padding: '7px 9px',
                      borderRadius: 8,
                      background: 'rgba(15, 23, 42, 0.8)',
                      border: '1px solid rgba(148, 163, 184, 0.16)',
                      fontSize: 11.5,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontWeight: 700 }}>{e.summary}</span>
                      <span style={{ fontSize: 10, color: 'var(--muted)', flexShrink: 0 }}>{e.ts}</span>
                    </div>
                    {e.detail && <div style={{ fontSize: 10, color: '#7dd3fc', marginTop: 2 }}>{e.detail}</div>}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
};
