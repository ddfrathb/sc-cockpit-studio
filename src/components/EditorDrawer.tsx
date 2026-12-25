import React, { useMemo, useState } from 'react';
import {
  getCachedConflicts,
  resolveLearnedCtrl,
  useCockpitStore,
  type LearnedControlMap,
} from '../store/useCockpitStore';
import { G502X_SVG } from '../core/g502xSvg';
import { UNBIND_CTRL, getConflictsForControl } from '../core/scXml';
import {
  getMissingEssentialsCount,
  isAnalogAction,
  rankActionsForControl,
} from '../core/actionRanker';
import { PANEL1_ZONES } from './cards/Panel1Card';
import type { ActivationMode, DeviceControl, DeviceGroup, DeviceTemplate } from '../types/cockpit';

function findControlCluster(
  tmpl: DeviceTemplate | undefined,
  ctrl: string,
  learnedControls: LearnedControlMap
): { id: string; title: string; controls: DeviceControl[]; isAxisGroup?: boolean } | null {
  if (!tmpl) return null;
  const matchesCtrl = (c: DeviceControl) =>
    c.ctrl === ctrl || resolveLearnedCtrl(learnedControls, tmpl.id, c.ctrl) === ctrl;
  if (tmpl.kind === 'panel1') {
    for (const z of PANEL1_ZONES) {
      if (z.controls.some(matchesCtrl)) {
        return { id: z.id, title: z.title, controls: z.controls };
      }
    }
  }
  for (const g of [...(tmpl.outerGroups || []), ...(tmpl.innerGroups || [])]) {
    if (g.controls.some(matchesCtrl)) return g;
  }
  if (tmpl.axes?.some(matchesCtrl)) {
    return { id: 'axes', title: 'Axes', controls: tmpl.axes, isAxisGroup: true };
  }
  return null;
}

function formatShortLocation(loc: string): string {
  return loc.replace(/_button(\d+)$/i, '_B$1').replace(/_mouse(\d+)$/i, '_M$1');
}

const ACTIVATION_OPTIONS: { id: ActivationMode; label: string }[] = [
  { id: 'press', label: 'Normal' },
  { id: 'hold', label: 'Hold' },
  { id: 'double_tap', label: '2× Tap' },
];

const MODIFIER_OPTIONS: { id: string; label: string; color: string }[] = [
  { id: '', label: 'Base', color: '#38bdf8' },
  { id: 'lalt', label: 'L-Alt', color: '#fbbf24' },
  { id: 'ralt', label: 'R-Alt', color: '#c084fc' },
  { id: 'lshift', label: 'L-Shift', color: '#4ade80' },
  { id: 'lctrl', label: 'L-Ctrl', color: '#f87171' },
  { id: 'rctrl', label: 'R-Ctrl', color: '#fb923c' },
];

function extractModifier(rawCtrl: string): string {
  if (!rawCtrl.includes('+')) return '';
  return rawCtrl.split('+')[0].toLowerCase();
}

function getModifierMeta(mod: string): { id: string; label: string; color: string } {
  return MODIFIER_OPTIONS.find((m) => m.id === mod) || { id: mod, label: mod.toUpperCase(), color: '#38bdf8' };
}

