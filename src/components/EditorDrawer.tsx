import React, { useMemo, useState } from 'react';
import { getCachedConflicts, resolveLearnedCtrl, useCockpitStore, type LearnedControlMap } from '../store/useCockpitStore';
import { G502X_SVG } from '../core/g502xSvg';
import { UNBIND_CTRL, getConflictsForControl } from '../core/scXml';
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

const ACTIVATION_OPTIONS: { id: ActivationMode; label: string }[] = [
  { id: 'press', label: 'Normal' },
  { id: 'hold', label: 'Hold' },
  { id: 'double_tap', label: '2× Tap' },
];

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
  const [kbMod, setKbMod] = useState('');
  const [newActMode, setNewActMode] = useState<ActivationMode>('press');

  const parsedSel = useMemo(() => {
    if (!selectedKey) return null;
    const idx = selectedKey.indexOf('_');
    return { js: selectedKey.slice(0, idx), ctrl: selectedKey.slice(idx + 1) };
  }, [selectedKey]);

  const categories = useMemo(() => ['All', ...Array.from(new Set(catalog.map((c) => c.category)))], [catalog]);

  const filteredCatalog = useMemo(() => {
    const q = actionQuery.trim().toLowerCase();
    return catalog
      .filter((c) => {
        if (catTab !== 'All' && c.category !== catTab) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.action.toLowerCase().includes(q) ||
          c.category.toLowerCase().includes(q) ||
          (c.desc || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 80);
  }, [catalog, actionQuery, catTab]);

  const allConflicts = useMemo(() => getCachedConflicts(bindings), [bindings]);

  if (!editorOpen || !parsedSel) return null;

  const { js, ctrl } = parsedSel;
  const slot = rigSlots.find((s) => s.js === js);
  const tmpl = slot ? devices[slot.templateId] : undefined;
  const cluster = findControlCluster(tmpl, ctrl, learnedControls);
  const ctrlInfo = cluster?.controls.find(
    (c) => c.ctrl === ctrl || resolveLearnedCtrl(learnedControls, tmpl?.id, c.ctrl) === ctrl
  );
  const defaultCtrl = ctrlInfo?.ctrl || ctrl;
  const isAxisControl = Boolean(cluster?.isAxisGroup);
  const isUsbDevice = /^js\d+$/i.test(js);
  const isDeviceCustomized = Boolean(tmpl && customizedDevices[tmpl.id]);
  const templateLearnedCount = tmpl ? Object.keys(learnedControls[tmpl.id] || {}).length : 0;
  const isLearnedCtrl = Boolean(tmpl && learnedControls[tmpl.id]?.[defaultCtrl]);
  const isSeenLive = Boolean(seenLiveKeys[`${js}_${ctrl}`]);
  const showUnverified =
    isDeviceCustomized &&
    (ctrlInfo as (DeviceControl & { verified?: boolean }) | undefined)?.verified === false &&
    !isLearnedCtrl &&
    !isSeenLive;
  const isArmedHere =
    Boolean(learningTarget) &&
    learningTarget?.js === js &&
    learningTarget?.defaultCtrl === defaultCtrl;
  const ctrlBinds = bindings.filter((b) => !b.unbind && b.js === js && (b.ctrl === ctrl || b.rawCtrl === ctrl));
  const deviceUnbinds = bindings.filter((b) => b.js === js && (b.unbind || b.ctrl === UNBIND_CTRL));
  const ctrlConflicts = getConflictsForControl(allConflicts, js, ctrl);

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

      <div className="drawer-body">
        {/* Live Framed Hardware Visual + Pulsing Pin + Sibling Cluster Switcher */}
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

        {/* Binding Conflict Alert Banner */}
        {ctrlConflicts.length > 0 && (
          <div className="conflict-alert-box">
            <div style={{ fontWeight: 800, fontSize: 12, color: '#fecaca' }}>
              ⚠️ Binding Conflict Detected ({ctrlConflicts.length})
            </div>
            {ctrlConflicts.map((c) => (
              <div key={c.id} style={{ fontSize: 11, color: '#fca5a5', lineHeight: 1.4 }}>
                • {c.reason} — Tip: change one action below to <b>Hold</b> or <b>2× Tap</b>, or unbind it.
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
              padding: '8px 10px',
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
              ⚠ <b>Unverified button number</b> (hardware numbering varies). Press it in Live Input or click Learn.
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
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
            ⇄ Swap Control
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
              fontSize: 11,
              color: 'var(--muted)',
              cursor: 'pointer',
              padding: '4px 2px',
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

        {/* Currently Bound Actions + ActivationMode & Explicit SC Unbind */}
        <div>
          <div className="ctrl-group-title">Currently Bound ({ctrlBinds.length})</div>
          {ctrlBinds.length === 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--muted)', padding: '6px 0' }}>
              No actions bound yet. Pick an action below to bind it.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {ctrlBinds.map((b, i) => {
                const curMode = normalizeActMode(b.activationMode, b.multiTap);
                return (
                  <div
                    key={`${b.actionMap}_${b.action}_${i}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      padding: '8px 9px',
                      borderRadius: 9,
                      background: 'rgba(15, 25, 46, 0.92)',
                      border: '1px solid rgba(56, 189, 248, 0.24)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span className={`dot cat-${b.category}`} />
                          <span>{b.name}</span>
                          {b.isDefault && <span className="def-tag">SC DEFAULT</span>}
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                          {b.actionMap}.{b.action} • {b.mode}
                        </div>
                      </div>
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() => removeBindingFromControl(js, b.rawCtrl || ctrl, b.actionMap, b.action)}
                        title="Remove binding from profile"
                      >
                        ✕
                      </button>
                    </div>

                    {/* Activation Mode + Explicit SC Unbind Row */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                        <span style={{ fontSize: 10, color: 'var(--muted)' }}>Trigger:</span>
                        {ACTIVATION_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            className={`chip ${curMode === opt.id ? 'active' : ''}`}
                            style={{ padding: '2px 7px', fontSize: 10 }}
                            onClick={() =>
                              updateBindingActivation(js, b.rawCtrl || ctrl, b.actionMap, b.action, opt.id)
                            }
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <button
                        className="btn btn-sm btn-ghost"
                        style={{ fontSize: 10, color: '#fca5a5', padding: '2px 6px' }}
                        onClick={() => convertBindingToUnbind(js, b.rawCtrl || ctrl, b.actionMap, b.action)}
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
              borderRadius: 10,
              padding: 8,
            }}
          >
            <div className="ctrl-group-title" style={{ color: '#fde68a', marginBottom: 4 }}>
              ⊘ Explicit SC Unbinds on {js} ({deviceUnbinds.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 110, overflowY: 'auto' }}>
              {deviceUnbinds.map((u, idx) => (
                <div
                  key={`${u.actionMap}_${u.action}_${idx}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11,
                    padding: '4px 6px',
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
                    style={{ fontSize: 10, padding: '2px 6px' }}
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
          <div style={{ background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.4)', borderRadius: 10, padding: 8 }}>
            <div className="ctrl-group-title" style={{ color: '#fde68a' }}>
              Unmapped From Hardware Swap ({unmappedTray.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 110, overflowY: 'auto' }}>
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

        {/* SC 5.0 Action Catalog Picker */}
        <div>
          <div className="ctrl-group-title">Add Star Citizen 5.0 Action</div>

          {/* Activation Mode for new binds */}
          <div style={{ display: 'flex', gap: 4, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>Bind as:</span>
            {ACTIVATION_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                className={`chip ${newActMode === opt.id ? 'active' : ''}`}
                onClick={() => setNewActMode(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {js === 'kb1' && !ctrl.includes('+') && !ctrl.startsWith('ghub_') && (
            <div style={{ display: 'flex', gap: 4, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>Modifier:</span>
              {['', 'lalt', 'ralt', 'lshift', 'lctrl'].map((m) => (
                <button key={m || 'none'} className={`chip ${kbMod === m ? 'active' : ''}`} onClick={() => setKbMod(m)}>
                  {m ? m.toUpperCase() : 'Base'}
                </button>
              ))}
            </div>
          )}

          <input
            className="input"
            style={{ width: '100%', marginBottom: 6 }}
            placeholder="Search SC 5.0 actions (e.g. decoy, decoupled, flares, ping)..."
            value={actionQuery}
            onChange={(e) => setActionQuery(e.target.value)}
          />

          <div className="filter-chips" style={{ marginBottom: 8 }}>
            {categories.map((cat) => (
              <button key={cat} className={`chip ${catTab === cat ? 'active' : ''}`} onClick={() => setCatTab(cat)}>
                {cat}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 240, overflowY: 'auto' }}>
            {filteredCatalog.map((act) => (
              <div
                key={`${act.actionMap}::${act.action}`}
                className="cluster-pill"
                style={{ cursor: 'default', padding: '5px 7px' }}
              >
                <div
                  style={{ minWidth: 0, flex: 1, cursor: 'pointer' }}
                  onClick={() =>
                    assignActionToControl(
                      js,
                      ctrl,
                      act,
                      js === 'kb1' && !ctrl.includes('+') ? kbMod : '',
                      newActMode
                    )
                  }
                >
                  <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className={`dot cat-${act.category}`} />
                    <span>{act.name}</span>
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
                        ctrl,
                        act,
                        js === 'kb1' && !ctrl.includes('+') ? kbMod : '',
                        newActMode
                      )
                    }
                  >
                    ＋ Bind
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
};
