export interface InstalledAppInfo {
  readonly versionName: string;
  readonly versionCode: number;
  readonly activeOtaBundleId: string | null;
  readonly activeOtaVersion: string | null;
  readonly isNative: boolean;
  readonly hasNativeUpdater: boolean;
}

export interface UpdaterDownloadProgress {
  readonly track: "apk" | "ota";
  readonly receivedBytes: number;
  readonly totalBytes: number;
  readonly percent: number;
}

interface PluginListenerHandle {
  readonly remove: () => Promise<void>;
}

interface NativeSkyraUpdater {
  readonly getInstalledInfo: () => Promise<{
    readonly versionName?: string;
    readonly versionCode?: number;
    readonly activeOtaBundleId?: string | null;
    readonly activeOtaVersion?: string | null;
    readonly isNative?: boolean;
  }>;
  readonly confirmOtaReady: () => Promise<void>;
  readonly resetOta: () => Promise<void>;
  readonly reloadPendingOta: () => Promise<void>;
  readonly downloadAndInstallApk: (opts: { readonly url: string; readonly sha256: string }) => Promise<{
    readonly status?: string;
  }>;
  readonly downloadAndApplyOta: (opts: {
    readonly url: string;
    readonly sha256: string;
    readonly bundleId: string;
    readonly version: string;
    readonly minNativeVersionCode: number;
    readonly reloadNow?: boolean;
  }) => Promise<{ readonly status?: string }>;
  readonly addListener: (
    eventName: "downloadProgress",
    listenerFunc: (event: UpdaterDownloadProgress) => void
  ) => Promise<PluginListenerHandle>;
}

interface CapacitorWindow extends Window {
  readonly Capacitor?: {
    readonly isNativePlatform?: () => boolean;
    readonly Plugins?: {
      readonly SkyraUpdater?: NativeSkyraUpdater;
    };
  };
}

export function getNativeSkyraUpdater(): NativeSkyraUpdater | null {
  if (typeof window === "undefined") return null;
  const cap = (window as CapacitorWindow).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.SkyraUpdater ?? null;
}

export function isNativeAndroidRuntime(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as CapacitorWindow).Capacitor?.isNativePlatform?.());
}

export async function getInstalledAppInfo(): Promise<InstalledAppInfo> {
  const webVersion = __SKYRA_APP_VERSION__;
  const plugin = getNativeSkyraUpdater();
  if (!plugin) {
    return {
      versionName: webVersion,
      versionCode: 0,
      activeOtaBundleId: null,
      activeOtaVersion: null,
      isNative: isNativeAndroidRuntime(),
      hasNativeUpdater: false
    };
  }
  try {
    const info = await plugin.getInstalledInfo();
    return {
      versionName: info.versionName?.trim() || webVersion,
      versionCode: typeof info.versionCode === "number" ? info.versionCode : 0,
      activeOtaBundleId: info.activeOtaBundleId ?? null,
      activeOtaVersion: info.activeOtaVersion ?? null,
      isNative: true,
      hasNativeUpdater: true
    };
  } catch {
    return {
      versionName: webVersion,
      versionCode: 0,
      activeOtaBundleId: null,
      activeOtaVersion: null,
      isNative: true,
      hasNativeUpdater: false
    };
  }
}

export function confirmOtaReadyIfNative(): void {
  const plugin = getNativeSkyraUpdater();
  if (!plugin) return;
  void plugin.confirmOtaReady().catch(() => {
    // Ignore when running on an older native shell without SkyraUpdater.
  });
}

export function subscribeUpdaterProgress(
  listener: (event: UpdaterDownloadProgress) => void
): () => void {
  const plugin = getNativeSkyraUpdater();
  if (!plugin) return () => undefined;
  let removed = false;
  let handle: PluginListenerHandle | null = null;
  void plugin
    .addListener("downloadProgress", listener)
    .then((h) => {
      if (removed) void h.remove();
      else handle = h;
    })
    .catch(() => undefined);
  return () => {
    removed = true;
    if (handle) void handle.remove();
  };
}
