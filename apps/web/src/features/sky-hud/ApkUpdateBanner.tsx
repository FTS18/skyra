import { HudButton, HudPanel } from "@skyra/ui";
import { ArrowUpCircle, X } from "lucide-react";
import { useEffect, useState } from "react";
import { checkForSkyraUpdate, compareSemver } from "../../lib/appUpdates.ts";
import { triggerHaptic } from "../../lib/haptics.ts";

interface CapacitorRuntimeWindow extends Window {
  readonly Capacitor?: {
    readonly isNativePlatform?: () => boolean;
  };
}

interface CachedUpdateCheck {
  readonly checkedAtMs?: number;
  readonly failedAtMs?: number;
  readonly tag?: string;
  readonly downloadUrl?: string;
}

const UPDATE_CACHE_KEY = "skyra.apk_update_cache.v1";
const UPDATE_DISMISS_KEY = "skyra.apk_update_dismissed.v1";
const CHECK_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const ERROR_COOLDOWN_MS = 2 * 60 * 60 * 1000;

/**
 * Checks GitHub Releases for newer persistently-signed APK updates when running natively on Android.
 */
export function ApkUpdateBanner() {
  const [updateInfo, setUpdateInfo] = useState<{
    readonly tag: string;
    readonly downloadUrl: string;
  } | null>(null);

  useEffect(() => {
    const cap = (window as CapacitorRuntimeWindow).Capacitor;
    if (!cap?.isNativePlatform?.()) return;

    const currentVersion = __SKYRA_APP_VERSION__;
    const tryApply = (tag: string, downloadUrl: string, hasUpdate: boolean) => {
      if (!hasUpdate) return;
      try {
        if (window.localStorage.getItem(UPDATE_DISMISS_KEY) === tag) return;
      } catch {
        // Ignore storage errors cleanly.
      }
      setUpdateInfo({ tag, downloadUrl });
    };

    try {
      const rawCache = window.localStorage.getItem(UPDATE_CACHE_KEY);
      if (rawCache) {
        const cached = JSON.parse(rawCache) as Partial<CachedUpdateCheck>;
        if (
          typeof cached.failedAtMs === "number" &&
          Date.now() - cached.failedAtMs < ERROR_COOLDOWN_MS
        ) {
          return;
        }
        if (
          typeof cached.checkedAtMs === "number" &&
          Date.now() - cached.checkedAtMs < CHECK_COOLDOWN_MS &&
          typeof cached.tag === "string" &&
          typeof cached.downloadUrl === "string"
        ) {
          tryApply(cached.tag, cached.downloadUrl, compareSemver(cached.tag, currentVersion) > 0);
          return;
        }
      }
    } catch {
      // Ignore corrupt cache cleanly.
    }

    const persistErrorCooldown = () => {
      try {
        window.localStorage.setItem(
          UPDATE_CACHE_KEY,
          JSON.stringify({ failedAtMs: Date.now() })
        );
      } catch {
        // Ignore quota errors cleanly.
      }
    };

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void checkForSkyraUpdate(currentVersion, controller.signal)
        .then((resolved) => {
          if (!resolved) {
            persistErrorCooldown();
            return;
          }
          try {
            window.localStorage.setItem(
              UPDATE_CACHE_KEY,
              JSON.stringify({
                checkedAtMs: Date.now(),
                tag: resolved.tag,
                downloadUrl: resolved.downloadUrl
              })
            );
          } catch {
            // Ignore quota errors cleanly.
          }
          tryApply(resolved.tag, resolved.downloadUrl, resolved.hasUpdate);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            persistErrorCooldown();
          }
        });
    }, 2400);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  if (!updateInfo) return null;

  const dismiss = () => {
    triggerHaptic("light");
    setUpdateInfo(null);
    try {
      window.localStorage.setItem(UPDATE_DISMISS_KEY, updateInfo.tag);
    } catch {
      // Ignore storage errors cleanly.
    }
  };

  return (
    <div className="pointer-events-auto mb-1">
      <HudPanel
        variant="control"
        className="flex items-center justify-between gap-2.5 px-3 py-2 text-[11px]"
      >
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-(--skyra-text-primary)">
            Skyra {updateInfo.tag} Available
          </p>
          <p className="truncate text-[10px] text-(--skyra-text-muted)">
            Updates cleanly in place without losing your saved log
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <a
            href={updateInfo.downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              triggerHaptic("medium");
            }}
            className="inline-flex min-h-8 items-center gap-1 rounded-full border border-(--skyra-border) bg-(--skyra-surface) px-2.5 text-[11px] font-medium text-(--skyra-text-primary) transition-transform active:scale-95 hover:bg-(--skyra-surface-hover)"
          >
            <ArrowUpCircle size={12} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />
            <span>Update</span>
          </a>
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
