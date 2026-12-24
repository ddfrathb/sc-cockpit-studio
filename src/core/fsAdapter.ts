import type { GameChannel } from '../types/cockpit';

export type FsAdapterMode = 'local_bridge' | 'browser_fsa' | 'browser_fallback' | 'tauri';

export interface ScannedGameXml {
  fileName: string;
  relPath: string;
  sourceType: 'active_game' | 'mapping_export';
  channel: GameChannel;
  xmlText: string;
  lastModified?: number;
}

export interface DiscoveredInstall {
  rootPath: string;
  label: string;
  channels: GameChannel[];
  source: 'rsi_launcher' | 'drive_scan' | 'env' | 'custom';
}

export interface BridgeStatus {
  available: boolean;
  version?: string;
  platform?: string;
  activeRoot: string | null;
  folderName: string | null;
  channels: GameChannel[];
  activeChannel: GameChannel;
  installs: DiscoveredInstall[];
  baseUrl?: string;
}

export interface ConnectedFolderResult {
  folderName: string;
  folderPath?: string;
  channels: GameChannel[];
  activeChannel: GameChannel;
  files: ScannedGameXml[];
  mode?: FsAdapterMode;
  installs?: DiscoveredInstall[];
}

export type OpenFolderTarget = 'root' | 'profiles' | 'mappings';

export interface FsAdapter {
  readonly mode: FsAdapterMode;
  isSupported(): boolean;
  connectGameFolder(rootPath?: string): Promise<ConnectedFolderResult>;
  scanChannel(channel: GameChannel): Promise<ScannedGameXml[]>;
  writeActiveActionMaps(channel: GameChannel, xmlText: string): Promise<{ backupFileName: string | null }>;
  writeMappingExport(channel: GameChannel, fileName: string, xmlText: string): Promise<void>;
  deleteMappingExport(channel: GameChannel, fileName: string): Promise<void>;
  discoverInstalls?(): Promise<DiscoveredInstall[]>;
  selectInstallRoot?(rootPath: string): Promise<ConnectedFolderResult>;
  openFolder?(channel?: GameChannel, subfolder?: OpenFolderTarget): Promise<string | null>;
}

const KNOWN_CHANNELS: GameChannel[] = ['LIVE', 'PTU', 'EPTU', 'HOTFIX'];
const DEFAULT_BRIDGE_ORIGIN = 'http://127.0.0.1:4173';

function isLoopbackLocation(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  const host = window.location.hostname;
  return host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 5000
): Promise<T> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
      signal: controller ? controller.signal : undefined,
    });
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { error: text };
      }
    }
    if (!res.ok) {
      const msg =
        data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
          ? (data as { error: string }).error
          : `Local bridge request failed (${res.status})`;
      throw new Error(msg);
    }
    return data as T;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

interface BridgeStatusApiResponse {
  ok: boolean;
  app?: string;
  version?: string;
  platform?: string;
  activeRoot?: string | null;
  folderName?: string | null;
  channels?: GameChannel[];
  activeChannel?: GameChannel;
  installs?: DiscoveredInstall[];
}

interface BridgeScanApiResponse {
  ok: boolean;
  channel: GameChannel;
  activeRoot: string;
  folderName: string;
  channels: GameChannel[];
  files: ScannedGameXml[];
}

/**
 * Local companion bridge adapter (talks to `launcher/sc-cockpit-bridge.mjs` on 127.0.0.1).
 * Works across ALL browsers (Chrome, Edge, Firefox, Brave) with zero folder permission prompts.
 */
export class LocalBridgeFsAdapter implements FsAdapter {
  readonly mode = 'local_bridge' as const;
  private baseUrl: string;
  private lastStatus: BridgeStatus | null = null;

  constructor(baseUrl = '') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  isSupported(): boolean {
    return typeof fetch === 'function';
  }

