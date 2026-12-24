#!/usr/bin/env node
/**
 * Star Citizen 5.0 Cockpit Studio — Local Companion Bridge & Desktop Launcher Server
 *
 * Zero external npm dependencies (pure Node.js built-ins; Node 17.8+ compatible).
 * - Binds strictly to 127.0.0.1 (localhost-only)
 * - Auto-discovers Star Citizen installs across drives (C:..Z:) & %APPDATA%\rsilauncher
 * - Serves the built dist/ app and opens Chrome/Edge in standalone --app= desktop window mode
 * - Exposes localhost-only JSON API with strict path-traversal protection and automatic .bak backups
 */

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP_ID = 'sc-cockpit-studio-bridge';
const BRIDGE_VERSION = '1.0.0';
const BIND_HOST = '127.0.0.1';
const DEFAULT_PORT = 4173;
const MAX_PORT_RETRIES = 25;
const MAX_BODY_BYTES = 12 * 1024 * 1024; // 12 MB
const KNOWN_CHANNELS = ['LIVE', 'PTU', 'EPTU', 'HOTFIX'];
const VALID_CHANNELS = new Set(['LIVE', 'PTU', 'EPTU', 'HOTFIX', 'CUSTOM']);
const RESERVED_WIN_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DIST_DIR = path.resolve(__dirname, '..', 'dist');

function parseCliArgs(argv) {
  const opts = {
    port: process.env.SC_BRIDGE_PORT ? Number(process.env.SC_BRIDGE_PORT) : DEFAULT_PORT,
    explicitPort: Boolean(process.env.SC_BRIDGE_PORT),
    noOpen: process.env.SC_BRIDGE_NO_OPEN === '1' || process.env.SC_BRIDGE_NO_OPEN === 'true',
    noScan: process.env.SC_BRIDGE_NO_SCAN === '1' || process.env.SC_BRIDGE_NO_SCAN === 'true',
    dryOpen: process.env.SC_BRIDGE_DRY_OPEN === '1' || process.env.SC_BRIDGE_DRY_OPEN === 'true',
    scRoot: process.env.SC_INSTALL_ROOT || '',
    distDir: process.env.SC_BRIDGE_DIST_DIR || DEFAULT_DIST_DIR,
  };

  for (const arg of argv) {
    if (arg === '--no-open') opts.noOpen = true;
    else if (arg === '--no-scan') opts.noScan = true;
    else if (arg === '--dry-open') opts.dryOpen = true;
    else if (arg.startsWith('--port=')) {
      const n = Number(arg.slice('--port='.length));
      if (!Number.isNaN(n) && n >= 0 && n <= 65535) {
        opts.port = n;
        opts.explicitPort = true;
      }
    } else if (arg.startsWith('--sc-root=')) {
      opts.scRoot = arg.slice('--sc-root='.length);
    } else if (arg.startsWith('--dist=')) {
      opts.distDir = path.resolve(arg.slice('--dist='.length));
    }
  }
  return opts;
}

function safeStatSync(targetPath) {
  try {
    return fs.statSync(targetPath);
  } catch {
    return null;
  }
}

function isDirSync(targetPath) {
  const st = safeStatSync(targetPath);
  return Boolean(st && st.isDirectory());
}

function normalizeKey(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isInsideDir(baseDir, candidatePath) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedCandidate = path.resolve(candidatePath);
  const baseCmp = process.platform === 'win32' ? resolvedBase.toLowerCase() : resolvedBase;
  const candCmp = process.platform === 'win32' ? resolvedCandidate.toLowerCase() : resolvedCandidate;
  if (candCmp === baseCmp) return true;
  const prefix = baseCmp.endsWith(path.sep) ? baseCmp : baseCmp + path.sep;
  return candCmp.startsWith(prefix);
}

export function validateChannel(channel) {
  if (typeof channel !== 'string') return null;
  const upper = channel.trim().toUpperCase();
  if (!VALID_CHANNELS.has(upper)) return null;
  return upper;
}

