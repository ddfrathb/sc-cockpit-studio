import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getCachedConflicts, useCockpitStore } from './store/useCockpitStore';
import { getVisualOrderedSlots } from './core/layoutEngine';
import { extractShareCodeFromHash } from './core/shareCodec';
import { Navbar } from './components/Navbar';
import { EditorDrawer } from './components/EditorDrawer';
import { SetupDrawer } from './components/SetupDrawer';
import { SelectionDock } from './components/SelectionDock';
import { OnboardingModal } from './components/OnboardingModal';
import { LayoutWizardModal } from './components/LayoutWizardModal';
import { ExportModal } from './components/ExportModal';
import { ShareModal } from './components/ShareModal';
import { DeviceOrderModal } from './components/DeviceOrderModal';
import { AboutModal } from './components/AboutModal';
import { PrintView } from './components/PrintView';
import { StickCard } from './components/cards/StickCard';
import { Panel1Card } from './components/cards/Panel1Card';
import { PedalsCard } from './components/cards/PedalsCard';
import { KeyboardG915XCard } from './components/cards/KeyboardG915XCard';
import { MouseG502XCard } from './components/cards/MouseG502XCard';

const CODE_TO_SC_KB: Record<string, string> = {
  Space: 'space',
  Escape: 'escape',
  Tab: 'tab',
  Enter: 'enter',
  Backspace: 'backspace',
  ShiftLeft: 'lshift',
  ShiftRight: 'rshift',
  ControlLeft: 'lctrl',
  ControlRight: 'rctrl',
  AltLeft: 'lalt',
  AltRight: 'ralt',
  Minus: 'minus',
  Equal: 'equals',
  BracketLeft: 'lbracket',
  BracketRight: 'rbracket',
  Backslash: 'backslash',
  Semicolon: 'semicolon',
  Quote: 'apostrophe',
  Comma: 'comma',
  Period: 'period',
  Slash: 'slash',
  Backquote: 'grave',
  CapsLock: 'capslock',
  Insert: 'insert',
  NumpadAdd: 'np_plus',
};