  async probeStatus(timeoutMs = 1500): Promise<BridgeStatus> {
    const empty: BridgeStatus = {
      available: false,
      activeRoot: null,
      folderName: null,
      channels: ['LIVE'],
      activeChannel: 'LIVE',
      installs: [],
    };
    if (!this.isSupported()) return empty;

    try {
      const data = await fetchJsonWithTimeout<BridgeStatusApiResponse>(
        `${this.baseUrl}/api/status`,
        { method: 'GET' },
        timeoutMs
      );
      if (!data || data.ok !== true || data.app !== 'sc-cockpit-studio-bridge') {
        return empty;
      }
      const channels: GameChannel[] =
        Array.isArray(data.channels) && data.channels.length > 0 ? data.channels : ['LIVE'];
      const activeChannel: GameChannel =
        data.activeChannel && channels.includes(data.activeChannel)
          ? data.activeChannel
          : channels.includes('LIVE')
            ? 'LIVE'
            : channels[0];
      const status: BridgeStatus = {
        available: true,
        version: data.version,
        platform: data.platform,
        activeRoot: data.activeRoot ?? null,
        folderName: data.folderName ?? null,
        channels,
        activeChannel,
        installs: Array.isArray(data.installs) ? data.installs : [],
        baseUrl: this.baseUrl,
      };
      this.lastStatus = status;
      return status;
    } catch {
      return empty;
    }
  }

  async discoverInstalls(): Promise<DiscoveredInstall[]> {
    const data = await fetchJsonWithTimeout<BridgeStatusApiResponse>(
      `${this.baseUrl}/api/discover`,
      { method: 'GET' },
      8000
    );
    const installs = Array.isArray(data.installs) ? data.installs : [];
    if (this.lastStatus) {
      this.lastStatus = {
        ...this.lastStatus,
        activeRoot: data.activeRoot ?? this.lastStatus.activeRoot,
        folderName: data.folderName ?? this.lastStatus.folderName,
        channels: Array.isArray(data.channels) && data.channels.length > 0 ? data.channels : this.lastStatus.channels,
        activeChannel: data.activeChannel ?? this.lastStatus.activeChannel,
        installs,
      };
    }
    return installs;
  }

  async selectInstallRoot(rootPath: string): Promise<ConnectedFolderResult> {
    const data = await fetchJsonWithTimeout<BridgeStatusApiResponse>(
      `${this.baseUrl}/api/select-root`,
      {
        method: 'POST',
        body: JSON.stringify({ rootPath }),
      },
      8000
    );
    const channels: GameChannel[] =
      Array.isArray(data.channels) && data.channels.length > 0 ? data.channels : ['LIVE'];
    const activeChannel: GameChannel =
      data.activeChannel && channels.includes(data.activeChannel)
        ? data.activeChannel
        : channels.includes('LIVE')
          ? 'LIVE'
          : channels[0];
    const files = await this.scanChannel(activeChannel);
    return {
      folderName: data.folderName || 'StarCitizen',
      folderPath: data.activeRoot || rootPath,
      channels,
      activeChannel,
      files,
      mode: 'local_bridge',
      installs: Array.isArray(data.installs) ? data.installs : undefined,
    };
  }

  async connectGameFolder(rootPath?: string): Promise<ConnectedFolderResult> {
    if (rootPath && rootPath.trim()) {
      return this.selectInstallRoot(rootPath.trim());
    }
    const data = await fetchJsonWithTimeout<BridgeStatusApiResponse>(
      `${this.baseUrl}/api/discover`,
      { method: 'GET' },
      8000
    );
    if (!data.activeRoot) {
      throw new Error(
        'No Star Citizen installation was auto-detected. Use Set Custom Folder Path to point to your StarCitizen directory.'
      );
    }
    const channels: GameChannel[] =
      Array.isArray(data.channels) && data.channels.length > 0 ? data.channels : ['LIVE'];
    const activeChannel: GameChannel =
      data.activeChannel && channels.includes(data.activeChannel)
        ? data.activeChannel
        : channels.includes('LIVE')
          ? 'LIVE'
          : channels[0];
    const files = await this.scanChannel(activeChannel);
    return {
      folderName: data.folderName || 'StarCitizen',
      folderPath: data.activeRoot,
      channels,
      activeChannel,
      files,
      mode: 'local_bridge',
      installs: Array.isArray(data.installs) ? data.installs : [],
    };
  }

  async scanChannel(channel: GameChannel): Promise<ScannedGameXml[]> {
    const data = await fetchJsonWithTimeout<BridgeScanApiResponse>(
      `${this.baseUrl}/api/scan?channel=${encodeURIComponent(channel)}`,
      { method: 'GET' },
      10000
    );
    return Array.isArray(data.files) ? data.files : [];
  }