export function validateExportFileName(fileName) {
  if (typeof fileName !== 'string') return { ok: false, error: 'Missing fileName.' };
  const trimmed = fileName.trim();
  if (!trimmed || trimmed.length > 160) {
    return { ok: false, error: 'Invalid fileName length.' };
  }
  if (
    trimmed.includes('\0') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    trimmed.includes(':')
  ) {
    return { ok: false, error: 'Invalid characters or path traversal detected in fileName.' };
  }
  if (!/^[A-Za-z0-9._ -]+\.xml$/i.test(trimmed)) {
    return { ok: false, error: 'Export fileName must be a safe .xml filename.' };
  }
  if (trimmed.toLowerCase() === 'actionmaps.xml') {
    return { ok: false, error: 'actionmaps.xml is reserved for Profiles/default; use /api/save-active instead.' };
  }
  const stem = trimmed.replace(/\.xml$/i, '').toUpperCase();
  if (RESERVED_WIN_NAMES.has(stem)) {
    return { ok: false, error: 'Reserved Windows device filename is not allowed.' };
  }
  return { ok: true, fileName: trimmed };
}

function detectChannelsInRoot(rootPath) {
  const detected = [];
  for (const ch of KNOWN_CHANNELS) {
    if (isDirSync(path.join(rootPath, ch))) {
      detected.push(ch);
    }
  }
  if (detected.length > 0) return detected;

  // Case A: rootPath is `user/client/0` directly
  if (isDirSync(path.join(rootPath, 'Profiles')) || isDirSync(path.join(rootPath, 'Controls'))) {
    const parts = path.resolve(rootPath).split(path.sep).map((s) => s.toUpperCase());
    const found = KNOWN_CHANNELS.find((ch) => parts.includes(ch));
    return [found || 'LIVE'];
  }

  // Case B: rootPath is `LIVE` / `PTU` / `EPTU` / `HOTFIX` directly
  if (isDirSync(path.join(rootPath, 'user'))) {
    const base = path.basename(rootPath).toUpperCase();
    return [KNOWN_CHANNELS.includes(base) ? base : 'LIVE'];
  }

  return [];
}

function looksLikeScInstallRoot(rootPath) {
  if (!isDirSync(rootPath)) return false;
  const channels = detectChannelsInRoot(rootPath);
  if (channels.length === 0) return false;
  // Verify at least one expected SC subfolder exists so random folders aren't falsely flagged
  for (const ch of channels) {
    if (isDirSync(path.join(rootPath, ch, 'user'))) return true;
    if (isDirSync(path.join(rootPath, ch, 'Bin64'))) return true;
    if (safeStatSync(path.join(rootPath, ch, 'Data.p4k'))) return true;
    if (isDirSync(path.join(rootPath, ch))) return true;
  }
  if (isDirSync(path.join(rootPath, 'Profiles')) || isDirSync(path.join(rootPath, 'Controls'))) return true;
  if (isDirSync(path.join(rootPath, 'user', 'client', '0'))) return true;
  return false;
}

export function resolveClientZeroDir(rootPath, channel, createMissing = false) {
  if (!rootPath) return null;
  const resolvedRoot = path.resolve(rootPath);

  // Case A: rootPath is already `user/client/0`
  if (isDirSync(path.join(resolvedRoot, 'Profiles')) || isDirSync(path.join(resolvedRoot, 'Controls'))) {
    return resolvedRoot;
  }

  // Case B: rootPath is `LIVE` / `PTU` / etc. directly (contains `user` or basename matches channel)
  const directUser = path.join(resolvedRoot, 'user');
  if (isDirSync(directUser)) {
    const zero = path.join(directUser, 'client', '0');
    if (isDirSync(zero) || createMissing) return zero;
  }

  // Case C: rootPath is `StarCitizen` root containing `<channel>/user/client/0`
  const chanDir = path.join(resolvedRoot, channel);
  if (isDirSync(chanDir)) {
    const zero = path.join(chanDir, 'user', 'client', '0');
    if (isDirSync(zero) || createMissing) return zero;
  }

  // Fallback if rootPath itself is an empty channel dir and we are creating files
  const baseUpper = path.basename(resolvedRoot).toUpperCase();
  if (createMissing && baseUpper === channel) {
    return path.join(resolvedRoot, 'user', 'client', '0');
  }

  return null;
}

function formatInstallLabel(rootPath) {
  const resolved = path.resolve(rootPath);
  const base = path.basename(resolved) || resolved;
  const driveMatch = resolved.match(/^([A-Za-z]):\\/);
  if (driveMatch) {
    return `${base} (${driveMatch[1].toUpperCase()}:)`;
  }
  return base;
}

