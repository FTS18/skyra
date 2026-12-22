import { useEffect, useRef } from "react";

const TURNSTILE_SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const DEFAULT_SITE_KEY = "0x4AAAAAAG8RJcXMNntff6nl";

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: "dark" | "light" | "auto";
      size?: "normal" | "compact" | "flexible";
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    }
  ): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<void> | null = null;

function ensureTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => {
        resolve();
      }, { once: true });
      existing.addEventListener("error", () => {
        reject(new Error("Turnstile script failed to load."));
      }, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      resolve();
    };
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Turnstile script failed to load."));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export interface TurnstileChallengeProps {
  readonly onToken: (token: string | null) => void;
  readonly resetKey?: number;
}

export function TurnstileChallenge({ onToken, resetKey = 0 }: TurnstileChallengeProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;

  const siteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() || DEFAULT_SITE_KEY;

  useEffect(() => {
    let active = true;
    let widgetId: string | null = null;
    onTokenRef.current(null);

    void ensureTurnstileScript()
      .then(() => {
        if (!active || !containerRef.current || !window.turnstile) return;
        widgetId = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: "dark",
          size: "flexible",
          callback: (tok) => {
            if (active) onTokenRef.current(tok);
          },
          "expired-callback": () => {
            if (active) onTokenRef.current(null);
          },
          "error-callback": () => {
            if (active) onTokenRef.current(null);
          }
        });
      })
      .catch(() => {
        if (active) onTokenRef.current(null);
      });

    return () => {
      active = false;
      if (widgetId && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // Ignore teardown errors if widget was already removed.
        }
      }
    };
  }, [siteKey, resetKey]);

  return <div ref={containerRef} className="min-h-16 w-full" />;
}