export const EditorDrawer: React.FC = () => {
  const {
    selectedKey,
    editorOpen,
    editorDocked,
    rigSlots,
    devices,
    bindings,
    catalog,
    unmappedTray,
    closeEditor,
    toggleEditorDocked,
    selectControl,
    deselectControl,
    startSwapControl,
    clearControl,
    assignActionToControl,
    updateBindingActivation,
    updateBindingModifier,
    addExplicitUnbind,
    convertBindingToUnbind,
    removeBindingFromControl,
    assignUnmappedToControl,
    learnedControls,
    customizedDevices,
    setDeviceCustomized,
    seenLiveKeys,
    learningTarget,
    armLearnControl,
    cancelLearnControl,
    resetLearnedControls,
  } = useCockpitStore();

  const [actionQuery, setActionQuery] = useState('');
  const [catTab, setCatTab] = useState('All');
  const [onlyMissingEssentials, setOnlyMissingEssentials] = useState(false);
  const [addMod, setAddMod] = useState('');
  const [newActMode, setNewActMode] = useState<ActivationMode>('press');
  const [previewExpanded, setPreviewExpanded] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight >= 920 : true
  );

  const parsedSel = useMemo(() => {
    if (!selectedKey) return null;
    const idx = selectedKey.indexOf('_');
    return { js: selectedKey.slice(0, idx), ctrl: selectedKey.slice(idx + 1) };
  }, [selectedKey]);

  const categories = useMemo(() => ['All', ...Array.from(new Set(catalog.map((c) => c.category)))], [catalog]);
  const allConflicts = useMemo(() => getCachedConflicts(bindings), [bindings]);
  const missingEssentialsCount = useMemo(
    () => getMissingEssentialsCount(catalog, bindings),
    [catalog, bindings]
  );

  const selJs = parsedSel?.js || '';
  const selCtrl = parsedSel?.ctrl || '';
  const slot = useMemo(() => rigSlots.find((s) => s.js === selJs), [rigSlots, selJs]);
  const tmpl = slot ? devices[slot.templateId] : undefined;
  const cluster = useMemo(
    () => (parsedSel ? findControlCluster(tmpl, selCtrl, learnedControls) : null),
    [parsedSel, tmpl, selCtrl, learnedControls]
  );

  const rankedActions = useMemo(() => {
    if (!editorOpen || !parsedSel) return [];
    return rankActionsForControl({
      catalog,
      bindings,
      js: parsedSel.js,
      ctrl: parsedSel.ctrl,
      tmpl,
      clusterControls: cluster?.controls,
      query: actionQuery,
      category: catTab,
      onlyMissingEssentials,
    }).slice(0, 120);
  }, [
    editorOpen,
    parsedSel,
    catalog,
    bindings,
    tmpl,
    cluster,
    actionQuery,
    catTab,
    onlyMissingEssentials,
  ]);

  if (!editorOpen || !parsedSel) return null;

  const { js, ctrl } = parsedSel;
  const baseCtrl = ctrl.includes('+') ? ctrl.split('+').slice(-1)[0] : ctrl;
  const ctrlInfo = cluster?.controls.find(
    (c) => c.ctrl === baseCtrl || c.ctrl === ctrl || resolveLearnedCtrl(learnedControls, tmpl?.id, c.ctrl) === baseCtrl
  );
  const defaultCtrl = ctrlInfo?.ctrl || baseCtrl;
  const isAxisControl = Boolean(cluster?.isAxisGroup);
  const isUsbDevice = /^js\d+$/i.test(js);
  const isDeviceCustomized = Boolean(tmpl && customizedDevices[tmpl.id]);
  const templateLearnedCount = tmpl ? Object.keys(learnedControls[tmpl.id] || {}).length : 0;
  const isLearnedCtrl = Boolean(tmpl && learnedControls[tmpl.id]?.[defaultCtrl]);
  const isSeenLive = Boolean(seenLiveKeys[`${js}_${baseCtrl}`]);
  const showUnverified =
    isDeviceCustomized &&
    (ctrlInfo as (DeviceControl & { verified?: boolean }) | undefined)?.verified === false &&
    !isLearnedCtrl &&
    !isSeenLive;
  const isArmedHere =
    Boolean(learningTarget) &&
    learningTarget?.js === js &&
    learningTarget?.defaultCtrl === defaultCtrl;
  // Show ALL bindings on this physical base key/button across every modifier
  const ctrlBinds = bindings.filter((b) => {
    if (b.unbind || b.js !== js) return false;
    const raw = b.rawCtrl || b.ctrl;
    const bBase = raw.includes('+') ? raw.split('+').slice(-1)[0] : raw;
    return bBase === baseCtrl;
  });
  const deviceUnbinds = bindings.filter((b) => b.js === js && (b.unbind || b.ctrl === UNBIND_CTRL));
  const ctrlConflicts = allConflicts.filter((c) => {
    if (c.js !== js) return false;
    const cBase = c.ctrl.includes('+') ? c.ctrl.split('+').slice(-1)[0] : c.ctrl;
    return cBase === baseCtrl;
  });

  const imgSrc = tmpl?.imageKey ? `./assets/${tmpl.imageKey}.png` : null;
  const isL = tmpl?.side === 'left';

  const jumpToPin = (pinId: string) => {
    const pin = tmpl?.pins.find((p) => p.id === pinId);
    if (pin?.ctrl) {
      selectControl(js, pin.ctrl, true);
      return;
    }
    if (tmpl?.kind === 'panel1') {
      const zone = PANEL1_ZONES.find((z) => z.id === (pin?.groupId || pinId));
      if (zone && zone.controls.length > 0) {
        selectControl(js, zone.controls[0].ctrl, true);
        return;
      }
    }
    const g: DeviceGroup | undefined = [...(tmpl?.outerGroups || []), ...(tmpl?.innerGroups || [])].find(
      (x) => x.id === (pin?.groupId || pinId)
    );
    if (g && g.controls.length > 0) {
      selectControl(js, g.controls[0].ctrl, true);
    }
  };

  const normalizeActMode = (mode?: ActivationMode, multiTap?: number): ActivationMode => {
    if (mode === 'double_tap' || (multiTap && multiTap >= 2)) return 'double_tap';
    if (mode === 'hold' || mode === 'delayed_hold' || mode === 'hold_toggle') return 'hold';
    return 'press';
  };

  return (
    <aside className={`editor-drawer ${editorDocked ? '' : 'floating'}`}>
      <div className="drawer-hdr">
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>
            {ctrlInfo?.label || ctrl.toUpperCase()}
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
            <span className="js-badge" style={{ marginRight: 6 }}>
              {js}_{ctrl}
            </span>
            {tmpl?.shortName || js}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => setPreviewExpanded((v) => !v)}
            title={previewExpanded ? 'Collapse hardware preview to maximize action list' : 'Show hardware preview & cluster switcher'}
          >
            {previewExpanded ? '▾ Preview' : '▸ Preview'}
          </button>
          <button
            className="btn btn-sm"
            onClick={toggleEditorDocked}
            title="Switch between Floating overlay and Docked side panel"
          >
            {editorDocked ? '◫ Float' : '◧ Dock'}
          </button>
          <button className="btn btn-sm btn-ghost" onClick={closeEditor}>
            ✕
          </button>
        </div>
      </div>

      <div className="editor-drawer-body">
        {/* Compact Top Section (only takes height it needs) */}
        <div className="editor-top-stack">
          {/* Collapsible Hardware Visual + Sibling Cluster Switcher */}
          {previewExpanded && (
            <div className="editor-visual-box">
              <div className="editor-photo-stage">
                <div className="editor-photo-wrap">
                  {imgSrc ? (
                    <>
                      <img src={imgSrc} alt={tmpl?.name || js} />
                      {(tmpl?.pins || []).map((p) => {
                        const mirrorOpt = (tmpl as (DeviceTemplate & { mirrorPins?: boolean }) | undefined)?.mirrorPins;
                        const shouldMirror =
                          mirrorOpt !== undefined
                            ? mirrorOpt
                            : (tmpl?.brand === 'Virpil' || tmpl?.brand === 'VKB') && !isL && tmpl?.kind === 'stick';
                        const px = shouldMirror ? 100 - p.x : p.x;
                        const isAct = p.ctrl ? p.ctrl === ctrl : cluster?.id === p.id;
                        return (
                          <div
                            key={p.id}
                            className={`hotspot ${isAct ? 'pulse-pin' : ''}`}
                            style={{ left: `${px}%`, top: `${p.y}%` }}
                            onClick={() => jumpToPin(p.id)}
                            title={`Jump to ${p.label}`}
                          >
                            <span className={`hotspot-label ${px > 55 ? 'flip-left' : ''}`}>{p.label}</span>
                          </div>
                        );
                      })}
                    </>
                  ) : tmpl?.kind === 'mouse' ? (
                    <div style={{ width: 108, height: 165, position: 'relative' }}>
                      <div dangerouslySetInnerHTML={{ __html: G502X_SVG }} style={{ width: '100%', height: '100%' }} />
                    </div>
                  ) : (
                    <div style={{ textAlign: 'center', padding: 10 }}>
                      <div style={{ fontSize: 32 }}>
                        {tmpl?.kind === 'keyboard'
                          ? '⌨️'
                          : tmpl?.id.toLowerCase().includes('throttle')
                            ? '🎚️'
                            : '🕹️'}
                      </div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: '#7dd3fc', marginTop: 4 }}>{tmpl?.shortName}</div>
                    </div>
                  )}
                </div>
              </div>

              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 10, fontWeight: 800, color: '#7dd3fc', textTransform: 'uppercase', marginBottom: 4 }}>
                  {cluster ? cluster.title : 'Control Actions'}
                </div>
                {cluster ? (
                  <div className="cluster-pills">
                    {cluster.controls.map((c) => {
                      const effCtrl = resolveLearnedCtrl(learnedControls, tmpl?.id, c.ctrl);
                      const cb = bindings.filter((b) => !b.unbind && b.js === js && b.ctrl === effCtrl);
                      const hasC = getConflictsForControl(allConflicts, js, effCtrl).length > 0;
                      return (
                        <button
                          key={c.ctrl}
                          className={`cluster-pill ${effCtrl === ctrl ? 'active' : ''}`}
                          onClick={() => selectControl(js, effCtrl, true)}
                        >
                          <span style={{ fontWeight: 700 }}>
                            {hasC ? '⚠️ ' : ''}
                            {c.label}
                          </span>
                          <span className="cluster-pill-act">{cb[0]?.name || 'Unbound'}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                    Click any other control on your cockpit to switch live.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Calm, Non-Blocking Same-Mode Overlap Warning */}
          {ctrlConflicts.length > 0 && (
            <div
              style={{
                background: 'rgba(245, 158, 11, 0.11)',
                border: '1px solid rgba(245, 158, 11, 0.45)',
                borderRadius: 9,
                padding: '7px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
              }}
            >
              <div style={{ fontWeight: 800, fontSize: 11.5, color: '#fde68a' }}>
                ⚠️ Same-mode overlap ({ctrlConflicts.length}) — allowed, both actions will trigger unless you set Hold / 2× Tap or a modifier.
              </div>
              {ctrlConflicts.map((c) => (
                <div key={c.id} style={{ fontSize: 10.5, color: '#fcd34d', lineHeight: 1.35 }}>
                  • {c.reason}
                </div>
              ))}
            </div>
          )}

          {/* Armed Learn Mode Banner */}
          {learningTarget && (
            <div className="learn-armed-banner">
              <div style={{ fontSize: 11.5, color: '#d1fae5', lineHeight: 1.35 }}>
                <b>🎯 Learn Armed:</b>{' '}
                {learningTarget.isAxis
                  ? `Move the physical axis for "${learningTarget.label}" on ${learningTarget.js}…`
                  : `Press the physical button for "${learningTarget.label}" on ${learningTarget.js}…`}
              </div>
              <button className="btn btn-sm btn-danger" onClick={cancelLearnControl}>
                Cancel
              </button>
            </div>
          )}

          {/* Unverified Control Notice */}
          {showUnverified && !isArmedHere && (
            <div
              style={{
                padding: '7px 10px',
                borderRadius: 9,
                background: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.42)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 11, color: '#fde68a', lineHeight: 1.35 }}>
                ⚠ <b>Unverified button number</b>. Press it in Live Input or click Learn.
              </div>
              {isUsbDevice && (
                <button
                  className="btn btn-sm btn-amber"
                  onClick={() => armLearnControl(js, defaultCtrl, ctrlInfo?.label || ctrl, isAxisControl)}
                >
                  🎯 Learn
                </button>
              )}
            </div>
          )}

          {/* Quick Toolbar */}
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
            {isUsbDevice && isDeviceCustomized && (
              <button
                className={`btn btn-sm ${isArmedHere ? 'btn-green' : 'btn-amber'}`}
                onClick={() =>
                  isArmedHere
                    ? cancelLearnControl()
                    : armLearnControl(js, defaultCtrl, ctrlInfo?.label || ctrl, isAxisControl)
                }
                title="Press the physical control on your device to record its real Star Citizen button/axis number"
              >
                {isArmedHere ? '🎯 Listening…' : '🎯 Learn'}
              </button>
            )}
            <button className="btn btn-sm" onClick={() => startSwapControl(js, ctrl)}>
              ⇄ Swap
            </button>
            <button
              className="btn btn-sm btn-danger"
              disabled={ctrlBinds.length === 0}
              onClick={() => clearControl(js, ctrl)}
            >
              🗑️ Clear ({ctrlBinds.length})
            </button>
            {tmpl && templateLearnedCount > 0 && (
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => resetLearnedControls(tmpl.id)}
                title={`Reset ${templateLearnedCount} learned button override(s) for ${tmpl.shortName}`}
              >
                ↺ Reset Learned ({templateLearnedCount})
              </button>
            )}
            <button className="btn btn-sm btn-ghost" onClick={deselectControl}>
              Deselect
            </button>
          </div>

          {/* Opt-in Per-Device Custom Button Numbering Toggle */}
          {isUsbDevice && tmpl && (
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                fontSize: 10.5,
                color: 'var(--muted)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={isDeviceCustomized}
                onChange={(e) => setDeviceCustomized(tmpl.id, e.target.checked)}
              />
              <span>I customized this device&apos;s buttons (enable Learn &amp; unverified hints)</span>
            </label>
          )}

          {/* Currently Bound Actions + In-Place Modifier, ActivationMode & Explicit SC Unbind */}
          <div>
            <div className="ctrl-group-title" style={{ marginBottom: 4 }}>
              Currently Bound ({ctrlBinds.length})
            </div>
            {ctrlBinds.length === 0 ? (
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                Unbound — pick a priority-ranked action below.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 220, overflowY: 'auto', paddingRight: 2 }}>
                {ctrlBinds.map((b, i) => {
                  const curMode = normalizeActMode(b.activationMode, b.multiTap);
                  const bRaw = b.rawCtrl || b.ctrl;
                  const curMod = extractModifier(bRaw);
                  const modMeta = getModifierMeta(curMod);
                  const cleanTitle = b.name.replace(/^\[[^\]]+\]\+\s*/, '');
                  return (
                    <div
                      key={`${bRaw}_${b.actionMap}_${b.action}_${i}`}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                        padding: '6px 8px',
                        borderRadius: 8,
                        background: 'rgba(15, 25, 46, 0.92)',
                        border: '1px solid rgba(56, 189, 248, 0.24)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <span
                              className="hud-tooltip-mod"
                              style={{ color: modMeta.color, borderColor: modMeta.color, marginTop: 0 }}
                            >
                              {modMeta.label}
                            </span>
                            <span className={`dot cat-${b.category}`} />
                            <span>{cleanTitle}</span>
                            {b.isDefault && <span className="def-tag">SC DEFAULT</span>}
                          </div>
                          <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>
                            {b.actionMap}.{b.action} • {b.mode}
                          </div>
                        </div>
                        <button
                          className="btn btn-sm btn-danger"
                          style={{ padding: '2px 6px' }}
                          onClick={() => removeBindingFromControl(js, bRaw, b.actionMap, b.action)}
                          title="Remove binding from profile"
                        >
                          ✕
                        </button>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                          {!isAxisControl && !baseCtrl.startsWith('ghub_') && (
                            <select
                              className="select"
                              style={{ padding: '1px 5px', fontSize: 9.5, borderRadius: 5 }}
                              value={curMod}
                              onChange={(e) =>
                                updateBindingModifier(js, bRaw, b.actionMap, b.action, e.target.value)
                              }
                              title="Change modifier combo for this binding"
                            >
                              {MODIFIER_OPTIONS.map((m) => (
                                <option key={m.id || 'base'} value={m.id}>
                                  {m.label}
                                </option>
                              ))}
                            </select>
                          )}
                          <span style={{ fontSize: 9.5, color: 'var(--muted)' }}>Trigger:</span>
                          {ACTIVATION_OPTIONS.map((opt) => (
                            <button
                              key={opt.id}
                              className={`chip ${curMode === opt.id ? 'active' : ''}`}
                              style={{ padding: '1px 6px', fontSize: 9.5 }}
                              onClick={() =>
                                updateBindingActivation(js, bRaw, b.actionMap, b.action, opt.id)
                              }
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        <button
                          className="btn btn-sm btn-ghost"
                          style={{ fontSize: 9.5, color: '#fca5a5', padding: '1px 5px' }}
                          onClick={() => convertBindingToUnbind(js, bRaw, b.actionMap, b.action)}
                          title={`Write explicit SC unbind (${js}_ ) to clear Star Citizen's built-in default`}
                        >
                          ⊘ Unbind in SC
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Explicit SC Unbinds Active on This Device */}
          {deviceUnbinds.length > 0 && (
            <div
              style={{
                background: 'rgba(120, 53, 15, 0.16)',
                border: '1px solid rgba(245, 158, 11, 0.38)',
                borderRadius: 9,
                padding: 7,
              }}
            >
              <div className="ctrl-group-title" style={{ color: '#fde68a', marginBottom: 4 }}>
                ⊘ Explicit SC Unbinds on {js} ({deviceUnbinds.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, maxHeight: 86, overflowY: 'auto' }}>
                {deviceUnbinds.map((u, idx) => (
                  <div
                    key={`${u.actionMap}_${u.action}_${idx}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 10.5,
                      padding: '3px 6px',
                      borderRadius: 6,
                      background: 'rgba(15, 23, 42, 0.75)',
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <code style={{ color: '#fca5a5', marginRight: 5 }}>{js}_ </code>
                      {u.name}
                    </span>
                    <button
                      className="btn btn-sm btn-ghost"
                      style={{ fontSize: 9.5, padding: '1px 5px' }}
                      onClick={() => removeBindingFromControl(js, UNBIND_CTRL, u.actionMap, u.action)}
                      title="Remove explicit unbind (restores Star Citizen default)"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Unmapped Hardware Translation Tray */}
          {unmappedTray.length > 0 && (
            <div style={{ background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.4)', borderRadius: 9, padding: 7 }}>
              <div className="ctrl-group-title" style={{ color: '#fde68a', marginBottom: 4 }}>
                Unmapped From Hardware Swap ({unmappedTray.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, maxHeight: 92, overflowY: 'auto' }}>
                {unmappedTray.map((u, idx) => (
                  <button
                    key={`${u.actionMap}_${u.action}_${idx}`}
                    className="cluster-pill"
                    onClick={() => assignUnmappedToControl(idx, js, ctrl)}
                  >
                    <span>＋ {u.name}</span>
                    <span style={{ fontSize: 10, color: '#fde68a' }}>Place here</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Flex-1 Smart Priority-Ranked SC 5.0 Action Picker (fills all remaining vertical height!) */}
        <div className="editor-picker-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <div className="ctrl-group-title" style={{ margin: 0 }}>
              Add Star Citizen 5.0 Action ({rankedActions.length})
            </div>
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <span style={{ fontSize: 10, color: 'var(--muted)' }}>Bind as:</span>
              {ACTIVATION_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  className={`chip ${newActMode === opt.id ? 'active' : ''}`}
                  style={{ padding: '1px 6px', fontSize: 10 }}
                  onClick={() => setNewActMode(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {!isAxisControl && !baseCtrl.startsWith('ghub_') && (
            <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 10, color: 'var(--muted)' }}>Modifier:</span>
              {MODIFIER_OPTIONS.map((m) => (
                <button
                  key={m.id || 'none'}
                  className={`chip ${addMod === m.id ? 'active' : ''}`}
                  style={{ padding: '1px 6px', fontSize: 10, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  onClick={() => setAddMod(m.id)}
                >
                  <span className="kb-mod-dot" style={{ background: m.color }} />
                  {m.label}
                </button>
              ))}
            </div>
          )}

          <input
            className="input"
            style={{ width: '100%' }}
            placeholder="Search SC 5.0 actions (smart-ranked for this control)..."
            value={actionQuery}
            onChange={(e) => setActionQuery(e.target.value)}
          />

          <div className="filter-chips">
            <button
              className={`chip chip-essential ${onlyMissingEssentials ? 'active' : ''}`}
              onClick={() => setOnlyMissingEssentials((v) => !v)}
              title="Filter to essential Star Citizen 5.0 actions not yet bound anywhere in your rig"
            >
              ⚡ Missing Essentials ({missingEssentialsCount})
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                className={`chip ${catTab === cat ? 'active' : ''}`}
                onClick={() => setCatTab(cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="editor-action-list">
            {rankedActions.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--muted)', padding: '12px 4px', textAlign: 'center' }}>
                {onlyMissingEssentials
                  ? 'All essential Star Citizen 5.0 actions in this filter are bound!'
                  : 'No matching actions found.'}
              </div>
            ) : (
              rankedActions.map((item) => {
                const act = item.action;
                const isAxisAct = isAnalogAction(act);
                const matchesCluster = item.reasons.includes('Matches Cluster');
                return (
                  <div
                    key={`${act.actionMap}::${act.action}`}
                    className="cluster-pill"
                    style={{ cursor: 'default', padding: '6px 8px' }}
                  >
                    <div
                      style={{ minWidth: 0, flex: 1, cursor: 'pointer' }}
                      onClick={() =>
                        assignActionToControl(
                          js,
                          baseCtrl,
                          act,
                          !isAxisControl && !baseCtrl.startsWith('ghub_') ? addMod : '',
                          newActMode
                        )
                      }
                    >
                      <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                        <span className={`dot cat-${act.category}`} />
                        <span>{act.name}</span>
                        {item.isEssential && !item.isBoundAnywhere && (
                          <span className="rank-badge essential">★ Essential</span>
                        )}
                        {matchesCluster && <span className="rank-badge cluster">◎ Matches Cluster</span>}
                        {isAxisAct && <span className="rank-badge axis">Axis</span>}
                        {item.boundLocations.length > 0 && (
                          <span
                            className="rank-badge bound"
                            title={`Already bound on: ${item.boundLocations.join(', ')}`}
                          >
                            On {formatShortLocation(item.boundLocations[0])}
                            {item.boundLocations.length > 1 ? ` +${item.boundLocations.length - 1}` : ''}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                        {act.actionMap}.{act.action}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                      <button
                        className="btn btn-sm btn-ghost"
                        style={{ padding: '2px 5px', fontSize: 10.5, color: '#fca5a5' }}
                        onClick={() => addExplicitUnbind(js, act)}
                        title={`Explicitly unbind "${act.name}" in SC (writes ${js}_ )`}
                      >
                        ⊘
                      </button>
                      <button
                        className="btn btn-sm"
                        style={{ padding: '2px 7px', color: '#38bdf8' }}
                        onClick={() =>
                          assignActionToControl(
                            js,
                            baseCtrl,
                            act,
                            !isAxisControl && !baseCtrl.startsWith('ghub_') ? addMod : '',
                            newActMode
                          )
                        }
                      >
                        ＋ Bind
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
