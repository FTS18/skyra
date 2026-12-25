import { lazy, StrictMode, Suspense, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { SplashScreen } from "./app/SplashScreen.tsx";
import { registerServiceWorker } from "./lib/pwa.ts";
import { confirmOtaReadyIfNative } from "./lib/skyraUpdater.ts";
import "./styles/app.css";

const HomePage = lazy(() =>
  import("./features/home/HomePage.tsx").then((m) => ({ default: m.HomePage }))
);

function normalizeSpaTrailingSlash(): void {
  const { pathname, search, hash } = window.location;
  if (/^\/(sky|home|app)\/+$/i.test(pathname)) {
    const clean = pathname.replace(/\/+$/, "");
    window.history.replaceState({}, "", `${clean}${search}${hash}`);
  }
}

normalizeSpaTrailingSlash();

const SKY_QUERY_PARAMS = ["plate", "shared", "ra", "dec", "target", "fov", "time", "lat", "lon"];

function isInstalledAppOrNative(): boolean {
  const cap = (window as { readonly Capacitor?: { readonly isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  if (window.location.protocol === "capacitor:") return true;
  return window.matchMedia("(display-mode: standalone)").matches;
}

function shouldShowHome(pathname: string, search: string): boolean {
  if (/^\/home\/?$/i.test(pathname)) return true;
  if (isInstalledAppOrNative()) return false;
  if (/^\/(sky|app)\/?$/i.test(pathname)) return false;
  if (pathname !== "/" && pathname !== "") return false;
  const params = new URLSearchParams(search);
  if (params.get("view") === "sky") return false;
  return !SKY_QUERY_PARAMS.some((k) => params.has(k));
}

function RootRouter() {
  const [onHome, setOnHome] = useState(() =>
    shouldShowHome(window.location.pathname, window.location.search)
  );

  useEffect(() => {
    const onPopState = () => {
      setOnHome(shouldShowHome(window.location.pathname, window.location.search));
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  const navigateToSky = useCallback((targetUrl = "/sky") => {
    window.history.pushState({}, "", targetUrl);
    setOnHome(false);
  }, []);

  if (onHome) {
    return (
      <Suspense fallback={<div className="h-dvh w-screen bg-(--skyra-bg-canvas)" />}>
        <HomePage onNavigateToSky={navigateToSky} />
      </Suspense>
    );
  }

  return (
    <>
      <App />
      <SplashScreen />
    </>
  );
}

registerServiceWorker();

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root mount element #root not found");
}

createRoot(rootEl).render(
  <StrictMode>
    <RootRouter />
  </StrictMode>
);

// Confirm boot so the Android OTA crash-rollback guard keeps this bundle active.
window.setTimeout(() => {
  confirmOtaReadyIfNative();
}, 1500);
