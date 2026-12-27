import { create } from 'zustand';
import devicesJson from '../data/devices.json';
import catalogJson from '../data/catalog-sc-5.0.json';
import startersJson from '../data/starters.json';
import type {
  ActivationMode,
  Binding,
  BindingConflict,
  CardLayout,
  CatalogAction,
  ChangeLogEntry,
  DeviceTemplate,
  GameChannel,
  LayoutMode,
  ManagedXmlProfile,
  RigPreset,
  RigSlot,
  SavedLayoutPreset,
  StarterProfile,
} from '../types/cockpit';
import { translateSlotBindings } from '../core/roleTranslator';
import { computePhysicalDeskLayout, resolveGridCollisions, swapVisualCards } from '../core/layoutEngine';
import {
  UNBIND_CTRL,
  detectBindingConflicts,
  parseScXml,
  patchScXml,
  swapJoystickInstances,
} from '../core/scXml';
import { decodeShareProfile, extractShareCodeFromHash } from '../core/shareCodec';
import {
  activeFsAdapter,
  autoConnectLocalBridge,
  triggerFileDownload,
  type DiscoveredInstall,
  type FsAdapterMode,
  type OpenFolderTarget,
  type ScannedGameXml,
} from '../core/fsAdapter';
import {
  createGamepadMonitor,
  type ConnectedGamepadInfo,
  type GamepadBackend,
  type GamepadMonitorHandle,
  type LiveInputEvent,
} from '../core/gamepadMonitor';
import {
  applyLearnedControlOverrides,
  parseAndValidateDeviceMap,
  serializeDeviceMap,
  type SccsDeviceMap,
} from '../core/deviceMap';
import { checkForAppUpdate, type UpdateCheckResult } from '../core/updateChecker';

const DEVICES = devicesJson as unknown as Record<string, DeviceTemplate>;
const CATALOG = catalogJson as unknown as CatalogAction[];
const RIG_PRESETS = startersJson.rigPresets as unknown as Record<string, RigPreset>;
const STARTER_PROFILES = startersJson.profiles as unknown as Record<string, StarterProfile>;
const DEFAULT_KBM = startersJson.defaultKbmBindings as unknown as Binding[];

const LS_KEY = 'sc_cockpit_studio_v1_prefs';
const LS_SNAPSHOT_KEY = 'sc_cockpit_studio_v1_snapshot';
const LS_PERSONAL_PRESETS_KEY = 'sc_cockpit_studio_v1_personal_presets';
const LS_LEARNED_CONTROLS_KEY = 'sc_cockpit_studio_v1_learned_controls';
const LS_CUSTOMIZED_DEVICES_KEY = 'sc_cockpit_studio_v1_customized_devices';

function loadCustomizedDevices(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(LS_CUSTOMIZED_DEVICES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v === true) out[k] = true;
    }
    return out;
  } catch {
    return {};
  }
}

