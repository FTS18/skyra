import { lazy, StrictMode, Suspense, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { SplashScreen } from "./app/SplashScreen.tsx";
import { registerServiceWorker } from "./lib/pwa.ts";
import "./styles/app.css";

const HomePage = lazy(() =>
  import("./features/home/HomePage.tsx").then((m) => ({ default: m.HomePage }))
);

function isHomePath(pathname: string): boolean {
  return /^\/home\/?$/i.test(pathname);
}

function RootRouter() {
  const [onHome, setOnHome] = useState(() => isHomePath(window.location.pathname));

  useEffect(() => {
    const onPopState = () => {
      setOnHome(isHomePath(window.location.pathname));
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  const navigateToSky = useCallback((targetUrl = "/") => {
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
