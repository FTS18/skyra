import { HudButton, HudPanel } from "@skyra/ui";
import { Download, Share, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useIsMobile } from "../../hooks/useIsMobile.ts";

interface BeforeInstallPromptEvent extends Event {
  readonly prompt: () => Promise<void>;
  readonly userChoice: Promise<{ readonly outcome: "accepted" | "dismissed" }>;
}

interface CapacitorRuntimeWindow extends Window {
  readonly Capacitor?: {
    readonly isNativePlatform?: () => boolean;
  };
}

const DISMISS_KEY = "skyra.pwa_install_dismissed.v1";

/**
 * Unobtrusive mobile browser banner offering 1-tap PWA installation or iOS Add-to-Home-Screen guidance.
 */
export function InstallAppBanner() {
  const isMobile = useIsMobile();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosHint, setIosHint] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    const cap = (window as CapacitorRuntimeWindow).Capacitor;
    if (cap?.isNativePlatform?.()) return;

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in navigator && (navigator as { readonly standalone?: boolean }).standalone === true);
    if (standalone) return;

    try {
      if (window.localStorage.getItem(DISMISS_KEY) === "1") return;
    } catch {
      // Ignore storage failures in private browsing.
    }
    setDismissed(false);

    const ua = navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua) && !("MSStream" in window);
    if (isIos) {
      setIosHint(true);
    }

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    };
  }, []);

  if (!isMobile || dismissed || (!deferredPrompt && !iosHint)) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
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
          <p className="truncate font-semibold text-(--skyra-text-primary)">Install Skyra App</p>
          <p className="truncate text-[10px] text-(--skyra-text-muted)">
            {deferredPrompt
              ? "Offline 119k+ star catalog & full-screen sky view"
              : "Tap Safari Share then Add to Home Screen"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {deferredPrompt ? (
            <HudButton
              variant="surface"
              shape="pill"
              onClick={() => {
                void deferredPrompt.prompt().then(async () => {
                  await deferredPrompt.userChoice;
                  setDeferredPrompt(null);
                  dismiss();
                });
              }}
              className="min-h-8 gap-1 px-2.5 text-[11px]"
            >
              <Download size={12} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />
              <span>Install</span>
            </HudButton>
          ) : (
            <span className="inline-flex h-8 items-center gap-1 rounded-full border border-(--skyra-border) px-2.5 text-[10px] text-(--skyra-text-secondary)">
              <Share size={11} strokeWidth={1.5} aria-hidden="true" />
              <span>Home</span>
            </span>
          )}
          <HudButton
            variant="ghost"
            onClick={dismiss}
            aria-label="Dismiss install banner"
            className="min-h-8 min-w-8 rounded-full p-0"
          >
            <X size={13} strokeWidth={1.5} aria-hidden="true" />
          </HudButton>
        </div>
      </HudPanel>
    </div>
  );
}
