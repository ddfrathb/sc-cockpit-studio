import React, { useMemo, useState } from 'react';
import { getCachedConflicts, useCockpitStore } from '../store/useCockpitStore';
import { patchScXml, validateScExport } from '../core/scXml';

export const ExportModal: React.FC = () => {
  const {
    exportModalOpen,
    setExportModalOpen,
    managedProfiles,
    activeProfileId,
    bindings,
    rigSlots,
    devices,
    localBridgeAvailable,
    connectedFolderName,
    activeChannel,
    saveToConnectedFolder,
    downloadExportXml,
    openGameFolder,
  } = useCockpitStore();

  const activeProf = managedProfiles.find((p) => p.id === activeProfileId);
  const [target, setTarget] = useState<'mapping_export' | 'active_game'>(
    activeProf?.sourceType === 'active_game' ? 'active_game' : 'mapping_export'
  );
  const [profileName, setProfileName] = useState(
    (activeProf?.label || 'CockpitStudio_Custom').replace(/[^A-Za-z0-9._-]+/g, '_')
  );
  const [includeKbm, setIncludeKbm] = useState(true);
  const [saving, setSaving] = useState(false);

  const previewXml = useMemo(() => {
    if (!exportModalOpen) return '';
    return patchScXml(bindings, rigSlots, devices, {
      target,
      profileName,
      includeKbmCustom: includeKbm,
      originalRawXml: activeProf?.rawXml,
    });
  }, [exportModalOpen, bindings, rigSlots, devices, target, profileName, includeKbm, activeProf?.rawXml]);

  const issues = useMemo(() => {
    if (!exportModalOpen) return [];
    return validateScExport(bindings, rigSlots, {
      target,
      profileName,
      includeKbmCustom: includeKbm,
    });
  }, [exportModalOpen, bindings, rigSlots, target, profileName, includeKbm]);

  const conflicts = useMemo(() => (exportModalOpen ? getCachedConflicts(bindings) : []), [exportModalOpen, bindings]);

  if (!exportModalOpen) return null;

  const safeName = (profileName.trim() || 'CockpitStudio_Custom').replace(/[^A-Za-z0-9._-]+/g, '_');
  const outFile = target === 'active_game' ? 'Profiles/default/actionmaps.xml' : `Controls/Mappings/layout_${safeName}_exported.xml`;

  return (
    <div className="modal-backdrop" onClick={() => setExportModalOpen(false)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-hdr">
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>💾 Export Star Citizen 5.0 XML</div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              {activeProf?.rawXml
                ? 'DOM-Patching Mode Active: preserves all <deviceoptions> deadzones, curves, inversions, activation modes, and untouched maps.'
                : 'Clean Star Citizen 5.0 XML generator for your configured hardware rig.'}
            </div>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={() => setExportModalOpen(false)}>
            ✕
          </button>
        </div>

        <div className="drawer-body" style={{ gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              className={`cluster-pill ${target === 'mapping_export' ? 'active' : ''}`}
              style={{ flexDirection: 'column', alignItems: 'flex-start', padding: 10 }}
              onClick={() => setTarget('mapping_export')}
            >
              <span style={{ fontWeight: 800 }}>📄 Control Profile Export</span>
              <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                Controls\Mappings\layout_&lt;Name&gt;_exported.xml (loadable in SC Control Profiles)
              </span>
            </button>
            <button
              className={`cluster-pill ${target === 'active_game' ? 'active' : ''}`}
              style={{ flexDirection: 'column', alignItems: 'flex-start', padding: 10 }}
              onClick={() => setTarget('active_game')}
            >
              <span style={{ fontWeight: 800 }}>🔒 Active Game File (actionmaps.xml)</span>
              <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                Profiles\default\actionmaps.xml • Always enforces profileName=&quot;default&quot; + .bak backup
              </span>
            </button>
          </div>

          {target === 'mapping_export' && (
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700, color: '#93c5fd', display: 'block', marginBottom: 4 }}>
                Control Profile Name:
              </label>
              <input
                className="input"
                style={{ width: '100%' }}
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
              />
            </div>
          )}

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={includeKbm} onChange={(e) => setIncludeKbm(e.target.checked)} />
            Include custom Keyboard &amp; Mouse overrides (SC defaults are omitted cleanly)
          </label>

          {/* Conflict Warning */}
          {conflicts.length > 0 && (
            <div className="conflict-alert-box" style={{ fontSize: 11.5, color: '#fecaca' }}>
              ⚠️ <b>{conflicts.length} binding {conflicts.length === 1 ? 'conflict' : 'conflicts'} detected</b> in the same mode. You can still export, or close and click the Conflicts pill in the filter bar to inspect them.
            </div>
          )}

          {/* Validation Summary */}
          {issues.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {issues.map((iss, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '6px 9px',
                    borderRadius: 8,
                    fontSize: 11.5,
                    background: iss.level === 'warning' ? 'rgba(245,158,11,0.12)' : 'rgba(56,189,248,0.1)',
                    border: `1px solid ${iss.level === 'warning' ? 'rgba(245,158,11,0.45)' : 'rgba(56,189,248,0.35)'}`,
                  }}
                >
                  {iss.level === 'warning' ? '⚠️ ' : 'ℹ️ '}
                  {iss.message}
                </div>
              ))}
            </div>
          )}

          {/* XML Preview */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <span className="ctrl-group-title" style={{ margin: 0 }}>
                Target: <code>{outFile}</code>
              </span>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>{previewXml.length.toLocaleString()} bytes</span>
            </div>
            <pre
              style={{
                margin: 0,
                maxHeight: 220,
                overflow: 'auto',
                padding: 10,
                borderRadius: 8,
                background: '#050912',
                border: '1px solid var(--border)',
                fontSize: 11,
                color: '#cbd5e1',
                fontFamily: 'ui-monospace, Consolas, monospace',
              }}
            >
              {previewXml.slice(0, 6000)}
              {previewXml.length > 6000 ? '\n... (truncated preview)' : ''}
            </pre>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div>
              {localBridgeAvailable && connectedFolderName && (
                <button
                  className="btn btn-sm"
                  onClick={() => void openGameFolder(target === 'active_game' ? 'profiles' : 'mappings')}
                >
                  📂 Open Target Folder
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn" onClick={() => setExportModalOpen(false)}>
                Cancel
              </button>
              <button
                className="btn"
                onClick={() => {
                  downloadExportXml(target, profileName, includeKbm);
                  setExportModalOpen(false);
                }}
              >
                ⬇ Download XML
              </button>
              {connectedFolderName && (
                <button
                  className={`btn ${localBridgeAvailable ? 'btn-green' : 'btn-primary'}`}
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      await saveToConnectedFolder(target, profileName, includeKbm);
                      setExportModalOpen(false);
                    } finally {
                      setSaving(false);
                    }
                  }}
                >
                  {saving
                    ? 'Saving...'
                    : localBridgeAvailable
                      ? `⚡ Save Directly to ${activeChannel}`
                      : `💾 Save Directly to ${activeChannel}`}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