  async writeActiveActionMaps(
    channel: GameChannel,
    xmlText: string
  ): Promise<{ backupFileName: string | null }> {
    const data = await fetchJsonWithTimeout<{ ok: boolean; backupFileName?: string | null }>(
      `${this.baseUrl}/api/save-active`,
      {
        method: 'POST',
        body: JSON.stringify({ channel, xmlText }),
      },
      10000
    );
    return { backupFileName: data.backupFileName ?? null };
  }

  async writeMappingExport(channel: GameChannel, fileName: string, xmlText: string): Promise<void> {
    await fetchJsonWithTimeout<{ ok: boolean }>(
      `${this.baseUrl}/api/save-export`,
      {
        method: 'POST',
        body: JSON.stringify({ channel, fileName, xmlText }),
      },
      10000
    );
  }

  async deleteMappingExport(channel: GameChannel, fileName: string): Promise<void> {
    await fetchJsonWithTimeout<{ ok: boolean }>(
      `${this.baseUrl}/api/delete-export`,
      {
        method: 'POST',
        body: JSON.stringify({ channel, fileName }),
      },
      10000
    );
  }

  async openFolder(channel?: GameChannel, subfolder: OpenFolderTarget = 'root'): Promise<string | null> {
    const data = await fetchJsonWithTimeout<{ ok: boolean; path?: string }>(
      `${this.baseUrl}/api/open-folder`,
      {
        method: 'POST',
        body: JSON.stringify({ channel, subfolder }),
      },
      5000
    );
    return data.path ?? null;
  }
}

async function tryGetDir(
  parent: FileSystemDirectoryHandle,
  name: string,
  create = false
): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await parent.getDirectoryHandle(name, { create });
  } catch {
    return null;
  }
}

async function resolveClientZero(
  root: FileSystemDirectoryHandle,
  channel: GameChannel
): Promise<FileSystemDirectoryHandle | null> {
  // Case A: User selected `user/client/0` directly
  const hasProfiles = await tryGetDir(root, 'Profiles', false);
  const hasControls = await tryGetDir(root, 'Controls', false);
  if (hasProfiles || hasControls) return root;

  // Case B: User selected `LIVE` / `PTU` directly
  const userDir = await tryGetDir(root, 'user', false);
  if (userDir) {
    const client = await tryGetDir(userDir, 'client', false);
    const zero = client ? await tryGetDir(client, '0', false) : null;
    if (zero) return zero;
  }

  // Case C: User selected `StarCitizen` root containing LIVE / PTU / EPTU / HOTFIX
  const chanDir = await tryGetDir(root, channel, false);
  if (chanDir) {
    const u = await tryGetDir(chanDir, 'user', false);
    const c = u ? await tryGetDir(u, 'client', false) : null;
    const z = c ? await tryGetDir(c, '0', false) : null;
    if (z) return z;
  }

  return null;
}

export class BrowserFsAdapter implements FsAdapter {
  private rootHandle: FileSystemDirectoryHandle | null = null;
  private availableChannels: GameChannel[] = [];