function persistCustomizedDevices(map: Record<string, boolean>): void {
  try {
    localStorage.setItem(LS_CUSTOMIZED_DEVICES_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export type LearnedControlMap = Record<string, Record<string, string>>;

export interface LearningTarget {
  js: string;
  templateId: string;
  defaultCtrl: string;
  label: string;
  isAxis: boolean;
  baselineAxes: Record<string, number>;
  armedAt: number;
}

function loadLearnedControls(): LearnedControlMap {
  try {
    const raw = localStorage.getItem(LS_LEARNED_CONTROLS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as LearnedControlMap;
  } catch {
    return {};
  }
}

function persistLearnedControls(map: LearnedControlMap): void {
  try {
    localStorage.setItem(LS_LEARNED_CONTROLS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function resolveLearnedCtrl(
  learnedControls: LearnedControlMap,
  templateId: string | undefined,
  defaultCtrl: string
): string {
  if (!templateId) return defaultCtrl;
  return learnedControls[templateId]?.[defaultCtrl] || defaultCtrl;
}

export type ScFolderScanState = 'unconnected' | 'scanning' | 'scanned' | 'empty';

interface StoredPersonalPreset {
  id: string;
  label: string;
  savedAt: string;
  rigSlots: RigSlot[];
  bindings: Binding[];
  layoutMode: LayoutMode;
  cardLayouts: Record<string, CardLayout>;
}

function loadPersonalPresets(): StoredPersonalPreset[] {
  try {
    const raw = localStorage.getItem(LS_PERSONAL_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is StoredPersonalPreset =>
        Boolean(p && typeof p.id === 'string' && typeof p.label === 'string' && Array.isArray(p.rigSlots) && Array.isArray(p.bindings))
    );
  } catch {
    return [];
  }
}

function persistPersonalPresets(presets: StoredPersonalPreset[]): void {
  try {
    localStorage.setItem(LS_PERSONAL_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // ignore storage quota errors
  }
}

function personalPresetToProfile(p: StoredPersonalPreset): ManagedXmlProfile {
  const safe = p.label.replace(/[^A-Za-z0-9._-]+/g, '_');
  return {
    id: p.id,
    label: p.label,
    fileName: `layout_${safe}_exported.xml`,
    relPath: `Saved Preset (Local • ${p.savedAt})`,
    sourceType: 'imported',
    rigSlots: structuredClone(p.rigSlots),
    bindings: mergeWithDefaultKbm(structuredClone(p.bindings)),
    dirty: false,
  };
}

interface StoredCockpitSnapshot {
  version: 1;
  activeProfileId: string;
  label?: string;
  rigSlots: RigSlot[];
  bindings: Binding[];
  layoutMode: LayoutMode;
  cardLayouts: Record<string, CardLayout>;
  savedLayouts?: SavedLayoutPreset[];
}

function loadPersistedSnapshot(): StoredCockpitSnapshot | null {
  try {
    const raw = localStorage.getItem(LS_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCockpitSnapshot>;
    if (
      parsed.version === 1 &&
      Array.isArray(parsed.rigSlots) &&
      parsed.rigSlots.length > 0 &&
      Array.isArray(parsed.bindings)
    ) {
      return {
        version: 1,
        activeProfileId: typeof parsed.activeProfileId === 'string' ? parsed.activeProfileId : '',
        label: typeof parsed.label === 'string' ? parsed.label : undefined,
        rigSlots: parsed.rigSlots,
        bindings: parsed.bindings,
        layoutMode: parsed.layoutMode || 'physical',
        cardLayouts: parsed.cardLayouts || computePhysicalDeskLayout(parsed.rigSlots, DEVICES),
        savedLayouts: Array.isArray(parsed.savedLayouts) ? parsed.savedLayouts : [],
      };
    }
    return null;
  } catch {
    return null;
  }
}

function persistCockpitSnapshot(snap: StoredCockpitSnapshot): void {
  try {
    localStorage.setItem(LS_SNAPSHOT_KEY, JSON.stringify(snap));
  } catch {
    // ignore storage quota errors
  }
}

// O(1) WeakMap cache so every ControlNode / Card / Drawer shares conflict computation per bindings array
const conflictCache = new WeakMap<Binding[], BindingConflict[]>();
export function getCachedConflicts(bindings: Binding[]): BindingConflict[] {
  let cached = conflictCache.get(bindings);
  if (!cached) {
    cached = detectBindingConflicts(bindings);
    conflictCache.set(bindings, cached);
  }
  return cached;
}

interface HistorySnapshot {
  desc: string;
  bindings: Binding[];
  rigSlots: RigSlot[];
  layoutMode: LayoutMode;
  cardLayouts: Record<string, CardLayout>;
}

interface OriginalSnapshot {
  profileId: string;
  bindings: Binding[];
  rigSlots: RigSlot[];
}

function mergeWithDefaultKbm(bindings: Binding[]): Binding[] {
  const unboundActions = new Set(
    bindings
      .filter((b) => b.unbind && (b.js === 'kb1' || b.js === 'mouse1'))
      .map((b) => `${b.js}::${b.actionMap}::${b.action}`)
  );
  const existingKeys = new Set(
    bindings
      .filter((b) => b.js === 'kb1' || b.js === 'mouse1')
      .map((b) => `${b.js}_${b.rawCtrl || b.ctrl}_${b.actionMap}_${b.action}`)
  );
  const out = bindings.map((b) => ({ ...b }));
  for (const d of DEFAULT_KBM) {
    if (unboundActions.has(`${d.js}::${d.actionMap}::${d.action}`)) continue;
    const k = `${d.js}_${d.rawCtrl || d.ctrl}_${d.actionMap}_${d.action}`;
    if (!existingKeys.has(k)) {
      existingKeys.add(k);
      out.push({ ...d, isDefault: true });
    }
  }
  return out;
}

function buildStarterManagedList(): ManagedXmlProfile[] {
  return Object.values(STARTER_PROFILES).map((sp) => {
    const rig = RIG_PRESETS[sp.rigPresetId] || RIG_PRESETS.dual_vkb_evo;
    const slots = rig.slots.map((s) => ({ ...s }));
    if (!slots.some((s) => s.js === 'kb1')) slots.push({ js: 'kb1', templateId: 'logitech_g915x' });
    if (!slots.some((s) => s.js === 'mouse1')) slots.push({ js: 'mouse1', templateId: 'logitech_g502x' });
    return {
      id: sp.id,
      label: sp.label,
      fileName: `layout_${sp.id}_exported.xml`,
      relPath: `Starter/${sp.id}`,
      sourceType: 'starter' as const,
      rigSlots: slots,
      bindings: mergeWithDefaultKbm(sp.bindings),
    };
  });
}

function loadOnboardingSeen(): boolean {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return false;
    return Boolean(JSON.parse(raw).onboardingSeen);
  } catch {
    return false;
  }
}

function persistPrefs(patch: Record<string, unknown>): void {
  try {
    const cur = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
    localStorage.setItem(LS_KEY, JSON.stringify({ ...cur, ...patch }));
  } catch {
    // ignore storage quota errors
  }
}

function ingestScannedXmlFiles(files: ScannedGameXml[], ch: GameChannel): ManagedXmlProfile[] {
  const parsedProfiles: ManagedXmlProfile[] = [];
  for (const f of files) {
    try {
      const parsed = parseScXml(f.xmlText, DEVICES, CATALOG, DEFAULT_KBM, true);
      const isActive = f.sourceType === 'active_game';
      parsedProfiles.push({
        id: `fs_${ch}_${f.fileName}`,
        label: isActive ? `Active ${ch} (actionmaps.xml)` : parsed.label || f.fileName.replace(/\.xml$/i, ''),
        fileName: f.fileName,
        relPath: f.relPath,
        sourceType: f.sourceType,
        channel: ch,
        locked: isActive,
        rawXml: f.xmlText,
        rigSlots: parsed.rigSlots,
        bindings: parsed.bindings,
        dirty: false,
      });
    } catch {
      // skip unreadable XML
    }
  }
  return parsedProfiles;
}

export interface SharedBannerInfo {
  label: string;
  deviceCount: number;
  bindCount: number;
}

export interface CockpitState {
  // Static clean catalog & hardware definitions
  devices: Record<string, DeviceTemplate>;
  catalog: CatalogAction[];
  rigPresets: Record<string, RigPreset>;
  defaultKbm: Binding[];

  // Managed XML profiles (starters + imported + shared + live folder scans)
  managedProfiles: ManagedXmlProfile[];
  activeProfileId: string;

  // Working state
  rigSlots: RigSlot[];
  bindings: Binding[];
  unmappedTray: Binding[];
  originalSnapshot: OriginalSnapshot;

  // Undo / Redo & Change Log
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];
  changeLog: ChangeLogEntry[];

  // Connected SC Folder, Local Mode Bridge & Channel Switcher
  fsMode: FsAdapterMode;
  localBridgeAvailable: boolean;
  connectedFolderName: string | null;
  connectedFolderPath: string | null;
  discoveredInstalls: DiscoveredInstall[];
  availableChannels: GameChannel[];
  activeChannel: GameChannel;
  scFolderScanState: ScFolderScanState;
  lastScannedAt: string | null;
  scannedFileCount: number;

  // Per-profile preserved desk layout cache
  profileLayouts: Record<string, { layoutMode: LayoutMode; cardLayouts: Record<string, CardLayout> }>;

  // Live USB Controller / Gamepad & KB/M Input Monitor
  liveUsbEnabled: boolean;
  liveUsbBackend: GamepadBackend;
  liveUsbAutoSelect: boolean;
  liveActiveKeys: string[];
  liveKbmActiveKeys: string[];
  liveAxisValues: Record<string, number>;
  liveGamepads: ConnectedGamepadInfo[];
  liveLastEvent: LiveInputEvent | null;
  liveGamepadOverrides: Record<number, string>;

  // Per-template learned physical control overrides (localStorage only) & Learn mode
  learnedControls: LearnedControlMap;
  customizedDevices: Record<string, boolean>;
  seenLiveKeys: Record<string, boolean>;
  learningTarget: LearningTarget | null;
  pendingDeviceMapImport: SccsDeviceMap | null;

  // Lightweight GitHub Releases update check
  updateInfo: UpdateCheckResult | null;
  checkingUpdate: boolean;

  // Desk Layout & Focus Mode
  layoutMode: LayoutMode;
  cardLayouts: Record<string, CardLayout>;
  savedLayouts: SavedLayoutPreset[];
  focusedJs: string | null;
  draggingCardJs: string | null;
  dragOverCardJs: string | null;

  // Selection, Filters & UI Chrome
  selectedKey: string | null;
  swapSourceKey: string | null;
  editorOpen: boolean;
  editorDocked: boolean;
  setupDrawerTab: 'xmls' | 'rig' | 'log' | null;
  wizardOpen: boolean;
  exportModalOpen: boolean;
  shareModalOpen: boolean;
  deviceOrderModalOpen: boolean;
  printModalOpen: boolean;
  aboutModalOpen: boolean;
  showOnboarding: boolean;
  sharedBannerInfo: SharedBannerInfo | null;

  searchQuery: string;
  categoryFilter: string;
  showConflictsOnly: boolean;
  kbModifierFilter: string;
  kbModeFilter: string;
  labelDensity: 'compact' | 'full';
  toast: { id: number; text: string; tone?: 'info' | 'success' | 'warn' } | null;

  // Startup & Share
  initAppStartup: () => Promise<void>;
  importShareCode: (codeOrUrl: string) => boolean;
  dismissSharedBanner: () => void;

  // Actions
  showToast: (text: string, tone?: 'info' | 'success' | 'warn') => void;
  dismissOnboarding: (starterId?: string) => void;
  reopenOnboarding: () => void;

  selectProfile: (profileId: string) => void;
  importXmlText: (fileName: string, xmlText: string, sourceType?: 'imported' | 'active_game' | 'mapping_export') => void;
  duplicateProfile: (profileId: string) => void;
  renameProfile: (profileId: string, newLabel: string) => void;
  deleteProfile: (profileId: string) => void;

  connectGameFolder: (rootPath?: string) => Promise<void>;
  selectInstallRoot: (rootPath: string) => Promise<void>;
  switchChannel: (channel: GameChannel) => Promise<void>;
  rescanConnectedFolder: () => Promise<void>;
  openGameFolder: (subfolder?: OpenFolderTarget) => Promise<void>;
  quickSaveToLive: () => Promise<void>;
  saveToConnectedFolder: (target: 'active_game' | 'mapping_export', profileName: string, includeKbm: boolean) => Promise<void>;
  downloadExportXml: (target: 'active_game' | 'mapping_export', profileName: string, includeKbm: boolean) => void;
  exportCockpitBundle: () => void;
  importCockpitBundleText: (fileName: string, jsonText: string) => boolean;
  savePersonalPreset: (name?: string) => void;
  deletePersonalPreset: (id: string) => void;

  selectControl: (js: string, ctrl: string, openEditor?: boolean) => void;
  deselectControl: () => void;
  openEditorForControl: (js: string, ctrl: string) => void;
  closeEditor: () => void;
  toggleEditorDocked: () => void;
  startSwapControl: (js: string, ctrl: string) => void;
  cancelSwap: () => void;

  assignActionToControl: (
    js: string,
    ctrl: string,
    action: CatalogAction,
    modifierPrefix?: string,
    activationMode?: ActivationMode
  ) => void;
  updateBindingActivation: (
    js: string,
    ctrl: string,
    actionMap: string,
    action: string,
    activationMode: ActivationMode
  ) => void;
  updateBindingModifier: (
    js: string,
    currentRawCtrl: string,
    actionMap: string,
    action: string,
    newModifier: string
  ) => void;
  addExplicitUnbind: (js: string, action: CatalogAction) => void;
  convertBindingToUnbind: (js: string, ctrl: string, actionMap: string, action: string) => void;
  removeBindingFromControl: (js: string, ctrl: string, actionMap: string, action: string) => void;
  clearControl: (js: string, ctrl: string) => void;
  assignUnmappedToControl: (unmappedIndex: number, js: string, ctrl: string) => void;

  switchRigPreset: (rigPresetId: string) => void;
  swapSlotTemplate: (slotIndex: number, newTemplateId: string) => void;
  changeSlotJs: (slotIndex: number, newJs: string) => void;
  swapJoystickSlots: (jsA: string, jsB: string) => void;
  addRigSlot: (templateId: string) => void;
  removeRigSlot: (slotIndex: number) => void;

  setLayoutMode: (mode: LayoutMode) => void;
  setCardLayoutOption: (js: string, patch: Partial<CardLayout>) => void;
  swapCardsVisually: (jsA: string, jsB: string) => void;
  applyWizardLayouts: (layouts: Record<string, CardLayout>) => void;
  saveNamedLayout: (name: string) => void;
  applySavedLayout: (id: string) => void;
  toggleFocusJs: (js: string) => void;
  setCardDragState: (draggingJs: string | null, overJs: string | null) => void;

  undo: () => void;
  redo: () => void;
  revertToOriginal: () => void;
  exportChangeLog: (format: 'log' | 'json') => void;

  setSetupDrawerTab: (tab: 'xmls' | 'rig' | 'log' | null) => void;
  setWizardOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  setShareModalOpen: (open: boolean) => void;
  setDeviceOrderModalOpen: (open: boolean) => void;
  setPrintModalOpen: (open: boolean) => void;
  setAboutModalOpen: (open: boolean) => void;
  setSearchQuery: (q: string) => void;
  setCategoryFilter: (cat: string) => void;
  setShowConflictsOnly: (only: boolean) => void;
  setKbModifierFilter: (mod: string) => void;
  setKbModeFilter: (mode: string) => void;
  toggleLabelDensity: () => void;

  // Live USB & KB/M Input Monitor actions
  setLiveUsbEnabled: (enabled: boolean) => void;
  setLiveUsbAutoSelect: (autoSelect: boolean) => void;
  setLiveGamepadOverride: (gamepadIndex: number, jsSlot: string) => void;
  recalibrateLiveUsbAxes: () => void;
  refreshLiveUsbDevices: () => Promise<void>;
  pressLiveKbmKey: (js: string, ctrl: string, rawLabel: string, autoReleaseMs?: number, skipAutoSelect?: boolean) => void;
  releaseLiveKbmKey: (js: string, ctrl: string) => void;

  // Learn Buttons mode & Shareable Device Map actions
  setDeviceCustomized: (templateId: string, customized: boolean) => void;
  armLearnControl: (js: string, defaultCtrl: string, label: string, isAxis?: boolean) => void;
  cancelLearnControl: () => void;
  completeLearnControl: (realCtrl: string) => void;
  resetLearnedControls: (templateId?: string) => void;
  exportDeviceMap: (templateId: string) => void;
  importDeviceMapText: (fileName: string, jsonText: string) => boolean;
  confirmDeviceMapImport: (mode: 'merge' | 'replace') => void;
  cancelDeviceMapImport: () => void;

  // In-app update check actions
  checkForUpdates: (silent?: boolean) => Promise<void>;
  openExternalReleaseUrl: (url: string) => Promise<void>;
}

const initialPersonalPresets = typeof window !== 'undefined' ? loadPersonalPresets() : [];
const initialLearnedControls = typeof window !== 'undefined' ? loadLearnedControls() : {};
const initialCustomizedDevices = typeof window !== 'undefined' ? loadCustomizedDevices() : {};
const initialPersonalProfiles = initialPersonalPresets.map(personalPresetToProfile);
const initialProfiles = [...initialPersonalProfiles, ...buildStarterManagedList()];
const defaultProfile = initialProfiles.find((p) => p.id === startersJson.defaultProfileId) || initialProfiles[0];
const persistedSnap = typeof window !== 'undefined' ? loadPersistedSnapshot() : null;
const initialActiveProfile =
  (persistedSnap && initialProfiles.find((p) => p.id === persistedSnap.activeProfileId)) || defaultProfile;
const initialRigSlots = persistedSnap ? structuredClone(persistedSnap.rigSlots) : structuredClone(defaultProfile.rigSlots);
const initialBindings = persistedSnap
  ? mergeWithDefaultKbm(structuredClone(persistedSnap.bindings))
  : structuredClone(defaultProfile.bindings);
const initialLayoutMode: LayoutMode = persistedSnap ? persistedSnap.layoutMode : 'physical';
const initialCardLayouts: Record<string, CardLayout> = persistedSnap
  ? structuredClone(persistedSnap.cardLayouts)
  : computePhysicalDeskLayout(initialRigSlots, DEVICES);
const initialSavedLayouts: SavedLayoutPreset[] = persistedSnap?.savedLayouts ? structuredClone(persistedSnap.savedLayouts) : [];
const initialProfileLayouts: Record<string, { layoutMode: LayoutMode; cardLayouts: Record<string, CardLayout> }> = {
  ...Object.fromEntries(
    initialPersonalPresets.map((p) => [
      p.id,
      { layoutMode: p.layoutMode || 'physical', cardLayouts: structuredClone(p.cardLayouts || computePhysicalDeskLayout(p.rigSlots, DEVICES)) },
    ])
  ),
  [initialActiveProfile.id]: {
    layoutMode: initialLayoutMode,
    cardLayouts: structuredClone(initialCardLayouts),
  },
};
let startupRan = false;
let gamepadMonitorHandle: GamepadMonitorHandle | null = null;
let lastAutoSelectedEventTs = 0;
const kbmKeyLatchMap = new Map<string, { pressedAt: number; held: boolean; timer?: ReturnType<typeof setTimeout> }>();
const KBM_MIN_LATCH_MS = 350;

export const useCockpitStore = create<CockpitState>((set, get) => {
  const pushHistory = (desc: string, type: ChangeLogEntry['type'], detail?: string) => {
    const s = get();
    const snap: HistorySnapshot = {
      desc,
      bindings: structuredClone(s.bindings),
      rigSlots: structuredClone(s.rigSlots),
      layoutMode: s.layoutMode,
      cardLayouts: structuredClone(s.cardLayouts),
    };
    const entry: ChangeLogEntry = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ts: new Date().toLocaleTimeString(),
      type,
      summary: desc,
      detail,
    };
    set({
      undoStack: [...s.undoStack.slice(-39), snap],
      redoStack: [],
      changeLog: [entry, ...s.changeLog.slice(0, 199)],
      managedProfiles: s.managedProfiles.map((p) =>
        p.id === s.activeProfileId ? { ...p, dirty: true } : p
      ),
    });
  };

  const syncActiveProfileCache = () => {
    const s = get();
    set({
      managedProfiles: s.managedProfiles.map((p) =>
        p.id === s.activeProfileId
          ? { ...p, rigSlots: structuredClone(s.rigSlots), bindings: structuredClone(s.bindings) }
          : p
      ),
      profileLayouts: {
        ...s.profileLayouts,
        [s.activeProfileId]: {
          layoutMode: s.layoutMode,
          cardLayouts: structuredClone(s.cardLayouts),
        },
      },
    });
  };

  return {
    devices: DEVICES,
    catalog: CATALOG,
    rigPresets: RIG_PRESETS,
    defaultKbm: DEFAULT_KBM,

    managedProfiles: initialProfiles.map((p) =>
      p.id === initialActiveProfile.id && persistedSnap
        ? { ...p, rigSlots: structuredClone(initialRigSlots), bindings: structuredClone(initialBindings) }
        : p
    ),
    activeProfileId: initialActiveProfile.id,
    rigSlots: initialRigSlots,
    bindings: initialBindings,
    unmappedTray: [],
    originalSnapshot: {
      profileId: initialActiveProfile.id,
      bindings: structuredClone(initialBindings),
      rigSlots: structuredClone(initialRigSlots),
    },

    undoStack: [],
    redoStack: [],
    changeLog: [
      {
        id: 'init',
        ts: new Date().toLocaleTimeString(),
        type: 'xml',
        summary: persistedSnap
          ? `Restored saved cockpit session: ${initialActiveProfile.label}`
          : `Loaded clean starter: ${defaultProfile.label}`,
      },
    ],

    fsMode: activeFsAdapter.mode,
    localBridgeAvailable: activeFsAdapter.isLocalBridgeActive(),
    connectedFolderName: null,
    connectedFolderPath: null,
    discoveredInstalls: [],
    availableChannels: ['LIVE'],
    activeChannel: 'LIVE',
    scFolderScanState: 'unconnected',
    lastScannedAt: null,
    scannedFileCount: 0,
    profileLayouts: initialProfileLayouts,

    liveUsbEnabled: false,
    liveUsbBackend: 'web_gamepad',
    liveUsbAutoSelect: true,
    liveActiveKeys: [],
    liveKbmActiveKeys: [],
    liveAxisValues: {},
    liveGamepads: [],
    liveLastEvent: null,
    liveGamepadOverrides: {},

    learnedControls: initialLearnedControls,
    customizedDevices: initialCustomizedDevices,
    seenLiveKeys: {},
    learningTarget: null,
    pendingDeviceMapImport: null,

    updateInfo: null,
    checkingUpdate: false,

    layoutMode: initialLayoutMode,
    cardLayouts: initialCardLayouts,
    savedLayouts: initialSavedLayouts,
    focusedJs: null,
    draggingCardJs: null,
    dragOverCardJs: null,

    selectedKey: null,
    swapSourceKey: null,
    editorOpen: false,
    editorDocked: typeof window !== 'undefined' ? window.innerWidth >= 2200 : false,
    setupDrawerTab: null,
    wizardOpen: false,
    exportModalOpen: false,
    shareModalOpen: false,
    deviceOrderModalOpen: false,
    printModalOpen: false,
    aboutModalOpen: false,
    showOnboarding: !loadOnboardingSeen(),
    sharedBannerInfo: null,

    searchQuery: '',
    categoryFilter: 'All',
    showConflictsOnly: false,
    kbModifierFilter: 'all',
    kbModeFilter: 'all',
    labelDensity: 'compact',
    toast: null,

    initAppStartup: async () => {
      if (startupRan) return;
      startupRan = true;

      // 1. Auto-load #share=... if present in URL hash
      let loadedFromShare = false;
      if (typeof window !== 'undefined' && window.location.hash) {
        const shareCode = extractShareCodeFromHash(window.location.hash);
        if (shareCode) {
          loadedFromShare = get().importShareCode(shareCode);
          if (loadedFromShare) {
            set({ showOnboarding: false });
          }
        }
      }

      // 2. Auto-detect Desktop App (Tauri) Star Citizen install on startup
      try {
        const { status, connected } = await autoConnectLocalBridge();
        if (status.available) {
          set({
            localBridgeAvailable: true,
            fsMode: activeFsAdapter.mode,
            discoveredInstalls: status.installs || [],
          });
        }
        if (connected) {
          const scanned = ingestScannedXmlFiles(connected.files, connected.activeChannel);
          set((s) => {
            const personal = s.managedProfiles.filter((p) => p.id.startsWith('personal_'));
            const keep = s.managedProfiles.filter((p) => !p.id.startsWith('fs_') && !p.id.startsWith('personal_'));
            return {
              fsMode: connected.mode || activeFsAdapter.mode,
              connectedFolderName: connected.folderName,
              connectedFolderPath: connected.folderPath || status.activeRoot || null,
              discoveredInstalls: connected.installs || status.installs || s.discoveredInstalls,
              availableChannels: connected.channels,
              activeChannel: connected.activeChannel,
              scFolderScanState: scanned.length > 0 ? 'scanned' : 'empty',
              lastScannedAt: new Date().toLocaleTimeString(),
              scannedFileCount: scanned.length,
              managedProfiles: [...personal, ...scanned, ...keep],
              showOnboarding: false,
            };
          });
          if (!loadedFromShare && scanned.length > 0) {
            get().selectProfile(scanned[0].id);
          }
          get().showToast(
            `⚡ Desktop App Connected: ${connected.folderName} (${connected.activeChannel} • ${scanned.length} XMLs)`,
            'success'
          );
        }
      } catch {
        // Stay cleanly in Web Mode
      }
    },

    importShareCode: (codeOrUrl) => {
      try {
        const extracted = extractShareCodeFromHash(codeOrUrl) || codeOrUrl.trim();
        const payload = decodeShareProfile(extracted, CATALOG, DEFAULT_KBM);
        const id = `shared_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const safe = (payload.label || 'Shared_Build').replace(/[^A-Za-z0-9._-]+/g, '_');
        const customCount = payload.bindings.filter((b) => !b.isDefault).length;
        const newProf: ManagedXmlProfile = {
          id,
          label: payload.label || 'Shared SC 5.0 Build',
          fileName: `layout_${safe}_exported.xml`,
          relPath: `Shared/${payload.label || 'Build'}`,
          sourceType: 'shared',
          rigSlots: payload.rigSlots,
          bindings: payload.bindings,
          dirty: false,
        };
        set((s) => ({
          managedProfiles: [newProf, ...s.managedProfiles],
          sharedBannerInfo: {
            label: newProf.label,
            deviceCount: payload.rigSlots.length,
            bindCount: customCount,
          },
        }));
        get().selectProfile(id);
        get().showToast(
          `🔗 Loaded shared build "${newProf.label}" (${payload.rigSlots.length} devices, ${customCount} custom binds)`,
          'success'
        );
        return true;
      } catch {
        return false;
      }
    },

    dismissSharedBanner: () => {
      set({ sharedBannerInfo: null });
      if (typeof window !== 'undefined' && window.location.hash.includes('share=')) {
        try {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch {
          // ignore
        }
      }
    },

    showToast: (text, tone = 'info') => {
      const id = Date.now() + Math.random();
      set({ toast: { id, text, tone } });
      setTimeout(() => {
        if (get().toast?.id === id) set({ toast: null });
      }, 4400);
    },

    dismissOnboarding: (starterId) => {
      persistPrefs({ onboardingSeen: true });
      set({ showOnboarding: false });
      if (starterId && starterId !== get().activeProfileId) {
        get().selectProfile(starterId);
      }
    },

    reopenOnboarding: () => set({ showOnboarding: true }),

    selectProfile: (profileId) => {
      syncActiveProfileCache();
      const s = get();
      const target = s.managedProfiles.find((p) => p.id === profileId);
      if (!target) return;
      const nextSlots = structuredClone(target.rigSlots);
      const nextBinds = structuredClone(target.bindings);
      const savedLayout = s.profileLayouts[target.id];
      set({
        activeProfileId: target.id,
        rigSlots: nextSlots,
        bindings: nextBinds,
        unmappedTray: [],
        originalSnapshot: {
          profileId: target.id,
          bindings: structuredClone(nextBinds),
          rigSlots: structuredClone(nextSlots),
        },
        undoStack: [],
        redoStack: [],
        selectedKey: null,
        editorOpen: false,
        focusedJs: null,
        showConflictsOnly: false,
        cardLayouts: savedLayout
          ? structuredClone(savedLayout.cardLayouts)
          : computePhysicalDeskLayout(nextSlots, DEVICES),
        layoutMode: savedLayout ? savedLayout.layoutMode : 'physical',
      });
      get().showToast(`Switched profile to "${target.label}"`, 'success');
    },

    importXmlText: (fileName, xmlText, sourceType = 'imported') => {
      const parsed = parseScXml(xmlText, DEVICES, CATALOG, DEFAULT_KBM, true);
      const id = `xml_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const isActive = sourceType === 'active_game' || fileName.toLowerCase() === 'actionmaps.xml';
      const newProf: ManagedXmlProfile = {
        id,
        label: isActive ? 'Active LIVE (actionmaps.xml)' : parsed.label || fileName.replace(/\.xml$/i, ''),
        fileName,
        relPath: isActive ? 'Profiles/default/actionmaps.xml' : `Controls/Mappings/${fileName}`,
        sourceType: isActive ? 'active_game' : sourceType,
        locked: isActive,
        rawXml: xmlText,
        rigSlots: parsed.rigSlots,
        bindings: parsed.bindings,
        dirty: false,
      };
      set((s) => ({ managedProfiles: [newProf, ...s.managedProfiles], showOnboarding: false }));
      get().selectProfile(id);
      get().showToast(
        `Imported ${fileName} (${parsed.bindings.filter((b) => !b.isDefault).length} custom binds, curves preserved)`,
        'success'
      );
    },

    duplicateProfile: (profileId) => {
      syncActiveProfileCache();
      const src = get().managedProfiles.find((p) => p.id === profileId);
      if (!src) return;
      const copyId = `copy_${Date.now()}`;
      const baseName = src.label.replace(/\s*\(Copy\)$/i, '') + ' (Copy)';
      const safe = baseName.replace(/[^A-Za-z0-9._-]+/g, '_');
      const copy: ManagedXmlProfile = {
        ...structuredClone(src),
        id: copyId,
        label: baseName,
        fileName: `layout_${safe}_exported.xml`,
        relPath: `Controls/Mappings/layout_${safe}_exported.xml`,
        sourceType: 'mapping_export',
        locked: false,
        dirty: true,
      };
      set((s) => ({ managedProfiles: [copy, ...s.managedProfiles] }));
      get().selectProfile(copyId);
      get().showToast(`Duplicated as "${baseName}"`, 'success');
    },

    renameProfile: (profileId, newLabel) => {
      const target = get().managedProfiles.find((p) => p.id === profileId);
      if (!target || target.locked || target.sourceType === 'active_game') {
        get().showToast('Active game actionmaps.xml cannot be renamed (must stay profileName="default").', 'warn');
        return;
      }
      const trimmed = newLabel.trim();
      if (!trimmed) return;
      const safe = trimmed.replace(/[^A-Za-z0-9._-]+/g, '_');
      set((s) => ({
        managedProfiles: s.managedProfiles.map((p) =>
          p.id === profileId
            ? {
                ...p,
                label: trimmed,
                fileName: `layout_${safe}_exported.xml`,
                relPath: `Controls/Mappings/layout_${safe}_exported.xml`,
                dirty: true,
              }
            : p
        ),
      }));
      get().showToast(`Renamed profile to "${trimmed}"`, 'success');
    },

    deleteProfile: (profileId) => {
      const s = get();
      const target = s.managedProfiles.find((p) => p.id === profileId);
      if (!target) return;
      if (target.locked || target.sourceType === 'active_game') {
        get().showToast('Active game actionmaps.xml is protected and cannot be deleted.', 'warn');
        return;
      }
      if (s.managedProfiles.length <= 1) return;
      if (profileId.startsWith('personal_')) {
        persistPersonalPresets(loadPersonalPresets().filter((p) => p.id !== profileId));
      }
      const remaining = s.managedProfiles.filter((p) => p.id !== profileId);
      set({ managedProfiles: remaining });
      if (s.activeProfileId === profileId) {
        get().selectProfile(remaining[0].id);
      }
      get().showToast(`Removed "${target.label}" from workspace`, 'info');
    },

    connectGameFolder: async (rootPath) => {
      set({ scFolderScanState: 'scanning' });
      try {
        const res = await activeFsAdapter.connectGameFolder(rootPath);
        const scanned = ingestScannedXmlFiles(res.files, res.activeChannel);
        set((s) => {
          const personal = s.managedProfiles.filter((p) => p.id.startsWith('personal_'));
          const startersAndImports = s.managedProfiles.filter((p) => !p.id.startsWith('fs_') && !p.id.startsWith('personal_'));
          return {
            fsMode: res.mode || activeFsAdapter.mode,
            localBridgeAvailable: activeFsAdapter.isLocalBridgeActive(),
            connectedFolderName: res.folderName,
            connectedFolderPath: res.folderPath || s.connectedFolderPath,
            discoveredInstalls: res.installs || s.discoveredInstalls,
            availableChannels: res.channels,
            activeChannel: res.activeChannel,
            scFolderScanState: scanned.length > 0 ? 'scanned' : 'empty',
            lastScannedAt: new Date().toLocaleTimeString(),
            scannedFileCount: scanned.length,
            managedProfiles: [...personal, ...scanned, ...startersAndImports],
          };
        });
        if (scanned.length > 0) {
          get().selectProfile(scanned[0].id);
        }
        get().showToast(`Connected "${res.folderName}" (${res.activeChannel}: ${scanned.length} XML files found)`, 'success');
      } catch (err) {
        set((s) => ({ scFolderScanState: s.connectedFolderName ? (s.scannedFileCount > 0 ? 'scanned' : 'empty') : 'unconnected' }));
        get().showToast(err instanceof Error ? err.message : 'Folder connection cancelled.', 'warn');
      }
    },

    selectInstallRoot: async (rootPath) => {
      set({ scFolderScanState: 'scanning' });
      try {
        const res = await activeFsAdapter.selectInstallRoot(rootPath);
        const scanned = ingestScannedXmlFiles(res.files, res.activeChannel);
        set((s) => {
          const personal = s.managedProfiles.filter((p) => p.id.startsWith('personal_'));
          const keep = s.managedProfiles.filter((p) => !p.id.startsWith('fs_') && !p.id.startsWith('personal_'));
          return {
            fsMode: res.mode || activeFsAdapter.mode,
            connectedFolderName: res.folderName,
            connectedFolderPath: res.folderPath || rootPath,
            discoveredInstalls: res.installs || s.discoveredInstalls,
            availableChannels: res.channels,
            activeChannel: res.activeChannel,
            scFolderScanState: scanned.length > 0 ? 'scanned' : 'empty',
            lastScannedAt: new Date().toLocaleTimeString(),
            scannedFileCount: scanned.length,
            managedProfiles: [...personal, ...scanned, ...keep],
          };
        });
        if (scanned.length > 0) get().selectProfile(scanned[0].id);
        get().showToast(`Switched SC install to "${res.folderName}" (${res.activeChannel})`, 'success');
      } catch (err) {
        set((s) => ({ scFolderScanState: s.connectedFolderName ? (s.scannedFileCount > 0 ? 'scanned' : 'empty') : 'unconnected' }));
        get().showToast(err instanceof Error ? err.message : 'Could not switch SC install folder.', 'warn');
      }
    },

    switchChannel: async (channel) => {
      set({ scFolderScanState: 'scanning' });
      try {
        const files = await activeFsAdapter.scanChannel(channel);
        const scanned = ingestScannedXmlFiles(files, channel);
        set((s) => {
          const personal = s.managedProfiles.filter((p) => p.id.startsWith('personal_'));
          const keep = s.managedProfiles.filter((p) => !p.id.startsWith('fs_') && !p.id.startsWith('personal_'));
          return {
            activeChannel: channel,
            scFolderScanState: scanned.length > 0 ? 'scanned' : 'empty',
            lastScannedAt: new Date().toLocaleTimeString(),
            scannedFileCount: scanned.length,
            managedProfiles: [...personal, ...scanned, ...keep],
          };
        });
        if (scanned.length > 0) get().selectProfile(scanned[0].id);
        get().showToast(`Switched channel to ${channel} (${scanned.length} XML files)`, 'success');
      } catch (err) {
        set((s) => ({ scFolderScanState: s.connectedFolderName ? (s.scannedFileCount > 0 ? 'scanned' : 'empty') : 'unconnected' }));
        get().showToast(err instanceof Error ? err.message : 'Could not scan channel.', 'warn');
      }
    },

    rescanConnectedFolder: async () => {
      const s = get();
      if (!s.connectedFolderName) return;
      await get().switchChannel(s.activeChannel);
    },

    openGameFolder: async (subfolder = 'mappings') => {
      try {
        const opened = await activeFsAdapter.openFolder(get().activeChannel, subfolder);
        if (opened) {
          get().showToast(`📂 Opened ${opened}`, 'info');
        } else {
          get().showToast('Opening folders in Explorer requires the Windows Desktop App.', 'warn');
        }
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : 'Could not open folder.', 'warn');
      }
    },

    quickSaveToLive: async () => {
      const s = get();
      if (!s.connectedFolderName) {
        get().setExportModalOpen(true);
        return;
      }
      try {
        await get().saveToConnectedFolder('active_game', 'default', true);
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : 'Could not save to connected folder.', 'warn');
      }
    },

    saveToConnectedFolder: async (target, profileName, includeKbm) => {
      const s = get();
      const activeProf = s.managedProfiles.find((p) => p.id === s.activeProfileId);
      const xml = patchScXml(s.bindings, s.rigSlots, DEVICES, {
        target,
        profileName,
        includeKbmCustom: includeKbm,
        originalRawXml: activeProf?.rawXml,
      });

      if (target === 'active_game') {
        const { backupFileName } = await activeFsAdapter.writeActiveActionMaps(s.activeChannel, xml);
        set((st) => ({
          managedProfiles: st.managedProfiles.map((p) =>
            p.id === st.activeProfileId ? { ...p, rawXml: xml, dirty: false, lastSaved: new Date().toLocaleTimeString() } : p
          ),
        }));
        get().showToast(
          backupFileName
            ? `✅ Saved ${s.activeChannel} actionmaps.xml (backup: ${backupFileName})`
            : `✅ Saved ${s.activeChannel} actionmaps.xml`,
          'success'
        );
      } else {
        const safe = (profileName.trim() || 'CockpitStudio_Custom').replace(/[^A-Za-z0-9._-]+/g, '_');
        const fileName = `layout_${safe}_exported.xml`;
        await activeFsAdapter.writeMappingExport(s.activeChannel, fileName, xml);
        set((st) => ({
          managedProfiles: st.managedProfiles.map((p) =>
            p.id === st.activeProfileId ? { ...p, rawXml: xml, dirty: false, lastSaved: new Date().toLocaleTimeString() } : p
          ),
        }));
        get().showToast(`✅ Saved Controls/Mappings/${fileName} to ${s.activeChannel}`, 'success');
      }
    },

    downloadExportXml: (target, profileName, includeKbm) => {
      const s = get();
      const activeProf = s.managedProfiles.find((p) => p.id === s.activeProfileId);
      const xml = patchScXml(s.bindings, s.rigSlots, DEVICES, {
        target,
        profileName,
        includeKbmCustom: includeKbm,
        originalRawXml: activeProf?.rawXml,
      });
      const safe = (profileName.trim() || 'CockpitStudio_Custom').replace(/[^A-Za-z0-9._-]+/g, '_');
      const fileName = target === 'active_game' ? 'actionmaps.xml' : `layout_${safe}_exported.xml`;
      triggerFileDownload(fileName, xml, 'application/xml');
      get().showToast(`Downloaded ${fileName} (DOM-patched, curves preserved)`, 'success');
    },

    exportCockpitBundle: () => {
      const s = get();
      const activeProf = s.managedProfiles.find((p) => p.id === s.activeProfileId);
      const label = activeProf?.label || 'My Cockpit';
      const safe = label.replace(/[^A-Za-z0-9._-]+/g, '_');
      const bundle = {
        format: 'sccs_cockpit_bundle',
        version: 1,
        exportedAt: new Date().toISOString(),
        profile: {
          label,
          fileName: activeProf?.fileName || `layout_${safe}_exported.xml`,
          sourceType: activeProf?.sourceType || 'imported',
          channel: activeProf?.channel || s.activeChannel,
        },
        rigSlots: s.rigSlots,
        bindings: s.bindings,
        layoutMode: s.layoutMode,
        cardLayouts: s.cardLayouts,
        savedLayouts: s.savedLayouts,
        learnedControls: s.learnedControls,
        customizedDevices: s.customizedDevices,
      };
      triggerFileDownload(`${safe}.cockpit.json`, JSON.stringify(bundle, null, 2), 'application/json');
      get().showToast(`💾 Exported Cockpit Bundle (${safe}.cockpit.json — keybinds + devices + desk layout)`, 'success');
    },

    importCockpitBundleText: (fileName, jsonText) => {
      try {
        const parsed = JSON.parse(jsonText) as {
          format?: string;
          version?: number;
          profile?: { label?: string; fileName?: string; channel?: GameChannel };
          rigSlots?: RigSlot[];
          bindings?: Binding[];
          layoutMode?: LayoutMode;
          cardLayouts?: Record<string, CardLayout>;
          savedLayouts?: SavedLayoutPreset[];
          learnedControls?: LearnedControlMap;
          customizedDevices?: Record<string, boolean>;
        };
        if (parsed.format !== 'sccs_cockpit_bundle' || !Array.isArray(parsed.rigSlots) || !Array.isArray(parsed.bindings)) {
          get().showToast(`"${fileName}" is not a valid .cockpit.json bundle.`, 'warn');
          return false;
        }
        const id = `bundle_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const label = parsed.profile?.label || fileName.replace(/\.cockpit\.json$|\.json$/i, '');
        const safe = label.replace(/[^A-Za-z0-9._-]+/g, '_');
        const nextLayoutMode: LayoutMode = parsed.layoutMode || 'physical';
        const nextCardLayouts = parsed.cardLayouts || computePhysicalDeskLayout(parsed.rigSlots, DEVICES);
        const newProf: ManagedXmlProfile = {
          id,
          label,
          fileName: parsed.profile?.fileName || `layout_${safe}_exported.xml`,
          relPath: `Bundle/${fileName}`,
          sourceType: 'imported',
          channel: parsed.profile?.channel,
          rigSlots: structuredClone(parsed.rigSlots),
          bindings: mergeWithDefaultKbm(structuredClone(parsed.bindings)),
          dirty: false,
        };
        if (parsed.learnedControls && typeof parsed.learnedControls === 'object' && !Array.isArray(parsed.learnedControls)) {
          const mergedLearned: LearnedControlMap = { ...get().learnedControls };
          for (const [tid, mapping] of Object.entries(parsed.learnedControls)) {
            if (mapping && typeof mapping === 'object') {
              mergedLearned[tid] = { ...(mergedLearned[tid] || {}), ...mapping };
            }
          }
          persistLearnedControls(mergedLearned);
          set({ learnedControls: mergedLearned });
        }
        if (parsed.customizedDevices && typeof parsed.customizedDevices === 'object' && !Array.isArray(parsed.customizedDevices)) {
          const mergedCustom: Record<string, boolean> = { ...get().customizedDevices };
          for (const [tid, flag] of Object.entries(parsed.customizedDevices)) {
            if (flag === true) mergedCustom[tid] = true;
          }
          persistCustomizedDevices(mergedCustom);
          set({ customizedDevices: mergedCustom });
        }
        set((s) => ({
          managedProfiles: [newProf, ...s.managedProfiles],
          profileLayouts: {
            ...s.profileLayouts,
            [id]: { layoutMode: nextLayoutMode, cardLayouts: structuredClone(nextCardLayouts) },
          },
          savedLayouts: Array.isArray(parsed.savedLayouts) && parsed.savedLayouts.length > 0
            ? [...s.savedLayouts, ...parsed.savedLayouts.filter((nl) => !s.savedLayouts.some((el) => el.id === nl.id))]
            : s.savedLayouts,
          showOnboarding: false,
        }));
        get().selectProfile(id);
        get().showToast(
          `📥 Restored Cockpit Bundle "${label}" (${parsed.rigSlots.length} devices, ${parsed.bindings.filter((b) => !b.isDefault).length} custom binds, layout preserved)`,
          'success'
        );
        return true;
      } catch {
        get().showToast(`Could not parse "${fileName}" as a Cockpit Bundle.`, 'warn');
        return false;
      }
    },

    savePersonalPreset: (name) => {
      const s = get();
      const activeProf = s.managedProfiles.find((p) => p.id === s.activeProfileId);
      const label = (name?.trim() || activeProf?.label || 'My Cockpit Preset').trim();
      const existing = loadPersonalPresets();
      const match = existing.find((p) => p.label.toLowerCase() === label.toLowerCase());
      const id = match ? match.id : `personal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const savedEntry: StoredPersonalPreset = {
        id,
        label,
        savedAt: new Date().toLocaleDateString(),
        rigSlots: structuredClone(s.rigSlots),
        bindings: structuredClone(s.bindings),
        layoutMode: s.layoutMode,
        cardLayouts: structuredClone(s.cardLayouts),
      };
      const nextStored = [savedEntry, ...existing.filter((p) => p.id !== id)];
      persistPersonalPresets(nextStored);

      const newProf = personalPresetToProfile(savedEntry);
      set((cur) => ({
        managedProfiles: [newProf, ...cur.managedProfiles.filter((p) => p.id !== id)],
        profileLayouts: {
          ...cur.profileLayouts,
          [id]: { layoutMode: savedEntry.layoutMode, cardLayouts: structuredClone(savedEntry.cardLayouts) },
        },
        activeProfileId: id,
      }));
      get().showToast(`★ Saved personal preset "${label}" locally (pinned at top of profile switcher)`, 'success');
    },

    deletePersonalPreset: (id) => {
      if (!id.startsWith('personal_')) return;
      get().deleteProfile(id);
    },

    selectControl: (js, ctrl, openEditor = false) => {
      const s = get();
      const key = `${js}_${ctrl}`;

      // Complete pending swap if swap mode is active
      if (s.swapSourceKey) {
        if (s.swapSourceKey === key) {
          set({ swapSourceKey: null });
          return;
        }
        const idx = s.swapSourceKey.indexOf('_');
        const srcJs = s.swapSourceKey.slice(0, idx);
        const srcCtrl = s.swapSourceKey.slice(idx + 1);
        pushHistory(`Swapped ${srcJs}_${srcCtrl} ↔ ${js}_${ctrl}`, 'swap');
        const nextBinds = s.bindings.map((b) => {
          if (b.js === srcJs && b.ctrl === srcCtrl) return { ...b, js, ctrl, rawCtrl: ctrl, isDefault: false };
          if (b.js === js && b.ctrl === ctrl) return { ...b, js: srcJs, ctrl: srcCtrl, rawCtrl: srcCtrl, isDefault: false };
          return b;
        });
        set({ bindings: nextBinds, swapSourceKey: null, selectedKey: key });
        get().showToast(`Swapped ${srcJs}_${srcCtrl} ↔ ${js}_${ctrl}`, 'success');
        return;
      }

      if (!openEditor && s.selectedKey === key && !s.editorOpen) {
        set({ selectedKey: null });
      } else {
        set({ selectedKey: key, editorOpen: openEditor || s.editorOpen });
      }
    },

    deselectControl: () => set({ selectedKey: null, swapSourceKey: null, editorOpen: false }),
    openEditorForControl: (js, ctrl) => set({ selectedKey: `${js}_${ctrl}`, editorOpen: true }),
    closeEditor: () => set({ editorOpen: false }),
    toggleEditorDocked: () => set((s) => ({ editorDocked: !s.editorDocked })),
    startSwapControl: (js, ctrl) => {
      set({ swapSourceKey: `${js}_${ctrl}` });
      get().showToast(`Swap mode: click any destination button to swap with ${js}_${ctrl}`, 'info');
    },
    cancelSwap: () => set({ swapSourceKey: null }),

    assignActionToControl: (js, ctrl, action, modifierPrefix = '', activationMode) => {
      const baseCtrl = ctrl.includes('+') ? ctrl.split('+').slice(-1)[0] : ctrl;
      const rawCtrl = modifierPrefix ? `${modifierPrefix}+${baseCtrl}` : baseCtrl;
      const modTag = modifierPrefix ? `[${modifierPrefix.toUpperCase()}]+ ` : '';
      const modeVal = activationMode && activationMode !== 'press' ? activationMode : undefined;
      const modeDesc = modeVal === 'hold' ? ' (Hold)' : modeVal === 'double_tap' ? ' (Double Tap)' : '';
      pushHistory(
        `Bound "${modTag}${action.name}"${modeDesc} to ${js}_${rawCtrl}`,
        'bind',
        `${action.actionMap}.${action.action}`
      );
      const next: Binding = {
        js,
        ctrl: js === 'kb1' ? rawCtrl : baseCtrl,
        rawCtrl,
        actionMap: action.actionMap,
        action: action.action,
        name: `${modTag}${action.name}`,
        category: action.category,
        mode: action.mode,
        note: action.desc || '',
        isDefault: false,
        ...(modeVal ? { activationMode: modeVal } : {}),
        ...(modeVal === 'double_tap' ? { multiTap: 2 } : {}),
      };
      set((s) => ({
        bindings: [
          ...s.bindings.filter(
            (b) =>
              !(
                b.js === js &&
                ((b.rawCtrl || b.ctrl) === rawCtrl || b.unbind) &&
                b.actionMap === action.actionMap &&
                b.action === action.action
              )
          ),
          next,
        ],
      }));
      get().showToast(`Bound "${next.name}"${modeDesc} → ${js}_${rawCtrl}`, 'success');
    },

    updateBindingActivation: (js, ctrl, actionMap, action, activationMode) => {
      const target = get().bindings.find(
        (b) => b.js === js && (b.rawCtrl || b.ctrl) === ctrl && b.actionMap === actionMap && b.action === action
      ) || get().bindings.find(
        (b) => b.js === js && (b.ctrl === ctrl || b.rawCtrl === ctrl) && b.actionMap === actionMap && b.action === action
      );
      if (!target) return;
      const normalized = activationMode === 'press' ? undefined : activationMode;
      const labelMap: Record<string, string> = {
        press: 'Normal',
        hold: 'Hold',
        double_tap: 'Double Tap',
      };
      pushHistory(
        `Set activation "${labelMap[activationMode] || activationMode}" on ${target.name} (${js}_${ctrl})`,
        'bind'
      );
      set((s) => ({
        bindings: s.bindings.map((b) => {
          if (b !== target) return b;
          const updated: Binding = { ...b, isDefault: false };
          if (normalized) {
            updated.activationMode = normalized;
          } else {
            delete updated.activationMode;
          }
          if (activationMode === 'double_tap') {
            updated.multiTap = 2;
          } else {
            delete updated.multiTap;
          }
          return updated;
        }),
      }));
      get().showToast(`Set ${target.name} → ${labelMap[activationMode] || activationMode}`, 'success');
    },

    updateBindingModifier: (js, currentRawCtrl, actionMap, action, newModifier) => {
      const target = get().bindings.find(
        (b) => b.js === js && (b.rawCtrl || b.ctrl) === currentRawCtrl && b.actionMap === actionMap && b.action === action
      );
      if (!target) return;
      const baseCtrl = currentRawCtrl.includes('+') ? currentRawCtrl.split('+').slice(-1)[0] : currentRawCtrl;
      const cleanMod = newModifier.trim().toLowerCase();
      const nextRawCtrl = cleanMod ? `${cleanMod}+${baseCtrl}` : baseCtrl;
      if ((target.rawCtrl || target.ctrl) === nextRawCtrl) return;
      const cleanName = target.name.replace(/^\[[^\]]+\]\+\s*/, '');
      const nextName = cleanMod ? `[${cleanMod.toUpperCase()}]+ ${cleanName}` : cleanName;
      pushHistory(`Changed modifier on "${cleanName}" (${js}_${currentRawCtrl} → ${js}_${nextRawCtrl})`, 'bind');
      set((s) => ({
        bindings: s.bindings.map((b) =>
          b === target
            ? {
                ...b,
                ctrl: js === 'kb1' ? nextRawCtrl : baseCtrl,
                rawCtrl: nextRawCtrl,
                name: nextName,
                isDefault: false,
              }
            : b
        ),
      }));
      get().showToast(`Updated "${cleanName}" → ${js}_${nextRawCtrl}`, 'success');
    },

    addExplicitUnbind: (js, action) => {
      pushHistory(
        `Explicitly unbound "${action.name}" on ${js} (${js}_ )`,
        'clear',
        `${action.actionMap}.${action.action}`
      );
      const unbindEntry: Binding = {
        js,
        ctrl: UNBIND_CTRL,
        rawCtrl: UNBIND_CTRL,
        actionMap: action.actionMap,
        action: action.action,
        name: action.name,
        category: action.category,
        mode: action.mode,
        note: action.desc || '',
        isDefault: false,
        unbind: true,
      };
      set((s) => ({
        bindings: [
          ...s.bindings.filter(
            (b) => !(b.js === js && b.actionMap === action.actionMap && b.action === action.action)
          ),
          unbindEntry,
        ],
      }));
      get().showToast(`⊘ Explicitly unbound "${action.name}" on ${js} (writes ${js}_  in XML)`, 'info');
    },

    convertBindingToUnbind: (js, ctrl, actionMap, action) => {
      const target = get().bindings.find(
        (b) => b.js === js && (b.ctrl === ctrl || b.rawCtrl === ctrl) && b.actionMap === actionMap && b.action === action
      );
      if (!target) return;
      pushHistory(`Explicitly unbound "${target.name}" in SC (${js}_ )`, 'clear', `${actionMap}.${action}`);
      const unbindEntry: Binding = {
        ...target,
        ctrl: UNBIND_CTRL,
        rawCtrl: UNBIND_CTRL,
        isDefault: false,
        unbind: true,
      };
      delete unbindEntry.activationMode;
      delete unbindEntry.multiTap;
      set((s) => ({
        bindings: [
          ...s.bindings.filter((b) => !(b.js === js && b.actionMap === actionMap && b.action === action)),
          unbindEntry,
        ],
      }));
      get().showToast(`⊘ Marked "${target.name}" as explicit SC unbind (${js}_ )`, 'info');
    },

    removeBindingFromControl: (js, ctrl, actionMap, action) => {
      const target = get().bindings.find(
        (b) => b.js === js && (b.ctrl === ctrl || b.rawCtrl === ctrl) && b.actionMap === actionMap && b.action === action
      );
      if (!target) return;
      pushHistory(`Removed "${target.name}" from ${js}_${ctrl}`, 'clear');
      set((s) => ({
        bindings: s.bindings.filter((b) => b !== target),
      }));
      get().showToast(`Removed "${target.name}" from ${js}_${ctrl}`, 'info');
    },

    clearControl: (js, ctrl) => {
      const baseCtrl = ctrl.includes('+') ? ctrl.split('+').slice(-1)[0] : ctrl;
      const matchesBase = (b: Binding) => {
        if (b.js !== js || b.unbind) return false;
        const raw = b.rawCtrl || b.ctrl;
        const bBase = raw.includes('+') ? raw.split('+').slice(-1)[0] : raw;
        return bBase === baseCtrl;
      };
      const count = get().bindings.filter(matchesBase).length;
      if (count === 0) return;
      pushHistory(`Cleared ${count} binding(s) on ${js}_${baseCtrl}`, 'clear');
      set((s) => ({
        bindings: s.bindings.filter((b) => !matchesBase(b)),
      }));
      get().showToast(`Cleared ${count} binding(s) on ${js}_${baseCtrl}`, 'info');
    },

    assignUnmappedToControl: (unmappedIndex, js, ctrl) => {
      const s = get();
      const item = s.unmappedTray[unmappedIndex];
      if (!item) return;
      pushHistory(`Placed unmapped "${item.name}" onto ${js}_${ctrl}`, 'bind');
      set({
        unmappedTray: s.unmappedTray.filter((_, i) => i !== unmappedIndex),
        bindings: [...s.bindings, { ...item, js, ctrl, rawCtrl: ctrl, isDefault: false }],
      });
      get().showToast(`Placed "${item.name}" → ${js}_${ctrl}`, 'success');
    },

    switchRigPreset: (rigPresetId) => {
      const preset = RIG_PRESETS[rigPresetId];
      if (!preset) return;
      const s = get();
      pushHistory(`Switched Hardware Rig to ${preset.label}`, 'rig');
      const nextSlots = preset.slots.map((sl) => ({ ...sl }));
      if (!nextSlots.some((sl) => sl.js === 'kb1')) nextSlots.push({ js: 'kb1', templateId: 'logitech_g915x' });
      if (!nextSlots.some((sl) => sl.js === 'mouse1')) nextSlots.push({ js: 'mouse1', templateId: 'logitech_g502x' });

      // Attempt ergonomic translation for matching side sticks
      let nextBinds = structuredClone(s.bindings);
      const unmapped: Binding[] = [];
      for (const newSl of nextSlots) {
        const newTmpl = DEVICES[newSl.templateId];
        if (!newTmpl || newTmpl.kind !== 'stick') continue;
        const oldSl = s.rigSlots.find((o) => {
          const ot = DEVICES[o.templateId];
          return ot?.kind === 'stick' && ot.side === newTmpl.side;
        });
        if (oldSl) {
          if (oldSl.js !== newSl.js) {
            nextBinds = nextBinds.map((b) => (b.js === oldSl.js ? { ...b, js: newSl.js } : b));
          }
          const res = translateSlotBindings(nextBinds, newSl.js, DEVICES[oldSl.templateId], newTmpl);
          nextBinds = res.bindings;
          unmapped.push(...res.unmappedBindings);
        }
      }

      set({
        rigSlots: nextSlots,
        bindings: nextBinds,
        unmappedTray: unmapped,
        layoutMode: 'physical',
        cardLayouts: computePhysicalDeskLayout(nextSlots, DEVICES),
        focusedJs: null,
      });
      get().showToast(
        unmapped.length > 0
          ? `Switched to ${preset.label} (${unmapped.length} extra binds moved to Unmapped Tray)`
          : `Switched to ${preset.label}`,
        'success'
      );
    },

    swapSlotTemplate: (slotIndex, newTemplateId) => {
      const s = get();
      const slot = s.rigSlots[slotIndex];
      if (!slot || slot.templateId === newTemplateId) return;
      const oldTmpl = DEVICES[slot.templateId];
      const newTmpl = DEVICES[newTemplateId];
      pushHistory(`Translated ${slot.js}: ${oldTmpl?.shortName || slot.templateId} → ${newTmpl?.shortName || newTemplateId}`, 'rig');
      const res = translateSlotBindings(s.bindings, slot.js, oldTmpl, newTmpl);
      const nextSlots = s.rigSlots.map((sl, i) => (i === slotIndex ? { ...sl, templateId: newTemplateId } : sl));
      set({
        rigSlots: nextSlots,
        bindings: res.bindings,
        unmappedTray: [...s.unmappedTray, ...res.unmappedBindings],
      });
      get().showToast(
        `Translated ${slot.js} → ${newTmpl?.shortName}: ${res.mappedCount} mapped, ${res.unmappedBindings.length} in tray`,
        'success'
      );
    },

    changeSlotJs: (slotIndex, newJs) => {
      const s = get();
      const slot = s.rigSlots[slotIndex];
      if (!slot || slot.js === newJs) return;
      pushHistory(`Reassigned slot ${slot.js} → ${newJs}`, 'rig');
      const oldJs = slot.js;
      set({
        rigSlots: s.rigSlots.map((sl, i) => (i === slotIndex ? { ...sl, js: newJs } : sl)),
        bindings: s.bindings.map((b) => (b.js === oldJs ? { ...b, js: newJs } : b)),
      });
    },

    swapJoystickSlots: (jsA, jsB) => {
      const s = get();
      if (!jsA || !jsB || jsA === jsB) return;
      const activeProf = s.managedProfiles.find((p) => p.id === s.activeProfileId);
      const result = swapJoystickInstances(s.rigSlots, s.bindings, jsA, jsB, activeProf?.rawXml);
      pushHistory(`Swapped USB Joystick Slots ${jsA} ↔ ${jsB}`, 'rig', result.consoleCommand);
      set((st) => ({
        rigSlots: result.rigSlots,
        bindings: result.bindings,
        cardLayouts: computePhysicalDeskLayout(result.rigSlots, DEVICES),
        managedProfiles: result.rawXml
          ? st.managedProfiles.map((p) =>
              p.id === st.activeProfileId ? { ...p, rawXml: result.rawXml } : p
            )
          : st.managedProfiles,
      }));
      get().showToast(`⇄ Swapped ${jsA} ↔ ${jsB} (SC console: ${result.consoleCommand})`, 'success');
    },

    addRigSlot: (templateId) => {
      const s = get();
      const tmpl = DEVICES[templateId];
      if (!tmpl) return;
      let js = 'js1';
      if (tmpl.kind === 'keyboard') js = 'kb1';
      else if (tmpl.kind === 'mouse') js = 'mouse1';
      else {
        for (let n = 1; n <= 8; n++) {
          if (!s.rigSlots.some((sl) => sl.js === `js${n}`)) {
            js = `js${n}`;
            break;
          }
        }
      }
      if (s.rigSlots.some((sl) => sl.js === js)) {
        get().showToast(`Slot ${js} is already present in your rig.`, 'warn');
        return;
      }
      pushHistory(`Added ${tmpl.shortName} on ${js}`, 'rig');
      const nextSlots = [...s.rigSlots, { js, templateId }];
      set({
        rigSlots: nextSlots,
        cardLayouts: computePhysicalDeskLayout(nextSlots, DEVICES),
      });
    },

    removeRigSlot: (slotIndex) => {
      const s = get();
      const slot = s.rigSlots[slotIndex];
      if (!slot) return;
      pushHistory(`Removed ${slot.js} (${DEVICES[slot.templateId]?.shortName || slot.templateId})`, 'rig');
      const nextSlots = s.rigSlots.filter((_, i) => i !== slotIndex);
      set({
        rigSlots: nextSlots,
        focusedJs: s.focusedJs === slot.js ? null : s.focusedJs,
      });
    },

    setLayoutMode: (mode) => {
      const s = get();
      const nextLayouts =
        mode === 'physical' ? computePhysicalDeskLayout(s.rigSlots, DEVICES) : s.cardLayouts;
      set({ layoutMode: mode, cardLayouts: nextLayouts, focusedJs: null });
    },

    setCardLayoutOption: (js, patch) => {
      const s = get();
      const base =
        s.layoutMode === 'custom'
          ? structuredClone(s.cardLayouts)
          : computePhysicalDeskLayout(s.rigSlots, DEVICES);
      base[js] = { ...(base[js] || { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 1 }), ...patch };
      set({
        layoutMode: 'custom',
        cardLayouts: resolveGridCollisions(base, s.rigSlots, js),
      });
    },

    swapCardsVisually: (jsA, jsB) => {
      const s = get();
      if (!jsA || !jsB || jsA === jsB) return;
      const nameA = DEVICES[s.rigSlots.find((x) => x.js === jsA)?.templateId || '']?.shortName || jsA;
      const nameB = DEVICES[s.rigSlots.find((x) => x.js === jsB)?.templateId || '']?.shortName || jsB;
      pushHistory(`Swapped desk layout: ${nameA} ↔ ${nameB}`, 'layout');
      const next = swapVisualCards(jsA, jsB, s.rigSlots, DEVICES, s.layoutMode, s.cardLayouts);
      set({ layoutMode: next.layoutMode, cardLayouts: next.cardLayouts });
      get().showToast(`Swapped ${nameA} ↔ ${nameB}`, 'info');
    },

    applyWizardLayouts: (layouts) => {
      const s = get();
      pushHistory('Applied Desk Layout Wizard arrangement', 'layout');
      set({
        layoutMode: 'custom',
        cardLayouts: resolveGridCollisions(layouts, s.rigSlots),
        wizardOpen: false,
      });
      get().showToast('Desk layout updated', 'success');
    },

    saveNamedLayout: (name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const s = get();
      const preset: SavedLayoutPreset = {
        id: `lay_${Date.now()}`,
        name: trimmed,
        layoutMode: s.layoutMode,
        cardLayouts: structuredClone(s.cardLayouts),
      };
      set({ savedLayouts: [...s.savedLayouts, preset] });
      get().showToast(`Saved desk layout "${trimmed}"`, 'success');
    },

    applySavedLayout: (id) => {
      const target = get().savedLayouts.find((l) => l.id === id);
      if (!target) return;
      set({
        layoutMode: target.layoutMode,
        cardLayouts: structuredClone(target.cardLayouts),
        focusedJs: null,
      });
      get().showToast(`Loaded layout "${target.name}"`, 'success');
    },

    toggleFocusJs: (js) => {
      set((s) => ({ focusedJs: s.focusedJs === js ? null : js }));
    },

    setCardDragState: (draggingCardJs, dragOverCardJs) => {
      const s = get();
      if (s.draggingCardJs === draggingCardJs && s.dragOverCardJs === dragOverCardJs) return;
      set({ draggingCardJs, dragOverCardJs });
    },

    undo: () => {
      const s = get();
      if (s.undoStack.length === 0) return;
      const prev = s.undoStack[s.undoStack.length - 1];
      const curSnap: HistorySnapshot = {
        desc: prev.desc,
        bindings: structuredClone(s.bindings),
        rigSlots: structuredClone(s.rigSlots),
        layoutMode: s.layoutMode,
        cardLayouts: structuredClone(s.cardLayouts),
      };
      set({
        bindings: prev.bindings,
        rigSlots: prev.rigSlots,
        layoutMode: prev.layoutMode,
        cardLayouts: prev.cardLayouts,
        undoStack: s.undoStack.slice(0, -1),
        redoStack: [...s.redoStack, curSnap],
        changeLog: [
          { id: `u_${Date.now()}`, ts: new Date().toLocaleTimeString(), type: 'undo', summary: `Undid: ${prev.desc}` },
          ...s.changeLog,
        ],
      });
      get().showToast(`↶ Undid: ${prev.desc}`, 'info');
    },

    redo: () => {
      const s = get();
      if (s.redoStack.length === 0) return;
      const next = s.redoStack[s.redoStack.length - 1];
      const curSnap: HistorySnapshot = {
        desc: next.desc,
        bindings: structuredClone(s.bindings),
        rigSlots: structuredClone(s.rigSlots),
        layoutMode: s.layoutMode,
        cardLayouts: structuredClone(s.cardLayouts),
      };
      set({
        bindings: next.bindings,
        rigSlots: next.rigSlots,
        layoutMode: next.layoutMode,
        cardLayouts: next.cardLayouts,
        redoStack: s.redoStack.slice(0, -1),
        undoStack: [...s.undoStack, curSnap],
        changeLog: [
          { id: `r_${Date.now()}`, ts: new Date().toLocaleTimeString(), type: 'redo', summary: `Redid: ${next.desc}` },
          ...s.changeLog,
        ],
      });
      get().showToast(`↷ Redid: ${next.desc}`, 'info');
    },

    revertToOriginal: () => {
      const s = get();
      pushHistory('Reverted profile to original snapshot', 'revert');
      set({
        bindings: structuredClone(s.originalSnapshot.bindings),
        rigSlots: structuredClone(s.originalSnapshot.rigSlots),
        unmappedTray: [],
      });
      get().showToast('↺ Reverted to original loaded snapshot', 'success');
    },

    exportChangeLog: (format) => {
      const log = get().changeLog;
      if (format === 'json') {
        triggerFileDownload('cockpit_studio_changelog.json', JSON.stringify(log, null, 2), 'application/json');
      } else {
        const lines = log.map((e) => `[${e.ts}] (${e.type.toUpperCase()}) ${e.summary}${e.detail ? ` — ${e.detail}` : ''}`);
        triggerFileDownload('cockpit_studio_changelog.log', lines.join('\n') + '\n', 'text/plain');
      }
      get().showToast(`Exported Change Log (.${format})`, 'success');
    },

    setSetupDrawerTab: (tab) => set({ setupDrawerTab: tab }),
    setWizardOpen: (open) => set({ wizardOpen: open }),
    setExportModalOpen: (open) => set({ exportModalOpen: open }),
    setShareModalOpen: (open) => set({ shareModalOpen: open }),
    setDeviceOrderModalOpen: (open) => set({ deviceOrderModalOpen: open }),
    setPrintModalOpen: (open) => set({ printModalOpen: open }),
    setAboutModalOpen: (open) => set({ aboutModalOpen: open }),
    setSearchQuery: (q) => set({ searchQuery: q }),
    setCategoryFilter: (cat) => set({ categoryFilter: cat }),
    setShowConflictsOnly: (only) => set({ showConflictsOnly: only }),
    setKbModifierFilter: (mod) => set({ kbModifierFilter: mod }),
    setKbModeFilter: (mode) => set({ kbModeFilter: mode }),
    toggleLabelDensity: () => set((s) => ({ labelDensity: s.labelDensity === 'compact' ? 'full' : 'compact' })),

    setLiveUsbEnabled: (enabled) => {
      if (enabled) {
        const hasTauriInvoke =
          typeof window !== 'undefined' &&
          Boolean((window as unknown as { __TAURI__?: { core?: { invoke?: unknown } } }).__TAURI__?.core?.invoke);
        const hasWebGamepad = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';
        if (!hasTauriInvoke && !hasWebGamepad) {
          get().showToast('Web Gamepad API is not supported in this browser.', 'warn');
          return;
        }
        const s = get();
        if (!gamepadMonitorHandle) {
          gamepadMonitorHandle = createGamepadMonitor({
            rigSlots: s.rigSlots,
            devices: s.devices,
            manualOverrides: s.liveGamepadOverrides,
            onStateChange: (gmState) => {
              const cur = get();
              const nextSeen = { ...cur.seenLiveKeys };
              let seenChanged = false;
              for (const ak of gmState.activeKeys) {
                if (!nextSeen[ak]) {
                  nextSeen[ak] = true;
                  seenChanged = true;
                }
              }

              // Check armed Learn Buttons mode BEFORE auto-select
              const lt = cur.learningTarget;
              if (lt) {
                if (lt.isAxis) {
                  let bestCtrl: string | null = null;
                  let bestDelta = 24; // require >= 25% movement from resting baseline
                  const prefix = `${lt.js}_`;
                  for (const [k, val] of Object.entries(gmState.axisValues || {})) {
                    if (!k.startsWith(prefix)) continue;
                    const base = lt.baselineAxes[k] ?? 0;
                    const delta = Math.abs(val - base);
                    if (delta > bestDelta) {
                      bestDelta = delta;
                      bestCtrl = k.slice(prefix.length);
                    }
                  }
                  if (bestCtrl) {
                    set({
                      liveUsbBackend: gmState.backend,
                      liveActiveKeys: gmState.activeKeys,
                      liveAxisValues: gmState.axisValues || {},
                      liveGamepads: gmState.gamepads,
                      liveLastEvent: gmState.lastEvent,
                      ...(seenChanged ? { seenLiveKeys: nextSeen } : {}),
                    });
                    get().completeLearnControl(bestCtrl);
                    return;
                  }
                } else if (
                  gmState.lastEvent &&
                  gmState.lastEvent.ts > lt.armedAt &&
                  gmState.lastEvent.js === lt.js &&
                  !['x', 'y', 'z', 'rotx', 'roty', 'rotz', 'slider1', 'slider2'].includes(gmState.lastEvent.ctrl)
                ) {
                  set({
                    liveUsbBackend: gmState.backend,
                    liveActiveKeys: gmState.activeKeys,
                    liveAxisValues: gmState.axisValues || {},
                    liveGamepads: gmState.gamepads,
                    liveLastEvent: gmState.lastEvent,
                    ...(seenChanged ? { seenLiveKeys: nextSeen } : {}),
                  });
                  get().completeLearnControl(gmState.lastEvent.ctrl);
                  return;
                }
              }

              const nextPatch: Partial<CockpitState> = {
                liveUsbBackend: gmState.backend,
                liveActiveKeys: gmState.activeKeys,
                liveAxisValues: gmState.axisValues || {},
                liveGamepads: gmState.gamepads,
                liveLastEvent: gmState.lastEvent,
                ...(seenChanged ? { seenLiveKeys: nextSeen } : {}),
              };
              if (
                !lt &&
                !cur.editorOpen &&
                cur.liveUsbAutoSelect &&
                gmState.lastEvent &&
                gmState.lastEvent.ts !== lastAutoSelectedEventTs
              ) {
                lastAutoSelectedEventTs = gmState.lastEvent.ts;
                nextPatch.selectedKey = gmState.lastEvent.key;
              }
              set(nextPatch);
            },
          });
        } else {
          gamepadMonitorHandle.updateRig(s.rigSlots, s.devices, s.liveGamepadOverrides);
        }
        gamepadMonitorHandle.start();
        set({ liveUsbEnabled: true, liveUsbBackend: hasTauriInvoke ? 'directinput' : 'web_gamepad' });
        get().showToast('🎮 Live Input Monitor active — press any stick, panel, keyboard, or mouse button!', 'success');
      } else {
        gamepadMonitorHandle?.stop();
        for (const entry of kbmKeyLatchMap.values()) {
          if (entry.timer) clearTimeout(entry.timer);
        }
        kbmKeyLatchMap.clear();
        set({ liveUsbEnabled: false, liveActiveKeys: [], liveKbmActiveKeys: [], liveAxisValues: {}, learningTarget: null });
        get().showToast('Live Input Monitor paused', 'info');
      }
    },

    setLiveUsbAutoSelect: (autoSelect) => set({ liveUsbAutoSelect: autoSelect }),

    setLiveGamepadOverride: (gamepadIndex, jsSlot) => {
      const s = get();
      const nextOverrides = { ...s.liveGamepadOverrides };
      if (!jsSlot) {
        delete nextOverrides[gamepadIndex];
      } else {
        nextOverrides[gamepadIndex] = jsSlot;
      }
      set({ liveGamepadOverrides: nextOverrides });
      gamepadMonitorHandle?.updateRig(s.rigSlots, s.devices, nextOverrides);
      gamepadMonitorHandle?.pollOnce();
    },

    recalibrateLiveUsbAxes: () => {
      if (!gamepadMonitorHandle) return;
      gamepadMonitorHandle.recalibrateAxes();
      get().showToast('🎯 Recalibrated resting USB axis baselines', 'info');
    },

    refreshLiveUsbDevices: async () => {
      if (!gamepadMonitorHandle) return;
      try {
        const count = await gamepadMonitorHandle.refreshDevices();
        get().showToast(`↻ Scanned USB controllers (${count} detected)`, 'success');
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : 'Could not scan USB controllers.', 'warn');
      }
    },

    pressLiveKbmKey: (js, ctrl, rawLabel, autoReleaseMs, skipAutoSelect = false) => {
      const s = get();
      if (!s.liveUsbEnabled) return;
      const key = `${js}_${ctrl}`;
      const now = Date.now();
      const existing = kbmKeyLatchMap.get(key);
      if (existing?.timer) clearTimeout(existing.timer);

      const entry: { pressedAt: number; held: boolean; timer?: ReturnType<typeof setTimeout> } = {
        pressedAt: now,
        held: !autoReleaseMs,
      };
      if (autoReleaseMs) {
        entry.timer = setTimeout(() => {
          kbmKeyLatchMap.delete(key);
          set((cur) => ({ liveKbmActiveKeys: cur.liveKbmActiveKeys.filter((k) => k !== key) }));
        }, autoReleaseMs);
      }
      kbmKeyLatchMap.set(key, entry);

      const ev: LiveInputEvent = {
        js,
        ctrl,
        key,
        rawLabel,
        gamepadId: js === 'kb1' ? 'Keyboard' : 'Mouse',
        gamepadIndex: -1,
        ts: now,
      };
      const isUiNavMouse =
        js === 'mouse1' &&
        (ctrl === 'mouse1' || ctrl === 'mouse2' || ctrl === 'mwheel_up' || ctrl === 'mwheel_down');
      set((cur) => ({
        liveKbmActiveKeys: cur.liveKbmActiveKeys.includes(key) ? cur.liveKbmActiveKeys : [...cur.liveKbmActiveKeys, key],
        liveLastEvent: ev,
        ...(!skipAutoSelect && !isUiNavMouse && !cur.editorOpen && cur.liveUsbAutoSelect ? { selectedKey: key } : {}),
      }));
    },

    releaseLiveKbmKey: (js, ctrl) => {
      const key = `${js}_${ctrl}`;
      const existing = kbmKeyLatchMap.get(key);
      if (!existing) return;
      existing.held = false;
      if (existing.timer) clearTimeout(existing.timer);
      const elapsed = Date.now() - existing.pressedAt;
      const remaining = Math.max(0, KBM_MIN_LATCH_MS - elapsed);
      if (remaining === 0) {
        kbmKeyLatchMap.delete(key);
        set((cur) => ({ liveKbmActiveKeys: cur.liveKbmActiveKeys.filter((k) => k !== key) }));
      } else {
        existing.timer = setTimeout(() => {
          const curEntry = kbmKeyLatchMap.get(key);
          if (curEntry && !curEntry.held) {
            kbmKeyLatchMap.delete(key);
            set((cur) => ({ liveKbmActiveKeys: cur.liveKbmActiveKeys.filter((k) => k !== key) }));
          }
        }, remaining);
      }
    },

    setDeviceCustomized: (templateId, customized) => {
      const s = get();
      const next: Record<string, boolean> = { ...s.customizedDevices };
      if (customized) next[templateId] = true;
      else delete next[templateId];
      persistCustomizedDevices(next);
      set({
        customizedDevices: next,
        ...(!customized && s.learningTarget?.templateId === templateId ? { learningTarget: null } : {}),
      });
    },

    armLearnControl: (js, defaultCtrl, label, isAxis = false) => {
      const s = get();
      const slot = s.rigSlots.find((sl) => sl.js === js);
      if (!slot) return;
      if (!s.liveUsbEnabled) {
        get().setLiveUsbEnabled(true);
      }
      const baselineAxes = { ...get().liveAxisValues };
      set({
        learningTarget: {
          js,
          templateId: slot.templateId,
          defaultCtrl,
          label,
          isAxis,
          baselineAxes,
          armedAt: Date.now(),
        },
      });
      get().showToast(
        isAxis
          ? `🎯 Learn armed for "${label}" — move the physical axis on ${js} now…`
          : `🎯 Learn armed for "${label}" — press the physical button on ${js} now…`,
        'info'
      );
    },

    cancelLearnControl: () => {
      if (!get().learningTarget) return;
      set({ learningTarget: null });
      get().showToast('Learn cancelled', 'info');
    },

    completeLearnControl: (realCtrl) => {
      const s = get();
      const lt = s.learningTarget;
      if (!lt) return;
      const prevEffective = resolveLearnedCtrl(s.learnedControls, lt.templateId, lt.defaultCtrl);
      if (prevEffective !== realCtrl) {
        pushHistory(`Learned "${lt.label}" (${prevEffective} → ${realCtrl}) on ${lt.js}`, 'rig');
      }
      const applied = applyLearnedControlOverrides(
        s.bindings,
        s.rigSlots,
        s.learnedControls,
        lt.templateId,
        { [lt.defaultCtrl]: realCtrl },
        'merge'
      );
      persistLearnedControls(applied.learnedControls);

      set({
        learnedControls: applied.learnedControls,
        bindings: applied.bindings,
        learningTarget: null,
        selectedKey: `${lt.js}_${realCtrl}`,
        seenLiveKeys: { ...s.seenLiveKeys, [`${lt.js}_${realCtrl}`]: true },
      });
      get().showToast(`🎯 Learned "${lt.label}" → ${lt.js}_${realCtrl}`, 'success');
    },

    resetLearnedControls: (templateId) => {
      const s = get();
      const nextLearned: LearnedControlMap = templateId
        ? Object.fromEntries(Object.entries(s.learnedControls).filter(([k]) => k !== templateId))
        : {};
      const removedMap = templateId ? s.learnedControls[templateId] : null;
      persistLearnedControls(nextLearned);

      let nextBindings = s.bindings;
      if (templateId && removedMap) {
        const affectedSlots = s.rigSlots.filter((sl) => sl.templateId === templateId).map((sl) => sl.js);
        const reverseMap = new Map<string, string>();
        for (const [defCtrl, realCtrl] of Object.entries(removedMap)) {
          reverseMap.set(realCtrl, defCtrl);
        }
        if (affectedSlots.length > 0 && reverseMap.size > 0) {
          pushHistory(`Reset learned buttons for ${DEVICES[templateId]?.shortName || templateId}`, 'rig');
          nextBindings = s.bindings.map((b) => {
            if (!affectedSlots.includes(b.js)) return b;
            const orig = reverseMap.get(b.ctrl);
            return orig ? { ...b, ctrl: orig, rawCtrl: orig } : b;
          });
        }
      }

      set({ learnedControls: nextLearned, bindings: nextBindings, learningTarget: null });
      get().showToast(
        templateId
          ? `↺ Reset learned buttons for ${DEVICES[templateId]?.shortName || templateId}`
          : '↺ Reset all learned button overrides',
        'info'
      );
    },

    exportDeviceMap: (templateId) => {
      const learned = get().learnedControls[templateId];
      if (!learned || Object.keys(learned).length === 0) {
        get().showToast('No learned button overrides to export for this device.', 'warn');
        return;
      }
      const json = serializeDeviceMap(templateId, learned);
      const fileName = `${templateId}.sccs-devicemap.json`;
      triggerFileDownload(fileName, json, 'application/json');
      get().showToast(`⬇ Exported device map ${fileName} (${Object.keys(learned).length} overrides)`, 'success');
    },

    importDeviceMapText: (_fileName, jsonText) => {
      const res = parseAndValidateDeviceMap(jsonText, DEVICES);
      if (!res.ok) {
        get().showToast(res.error, 'warn');
        return false;
      }
      const s = get();
      const existingCount = Object.keys(s.learnedControls[res.data.templateId] || {}).length;
      if (existingCount > 0) {
        set({ pendingDeviceMapImport: res.data });
        return true;
      }
      const tmplName = DEVICES[res.data.templateId]?.shortName || res.data.templateId;
      pushHistory(`Imported device map for ${tmplName}`, 'rig');
      const applied = applyLearnedControlOverrides(
        s.bindings,
        s.rigSlots,
        s.learnedControls,
        res.data.templateId,
        res.data.learned,
        'replace'
      );
      persistLearnedControls(applied.learnedControls);
      const nextCustom = { ...s.customizedDevices, [res.data.templateId]: true };
      persistCustomizedDevices(nextCustom);
      set({
        learnedControls: applied.learnedControls,
        customizedDevices: nextCustom,
        bindings: applied.bindings,
        pendingDeviceMapImport: null,
      });
      get().showToast(
        `⬆ Imported device map for ${tmplName} (${Object.keys(res.data.learned).length} overrides${applied.migratedCount ? `, ${applied.migratedCount} binds migrated` : ''})`,
        'success'
      );
      return true;
    },

    confirmDeviceMapImport: (mode) => {
      const s = get();
      const pending = s.pendingDeviceMapImport;
      if (!pending) return;
      const tmplName = DEVICES[pending.templateId]?.shortName || pending.templateId;
      pushHistory(`Imported device map (${mode}) for ${tmplName}`, 'rig');
      const applied = applyLearnedControlOverrides(
        s.bindings,
        s.rigSlots,
        s.learnedControls,
        pending.templateId,
        pending.learned,
        mode
      );
      persistLearnedControls(applied.learnedControls);
      const nextCustom = { ...s.customizedDevices, [pending.templateId]: true };
      persistCustomizedDevices(nextCustom);
      set({
        learnedControls: applied.learnedControls,
        customizedDevices: nextCustom,
        bindings: applied.bindings,
        pendingDeviceMapImport: null,
      });
      get().showToast(
        `⬆ ${mode === 'merge' ? 'Merged' : 'Replaced'} device map for ${tmplName} (${Object.keys(pending.learned).length} overrides${applied.migratedCount ? `, ${applied.migratedCount} binds migrated` : ''})`,
        'success'
      );
    },

    cancelDeviceMapImport: () => set({ pendingDeviceMapImport: null }),

    checkForUpdates: async (silent = false) => {
      if (get().checkingUpdate) return;
      set({ checkingUpdate: true });
      try {
        const currentVersion =
          ((import.meta as unknown as { env?: { VITE_APP_VERSION?: string } }).env?.VITE_APP_VERSION) || 'v1.0.12';
        const res = await checkForAppUpdate(currentVersion);
        set({ updateInfo: res, checkingUpdate: false });
        if (!silent) {
          if (!res) {
            get().showToast('Could not reach GitHub Releases (offline or rate-limited).', 'warn');
          } else if (res.updateAvailable) {
            get().showToast(`⬆ Update ${res.latestVersion} is available!`, 'success');
          } else {
            get().showToast(`✓ You are up to date (${res.currentVersion}).`, 'success');
          }
        }
      } catch {
        set({ checkingUpdate: false });
        if (!silent) {
          get().showToast('Could not check for updates right now.', 'warn');
        }
      }
    },

    openExternalReleaseUrl: async (url) => {
      const tauriInvoke =
        typeof window !== 'undefined'
          ? (window as unknown as { __TAURI__?: { core?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } } })
              .__TAURI__?.core?.invoke
          : undefined;
      if (tauriInvoke) {
        try {
          await tauriInvoke('open_external_url', { url });
          return;
        } catch {
          // fall through to window.open
        }
      }
      if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    },
  };
});

// Keep active Live USB monitor synced & auto-persist cockpit snapshot safely to localStorage
let persistTimer: ReturnType<typeof setTimeout> | null = null;
useCockpitStore.subscribe((state, prev) => {
  if (state.rigSlots !== prev.rigSlots && gamepadMonitorHandle) {
    gamepadMonitorHandle.updateRig(state.rigSlots, state.devices, state.liveGamepadOverrides);
  }
  if (
    state.activeProfileId !== prev.activeProfileId ||
    state.rigSlots !== prev.rigSlots ||
    state.bindings !== prev.bindings ||
    state.layoutMode !== prev.layoutMode ||
    state.cardLayouts !== prev.cardLayouts ||
    state.savedLayouts !== prev.savedLayouts
  ) {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      const cur = useCockpitStore.getState();
      const activeProf = cur.managedProfiles.find((p) => p.id === cur.activeProfileId);
      persistCockpitSnapshot({
        version: 1,
        activeProfileId: cur.activeProfileId,
        label: activeProf?.label,
        rigSlots: cur.rigSlots,
        bindings: cur.bindings,
        layoutMode: cur.layoutMode,
        cardLayouts: cur.cardLayouts,
        savedLayouts: cur.savedLayouts,
      });
    }, 350);
  }
});
