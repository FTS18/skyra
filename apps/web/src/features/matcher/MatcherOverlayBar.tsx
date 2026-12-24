import {
  Activity,
  Ban,
  Check,
  ChevronDown,
  CircleDot,
  Compass,
  Contrast,
  Grid,
  Hexagon,
  Sparkles,
  Star
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AnnotationLayerVisibility } from "./drawPhotoAnnotations.ts";

export interface MatcherOverlayBarProps {
  readonly layers: AnnotationLayerVisibility;
  readonly hasSolution: boolean;
  readonly surveyCompareActive: boolean;
  readonly onToggleLayer: (key: keyof AnnotationLayerVisibility) => void;
  readonly onToggleSurveyCompare: () => void;
  readonly onExitSurveyCompare: () => void;
}

const PRIMARY_LAYERS = [
  { key: "stars", label: "Stars", Icon: Star },
  { key: "dsos", label: "DSOs", Icon: Sparkles },
  { key: "grid", label: "RA/Dec Grid", Icon: Grid }
] as const;

const DEBUG_LAYERS = [
  { key: "constellations", label: "Constellations", Icon: Compass },
  { key: "transients", label: "Transients", Icon: Sparkles },
  { key: "seedQuad", label: "Quad", Icon: Hexagon },
  { key: "distortion", label: "Distortion", Icon: Activity },
  { key: "redGreen", label: "Red-Green", Icon: Contrast },
  { key: "detections", label: "Blobs", Icon: CircleDot },
  { key: "rejected", label: "Rejected", Icon: Ban }
] as const;

export function MatcherOverlayBar({
  layers,
  hasSolution,
  surveyCompareActive,
  onToggleLayer,
  onToggleSurveyCompare,
  onExitSurveyCompare
}: MatcherOverlayBarProps) {
  const [debugOpen, setDebugOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!debugOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setDebugOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setDebugOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [debugOpen]);

  const activeDebugCount = DEBUG_LAYERS.filter(({ key }) => layers[key]).length;

  return (
    <div className="relative flex w-full items-center gap-1 rounded-lg bg-(--skyra-bg-canvas)/60 p-1 sm:w-auto">
      <div className="skyra-scroll-x flex min-w-0 flex-1 items-center gap-1 sm:flex-none">
        {PRIMARY_LAYERS.map(({ key, label, Icon }) => {
          const active = layers[key] && !surveyCompareActive;
          return (
            <button
              key={key}
              type="button"
              disabled={!hasSolution}
              aria-pressed={active}
              onClick={() => {
                onExitSurveyCompare();
                onToggleLayer(key);
              }}
              className={`skyra-touch-btn flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                active
                  ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                  : "text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover)/45 hover:text-(--skyra-text-primary)"
              }`}
            >
              {active ? (
                <Check size={11} strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <Icon size={12} strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{label}</span>
            </button>
          );
        })}

        <button
          type="button"
          disabled={!hasSolution}
          aria-pressed={surveyCompareActive}
          onClick={() => {
            setDebugOpen(false);
            onToggleSurveyCompare();
          }}
          data-tip="Compare your solved photo against Pan-STARRS, DSS2, 2MASS, AllWISE, H-alpha, or X-Ray"
          className={`skyra-touch-btn flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border-l border-(--skyra-border) pl-2.5 pr-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-40 ${
            surveyCompareActive
              ? "bg-(--skyra-accent)/25 text-(--skyra-accent)"
              : "text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)/45 hover:text-(--skyra-text-primary)"
          }`}
        >
          {surveyCompareActive ? (
            <Check size={11} strokeWidth={2.2} aria-hidden="true" />
          ) : (
            <Contrast size={12} strokeWidth={1.5} aria-hidden="true" />
          )}
          <span>Survey</span>
        </button>
      </div>

      <div ref={menuRef} className="relative shrink-0">
        <button
          type="button"
          aria-expanded={debugOpen}
          onClick={() => {
            setDebugOpen((v) => !v);
          }}
          className={`skyra-touch-btn flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
            debugOpen || activeDebugCount > 0
              ? "bg-(--skyra-surface-hover)/65 text-(--skyra-text-primary)"
              : "text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover)/45 hover:text-(--skyra-text-primary)"
          }`}
        >
          <span>Debug</span>
          {activeDebugCount > 0 && (
            <span className="rounded bg-(--skyra-accent)/20 px-1 text-[10px] font-semibold tabular-nums text-(--skyra-accent)">
              {String(activeDebugCount)}
            </span>
          )}
          <ChevronDown
            size={11}
            strokeWidth={1.6}
            className={`transition-transform ${debugOpen ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </button>

        {debugOpen && (
          <div
            role="menu"
            aria-label="Diagnostic and extra overlays"
            className="absolute right-0 z-30 mt-1.5 flex w-44 flex-col gap-0.5 rounded-xl border border-(--skyra-border-strong) bg-(--skyra-bg-surface)/95 p-1.5 shadow-2xl backdrop-blur-xl"
          >
            {DEBUG_LAYERS.map(({ key, label, Icon }) => {
              const disabled = key !== "detections" && key !== "rejected" && !hasSolution;
              const active = layers[key];
              return (
                <button
                  key={key}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={active}
                  disabled={disabled}
                  onClick={() => {
                    onExitSurveyCompare();
                    onToggleLayer(key);
                  }}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] font-medium transition-colors disabled:opacity-40 ${
                    active
                      ? "bg-(--skyra-accent)/18 text-(--skyra-accent)"
                      : "text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)/50"
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Icon size={12} strokeWidth={1.5} aria-hidden="true" />
                    {label}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      active ? "bg-(--skyra-accent)" : "bg-(--skyra-border-strong)"
                    }`}
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