function extractPathsFromUnknownJson(value, out) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (
      trimmed.length >= 3 &&
      trimmed.length <= 320 &&
      (/starcitizen|roberts space industries/i.test(trimmed) || /^[A-Za-z]:[\\/]/.test(trimmed))
    ) {
      out.push(trimmed);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) extractPathsFromUnknownJson(item, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === 'string' && /library|install|folder|path|dir/i.test(k)) {
        out.push(v.trim());
      } else {
        extractPathsFromUnknownJson(v, out);
      }
    }
  }
}

function collectRsiLauncherCandidates() {
  const candidates = [];
  const appData = process.env.APPDATA;
  if (!appData) return candidates;
  const rsiDir = path.join(appData, 'rsilauncher');
  if (!isDirSync(rsiDir)) return candidates;

  const jsonFiles = ['settings.json', 'config.json', 'local-storage.json'];
  for (const name of jsonFiles) {
    const full = path.join(rsiDir, name);
    try {
      if (!safeStatSync(full)?.isFile()) continue;
      const raw = fs.readFileSync(full, 'utf8');
      const parsed = JSON.parse(raw);
      const rawStrings = [];
      extractPathsFromUnknownJson(parsed, rawStrings);
      for (const s of rawStrings) {
        const cleaned = s.replace(/\//g, path.sep);
        candidates.push(cleaned);
        candidates.push(path.join(cleaned, 'StarCitizen'));
        candidates.push(path.join(cleaned, 'Roberts Space Industries', 'StarCitizen'));
      }
    } catch {
      // Ignore unreadable or non-JSON launcher files
    }
  }

  // Also scan tail of RSI Launcher log if present
  const logFile = path.join(rsiDir, 'logs', 'log.log');
  try {
    const st = safeStatSync(logFile);
    if (st && st.isFile() && st.size > 0) {
      const readLen = Math.min(st.size, 256 * 1024);
      const fd = fs.openSync(logFile, 'r');
      try {
        const buf = Buffer.alloc(readLen);
        fs.readSync(fd, buf, 0, readLen, st.size - readLen);
        const text = buf.toString('utf8');
        const re = /([A-Za-z]:\\[^\r\n"'<>|]{2,200}?StarCitizen)(?:[\\/"'\s]|$)/gi;
        let m;
        while ((m = re.exec(text)) !== null) {
          candidates.push(m[1]);
        }
      } finally {
        fs.closeSync(fd);
      }
    }
  } catch {
    // Ignore log read errors
  }

  return candidates;
}

function collectWindowsDriveCandidates() {
  const candidates = [];
  if (process.platform !== 'win32') return candidates;

  const relPaths = [
    path.join('Program Files', 'Roberts Space Industries', 'StarCitizen'),
    path.join('Roberts Space Industries', 'StarCitizen'),
    path.join('Games', 'Roberts Space Industries', 'StarCitizen'),
    path.join('Games', 'StarCitizen'),
    'StarCitizen',
    path.join('RSI', 'StarCitizen'),
  ];

  for (let code = 67; code <= 90; code++) {
    // C: .. Z:
    const drive = `${String.fromCharCode(code)}:\\`;
    if (!isDirSync(drive)) continue;
    for (const rel of relPaths) {
      candidates.push(path.join(drive, rel));
    }
  }
  return candidates;
}

export function discoverStarCitizenInstalls(options = {}) {
  const seen = new Set();
  const installs = [];

  const tryAdd = (rawPath, source) => {
    if (!rawPath || typeof rawPath !== 'string') return;
    let resolved;
    try {
      resolved = path.resolve(rawPath);
    } catch {
      return;
    }
    const key = normalizeKey(resolved);
    if (seen.has(key)) return;
    if (!looksLikeScInstallRoot(resolved)) return;

    const channels = detectChannelsInRoot(resolved);
    if (channels.length === 0) return;

    seen.add(key);
    installs.push({
      rootPath: resolved,
      label: formatInstallLabel(resolved),
      channels,
      source,
    });
  };

  if (options.scRoot) {
    tryAdd(options.scRoot, 'env');
  }

  if (options.customRoot) {
    tryAdd(options.customRoot, 'custom');
  }

  if (!options.noScan) {
    for (const p of collectRsiLauncherCandidates()) {
      tryAdd(p, 'rsi_launcher');
    }
    for (const p of collectWindowsDriveCandidates()) {
      tryAdd(p, 'drive_scan');
    }
  }

  return installs;
}

async function scanChannelXmlFiles(rootPath, channel) {
  const zeroDir = resolveClientZeroDir(rootPath, channel, false);
  if (!zeroDir || !isDirSync(zeroDir)) return [];

  const results = [];

  // 1. Active game file: Profiles/default/actionmaps.xml
  const activeFile = path.join(zeroDir, 'Profiles', 'default', 'actionmaps.xml');
  try {
    const st = await fsp.stat(activeFile);
    if (st.isFile() && isInsideDir(zeroDir, await fsp.realpath(activeFile))) {
      const xmlText = await fsp.readFile(activeFile, 'utf8');
      results.push({
        fileName: 'actionmaps.xml',
        relPath: 'Profiles/default/actionmaps.xml',
        sourceType: 'active_game',
        channel,
        xmlText,
        lastModified: Math.floor(st.mtimeMs),
      });
    }
  } catch {
    // actionmaps.xml does not exist yet
  }

  // 2. Mapping exports: Controls/Mappings/*.xml
  const mappingsDir = path.join(zeroDir, 'Controls', 'Mappings');
  try {
    const entries = await fsp.readdir(mappingsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!entry.name.toLowerCase().endsWith('.xml')) continue;
      const fullPath = path.join(mappingsDir, entry.name);
      if (!isInsideDir(mappingsDir, fullPath)) continue;
      try {
        const real = await fsp.realpath(fullPath);
        if (!isInsideDir(zeroDir, real)) continue;
        const st = await fsp.stat(fullPath);
        const xmlText = await fsp.readFile(fullPath, 'utf8');
        results.push({
          fileName: entry.name,
          relPath: `Controls/Mappings/${entry.name}`,
          sourceType: 'mapping_export',
          channel,
          xmlText,
          lastModified: Math.floor(st.mtimeMs),
        });
      } catch {
        // Skip unreadable entry
      }
    }
  } catch {
    // Controls/Mappings does not exist yet
  }

  return results.sort((a, b) => {
    if (a.sourceType === 'active_game') return -1;
    if (b.sourceType === 'active_game') return 1;
    return (b.lastModified || 0) - (a.lastModified || 0);
  });
}

async function writeFileSafe(targetPath, content) {
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmpPath, content, 'utf8');
  try {
    await fsp.rename(tmpPath, targetPath);
  } catch {
    await fsp.writeFile(targetPath, content, 'utf8');
    await fsp.unlink(tmpPath).catch(() => {});
  }
}

async function saveActiveActionMaps(rootPath, channel, xmlText) {
  const zeroDir = resolveClientZeroDir(rootPath, channel, true);
  if (!zeroDir) {
    throw new Error(`Could not resolve ${channel}/user/client/0 inside ${rootPath}`);
  }
  const defDir = path.join(zeroDir, 'Profiles', 'default');
  await fsp.mkdir(defDir, { recursive: true });
  if (!isInsideDir(zeroDir, defDir)) {
    throw new Error('Resolved Profiles/default directory escaped client root.');
  }

  const targetFile = path.join(defDir, 'actionmaps.xml');
  let backupFileName = null;

  try {
    const st = await fsp.stat(targetFile);
    if (st.isFile()) {
      const existingText = await fsp.readFile(targetFile, 'utf8');
      const now = new Date();
      const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
      let candidateName = `actionmaps.xml.${stamp}.bak`;
      if (safeStatSync(path.join(defDir, candidateName))) {
        candidateName = `actionmaps.xml.${stamp}-${String(now.getMilliseconds()).padStart(3, '0')}.bak`;
      }
      const backupPath = path.join(defDir, candidateName);
      if (!isInsideDir(defDir, backupPath)) {
        throw new Error('Backup path validation failed.');
      }
      await fsp.writeFile(backupPath, existingText, 'utf8');
      backupFileName = candidateName;
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT') throw err;
  }

  await writeFileSafe(targetFile, xmlText);
  return { backupFileName, relPath: 'Profiles/default/actionmaps.xml' };
}

async function saveMappingExport(rootPath, channel, fileName, xmlText) {
  const check = validateExportFileName(fileName);
  if (!check.ok) {
    const e = new Error(check.error);
    e.statusCode = 400;
    throw e;
  }
  const zeroDir = resolveClientZeroDir(rootPath, channel, true);
  if (!zeroDir) {
    const e = new Error(`Could not resolve ${channel}/user/client/0 inside ${rootPath}`);
    e.statusCode = 400;
    throw e;
  }
  const mappingsDir = path.join(zeroDir, 'Controls', 'Mappings');
  await fsp.mkdir(mappingsDir, { recursive: true });
  const targetFile = path.join(mappingsDir, check.fileName);
  if (!isInsideDir(mappingsDir, targetFile)) {
    const e = new Error('Path traversal blocked.');
    e.statusCode = 403;
    throw e;
  }
  await writeFileSafe(targetFile, xmlText);
  return { fileName: check.fileName, relPath: `Controls/Mappings/${check.fileName}` };
}

async function deleteMappingExport(rootPath, channel, fileName) {
  const check = validateExportFileName(fileName);
  if (!check.ok) {
    const e = new Error(check.error);
    e.statusCode = 400;
    throw e;
  }
  const zeroDir = resolveClientZeroDir(rootPath, channel, false);
  if (!zeroDir) {
    return { deleted: false, fileName: check.fileName };
  }
  const mappingsDir = path.join(zeroDir, 'Controls', 'Mappings');
  const targetFile = path.join(mappingsDir, check.fileName);
  if (!isInsideDir(mappingsDir, targetFile)) {
    const e = new Error('Path traversal blocked.');
    e.statusCode = 403;
    throw e;
  }
  try {
    await fsp.unlink(targetFile);
    return { deleted: true, fileName: check.fileName };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { deleted: false, fileName: check.fileName };
    }
    throw err;
  }
}

function isLoopbackHostHeader(hostHeader) {
  if (!hostHeader) return true;
  const h = hostHeader.trim().toLowerCase();
  return (
    h === '127.0.0.1' ||
    h.startsWith('127.0.0.1:') ||
    h === 'localhost' ||
    h.startsWith('localhost:') ||
    h === '[::1]' ||
    h.startsWith('[::1]:')
  );
}

function isAllowedOrigin(originHeader) {
  if (!originHeader) return true;
  try {
    const u = new URL(originHeader);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]';
  } catch {
    return false;
  }
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        const err = new Error('Payload too large.');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON request body.');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function openDirectoryInOs(targetDir, dryRun = false) {
  if (dryRun) return;
  if (process.platform === 'win32') {
    const child = spawn('explorer.exe', [targetDir], { detached: true, stdio: 'ignore' });
    child.unref();
  } else if (process.platform === 'darwin') {
    const child = spawn('open', [targetDir], { detached: true, stdio: 'ignore' });
    child.unref();
  } else {
    const child = spawn('xdg-open', [targetDir], { detached: true, stdio: 'ignore' });
    child.unref();
  }
}

