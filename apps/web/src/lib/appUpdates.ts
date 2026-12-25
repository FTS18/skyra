import type { InstalledAppInfo } from "./skyraUpdater.ts";

export interface ReleaseCheckResult {
  readonly tag: string;
  readonly downloadUrl: string;
  readonly pageUrl: string;
  readonly hasUpdate: boolean;
}

export interface NativeReleaseTrack {
  readonly tag: string;
  readonly versionCode: number;
  readonly apkUrl: string;
  readonly apkSha256?: string;
}

export interface WebOtaReleaseTrack {
  readonly bundleId: string;
  readonly version: string;
  readonly minNativeVersionCode: number;
  readonly zipUrl: string;
  readonly zipSha256: string;
  readonly sizeBytes?: number;
}

export type HybridUpdatePlan =
  | { readonly kind: "none" }
  | {
      readonly kind: "apk";
      readonly tag: string;
      readonly downloadUrl: string;
      readonly sha256: string | null;
      readonly versionCode: number | null;
    }
  | {
      readonly kind: "ota";
      readonly web: WebOtaReleaseTrack;
    };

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
  readonly native?: {
    readonly tag?: string;
    readonly versionCode?: number;
    readonly apkUrl?: string;
    readonly apkSha256?: string;
  };
  readonly web?: {
    readonly bundleId?: string;
    readonly version?: string;
    readonly minNativeVersionCode?: number;
    readonly zipUrl?: string;
    readonly zipSha256?: string;
    readonly sizeBytes?: number;
  };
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

function parseManifestTracks(manifest: RawReleaseManifest): {
  readonly nativeTrack: NativeReleaseTrack | null;
  readonly webTrack: WebOtaReleaseTrack | null;
} {
  const n = manifest.native;
  const nativeTrack: NativeReleaseTrack | null =
    n?.tag && n.apkUrl && typeof n.versionCode === "number"
      ? {
          tag: n.tag.trim(),
          versionCode: n.versionCode,
          apkUrl: n.apkUrl.trim(),
          ...(typeof n.apkSha256 === "string" && n.apkSha256.trim().length === 64
            ? { apkSha256: n.apkSha256.trim().toLowerCase() }
            : {})
        }
      : null;

  const w = manifest.web;
  const webTrack: WebOtaReleaseTrack | null =
    w?.bundleId &&
    w.version &&
    w.zipUrl &&
    typeof w.minNativeVersionCode === "number" &&
    typeof w.zipSha256 === "string" &&
    w.zipSha256.trim().length === 64
      ? {
          bundleId: w.bundleId.trim(),
          version: w.version.trim(),
          minNativeVersionCode: w.minNativeVersionCode,
          zipUrl: w.zipUrl.trim(),
          zipSha256: w.zipSha256.trim().toLowerCase(),
          ...(typeof w.sizeBytes === "number" ? { sizeBytes: w.sizeBytes } : {})
        }
      : null;

  return { nativeTrack, webTrack };
}

export async function checkForHybridUpdate(
  installed: InstalledAppInfo,
  signal: AbortSignal
): Promise<{ readonly plan: HybridUpdatePlan; readonly latestTag: string | null } | null> {
  try {
    const cdnRes = await fetch(RAW_RELEASE_URL, { cache: "no-store", signal });
    if (cdnRes.ok) {
      const manifest = (await cdnRes.json()) as RawReleaseManifest;
      const { nativeTrack, webTrack } = parseManifestTracks(manifest);
      const legacyTag = manifest.tag?.trim() ?? null;
      const legacyUrl = manifest.downloadUrl?.trim() ?? RELEASES_FALLBACK_URL;

      const needsNativeForCode =
        nativeTrack &&
        installed.hasNativeUpdater &&
        nativeTrack.versionCode > installed.versionCode;
      const needsNativeForWebMin =
        webTrack &&
        installed.hasNativeUpdater &&
        webTrack.minNativeVersionCode > installed.versionCode;
      const needsNativeForSemver =
        Boolean(legacyTag && compareSemver(legacyTag, installed.versionName) > 0);

      if (needsNativeForCode || needsNativeForWebMin || (!installed.hasNativeUpdater && needsNativeForSemver)) {
        const tag = nativeTrack?.tag ?? legacyTag ?? "latest";
        return {
          latestTag: tag,
          plan: {
            kind: "apk",
            tag,
            downloadUrl: nativeTrack?.apkUrl ?? legacyUrl,
            sha256: nativeTrack?.apkSha256 ?? null,
            versionCode: nativeTrack?.versionCode ?? null
          }
        };
      }

      if (
        installed.hasNativeUpdater &&
        webTrack &&
        webTrack.minNativeVersionCode <= installed.versionCode &&
        webTrack.bundleId !== installed.activeOtaBundleId &&
        compareSemver(webTrack.version, installed.activeOtaVersion ?? installed.versionName) >= 0
      ) {
        return {
          latestTag: nativeTrack?.tag ?? legacyTag,
          plan: { kind: "ota", web: webTrack }
        };
      }

      return { latestTag: nativeTrack?.tag ?? legacyTag, plan: { kind: "none" } };
    }
  } catch {
    if (signal.aborted) return null;
  }

  const fallback = await checkForSkyraUpdate(installed.versionName, signal);
  if (!fallback) return null;
  return {
    latestTag: fallback.tag,
    plan: fallback.hasUpdate
      ? {
          kind: "apk",
          tag: fallback.tag,
          downloadUrl: fallback.downloadUrl,
          sha256: null,
          versionCode: null
        }
      : { kind: "none" }
  };
}

export async function checkForSkyraUpdate(
  currentVersion: string,
  signal: AbortSignal
): Promise<ReleaseCheckResult | null> {
  try {
    const cdnRes = await fetch(RAW_RELEASE_URL, { cache: "no-store", signal });
    if (cdnRes.ok) {
      const manifest = (await cdnRes.json()) as RawReleaseManifest;
      const tag = manifest.native?.tag?.trim() ?? manifest.tag?.trim();
      const downloadUrl = manifest.native?.apkUrl?.trim() ?? manifest.downloadUrl?.trim();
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
