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
    initAppStartup,
    importXmlText,
    importShareCode,
    sharedBannerInfo,
    dismissSharedBanner,
    setExportModalOpen,
    setShareModalOpen,
    showToast,
    toast,
  } = useCockpitStore();

  const [fileDropActive, setFileDropActive] = useState(false);
  const dragDepthRef = useRef(0);

  // Auto-load #share=... & auto-detect Local Companion Bridge on startup
  useEffect(() => {
    void initAppStartup();
  }, [initAppStartup]);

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
      if (xmlFiles.length === 0) {
        showToast('Please drop a Star Citizen .xml keybind file (actionmaps.xml or layout_*_exported.xml).', 'warn');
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
  }, [importXmlText, showToast]);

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
        deselectControl();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, deselectControl]);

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

      {/* Global Drag-and-Drop XML Overlay */}
      {fileDropActive && (
        <div className="global-drop-overlay">
          <div className="global-drop-card">
            <div className="global-drop-icon">📄</div>
            <div style={{ fontSize: 20, fontWeight: 900, color: '#e0f2fe' }}>
              Drop Star Citizen XML to Import
            </div>
            <div style={{ fontSize: 13, color: 'var(--muted)', maxWidth: 380 }}>
              Supports <code>actionmaps.xml</code> and <code>Controls/Mappings/layout_*_exported.xml</code>.
              All curves, deadzones, inversions, and activation modes are preserved.
            </div>
          </div>
        </div>
      )}

      {toast && <div className={`toast-banner ${toast.tone || ''}`}>{toast.text}</div>}
    </div>
  );
};

export default App;