  get mode(): 'browser_fsa' | 'browser_fallback' {
    return this.isSupported() ? 'browser_fsa' : 'browser_fallback';
  }

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  }

  async connectGameFolder(): Promise<ConnectedFolderResult> {
    if (!this.isSupported()) {
      throw new Error(
        'Direct folder access requires Chrome/Edge or Local Desktop Mode (Start_Cockpit_Studio.bat). Use Import/Download XML on other browsers.'
      );
    }
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: unknown) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;
    const handle = await picker({ mode: 'readwrite' });
    this.rootHandle = handle;

    const detected: GameChannel[] = [];
    for (const ch of KNOWN_CHANNELS) {
      if (await tryGetDir(handle, ch, false)) {
        detected.push(ch);
      }
    }

    if (detected.length === 0) {
      const upper = handle.name.toUpperCase() as GameChannel;
      detected.push(KNOWN_CHANNELS.includes(upper) ? upper : 'LIVE');
    }

    this.availableChannels = detected;
    const activeChannel = detected.includes('LIVE') ? 'LIVE' : detected[0];
    const files = await this.scanChannel(activeChannel);

    return {
      folderName: handle.name,
      channels: detected,
      activeChannel,
      files,
      mode: this.mode,
    };
  }

  async scanChannel(channel: GameChannel): Promise<ScannedGameXml[]> {
    if (!this.rootHandle) return [];
    const zero = await resolveClientZero(this.rootHandle, channel);
    if (!zero) return [];

    const results: ScannedGameXml[] = [];

    // 1. Active game file: Profiles/default/actionmaps.xml
    const profilesDir = await tryGetDir(zero, 'Profiles', false);
    const defDir = profilesDir ? await tryGetDir(profilesDir, 'default', false) : null;
    if (defDir) {
      try {
        const fh = await defDir.getFileHandle('actionmaps.xml');
        const file = await fh.getFile();
        results.push({
          fileName: 'actionmaps.xml',
          relPath: 'Profiles/default/actionmaps.xml',
          sourceType: 'active_game',
          channel,
          xmlText: await file.text(),
          lastModified: file.lastModified,
        });
      } catch {
        // actionmaps.xml may not exist yet
      }
    }

    // 2. Mappings exports: Controls/Mappings/*.xml
    const controlsDir = await tryGetDir(zero, 'Controls', false);
    const mapDir = controlsDir ? await tryGetDir(controlsDir, 'Mappings', false) : null;
    if (mapDir) {
      const iter = (mapDir as unknown as { values: () => AsyncIterable<FileSystemHandle> }).values();
      for await (const entry of iter) {
        if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.xml')) {
          const file = await (entry as FileSystemFileHandle).getFile();
          results.push({
            fileName: entry.name,
            relPath: `Controls/Mappings/${entry.name}`,
            sourceType: 'mapping_export',
            channel,
            xmlText: await file.text(),
            lastModified: file.lastModified,
          });
        }
      }
    }

    return results.sort((a, b) => {
      if (a.sourceType === 'active_game') return -1;
      if (b.sourceType === 'active_game') return 1;
      return (b.lastModified || 0) - (a.lastModified || 0);
    });
  }

  async writeActiveActionMaps(
    channel: GameChannel,
    xmlText: string
  ): Promise<{ backupFileName: string | null }> {
    if (!this.rootHandle) throw new Error('No Star Citizen folder connected.');
    const zero = await resolveClientZero(this.rootHandle, channel);
    if (!zero) {
      throw new Error(`Could not locate ${channel}/user/client/0 inside the connected folder.`);
    }

    const profilesDir = await zero.getDirectoryHandle('Profiles', { create: true });
    const defDir = await profilesDir.getDirectoryHandle('default', { create: true });

    // Create automatic timestamped .bak backup before overwriting active actionmaps.xml
    let backupFileName: string | null = null;
    try {
      const existing = await defDir.getFileHandle('actionmaps.xml');
      const existingText = await (await existing.getFile()).text();
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      backupFileName = `actionmaps.xml.${stamp}.bak`;
      const bakHandle = await defDir.getFileHandle(backupFileName, { create: true });
      const bakWriter = await bakHandle.createWritable();
      await bakWriter.write(existingText);
      await bakWriter.close();
    } catch {
      // No existing actionmaps.xml to back up
    }

    const fh = await defDir.getFileHandle('actionmaps.xml', { create: true });
    const writer = await fh.createWritable();
    await writer.write(xmlText);
    await writer.close();

    return { backupFileName };
  }

  async writeMappingExport(channel: GameChannel, fileName: string, xmlText: string): Promise<void> {
    if (!this.rootHandle) throw new Error('No Star Citizen folder connected.');
    const zero = await resolveClientZero(this.rootHandle, channel);
    if (!zero) {
      throw new Error(`Could not locate ${channel}/user/client/0 inside the connected folder.`);
    }

    const controlsDir = await zero.getDirectoryHandle('Controls', { create: true });
    const mapDir = await controlsDir.getDirectoryHandle('Mappings', { create: true });
    const fh = await mapDir.getFileHandle(fileName, { create: true });
    const writer = await fh.createWritable();
    await writer.write(xmlText);
    await writer.close();
  }

  async deleteMappingExport(channel: GameChannel, fileName: string): Promise<void> {
    if (!this.rootHandle) return;
    const zero = await resolveClientZero(this.rootHandle, channel);
    if (!zero) return;
    const controlsDir = await tryGetDir(zero, 'Controls', false);
    const mapDir = controlsDir ? await tryGetDir(controlsDir, 'Mappings', false) : null;
    if (mapDir) {
      await mapDir.removeEntry(fileName);
    }
  }
}

type TauriInvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

function getTauriInvoke(): TauriInvokeFn | null {
  if (typeof window === 'undefined') return null;
  const tauri = (window as unknown as { __TAURI__?: { core?: { invoke?: TauriInvokeFn } } }).__TAURI__;
  return typeof tauri?.core?.invoke === 'function' ? tauri.core.invoke : null;
}

/**
 * Tauri v2 Native Desktop Adapter.
 * Uses `window.__TAURI__.core.invoke` (`withGlobalTauri: true`) with zero extra npm dependencies.
 */
export class TauriFsAdapter implements FsAdapter {
  readonly mode = 'tauri' as const;
  private activeRoot: string | null = null;
  private activeInstall: DiscoveredInstall | null = null;
  private activeChannel: GameChannel = 'LIVE';
  private installs: DiscoveredInstall[] = [];

  isSupported(): boolean {
    return getTauriInvoke() !== null;
  }

  private requireInvoke(): TauriInvokeFn {
    const invoke = getTauriInvoke();
    if (!invoke) {
      throw new Error('TauriFsAdapter requires the native Tauri desktop runtime.');
    }
    return invoke;
  }

  private resolveChannels(install: DiscoveredInstall | null): {
    channels: GameChannel[];
    activeChannel: GameChannel;
  } {
    const channels: GameChannel[] =
      install && Array.isArray(install.channels) && install.channels.length > 0
        ? install.channels
        : ['LIVE'];
    const activeChannel: GameChannel = channels.includes('LIVE') ? 'LIVE' : channels[0];
    return { channels, activeChannel };
  }

  async probeStatus(): Promise<BridgeStatus> {
    const empty: BridgeStatus = {
      available: false,
      activeRoot: null,
      folderName: null,
      channels: ['LIVE'],
      activeChannel: 'LIVE',
      installs: [],
    };
    const invoke = getTauriInvoke();
    if (!invoke) return empty;

    try {
      const discovered = await invoke<DiscoveredInstall[]>('discover_sc_installs');
      this.installs = Array.isArray(discovered) ? discovered : [];
      if (!this.activeRoot && this.installs.length > 0) {
        this.activeInstall = this.installs[0];
        this.activeRoot = this.installs[0].rootPath;
      } else if (this.activeRoot) {
        const matched = this.installs.find(
          (i) => i.rootPath.toLowerCase() === this.activeRoot!.toLowerCase()
        );
        if (matched) this.activeInstall = matched;
      }
      const { channels, activeChannel } = this.resolveChannels(this.activeInstall);
      this.activeChannel = activeChannel;

      return {
        available: true,
        platform: 'tauri',
        activeRoot: this.activeRoot,
        folderName: this.activeInstall?.label ?? null,
        channels,
        activeChannel,
        installs: this.installs,
      };
    } catch {
      return {
        available: true,
        platform: 'tauri',
        activeRoot: this.activeRoot,
        folderName: this.activeInstall?.label ?? null,
        channels: ['LIVE'],
        activeChannel: 'LIVE',
        installs: this.installs,
      };
    }
  }

  async discoverInstalls(): Promise<DiscoveredInstall[]> {
    const invoke = this.requireInvoke();
    const discovered = await invoke<DiscoveredInstall[]>('discover_sc_installs');
    this.installs = Array.isArray(discovered) ? discovered : [];
    return this.installs;
  }

  async selectInstallRoot(rootPath: string): Promise<ConnectedFolderResult> {
    const invoke = this.requireInvoke();
    const inspected = await invoke<DiscoveredInstall>('inspect_sc_root', { rootPath });
    this.activeInstall = inspected;
    this.activeRoot = inspected.rootPath;

    const exists = this.installs.some(
      (i) => i.rootPath.toLowerCase() === inspected.rootPath.toLowerCase()
    );
    if (!exists) {
      this.installs = [inspected, ...this.installs];
    }

    const { channels, activeChannel } = this.resolveChannels(inspected);
    this.activeChannel = activeChannel;
    const files = await this.scanChannel(activeChannel);

    return {
      folderName: inspected.label || 'StarCitizen',
      folderPath: inspected.rootPath,
      channels,
      activeChannel,
      files,
      mode: 'tauri',
      installs: this.installs,
    };
  }

