export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseUrl: string;
  installerUrl: string | null;
  releaseName: string;
  publishedAt: string | null;
}

const GITHUB_LATEST_RELEASE_API =
  'https://api.github.com/repos/ddfrathb/sc-cockpit-studio/releases/latest';
const GITHUB_LATEST_RELEASE_URL =
  'https://github.com/ddfrathb/sc-cockpit-studio/releases/latest';

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubLatestReleaseResponse {
  tag_name?: string;
  name?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

/**
 * Parses a SemVer string (stripping any leading `v`/`V` and ignoring pre-release/build suffixes)
 * into `[major, minor, patch]`, or `null` if invalid.
 */
export function parseSemver(v: string): [number, number, number] | null {
  if (typeof v !== 'string') return null;
  const cleaned = v.trim().replace(/^v/i, '').split(/[-+]/)[0];
  const m = cleaned.match(/^(\d+)\.(\d+)(?:\.(\d+))?$/);
  if (!m) return null;
  return [
    Number.parseInt(m[1], 10),
    Number.parseInt(m[2], 10),
    m[3] !== undefined ? Number.parseInt(m[3], 10) : 0,
  ];
}

/**
 * Returns true strictly when `latest` is a higher SemVer release than `current`.
 */
export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  if (!a || !b) return false;
  if (a[0] !== b[0]) return a[0] > b[0];
  if (a[1] !== b[1]) return a[1] > b[1];
  return a[2] > b[2];
}

function selectWindowsInstallerUrl(assets: GitHubReleaseAsset[] | undefined): string | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const valid = assets.filter(
    (a): a is { name: string; browser_download_url: string } =>
      typeof a?.name === 'string' &&
      typeof a?.browser_download_url === 'string' &&
      a.browser_download_url.startsWith('https://github.com/ddfrathb/sc-cockpit-studio/')
  );

  const setupExe = valid.find((a) => /-setup\.exe$/i.test(a.name));
  if (setupExe) return setupExe.browser_download_url;

  const msi = valid.find((a) => /\.msi$/i.test(a.name));
  if (msi) return msi.browser_download_url;

  const anyExe = valid.find((a) => /\.exe$/i.test(a.name));
  if (anyExe) return anyExe.browser_download_url;

  return null;
}

/**
 * Lightweight GitHub Releases update check. Gracefully returns `null` on offline,
 * network, timeout, or GitHub API rate-limit errors without throwing or logging noise.
 */
export async function checkForAppUpdate(
  currentVersion: string,
  fetcher?: typeof fetch
): Promise<UpdateCheckResult | null> {
  const fetchFn = fetcher || (typeof fetch === 'function' ? fetch : null);
  if (!fetchFn) return null;

  try {
    const res = await fetchFn(GITHUB_LATEST_RELEASE_API, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
    });
    if (!res || !res.ok) return null;

    const data = (await res.json()) as GitHubLatestReleaseResponse;
    const latestVersion = typeof data?.tag_name === 'string' ? data.tag_name.trim() : '';
    if (!latestVersion || !parseSemver(latestVersion)) return null;

    const releaseUrl =
      typeof data.html_url === 'string' &&
      data.html_url.startsWith('https://github.com/ddfrathb/sc-cockpit-studio/')
        ? data.html_url
        : GITHUB_LATEST_RELEASE_URL;

    return {
      currentVersion,
      latestVersion,
      updateAvailable: isNewerVersion(latestVersion, currentVersion),
      releaseUrl,
      installerUrl: selectWindowsInstallerUrl(data.assets),
      releaseName: (typeof data.name === 'string' && data.name.trim()) || latestVersion,
      publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
    };
  } catch {
    return null;
  }
}