function mapEventCodeToScKey(code: string): string | null {
  if (CODE_TO_SC_KB[code]) return CODE_TO_SC_KB[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code.toLowerCase();
  return null;
}

const MOUSE_BTN_TO_SC: Record<number, { ctrl: string; label: string }> = {
  0: { ctrl: 'mouse1', label: 'Mouse Left (M1)' },
  2: { ctrl: 'mouse2', label: 'Mouse Right (M2)' },
  1: { ctrl: 'mouse3', label: 'Mouse Middle (M3)' },
  3: { ctrl: 'mouse4', label: 'Mouse Back (M4)' },
  4: { ctrl: 'mouse5', label: 'Mouse Forward (M5)' },
};

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export const App: React.FC = () => {
  const {
    rigSlots,
    devices,
    bindings,
    layoutMode,
    cardLayouts,
    focusedJs,
    toggleFocusJs,
    searchQuery,
    setSearchQuery,
    categoryFilter,
    setCategoryFilter,
    showConflictsOnly,
    setShowConflictsOnly,
    labelDensity,
    toggleLabelDensity,
    undo,
    redo,
    deselectControl,
    learningTarget,
    cancelLearnControl,
    initAppStartup,
    checkForUpdates,
    importXmlText,
    importDeviceMapText,
    pendingDeviceMapImport,
    confirmDeviceMapImport,
    cancelDeviceMapImport,
    importShareCode,
    sharedBannerInfo,
    dismissSharedBanner,
    setExportModalOpen,
    setShareModalOpen,
    showToast,
    toast,
    liveUsbEnabled,
    pressLiveKbmKey,
    releaseLiveKbmKey,
  } = useCockpitStore();

  const [fileDropActive, setFileDropActive] = useState(false);
  const dragDepthRef = useRef(0);

  // Auto-load #share=... & auto-detect Desktop App SC install on startup
  useEffect(() => {
    void initAppStartup();
    const isTauriApp =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { __TAURI__?: { core?: { invoke?: unknown } } }).__TAURI__?.core?.invoke);
    if (isTauriApp) {
      void checkForUpdates(true);
    }
  }, [initAppStartup, checkForUpdates]);

  // Listen for live #share=... URL hash changes
  useEffect(() => {
    const onHash = () => {
      const code = extractShareCodeFromHash(window.location.hash);
      if (code) importShareCode(code);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [importShareCode]);

  // Global Drag-and-Drop XML Import (ignores internal card/wizard drags)
  useEffect(() => {
    const isExternalFileDrag = (e: DragEvent): boolean => {
      const types = Array.from(e.dataTransfer?.types || []);
      if (types.includes('text/sc-slot-js') || types.includes('text/wiz-js')) return false;
      return types.includes('Files');
    };

    const onDragEnter = (e: DragEvent) => {
      if (!isExternalFileDrag(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setFileDropActive(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!isExternalFileDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };

    const onDragLeave = (e: DragEvent) => {
      if (!isExternalFileDrag(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setFileDropActive(false);
    };

    const onDrop = async (e: DragEvent) => {
      if (!isExternalFileDrag(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setFileDropActive(false);

      const files = Array.from(e.dataTransfer?.files || []);
      const xmlFiles = files.filter((f) => f.name.toLowerCase().endsWith('.xml'));
      const deviceMapFiles = files.filter((f) => f.name.toLowerCase().endsWith('.sccs-devicemap.json'));
      if (xmlFiles.length === 0 && deviceMapFiles.length === 0) {
        showToast('Please drop a Star Citizen .xml file or a .sccs-devicemap.json device map.', 'warn');
        return;
      }
      for (const file of xmlFiles) {
        try {
          const text = await file.text();
          importXmlText(file.name, text, 'imported');
        } catch {
          showToast(`Failed to read ${file.name}.`, 'warn');
        }
      }
      for (const file of deviceMapFiles) {
        try {
          const text = await file.text();
          importDeviceMapText(file.name, text);
        } catch {
          showToast(`Failed to read ${file.name}.`, 'warn');
        }
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [importXmlText, importDeviceMapText, showToast]);

  // Always block Mouse4/Mouse5 (Back/Forward) browser navigation inside the app
  useEffect(() => {
    const blockBackForward = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
      }
    };
    window.addEventListener('mousedown', blockBackForward);
    window.addEventListener('mouseup', blockBackForward);
    window.addEventListener('auxclick', blockBackForward);
    return () => {
      window.removeEventListener('mousedown', blockBackForward);
      window.removeEventListener('mouseup', blockBackForward);
      window.removeEventListener('auxclick', blockBackForward);
    };
  }, []);

  // Live Keyboard & Mouse input highlighting when Live Input Monitor is enabled
  useEffect(() => {
    if (!liveUsbEnabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      const scKey = mapEventCodeToScKey(e.code);
      if (!scKey) return;
      pressLiveKbmKey('kb1', scKey, `Keyboard (${scKey.toUpperCase()})`);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const scKey = mapEventCodeToScKey(e.code);
      if (!scKey) return;
      releaseLiveKbmKey('kb1', scKey);
    };

    const onMouseDown = (e: MouseEvent) => {
      if (isEditableTarget(e.target)) return;
      const m = MOUSE_BTN_TO_SC[e.button];
      if (!m) return;
      const el = e.target as HTMLElement | null;
      const clickedInteractive = Boolean(
        e.button === 0 && el?.closest('button, a, select, input, .node, .kb-key, .popover, .navbar, .editor-drawer, .modal-card')
      );
      pressLiveKbmKey('mouse1', m.ctrl, m.label, undefined, clickedInteractive);
    };

    const onMouseUp = (e: MouseEvent) => {
      const m = MOUSE_BTN_TO_SC[e.button];
      if (!m) return;
      releaseLiveKbmKey('mouse1', m.ctrl);
    };

    const onContextMenu = (e: MouseEvent) => {
      if (isEditableTarget(e.target)) return;
      // Suppress browser context menu while Live Input is active so Right-Click testing stays crisp
      e.preventDefault();
    };

    const onWheel = (e: WheelEvent) => {
      if (isEditableTarget(e.target) || e.deltaY === 0) return;
      if (e.deltaY < 0) {
        pressLiveKbmKey('mouse1', 'mwheel_up', 'Mouse Wheel Up', 350);
      } else {
        pressLiveKbmKey('mouse1', 'mwheel_down', 'Mouse Wheel Down', 350);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousedown', onMouseDown, { capture: true });
    window.addEventListener('mouseup', onMouseUp, { capture: true });
    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousedown', onMouseDown, { capture: true });
      window.removeEventListener('mouseup', onMouseUp, { capture: true });
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('wheel', onWheel);
    };
  }, [liveUsbEnabled, pressLiveKbmKey, releaseLiveKbmKey]);

  // Keyboard shortcuts: Ctrl+Z, Ctrl+Y, Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (e.key === 'Escape') {
        if (learningTarget) cancelLearnControl();
        else deselectControl();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, deselectControl, learningTarget, cancelLearnControl]);

  const conflicts = useMemo(() => getCachedConflicts(bindings), [bindings]);

  // Automatically clear conflicts-only filter when user resolves the last conflict
  useEffect(() => {
    if (showConflictsOnly && conflicts.length === 0) {
      setShowConflictsOnly(false);
    }
  }, [conflicts.length, showConflictsOnly, setShowConflictsOnly]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const b of bindings) {
      if (!b.unbind) set.add(b.category);
    }
    return Array.from(set);
  }, [bindings]);

  const orderedSlots = useMemo(() => {
    const all = getVisualOrderedSlots(rigSlots, devices, layoutMode, cardLayouts);
    return focusedJs ? all.filter((s) => s.js === focusedJs) : all;
  }, [rigSlots, devices, layoutMode, cardLayouts, focusedJs]);

  const gridClass = focusedJs
    ? 'cockpit-grid layout-focused'
    : `cockpit-grid layout-${layoutMode}`;

  return (
    <div className={labelDensity === 'full' ? 'density-full' : ''}>
      <Navbar />

      {/* Friendly Shared Build Loaded Banner */}
      {sharedBannerInfo && (
        <div className="share-loaded-banner no-print">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 800, color: '#7dd3fc' }}>🔗 Shared Build Loaded:</span>
            <b>{sharedBannerInfo.label}</b>
            <span style={{ color: 'var(--muted)' }}>
              ({sharedBannerInfo.deviceCount} devices • {sharedBannerInfo.bindCount} custom binds)
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button className="btn btn-sm btn-primary" onClick={() => setExportModalOpen(true)}>
              💾 Save / Export XML
            </button>
            <button className="btn btn-sm" onClick={() => setShareModalOpen(true)}>
              🔗 Share
            </button>
            <button className="btn btn-sm btn-ghost" onClick={dismissSharedBanner} title="Dismiss banner">
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Search, Category Filter & Conflict Pill Strip */}
      <div className="filter-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 260px', maxWidth: 400 }}>
          <input
            className="input"
            style={{ width: '100%' }}
            placeholder="🔍 Search binds across sticks, throttles, keyboard & mouse..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button className="btn btn-sm btn-ghost" onClick={() => setSearchQuery('')}>
              ✕
            </button>
          )}
        </div>

        <div className="filter-chips">
          {categories.map((cat) => (
            <button
              key={cat}
              className={`chip ${categoryFilter === cat ? 'active' : ''}`}
              onClick={() => setCategoryFilter(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {conflicts.length > 0 ? (
            <button
              className={`conflict-pill ${showConflictsOnly ? 'active' : ''}`}
              onClick={() => setShowConflictsOnly(!showConflictsOnly)}
              title="Click to highlight only conflicting bindings across your cockpit"
            >
              ⚠️ {conflicts.length} {conflicts.length === 1 ? 'Conflict' : 'Conflicts'}
              {showConflictsOnly ? ' (Filtered)' : ''}
            </button>
          ) : (
            <span className="conflict-pill clean" title="No conflicting bindings detected in the same mode">
              ✓ 0 Conflicts
            </span>
          )}
          {focusedJs && (
            <button className="btn btn-sm btn-amber" onClick={() => toggleFocusJs(focusedJs)}>
              ⤡ Exit Focus Mode
            </button>
          )}
          <button
            className="btn btn-sm"
            onClick={toggleLabelDensity}
            title="Toggle compact truncated labels vs full multi-line action names"
          >
            Aa {labelDensity === 'compact' ? 'Compact' : 'Full'}
          </button>
        </div>
      </div>

      {/* Main Cockpit Workspace + Optional Docked/Floating Editor Drawer */}
      <div className="workspace-shell">
        <main className="workspace-main">
          <div className={gridClass}>
            {orderedSlots.map((slot) => {
              const tmpl = devices[slot.templateId];
              if (!tmpl) return null;
              if (tmpl.kind === 'panel1') return <Panel1Card key={slot.js} slot={slot} tmpl={tmpl} />;
              if (tmpl.kind === 'pedals') return <PedalsCard key={slot.js} slot={slot} tmpl={tmpl} />;
              if (tmpl.kind === 'keyboard') return <KeyboardG915XCard key={slot.js} slot={slot} tmpl={tmpl} />;
              if (tmpl.kind === 'mouse') return <MouseG502XCard key={slot.js} slot={slot} tmpl={tmpl} />;
              return <StickCard key={slot.js} slot={slot} tmpl={tmpl} />;
            })}
          </div>
        </main>

        <EditorDrawer />
      </div>

      <SelectionDock />
      <SetupDrawer />
      <OnboardingModal />
      <LayoutWizardModal />
      <ExportModal />
      <ShareModal />
      <DeviceOrderModal />
      <AboutModal />
      <PrintView />

      {/* Merge / Replace Confirm Dialog for Imported Device Maps */}
      {pendingDeviceMapImport && (
        <div className="modal-backdrop" onClick={cancelDeviceMapImport}>
          <div className="modal-card" style={{ width: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="drawer-hdr">
              <div>
                <div style={{ fontSize: 15, fontWeight: 800 }}>🎯 Existing Learned Overrides Found</div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  {devices[pendingDeviceMapImport.templateId]?.name || pendingDeviceMapImport.templateId}
                </div>
              </div>
              <button className="btn btn-sm btn-ghost" onClick={cancelDeviceMapImport}>
                ✕
              </button>
            </div>
            <div className="drawer-body" style={{ gap: 12 }}>
              <div style={{ fontSize: 12, lineHeight: 1.5, color: '#cbd5e1' }}>
                You already have learned button overrides for{' '}
                <b>{devices[pendingDeviceMapImport.templateId]?.shortName || pendingDeviceMapImport.templateId}</b>.
                The imported device map contains <b>{Object.keys(pendingDeviceMapImport.learned).length}</b> override(s).
              </div>
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'rgba(245, 158, 11, 0.1)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  fontSize: 11.5,
                  color: '#fde68a',
                }}
              >
                ℹ️ Existing bindings on this device will be migrated to the updated button numbers automatically, just like Learn mode.
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn" onClick={cancelDeviceMapImport}>
                  Cancel
                </button>
                <button className="btn btn-amber" onClick={() => confirmDeviceMapImport('replace')}>
                  Replace Existing
                </button>
                <button className="btn btn-primary" onClick={() => confirmDeviceMapImport('merge')}>
                  Merge Overrides
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Global Drag-and-Drop XML / Device Map Overlay */}
      {fileDropActive && (
        <div className="global-drop-overlay">
          <div className="global-drop-card">
            <div className="global-drop-icon">📄</div>
            <div style={{ fontSize: 20, fontWeight: 900, color: '#e0f2fe' }}>
              Drop Star Citizen XML or Device Map
            </div>
            <div style={{ fontSize: 13, color: 'var(--muted)', maxWidth: 400 }}>
              Supports <code>actionmaps.xml</code>, <code>Controls/Mappings/layout_*_exported.xml</code>, and shareable{' '}
              <code>.sccs-devicemap.json</code> files.
            </div>
          </div>
        </div>
      )}

      {toast && <div className={`toast-banner ${toast.tone || ''}`}>{toast.text}</div>}
    </div>
  );
};

export default App;
