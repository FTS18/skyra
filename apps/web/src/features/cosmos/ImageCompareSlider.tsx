import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { CompareOpacityBar, CompareSplitHandle } from "./CompareSliderControls.tsx";
import { SideBySideCompare } from "./SideBySideCompare.tsx";

export type CompareViewMode = "slider" | "overlay" | "side";

export interface ImageCompareSliderProps {
  readonly urlA: string;
  readonly urlB: string;
  readonly labelA: string;
  readonly labelB: string;
  readonly altA?: string;
  readonly altB?: string;
  readonly mode?: CompareViewMode;
  readonly splitPct?: number;
  readonly onSplitPctChange?: (pct: number) => void;
  readonly opacityPct?: number;
  readonly onOpacityPctChange?: (pct: number) => void;
  readonly rotateBDeg?: number;
  readonly flipBX?: boolean;
  readonly aspectClassName?: string;
  readonly fallbackMessage?: string;
}

export function ImageCompareSlider({
  urlA,
  urlB,
  labelA,
  labelB,
  altA,
  altB,
  mode = "slider",
  splitPct: controlledSplit,
  onSplitPctChange,
  opacityPct: controlledOpacity,
  onOpacityPctChange,
  rotateBDeg = 0,
  flipBX = false,
  aspectClassName = "aspect-square max-h-[54dvh]",
  fallbackMessage = "This wavelength survey does not cover these coordinates."
}: ImageCompareSliderProps) {
  const [internalSplit, setInternalSplit] = useState(50);
  const [internalOpacity, setInternalOpacity] = useState(50);
  const [loadedA, setLoadedA] = useState(false);
  const [loadedB, setLoadedB] = useState(false);
  const [errorA, setErrorA] = useState(false);
  const [errorB, setErrorB] = useState(false);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const split = controlledSplit ?? internalSplit;
  const opacity = controlledOpacity ?? internalOpacity;

  const setSplit = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(100, next));
      if (onSplitPctChange) onSplitPctChange(clamped);
      else setInternalSplit(clamped);
    },
    [onSplitPctChange]
  );

  const setOpacity = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(100, next));
      if (onOpacityPctChange) onOpacityPctChange(clamped);
      else setInternalOpacity(clamped);
    },
    [onOpacityPctChange]
  );

  useEffect(() => {
    setLoadedA(false);
    setErrorA(false);
  }, [urlA]);

  useEffect(() => {
    setLoadedB(false);
    setErrorB(false);
  }, [urlB]);

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const rect = frameRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      setSplit(((clientX - rect.left) / rect.width) * 100);
    },
    [setSplit]
  );

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (mode !== "slider") return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || mode !== "slider") return;
    updateFromClientX(e.clientX);
  };

  const transformB =
    rotateBDeg !== 0 || flipBX
      ? `${flipBX ? "scaleX(-1) " : ""}rotate(${rotateBDeg.toFixed(2)}deg)`
      : undefined;

  if (mode === "side") {
    return (
      <SideBySideCompare
        urlA={urlA}
        urlB={urlB}
        labelA={labelA}
        labelB={labelB}
        altA={altA ?? labelA}
        altB={altB ?? labelB}
        transformB={transformB}
        fallbackMessage={fallbackMessage}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={frameRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={() => { draggingRef.current = false; }}
        onPointerCancel={() => { draggingRef.current = false; }}
        className={`relative mx-auto w-full select-none overflow-hidden rounded-xl border border-(--skyra-border) bg-(--skyra-media-bg) ${aspectClassName} ${
          mode === "slider" ? "cursor-ew-resize touch-none" : ""
        }`}
      >
        {(!loadedA || !loadedB) && !errorA && !errorB && <div className="skyra-skeleton absolute inset-0" aria-hidden="true" />}

        {errorB ? (
          <div className="flex h-full items-center justify-center px-6 text-center text-xs text-(--skyra-text-muted)">
            {fallbackMessage}
          </div>
        ) : (
          <img
            src={urlB}
            alt={altB ?? labelB}
            draggable={false}
            onLoad={() => { setLoadedB(true); }}
            onError={() => { setErrorB(true); }}
            style={mode === "overlay" ? { opacity: opacity / 100, ...(transformB ? { transform: transformB } : {}) } : transformB ? { transform: transformB } : undefined}
            className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-200 ${loadedB ? (mode === "overlay" ? "" : "opacity-100") : "opacity-0"}`}
          />
        )}

        <div
          style={mode === "slider" ? { clipPath: `inset(0 ${String(100 - split)}% 0 0)` } : undefined}
          className={`pointer-events-none absolute inset-0 ${mode === "overlay" ? "z-[-1]" : ""}`}
        >
          {errorA ? (
            <div className="flex h-full items-center justify-center bg-(--skyra-media-bg) px-6 text-center text-xs text-(--skyra-text-muted)">
              {labelA} unavailable for these coordinates.
            </div>
          ) : (
            <img src={urlA} alt={altA ?? labelA} draggable={false} onLoad={() => { setLoadedA(true); }} onError={() => { setErrorA(true); }} className={`h-full w-full object-contain transition-opacity duration-200 ${loadedA ? "opacity-100" : "opacity-0"}`} />
          )}
        </div>

        <span
          className={`pointer-events-none absolute top-2.5 left-2.5 rounded-md border border-(--skyra-border-strong) bg-(--skyra-bg-canvas)/90 px-2.5 py-0.5 text-[10.5px] font-semibold text-(--skyra-text-primary) shadow-sm backdrop-blur-sm transition-opacity duration-150 ${
            mode === "slider" && split < 18 ? "opacity-0" : "opacity-100"
          }`}
        >
          {labelA}
        </span>
        <span
          className={`pointer-events-none absolute top-2.5 right-2.5 rounded-md border border-(--skyra-border-strong) bg-(--skyra-bg-canvas)/90 px-2.5 py-0.5 text-[10.5px] font-semibold text-(--skyra-accent) shadow-sm backdrop-blur-sm transition-opacity duration-150 ${
            mode === "slider" && split > 82 ? "opacity-0" : "opacity-100"
          }`}
        >
          {labelB}
        </span>

        {mode === "slider" && (
          <CompareSplitHandle labelA={labelA} labelB={labelB} split={split} onSplitChange={setSplit} />
        )}
      </div>

      {mode === "overlay" && (
        <CompareOpacityBar labelA={labelA} labelB={labelB} opacity={opacity} onOpacityChange={setOpacity} />
      )}
    </div>
  );
}
