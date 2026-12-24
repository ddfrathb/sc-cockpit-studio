export type DeviceKind = 'stick' | 'panel1' | 'pedals' | 'keyboard' | 'mouse';
export type DeviceSide = 'left' | 'right' | 'panel' | 'pedals' | 'keyboard' | 'mouse';
export type GameChannel = 'LIVE' | 'PTU' | 'EPTU' | 'HOTFIX' | 'CUSTOM';
export type ActivationMode =
  | 'press'
  | 'hold'
  | 'double_tap'
  | 'tap'
  | 'delayed_press'
  | 'delayed_hold'
  | 'smart_toggle'
  | 'hold_toggle'
  | (string & {});

export interface DevicePin {
  id: string;
  label: string;
  x: number;
  y: number;
  groupId?: string;
  ctrl?: string;
}

export interface DeviceControl {
  ctrl: string;
  label: string;
  pos?: 'up' | 'left' | 'press' | 'right' | 'down';
  pinId?: string;
  role?: string;
  /** False when default DirectInput button/axis numbering is user-configurable or not confirmed by two sources */
  verified?: boolean;
}

export interface DeviceGroup {
  id: string;
  title: string;
  layout: 'hat' | 'row2' | 'row3' | 'auto';
  controls: DeviceControl[];
}

export interface DeviceTemplate {
  id: string;
  name: string;
  shortName: string;
  brand: string;
  side: DeviceSide;
  kind: DeviceKind;
  imageKey: string | null;
  /** Optional explicit override for horizontal pin mirroring (false = pins authored directly on this photo) */
  mirrorPins?: boolean;
  product: string;
  productRegex?: string;
  pins: DevicePin[];
  axes: DeviceControl[];
  outerGroups: DeviceGroup[];
  innerGroups: DeviceGroup[];
}

export interface RigSlot {
  js: string;
  templateId: string;
}

export interface RigPreset {
  id: string;
  label: string;
  slots: RigSlot[];
}

export interface Binding {
  js: string;
  ctrl: string;
  rawCtrl?: string;
  actionMap: string;
  action: string;
  name: string;
  category: string;
  mode: string;
  note?: string;
  isDefault?: boolean;
  activationMode?: ActivationMode;
  multiTap?: number;
  unbind?: boolean;
}

export interface CatalogAction {
  actionMap: string;
  action: string;
  name: string;
  category: string;
  mode: string;
  desc?: string;
}

export interface StarterProfile {
  id: string;
  label: string;
  desc: string;
  rigPresetId: string;
  bindings: Binding[];
}

export interface ManagedXmlProfile {
  id: string;
  label: string;
  fileName: string;
  relPath: string;
  sourceType: 'active_game' | 'mapping_export' | 'starter' | 'imported' | 'shared';
  channel?: GameChannel;
  locked?: boolean;
  rawXml?: string;
  rigSlots: RigSlot[];
  bindings: Binding[];
  dirty?: boolean;
  lastSaved?: string;
}

export interface CardLayout {
  colSpan: number;
  colStart?: number | null;
  rowStart?: number | null;
  rowSpan?: number;
  hidden?: boolean;
}

export type LayoutMode = 'physical' | 'cols2' | 'cols3' | 'custom';

export interface SavedLayoutPreset {
  id: string;
  name: string;
  layoutMode: LayoutMode;
  cardLayouts: Record<string, CardLayout>;
}

export interface ChangeLogEntry {
  id: string;
  ts: string;
  type: 'bind' | 'clear' | 'swap' | 'rig' | 'layout' | 'xml' | 'revert' | 'undo' | 'redo';
  summary: string;
  detail?: string;
}

export interface ValidationIssue {
  level: 'error' | 'warning' | 'info';
  message: string;
}

export interface BindingConflict {
  id: string;
  js: string;
  ctrl: string;
  input: string;
  mode: string;
  activationMode: string;
  severity: 'error' | 'warning';
  reason: string;
  bindings: Binding[];
}

export interface ShareableProfilePayload {
  version: 1;
  label: string;
  rigSlots: RigSlot[];
  bindings: Binding[];
}