function findDesktopBrowserBinary() {
  if (process.platform !== 'win32') return null;
  const localAppData = process.env.LOCALAPPDATA || '';
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

  const candidates = [
    path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    localAppData && path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    localAppData && path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(programFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    localAppData && path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  ].filter(Boolean);

  for (const bin of candidates) {
    if (safeStatSync(bin)?.isFile()) return bin;
  }
  return null;
}

export function launchDesktopWindow(url) {
  const browserBin = findDesktopBrowserBinary();
  if (browserBin) {
    const child = spawn(browserBin, [`--app=${url}`, '--window-size=1520,940'], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return { mode: 'app_window', binary: path.basename(browserBin) };
  }

  // Fallback to system default browser
  if (process.platform === 'win32') {
    const child = spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' });
    child.unref();
  } else if (process.platform === 'darwin') {
    const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
    child.unref();
  } else {
    const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
    child.unref();
  }
  return { mode: 'default_browser', binary: null };
}

export function createBridgeServer(options = {}) {
  const distDir = path.resolve(options.distDir || DEFAULT_DIST_DIR);
  const dryOpen = Boolean(options.dryOpen);

  let customRoot = null;
  let installs = discoverStarCitizenInstalls({
    scRoot: options.scRoot,
    noScan: options.noScan,
  });
  let activeRoot = installs.length > 0 ? installs[0].rootPath : null;

  function getActiveInstallMeta() {
    if (!activeRoot || !isDirSync(activeRoot)) {
      return {
        activeRoot: null,
        folderName: null,
        channels: ['LIVE'],
        activeChannel: 'LIVE',
      };
    }
    const detected = detectChannelsInRoot(activeRoot);
    const channels = detected.length > 0 ? detected : ['LIVE'];
    const activeChannel = channels.includes('LIVE') ? 'LIVE' : channels[0];
    return {
      activeRoot,
      folderName: formatInstallLabel(activeRoot),
      channels,
      activeChannel,
    };
  }

  function refreshDiscovery() {
    installs = discoverStarCitizenInstalls({
      scRoot: options.scRoot,
      customRoot,
      noScan: options.noScan,
    });
    if (!activeRoot || !isDirSync(activeRoot)) {
      activeRoot = installs.length > 0 ? installs[0].rootPath : null;
    }
  }

  function buildStatusPayload() {
    const meta = getActiveInstallMeta();
    return {
      ok: true,
      app: APP_ID,
      version: BRIDGE_VERSION,
      platform: process.platform,
      activeRoot: meta.activeRoot,
      folderName: meta.folderName,
      channels: meta.channels,
      activeChannel: meta.activeChannel,
      installs,
    };
  }

  async function serveStatic(req, res, pathname) {
    if (pathname.includes('\0') || pathname.includes('\\')) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad request');
      return;
    }

    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Malformed URI');
      return;
    }

    if (decoded.includes('\0') || decoded.includes('\\')) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    const segments = decoded.split('/').filter(Boolean);
    if (segments.some((seg) => seg === '..' || seg === '.')) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    const relPath = segments.length === 0 ? 'index.html' : path.join(...segments);
    let filePath = path.resolve(distDir, relPath);
    if (!isInsideDir(distDir, filePath)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    let st = safeStatSync(filePath);
    if (st && st.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      st = safeStatSync(filePath);
    }

    if (!st || !st.isFile()) {
      // SPA fallback for routes without a file extension
      const hasExt = path.extname(relPath) !== '';
      const fallback = path.join(distDir, 'index.html');
      if (!hasExt && safeStatSync(fallback)?.isFile()) {
        filePath = fallback;
        st = safeStatSync(filePath);
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
    }

    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const data = await fsp.readFile(filePath);
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': data.length,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  }

  const server = http.createServer(async (req, res) => {
    try {
      // Strictly reject non-localhost Host headers (DNS rebinding guard)
      if (!isLoopbackHostHeader(req.headers.host)) {
        sendJson(res, 403, { ok: false, error: 'Forbidden host header.' });
        return;
      }

      const origin = req.headers.origin;
      const corsHeaders = {};
      if (origin) {
        if (!isAllowedOrigin(origin)) {
          sendJson(res, 403, { ok: false, error: 'Forbidden origin. Bridge is localhost-only.' });
          return;
        }
        corsHeaders['Access-Control-Allow-Origin'] = origin;
        corsHeaders['Vary'] = 'Origin';
        corsHeaders['Access-Control-Allow-Methods'] = 'GET, POST, DELETE, OPTIONS';
        corsHeaders['Access-Control-Allow-Headers'] = 'Content-Type';
      }

      if (req.method === 'OPTIONS') {
        res.writeHead(204, corsHeaders);
        res.end();
        return;
      }

      const rawUrl = req.url || '/';
      // Block raw path traversal attempts before URL normalization resolves `..`
      const rawPathPart = rawUrl.split('?')[0];
      if (/(?:^|\/)\.\.(?:\/|$)|%2e%2e|%5c|\\/i.test(rawPathPart)) {
        sendJson(res, 403, { ok: false, error: 'Path traversal blocked.' }, corsHeaders);
        return;
      }

      const parsedUrl = new URL(rawUrl, `http://${BIND_HOST}`);
      const pathname = parsedUrl.pathname;

      if (!pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Method not allowed');
          return;
        }
        await serveStatic(req, res, pathname);
        return;
      }

      // --- Localhost JSON API ---
      if (req.method === 'GET' && pathname === '/api/status') {
        sendJson(res, 200, buildStatusPayload(), corsHeaders);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/discover') {
        refreshDiscovery();
        sendJson(res, 200, buildStatusPayload(), corsHeaders);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/select-root') {
        const body = await readJsonBody(req);
        const requested = typeof body.rootPath === 'string' ? body.rootPath.trim() : '';
        if (!requested || requested.includes('\0')) {
          sendJson(res, 400, { ok: false, error: 'Missing or invalid rootPath.' }, corsHeaders);
          return;
        }
        const resolved = path.resolve(requested);
        if (!isDirSync(resolved)) {
          sendJson(res, 400, { ok: false, error: `Directory does not exist: ${resolved}` }, corsHeaders);
          return;
        }
        if (!looksLikeScInstallRoot(resolved)) {
          sendJson(
            res,
            400,
            {
              ok: false,
              error:
                'Selected folder does not appear to be a Star Citizen install (expected LIVE/PTU/EPTU, user/client/0, or Profiles/Controls).',
            },
            corsHeaders
          );
          return;
        }
        customRoot = resolved;
        activeRoot = resolved;
        refreshDiscovery();
        activeRoot = resolved;
        sendJson(res, 200, buildStatusPayload(), corsHeaders);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/scan') {
        const channel = validateChannel(parsedUrl.searchParams.get('channel') || 'LIVE');
        if (!channel) {
          sendJson(res, 400, { ok: false, error: 'Invalid channel parameter.' }, corsHeaders);
          return;
        }
        if (!activeRoot) {
          sendJson(res, 404, { ok: false, error: 'No Star Citizen installation selected.' }, corsHeaders);
          return;
        }
        const files = await scanChannelXmlFiles(activeRoot, channel);
        const meta = getActiveInstallMeta();
        sendJson(
          res,
          200,
          {
            ok: true,
            channel,
            activeRoot: meta.activeRoot,
            folderName: meta.folderName,
            channels: meta.channels,
            files,
          },
          corsHeaders
        );
        return;
      }

      if (req.method === 'POST' && pathname === '/api/save-active') {
        const body = await readJsonBody(req);
        const channel = validateChannel(body.channel || 'LIVE');
        if (!channel) {
          sendJson(res, 400, { ok: false, error: 'Invalid channel.' }, corsHeaders);
          return;
        }
        if (typeof body.xmlText !== 'string' || body.xmlText.trim().length === 0) {
          sendJson(res, 400, { ok: false, error: 'Missing xmlText.' }, corsHeaders);
          return;
        }
        if (!activeRoot) {
          sendJson(res, 400, { ok: false, error: 'No Star Citizen installation selected.' }, corsHeaders);
          return;
        }
        const result = await saveActiveActionMaps(activeRoot, channel, body.xmlText);
        sendJson(res, 200, { ok: true, channel, ...result }, corsHeaders);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/save-export') {
        const body = await readJsonBody(req);
        const channel = validateChannel(body.channel || 'LIVE');
        if (!channel) {
          sendJson(res, 400, { ok: false, error: 'Invalid channel.' }, corsHeaders);
          return;
        }
        if (typeof body.xmlText !== 'string' || body.xmlText.trim().length === 0) {
          sendJson(res, 400, { ok: false, error: 'Missing xmlText.' }, corsHeaders);
          return;
        }
        if (!activeRoot) {
          sendJson(res, 400, { ok: false, error: 'No Star Citizen installation selected.' }, corsHeaders);
          return;
        }
        const result = await saveMappingExport(activeRoot, channel, body.fileName, body.xmlText);
        sendJson(res, 200, { ok: true, channel, ...result }, corsHeaders);
        return;
      }

      if ((req.method === 'POST' || req.method === 'DELETE') && pathname === '/api/delete-export') {
        const body = await readJsonBody(req);
        const channel = validateChannel(body.channel || 'LIVE');
        if (!channel) {
          sendJson(res, 400, { ok: false, error: 'Invalid channel.' }, corsHeaders);
          return;
        }
        if (!activeRoot) {
          sendJson(res, 400, { ok: false, error: 'No Star Citizen installation selected.' }, corsHeaders);
          return;
        }
        const result = await deleteMappingExport(activeRoot, channel, body.fileName);
        sendJson(res, 200, { ok: true, channel, ...result }, corsHeaders);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/open-folder') {
        const body = await readJsonBody(req);
        if (!activeRoot) {
          sendJson(res, 404, { ok: false, error: 'No Star Citizen installation selected.' }, corsHeaders);
          return;
        }
        const meta = getActiveInstallMeta();
        const channel = validateChannel(body.channel || meta.activeChannel) || meta.activeChannel;
        const subfolder = typeof body.subfolder === 'string' ? body.subfolder : 'root';
        let targetDir = activeRoot;
        const zeroDir = resolveClientZeroDir(activeRoot, channel, false);
        if (subfolder === 'profiles' && zeroDir) {
          const prof = path.join(zeroDir, 'Profiles', 'default');
          targetDir = isDirSync(prof) ? prof : zeroDir;
        } else if (subfolder === 'mappings' && zeroDir) {
          const maps = path.join(zeroDir, 'Controls', 'Mappings');
          targetDir = isDirSync(maps) ? maps : zeroDir;
        } else if (subfolder === 'root') {
          const chDir = path.join(activeRoot, channel);
          targetDir = isDirSync(chDir) ? chDir : activeRoot;
        }

        if (!isInsideDir(activeRoot, targetDir)) {
          sendJson(res, 403, { ok: false, error: 'Target folder outside active install root.' }, corsHeaders);
          return;
        }
        openDirectoryInOs(targetDir, dryOpen);
        sendJson(res, 200, { ok: true, path: targetDir }, corsHeaders);
        return;
      }

      sendJson(res, 404, { ok: false, error: `Unknown API route: ${pathname}` }, corsHeaders);
    } catch (err) {
      const code = err && typeof err.statusCode === 'number' ? err.statusCode : 500;
      sendJson(res, code, {
        ok: false,
        error: err instanceof Error ? err.message : 'Internal bridge error.',
      });
    }
  });

  return { server, getStatus: buildStatusPayload };
}

function listenWithFallback(server, startPort, explicitPort) {
  return new Promise((resolve, reject) => {
    let attempt = 0;
    const tryListen = (port) => {
      const onError = (err) => {
        server.removeListener('listening', onListening);
        if (err && err.code === 'EADDRINUSE' && !explicitPort && startPort !== 0 && attempt < MAX_PORT_RETRIES) {
          attempt += 1;
          tryListen(startPort + attempt);
          return;
        }
        reject(err);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        const addr = server.address();
        resolve(typeof addr === 'object' && addr ? addr.port : port);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, BIND_HOST);
    };
    tryListen(startPort);
  });
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const { server, getStatus } = createBridgeServer(opts);
  const actualPort = await listenWithFallback(server, opts.port, opts.explicitPort);
  const url = `http://${BIND_HOST}:${actualPort}`;
  const status = getStatus();

  console.log('');
  console.log('==============================================================');
  console.log('  Star Citizen 5.0 Cockpit Studio — Local Desktop Mode');
  console.log('==============================================================');
  console.log(`  App URL:      ${url} (localhost-only)`);
  console.log(`  Serving:      ${opts.distDir}`);
  if (status.activeRoot) {
    console.log(`  SC Install:   ${status.activeRoot}`);
    console.log(`  Channels:     ${status.channels.join(', ')} (active: ${status.activeChannel})`);
  } else {
    console.log('  SC Install:   Not auto-detected yet (set custom folder in app)');
  }
  console.log('  Keep this window open while editing keybinds. Press Ctrl+C to stop.');
  console.log('==============================================================');
  console.log('');

  if (!opts.noOpen) {
    const launched = launchDesktopWindow(url);
    if (launched.mode === 'app_window') {
      console.log(`  Opened standalone desktop window via ${launched.binary}`);
    } else {
      console.log('  Opened in default web browser');
    }
  }

  const shutdown = () => {
    console.log('\nShutting down Cockpit Studio local bridge...');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  normalizeKey(process.argv[1]) === normalizeKey(__filename);

if (isDirectRun) {
  main().catch((err) => {
    console.error('[Cockpit Studio Bridge] Startup failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
