import React, { useMemo, useState } from 'react';
import { useCockpitStore } from '../store/useCockpitStore';
import {
  buildShareUrl,
  encodeShareProfile,
  formatDiscordSummary,
} from '../core/shareCodec';

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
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

export const ShareModal: React.FC = () => {
  const {
    shareModalOpen,
    setShareModalOpen,
    managedProfiles,
    activeProfileId,
    rigSlots,
    bindings,
    devices,
    importShareCode,
    downloadExportXml,
    showToast,
  } = useCockpitStore();

  const [copiedKey, setCopiedKey] = useState<'url' | 'code' | 'discord' | null>(null);
  const [pasteInput, setPasteInput] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'share' | 'import'>('share');

  const activeProf = managedProfiles.find((p) => p.id === activeProfileId);
  const label = activeProf?.label || 'Custom SC 5.0 Rig';

  const sharePayload = useMemo(() => {
    if (!shareModalOpen) return { url: '', code: '', discord: '' };
    const code = encodeShareProfile({ label, rigSlots, bindings });
    const url = buildShareUrl({ label, rigSlots, bindings });
    const discord = formatDiscordSummary({
      label,
      rigSlots,
      bindings,
      devices,
      shareCode: code,
      shareUrl: url,
    });
    return { url, code, discord };
  }, [shareModalOpen, label, rigSlots, bindings, devices]);

  if (!shareModalOpen) return null;

  const customCount = bindings.filter((b) => !b.isDefault).length;

  const handleCopy = async (kind: 'url' | 'code' | 'discord', value: string, toastMsg: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedKey(kind);
      showToast(toastMsg, 'success');
      setTimeout(() => setCopiedKey((cur) => (cur === kind ? null : cur)), 2200);
    } else {
      showToast('Could not access clipboard — please copy manually.', 'warn');
    }
  };

  const handleImportSubmit = () => {
    const trimmed = pasteInput.trim();
    if (!trimmed) return;
    setPasteError(null);
    const ok = importShareCode(trimmed);
    if (ok) {
      setPasteInput('');
      setShareModalOpen(false);
    } else {
      setPasteError('Invalid share link or sc5_ code. Make sure you copied the full URL or code.');
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => setShareModalOpen(false)}>
      <div className="modal-card" style={{ width: 720 }} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-hdr">
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>🔗 Share &amp; Import Cockpit Build</div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              Share <b>{label}</b> ({rigSlots.length} devices, {customCount} custom binds) via live URL, Discord summary, or XML.
            </div>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={() => setShareModalOpen(false)}>
            ✕
          </button>
        </div>

        {/* Tab Bar */}
        <div style={{ display: 'flex', gap: 6, padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
          <button
            className={`btn btn-sm ${activeTab === 'share' ? 'btn-primary' : ''}`}
            onClick={() => setActiveTab('share')}
          >
            🚀 Share This Build
          </button>
          <button
            className={`btn btn-sm ${activeTab === 'import' ? 'btn-primary' : ''}`}
            onClick={() => setActiveTab('import')}
          >
            📥 Load Friend&apos;s Share Code
          </button>
        </div>

        <div className="drawer-body" style={{ gap: 14 }}>
          {activeTab === 'share' ? (
            <>
              {/* 1. Live Share URL */}
              <div
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: 'linear-gradient(135deg, rgba(14,165,233,0.12), rgba(15,23,42,0.92))',
                  border: '1px solid rgba(56,189,248,0.4)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 13 }}>🌐 Live Shareable Link</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      Anyone opening this link auto-loads your exact rig &amp; keybinds — zero server or account needed.
                    </div>
                  </div>
                  <button
                    className={`btn btn-sm ${copiedKey === 'url' ? 'btn-green' : 'btn-primary'}`}
                    onClick={() => void handleCopy('url', sharePayload.url, 'Copied live #share URL to clipboard!')}
                  >
                    {copiedKey === 'url' ? '✓ Copied Link' : '📋 Copy Link'}
                  </button>
                </div>
                <input
                  className="input"
                  readOnly
                  value={sharePayload.url}
                  onFocus={(e) => e.currentTarget.select()}
                  style={{ width: '100%', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 11 }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                    Compact code: <code>{sharePayload.code.slice(0, 26)}…</code> ({sharePayload.code.length} chars)
                  </span>
                  <button
                    className={`btn btn-sm ${copiedKey === 'code' ? 'btn-green' : ''}`}
                    onClick={() => void handleCopy('code', sharePayload.code, 'Copied sc5_ share code to clipboard!')}
                  >
                    {copiedKey === 'code' ? '✓ Copied Code' : 'Copy sc5_ Code'}
                  </button>
                </div>
              </div>

              {/* 2. Discord-Ready Markdown Summary */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <div className="ctrl-group-title" style={{ margin: 0 }}>
                      💬 Discord-Ready Build Summary (Markdown)
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      Paste directly into your Org Discord or Reddit with formatted hardware &amp; keybind highlights.
                    </div>
                  </div>
                  <button
                    className={`btn btn-sm ${copiedKey === 'discord' ? 'btn-green' : 'btn-primary'}`}
                    onClick={() =>
                      void handleCopy('discord', sharePayload.discord, 'Copied Discord Markdown summary!')
                    }
                  >
                    {copiedKey === 'discord' ? '✓ Copied Markdown' : '📋 Copy for Discord'}
                  </button>
                </div>
                <pre
                  style={{
                    margin: 0,
                    maxHeight: 200,
                    overflow: 'auto',
                    padding: 10,
                    borderRadius: 10,
                    background: '#050912',
                    border: '1px solid var(--border)',
                    fontSize: 11,
                    lineHeight: 1.45,
                    color: '#cbd5e1',
                    fontFamily: 'ui-monospace, Consolas, monospace',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {sharePayload.discord}
                </pre>
              </div>

              {/* Footer Actions */}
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
                    downloadExportXml('mapping_export', label, true);
                  }}
                >
                  ⬇ Download .XML Export
                </button>
                <button className="btn btn-primary" onClick={() => setShareModalOpen(false)}>
                  Done
                </button>
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Paste a friend&apos;s <code>#share=sc5_...</code> URL or raw <code>sc5_...</code> share code below to load their rig and keybinds into your workspace.
              </div>
              <textarea
                className="input"
                rows={4}
                style={{
                  width: '100%',
                  fontFamily: 'ui-monospace, Consolas, monospace',
                  fontSize: 11.5,
                  resize: 'vertical',
                }}
                placeholder="Paste https://...#share=sc5_... or sc5_..."
                value={pasteInput}
                onChange={(e) => {
                  setPasteInput(e.target.value);
                  setPasteError(null);
                }}
              />
              {pasteError && (
                <div className="conflict-alert-box" style={{ fontSize: 11.5, color: '#fecaca' }}>
                  ⚠️ {pasteError}
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn" onClick={() => setShareModalOpen(false)}>
                  Cancel
                </button>
                <button
                  className="btn btn-primary"
                  disabled={!pasteInput.trim()}
                  onClick={handleImportSubmit}
                >
                  📥 Load Shared Profile
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
