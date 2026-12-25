import { describe, expect, it, vi } from 'vitest';
import { checkForAppUpdate, isNewerVersion, parseSemver } from '../updateChecker';

describe('Lightweight GitHub Releases update checker (updateChecker)', () => {
  it('parses and compares SemVer strings accurately', () => {
    expect(parseSemver('v1.0.12')).toEqual([1, 0, 12]);
    expect(parseSemver('1.2.3-beta.1')).toEqual([1, 2, 3]);
    expect(parseSemver('invalid')).toBeNull();

    expect(isNewerVersion('v1.0.13', 'v1.0.12')).toBe(true);
    expect(isNewerVersion('v1.1.0', 'v1.0.99')).toBe(true);
    expect(isNewerVersion('v2.0.0', 'v1.9.9')).toBe(true);

    expect(isNewerVersion('v1.0.12', 'v1.0.12')).toBe(false);
    expect(isNewerVersion('v1.0.11', 'v1.0.12')).toBe(false);
    expect(isNewerVersion('v0.9.9', 'v1.0.0')).toBe(false);
  });

  it('prefers *-setup.exe over *.msi and returns full release metadata', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        tag_name: 'v1.0.13',
        name: 'Star Citizen Cockpit Studio v1.0.13',
        html_url: 'https://github.com/ddfrathb/sc-cockpit-studio/releases/tag/v1.0.13',
        published_at: '2026-12-25T00:00:00Z',
        assets: [
          {
            name: 'Star.Citizen.Cockpit.Studio_1.0.13_x64_en-US.msi',
            browser_download_url:
              'https://github.com/ddfrathb/sc-cockpit-studio/releases/download/v1.0.13/Star.Citizen.Cockpit.Studio_1.0.13_x64_en-US.msi',
          },
          {
            name: 'Star.Citizen.Cockpit.Studio_1.0.13_x64-setup.exe',
            browser_download_url:
              'https://github.com/ddfrathb/sc-cockpit-studio/releases/download/v1.0.13/Star.Citizen.Cockpit.Studio_1.0.13_x64-setup.exe',
          },
        ],
      }),
    })) as unknown as typeof fetch;

    const result = await checkForAppUpdate('v1.0.12', mockFetch);
    expect(result).not.toBeNull();
    expect(result?.updateAvailable).toBe(true);
    expect(result?.latestVersion).toBe('v1.0.13');
    expect(result?.installerUrl).toBe(
      'https://github.com/ddfrathb/sc-cockpit-studio/releases/download/v1.0.13/Star.Citizen.Cockpit.Studio_1.0.13_x64-setup.exe'
    );
    expect(result?.releaseUrl).toBe(
      'https://github.com/ddfrathb/sc-cockpit-studio/releases/tag/v1.0.13'
    );
  });

  it('falls back to *.msi when *-setup.exe is absent and handles offline/rate-limit errors gracefully', async () => {
    const msiOnlyFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        tag_name: 'v1.0.12',
        assets: [
          {
            name: 'Star.Citizen.Cockpit.Studio_1.0.12_x64_en-US.msi',
            browser_download_url:
              'https://github.com/ddfrathb/sc-cockpit-studio/releases/download/v1.0.12/Star.Citizen.Cockpit.Studio_1.0.12_x64_en-US.msi',
          },
        ],
      }),
    })) as unknown as typeof fetch;

    const upToDate = await checkForAppUpdate('v1.0.12', msiOnlyFetch);
    expect(upToDate?.updateAvailable).toBe(false);
    expect(upToDate?.installerUrl).toContain('.msi');

    const offlineFetch = vi.fn(async () => {
      throw new Error('Network unreachable');
    }) as unknown as typeof fetch;
    expect(await checkForAppUpdate('v1.0.12', offlineFetch)).toBeNull();

    const rateLimitedFetch = vi.fn(async () => ({ ok: false, status: 403 })) as unknown as typeof fetch;
    expect(await checkForAppUpdate('v1.0.12', rateLimitedFetch)).toBeNull();
  });
});
