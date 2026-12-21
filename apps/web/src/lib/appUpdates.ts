export interface ReleaseCheckResult {
  readonly tag: string;
  readonly downloadUrl: string;
  readonly pageUrl: string;
  readonly hasUpdate: boolean;
}

interface GithubReleaseAsset {
  readonly name?: string;
  readonly browser_download_url?: string;
}

interface GithubLatestRelease {
  readonly tag_name?: string;
  readonly html_url?: string;
  readonly assets?: readonly GithubReleaseAsset[];
}

interface RawReleaseManifest {
  readonly tag?: string;
  readonly downloadUrl?: string;
}

export const RAW_RELEASE_URL =
  "https://raw.githubusercontent.com/FTS18/skyra/ephemeris-data/latest_release.json";
export const GITHUB_LATEST_URL = "https://api.github.com/repos/FTS18/skyra/releases/latest";
const RELEASES_FALLBACK_URL = "https://github.com/FTS18/skyra/releases/latest/download/skyra-android.apk";

export function compareSemver(remoteTag: string, localVersion: string): number {
  const parse = (raw: string): [number, number, number] => {
    const clean = raw.trim().replace(/^v/i, "").split("-")[0] ?? "";
    const [a = "0", b = "0", c = "0"] = clean.split(".");
    return [Number.parseInt(a, 10) || 0, Number.parseInt(b, 10) || 0, Number.parseInt(c, 10) || 0];
  };
  const r = parse(remoteTag);
  const l = parse(localVersion);
  for (let i = 0; i < 3; i += 1) {
    const diff = (r[i] ?? 0) - (l[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Checks Skyra's latest release manifest (CDN-cached first to avoid GitHub API rate limits)
 * and compares it against the running app version.
 */
export async function checkForSkyraUpdate(
  currentVersion: string,
  signal: AbortSignal
): Promise<ReleaseCheckResult | null> {
  try {
    const cdnRes = await fetch(RAW_RELEASE_URL, { cache: "no-store", signal });
    if (cdnRes.ok) {
      const manifest = (await cdnRes.json()) as RawReleaseManifest;
      const tag = manifest.tag?.trim();
      const downloadUrl = manifest.downloadUrl?.trim();
      if (tag && downloadUrl) {
        return {
          tag,
          downloadUrl,
          pageUrl: RELEASES_FALLBACK_URL,
          hasUpdate: compareSemver(tag, currentVersion) > 0
        };
      }
    }
  } catch {
    if (signal.aborted) return null;
  }

  const apiRes = await fetch(GITHUB_LATEST_URL, {
    headers: { Accept: "application/vnd.github+json" },
    signal
  });
  if (!apiRes.ok) return null;
  const release = (await apiRes.json()) as GithubLatestRelease;
  const tag = release.tag_name?.trim();
  if (!tag) return null;
  const apkAsset = release.assets?.find(
    (a) => typeof a.name === "string" && a.name.toLowerCase().endsWith(".apk")
  );
  const pageUrl = release.html_url ?? RELEASES_FALLBACK_URL;
  return {
    tag,
    downloadUrl: apkAsset?.browser_download_url ?? pageUrl,
    pageUrl,
    hasUpdate: compareSemver(tag, currentVersion) > 0
  };
}