  async connectGameFolder(rootPath?: string): Promise<ConnectedFolderResult> {
    if (rootPath && rootPath.trim()) {
      return this.selectInstallRoot(rootPath.trim());
    }
    const invoke = this.requireInvoke();
    const picked = await invoke<string | null>('pick_sc_folder');
    if (!picked) {
      throw new Error('Folder selection cancelled.');
    }
    return this.selectInstallRoot(picked);
  }

  async scanChannel(channel: GameChannel): Promise<ScannedGameXml[]> {
    if (!this.activeRoot) return [];
    const invoke = this.requireInvoke();
    this.activeChannel = channel;
    const files = await invoke<ScannedGameXml[]>('scan_sc_channel', {
      rootPath: this.activeRoot,
      channel,
    });
    return Array.isArray(files) ? files : [];
  }

  async writeActiveActionMaps(
    channel: GameChannel,
    xmlText: string
  ): Promise<{ backupFileName: string | null }> {
    if (!this.activeRoot) throw new Error('No Star Citizen folder connected.');
    const invoke = this.requireInvoke();
    const res = await invoke<{ backupFileName: string | null }>('save_active_actionmaps', {
      rootPath: this.activeRoot,
      channel,
      xmlText,
    });
    return { backupFileName: res?.backupFileName ?? null };
  }

  async writeMappingExport(channel: GameChannel, fileName: string, xmlText: string): Promise<void> {
    if (!this.activeRoot) throw new Error('No Star Citizen folder connected.');
    const invoke = this.requireInvoke();
    await invoke<void>('save_mapping_export', {
      rootPath: this.activeRoot,
      channel,
      fileName,
      xmlText,
    });
  }

  async deleteMappingExport(channel: GameChannel, fileName: string): Promise<void> {
    if (!this.activeRoot) return;
    const invoke = this.requireInvoke();
    await invoke<void>('delete_mapping_export', {
      rootPath: this.activeRoot,
      channel,
      fileName,
    });
  }

  async openFolder(channel?: GameChannel, subfolder: OpenFolderTarget = 'root'): Promise<string | null> {
    if (!this.activeRoot) return null;
    const invoke = this.requireInvoke();
    const targetChannel = channel || this.activeChannel || 'LIVE';
    const opened = await invoke<string>('open_sc_folder', {
      rootPath: this.activeRoot,
      channel: targetChannel,
      subfolder,
    });
    return opened || null;
  }
}

/**
 * Hybrid delegating adapter:
 * - Uses TauriFsAdapter when running inside a native Tauri shell.
 * - Auto-upgrades to LocalBridgeFsAdapter when served by or connected to `sc-cockpit-bridge.mjs`.
 * - Falls back gracefully to BrowserFsAdapter (File System Access API or download/import) on the web.
 */
export class HybridFsAdapter implements FsAdapter {
  private readonly tauri = new TauriFsAdapter();
  private readonly browser = new BrowserFsAdapter();
  private bridge: LocalBridgeFsAdapter | null = null;

  private get delegate(): FsAdapter {
    if (this.tauri.isSupported()) return this.tauri;
    if (this.bridge) return this.bridge;
    return this.browser;
  }

  get mode(): FsAdapterMode {
    return this.delegate.mode;
  }

  isLocalBridgeActive(): boolean {
    return this.tauri.isSupported() || this.bridge !== null;
  }

  setLocalBridge(adapter: LocalBridgeFsAdapter | null): void {
    this.bridge = adapter;
  }

  isSupported(): boolean {
    return this.delegate.isSupported();
  }

  async detectLocalBridge(timeoutMs = 1200, explicitBaseUrl?: string): Promise<BridgeStatus> {
    if (this.tauri.isSupported()) {
      return this.tauri.probeStatus();
    }

    const empty: BridgeStatus = {
      available: false,
      activeRoot: null,
      folderName: null,
      channels: ['LIVE'],
      activeChannel: 'LIVE',
      installs: [],
    };

    const candidates: string[] = [];
    if (explicitBaseUrl !== undefined) {
      candidates.push(explicitBaseUrl);
    } else if (isLoopbackLocation()) {
      // Same-origin first (works on any port chosen by sc-cockpit-bridge.mjs)
      candidates.push('');
      // Also check default bridge port when running Vite dev server locally
      if (typeof window !== 'undefined' && window.location.origin !== DEFAULT_BRIDGE_ORIGIN) {
        candidates.push(DEFAULT_BRIDGE_ORIGIN);
      }
    } else {
      // Hosted on GitHub Pages or remote origin — never trigger noisy PNA/mixed-content probes
      return empty;
    }

    for (const baseUrl of candidates) {
      const candidate = new LocalBridgeFsAdapter(baseUrl);
      const status = await candidate.probeStatus(timeoutMs);
      if (status.available) {
        this.bridge = candidate;
        return status;
      }
    }

    this.bridge = null;
    return empty;
  }

