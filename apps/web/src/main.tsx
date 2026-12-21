import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { SplashScreen } from "./app/SplashScreen.tsx";
import { registerServiceWorker } from "./lib/pwa.ts";
import "./styles/app.css";

registerServiceWorker();

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root mount element #root not found");
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
    <SplashScreen />
  </StrictMode>
);
