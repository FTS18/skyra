import { HudButton, HudPanel } from "@skyra/ui";
import { ArrowUpCircle, Loader2, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { checkForHybridUpdate, type HybridUpdatePlan } from "../../lib/appUpdates.ts";
import { triggerHaptic } from "../../lib/haptics.ts";
import {
  getInstalledAppInfo,
  getNativeSkyraUpdater,
  isNativeAndroidRuntime,
  subscribeUpdaterProgress
} from "../../lib/skyraUpdater.ts";

const UPDATE_DISMISS_KEY = "skyra.apk_update_dismissed.v1";

type BannerPhase =
  | { readonly kind: "idle" }
  | { readonly kind: "downloading"; readonly track: "apk" | "ota"; readonly percent: number }
  | { readonly kind: "needs_permission" }
  | { readonly kind: "ota_ready"; readonly version: string }
  | { readonly kind: "error"; readonly message: string };

export function ApkUpdateBanner() {
  const [plan, setPlan] = useState<HybridUpdatePlan>({ kind: "none" });
  const [phase, setPhase] = useState<BannerPhase>({ kind: "idle" });

  useEffect(() => {
    if (!isNativeAndroidRuntime()) return;
    const unsubscribe = subscribeUpdaterProgress((ev) => {
      setPhase({ kind: "downloading", track: ev.track, percent: ev.percent });
    });

    const controller = new AbortController();
    let cancelled = false;
    const isStopped = () => cancelled || controller.signal.aborted;
    const timer = window.setTimeout(() => {
      void (async () => {
        const installed = await getInstalledAppInfo();
        const result = await checkForHybridUpdate(installed, controller.signal);
        if (!result || isStopped() || result.plan.kind === "none") return;

        const dismissId =
          result.plan.kind === "apk" ? result.plan.tag : `ota:${result.plan.web.bundleId}`;
        try {
          if (window.localStorage.getItem(UPDATE_DISMISS_KEY) === dismissId) return;
        } catch {
          // Ignore storage errors cleanly.
        }

        if (result.plan.kind === "ota") {
          const plugin = getNativeSkyraUpdater();
          if (!plugin) return;
          setPlan(result.plan);
          setPhase({ kind: "downloading", track: "ota", percent: 0 });
          try {
            await plugin.downloadAndApplyOta({
              url: result.plan.web.zipUrl,
              sha256: result.plan.web.zipSha256,
              bundleId: result.plan.web.bundleId,
              version: result.plan.web.version,
              minNativeVersionCode: result.plan.web.minNativeVersionCode,
              reloadNow: false
            });
            if (!isStopped()) {
              setPhase({ kind: "ota_ready", version: result.plan.web.version });
            }
          } catch {
            // Silent background failure; user keeps running current bundle.
            if (!isStopped()) setPlan({ kind: "none" });
          }
          return;
        }

        setPlan(result.plan);
      })();
    }, 2400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
      unsubscribe();
    };
  }, []);

  if (plan.kind === "none") return null;

  const dismiss = () => {
    triggerHaptic("light");
    const dismissId = plan.kind === "apk" ? plan.tag : `ota:${plan.web.bundleId}`;
    setPlan({ kind: "none" });
    setPhase({ kind: "idle" });
    try {
      window.localStorage.setItem(UPDATE_DISMISS_KEY, dismissId);
    } catch {
      // Ignore storage errors cleanly.
    }
  };

  const handleInstallApk = async () => {
    if (plan.kind !== "apk") return;
    triggerHaptic("medium");
    const plugin = getNativeSkyraUpdater();
    if (!plugin || !plan.sha256) {
      window.open(plan.downloadUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setPhase({ kind: "downloading", track: "apk", percent: 0 });
    try {
      const res = await plugin.downloadAndInstallApk({
        url: plan.downloadUrl,
        sha256: plan.sha256
      });
      if (res.status === "needs_permission") {
        setPhase({ kind: "needs_permission" });
      } else {
        setPhase({ kind: "idle" });
      }
    } catch (err: unknown) {
      setPhase({
        kind: "error",
        message: err instanceof Error ? err.message : "Could not download APK update."
      });
    }
  };

  const handleApplyOta = async () => {
    const plugin = getNativeSkyraUpdater();
    if (!plugin) return;
    triggerHaptic("medium");
    try {
      await plugin.reloadPendingOta();
    } catch {
      setPhase({ kind: "error", message: "Could not apply staged update." });
    }
  };

  const title =
    plan.kind === "apk"
      ? `Skyra ${plan.tag} Available`
      : phase.kind === "ota_ready"
        ? `Web Update Ready (v${plan.web.version})`
        : `Downloading Update (v${plan.web.version})`;

  const subtitle =
    phase.kind === "downloading"
      ? `Downloading ${phase.track === "apk" ? "APK" : "web bundle"}${phase.percent >= 0 ? ` · ${String(phase.percent)}%` : "..."}`
      : phase.kind === "needs_permission"
        ? "Allow Install Unknown Apps once, then tap Update again"
        : phase.kind === "ota_ready"
          ? "Restart to load the latest UI without reinstalling the APK"
          : phase.kind === "error"
            ? phase.message
            : "Installs in-app without losing your saved log";

  return (
    <div className="pointer-events-auto mb-1">
      <HudPanel
        variant="control"
        className="flex items-center justify-between gap-2.5 px-3 py-2 text-[11px]"
      >
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-(--skyra-text-primary)">{title}</p>
          <p className="truncate text-[10px] text-(--skyra-text-muted)">{subtitle}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {plan.kind === "apk" && phase.kind !== "downloading" && (
            <HudButton
              variant="dock"
              onClick={() => {
                void handleInstallApk();
              }}
              className="min-h-8 gap-1 px-2.5 text-[11px]"
            >
              <ArrowUpCircle size={12} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />
              <span>{phase.kind === "needs_permission" ? "Retry" : "Update"}</span>
            </HudButton>
          )}
          {plan.kind === "ota" && phase.kind === "ota_ready" && (
            <HudButton
              variant="dock"
              onClick={() => {
                void handleApplyOta();
              }}
              className="min-h-8 gap-1 px-2.5 text-[11px]"
            >
              <RefreshCw size={12} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />
              <span>Restart</span>
            </HudButton>
          )}
          {phase.kind === "downloading" && (
            <span className="inline-flex min-h-8 items-center gap-1 px-2 text-[10.5px] tabular-nums text-(--skyra-accent)">
              <Loader2 size={12} className="animate-spin" aria-hidden="true" />
              {phase.percent >= 0 ? `${String(phase.percent)}%` : "..."}
            </span>
          )}
          <HudButton
            variant="ghost"
            onClick={dismiss}
            aria-label="Dismiss update notification"
            className="min-h-8 min-w-8 rounded-full p-0"
          >
            <X size={13} strokeWidth={1.5} aria-hidden="true" />
          </HudButton>
        </div>
      </HudPanel>
    </div>
  );
}