  async autoConnectLocalBridge(
    timeoutMs = 1500,
    explicitBaseUrl?: string
  ): Promise<{ status: BridgeStatus; connected: ConnectedFolderResult | null }> {
    const status = await this.detectLocalBridge(timeoutMs, explicitBaseUrl);
    if (!status.available || !status.activeRoot) {
      return { status, connected: null };
    }
    if (this.tauri.isSupported()) {
      try {
        const files = await this.tauri.scanChannel(status.activeChannel);
        return {
          status,
          connected: {
            folderName: status.folderName || 'StarCitizen',
            folderPath: status.activeRoot,
            channels: status.channels,
            activeChannel: status.activeChannel,
            files,
            mode: 'tauri',
            installs: status.installs,
          },
        };
      } catch {
        return { status, connected: null };
      }
    }
    if (!this.bridge) {
      return { status, connected: null };
    }
    try {
      const files = await this.bridge.scanChannel(status.activeChannel);
      return {
        status,
        connected: {
          folderName: status.folderName || 'StarCitizen',
          folderPath: status.activeRoot,
          channels: status.channels,
          activeChannel: status.activeChannel,
          files,
          mode: 'local_bridge',
          installs: status.installs,
        },
      };
    } catch {
      return { status, connected: null };
    }
  }

  connectGameFolder(rootPath?: string): Promise<ConnectedFolderResult> {
    return this.delegate.connectGameFolder(rootPath);
  }

  scanChannel(channel: GameChannel): Promise<ScannedGameXml[]> {
    return this.delegate.scanChannel(channel);
  }

  writeActiveActionMaps(
    channel: GameChannel,
    xmlText: string
  ): Promise<{ backupFileName: string | null }> {
    return this.delegate.writeActiveActionMaps(channel, xmlText);
  }

  writeMappingExport(channel: GameChannel, fileName: string, xmlText: string): Promise<void> {
    return this.delegate.writeMappingExport(channel, fileName, xmlText);
  }

  deleteMappingExport(channel: GameChannel, fileName: string): Promise<void> {
    return this.delegate.deleteMappingExport(channel, fileName);
  }

  async discoverInstalls(): Promise<DiscoveredInstall[]> {
    if (this.tauri.isSupported()) return this.tauri.discoverInstalls();
    if (this.bridge) return this.bridge.discoverInstalls();
    return [];
  }

  async selectInstallRoot(rootPath: string): Promise<ConnectedFolderResult> {
    if (this.tauri.isSupported()) return this.tauri.selectInstallRoot(rootPath);
    if (!this.bridge) {
      throw new Error('Selecting an install path directly requires Local Desktop Mode.');
    }
    return this.bridge.selectInstallRoot(rootPath);
  }

  async openFolder(channel?: GameChannel, subfolder: OpenFolderTarget = 'root'): Promise<string | null> {
    if (this.tauri.isSupported()) return this.tauri.openFolder(channel, subfolder);
    if (!this.bridge) return null;
    return this.bridge.openFolder(channel, subfolder);
  }
}

export function triggerFileDownload(fileName: string, content: string, mime = 'application/xml'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const activeFsAdapter = new HybridFsAdapter();

export function detectLocalBridge(timeoutMs = 1200, explicitBaseUrl?: string): Promise<BridgeStatus> {
  return activeFsAdapter.detectLocalBridge(timeoutMs, explicitBaseUrl);
}

export function autoConnectLocalBridge(
  timeoutMs = 1500,
  explicitBaseUrl?: string
): Promise<{ status: BridgeStatus; connected: ConnectedFolderResult | null }> {
  return activeFsAdapter.autoConnectLocalBridge(timeoutMs, explicitBaseUrl);
}
