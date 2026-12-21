import {
  projectEqToImagePixel,
  raDecToUnitCartesian,
  reconstructCameraProjectionModel,
  type CameraProjectionModel,
  type UnmatchedTransient
} from "@skyra/astro-core";
import { Layers, Maximize2, Minimize2, Pause, Play, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { GalleryPlateView } from "../../lib/galleryClient.ts";
import {
  buildWcsAlignedBlinkPair,
  extractFallbackTransientsFromCanvas,
  loadGalleryPlateImage,
  loadImageFromUrl,
  type WcsBlinkReprojection,
  type WcsImageFrame
} from "./wcsReprojectBlink.ts";

export type BlinkVisualSource =
  | {
      readonly kind: "element";
      readonly label: string;
      readonly image: HTMLImageElement;
      readonly model: CameraProjectionModel;
    }
  | {
      readonly kind: "local";
      readonly label: string;
      readonly imageUrl: string;
      readonly centerRaHours: number;
      readonly centerDecDeg: number;
      readonly fovHeightDeg: number;
      readonly rollDeg: number;
      readonly parity: 1 | -1;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly kind: "plate";
      readonly label: string;
      readonly plate: GalleryPlateView;
    };

export interface BlinkSelectedCoord {
  readonly raHours: number;
  readonly decDeg: number;
  readonly label: string;
}

export interface VisualBlinkViewportProps {
  readonly sourceA: BlinkVisualSource | null;
  readonly sourceB: BlinkVisualSource | null;
  readonly selectedCoord?: BlinkSelectedCoord | null;
  readonly needsFallbackA?: boolean;
  readonly needsFallbackB?: boolean;
  readonly onExtractedFallback?: (
    extractedA: readonly UnmatchedTransient[] | null,
    extractedB: readonly UnmatchedTransient[] | null
  ) => void;
}

type BlinkViewMode = "flicker" | "wipe" | "blend" | "a" | "b" | "diff";

async function resolveBlinkSource(
  source: BlinkVisualSource,
  signal: AbortSignal
): Promise<{ readonly frame: WcsImageFrame; readonly revoke: () => void }> {
  if (source.kind === "element") {
    return {
      frame: { label: source.label, image: source.image, model: source.model },
      revoke: () => {}
    };
  }
  if (source.kind === "local") {
    const loaded = await loadImageFromUrl(source.imageUrl, {}, signal);
    const w = loaded.image.naturalWidth || source.width;
    const h = loaded.image.naturalHeight || source.height;
    return {
      frame: {
        label: source.label,
        image: loaded.image,
        model: reconstructCameraProjectionModel({
          centerRaHours: source.centerRaHours,
          centerDecDeg: source.centerDecDeg,
          fovHeightDeg: source.fovHeightDeg,
          rollDeg: source.rollDeg,
          parity: source.parity,
          width: w,
          height: h
        })
      },
      revoke: loaded.revoke
    };
  }
  const loaded = await loadGalleryPlateImage(source.plate, signal);
  const w = loaded.image.naturalWidth || 1280;
  const h = loaded.image.naturalHeight || 960;
  return {
    frame: {
      label: source.plate.title,
      image: loaded.image,
      model: reconstructCameraProjectionModel({
        centerRaHours: (((source.plate.raDeg % 360) + 360) % 360) / 15,
        centerDecDeg: source.plate.decDeg,
        fovHeightDeg: source.plate.fovHDeg,
        rollDeg: source.plate.rollDeg,
        parity: source.plate.parity,
        width: w,
        height: h
      })
    },
    revoke: loaded.revoke
  };
}

export function VisualBlinkViewport(props: VisualBlinkViewportProps) {
  const {
    sourceA,
    sourceB,
    selectedCoord = null,
    needsFallbackA = false,
    needsFallbackB = false,
    onExtractedFallback
  } = props;
  const [mode, setMode] = useState<BlinkViewMode>("flicker");
  const [paused, setPaused] = useState(false);
  const [showA, setShowA] = useState(true);
  const [speedHz, setSpeedHz] = useState(1);
  const [wipePos, setWipePos] = useState(50);
  const [blendAlpha, setBlendAlpha] = useState(50);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ readonly x: number; readonly y: number }>({ x: 0, y: 0 });
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alignedState, setAlignedState] = useState<{
    readonly reproj: WcsBlinkReprojection;
    readonly modelA: CameraProjectionModel;
  } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ readonly sx: number; readonly sy: number; readonly px: number; readonly py: number } | null>(null);

  const sourcePairKey =
    sourceA && sourceB
      ? `${sourceA.kind}:${sourceA.label}:${sourceA.kind === "plate" ? sourceA.plate.id : sourceA.kind === "local" ? sourceA.imageUrl : sourceA.image.src}|${sourceB.kind}:${sourceB.label}:${sourceB.kind === "plate" ? sourceB.plate.id : sourceB.kind === "local" ? sourceB.imageUrl : sourceB.image.src}`
      : "";
  const sourcesRef = useRef({ sourceA, sourceB, needsFallbackA, needsFallbackB, onExtractedFallback });
  sourcesRef.current = { sourceA, sourceB, needsFallbackA, needsFallbackB, onExtractedFallback };

  useEffect(() => {
    const {
      sourceA: curA,
      sourceB: curB,
      needsFallbackA: fbA,
      needsFallbackB: fbB,
      onExtractedFallback: notifyFallback
    } = sourcesRef.current;
    if (!curA || !curB || !sourcePairKey) {
      setAlignedState(null);
      setError(null);
      setLoading(false);
      return;
    }

    const ac = new AbortController();
    const revokers: (() => void)[] = [];
    setLoading(true);
    setError(null);
    setAlignedState(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });

    void (async () => {
      try {
        const [resolvedA, resolvedB] = await Promise.all([
          resolveBlinkSource(curA, ac.signal),
          resolveBlinkSource(curB, ac.signal)
        ]);
        revokers.push(resolvedA.revoke, resolvedB.revoke);
        if (ac.signal.aborted) return;

        const reproj = buildWcsAlignedBlinkPair(resolvedA.frame, resolvedB.frame);
        setAlignedState({ reproj, modelA: resolvedA.frame.model });
        if ((fbA || fbB) && notifyFallback) {
          const extA = fbA ? extractFallbackTransientsFromCanvas(reproj.canvasA, resolvedA.frame.model) : null;
          const extB = fbB ? extractFallbackTransientsFromCanvas(reproj.canvasB, resolvedA.frame.model) : null;
          notifyFallback(extA, extB);
        }
      } catch (err: unknown) {
        if (!ac.signal.aborted) {
          setError(err instanceof Error ? err.message : "Could not align blink frames.");
        }
      } finally {
        if (!ac.signal.aborted) {
          setLoading(false);
        }
      }
    })();

    return () => {
      ac.abort();
      for (const r of revokers) r();
    };
  }, [sourcePairKey]);

  useEffect(() => {
    if (!alignedState || mode !== "flicker" || paused) return;
    const intervalMs = Math.max(125, Math.round(500 / Math.max(0.25, speedHz)));
    const timer = window.setInterval(() => {
      setShowA((prev) => !prev);
    }, intervalMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [alignedState, mode, paused, speedHz]);

  useEffect(() => {
    if (!alignedState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (e.key === " " && mode === "flicker") {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (key === "a") {
        setMode("a");
      } else if (key === "b") {
        setMode("b");
      } else if (key === "d") {
        setMode("diff");
      } else if (key === "w") {
        setMode("wipe");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [alignedState, mode]);

  useEffect(() => {
    const target = canvasRef.current;
    if (!target || !alignedState) return;
    const { reproj, modelA } = alignedState;
    target.width = reproj.width;
    target.height = reproj.height;
    const ctx = target.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, reproj.width, reproj.height);

    if (mode === "wipe") {
      const splitX = Math.round((wipePos / 100) * reproj.width);
      ctx.drawImage(reproj.canvasB, 0, 0);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, splitX, reproj.height);
      ctx.clip();
      ctx.drawImage(reproj.canvasA, 0, 0);
      ctx.restore();

      ctx.strokeStyle = "rgba(186, 230, 253, 0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(splitX, 0);
      ctx.lineTo(splitX, reproj.height);
      ctx.stroke();
    } else if (mode === "blend") {
      ctx.drawImage(reproj.canvasA, 0, 0);
      ctx.save();
      ctx.globalAlpha = blendAlpha / 100;
      ctx.drawImage(reproj.canvasB, 0, 0);
      ctx.restore();
    } else {
      const src =
        mode === "a"
          ? reproj.canvasA
          : mode === "b"
            ? reproj.canvasB
            : mode === "diff"
              ? reproj.canvasDiff
              : showA
                ? reproj.canvasA
                : reproj.canvasB;
      ctx.drawImage(src, 0, 0);
    }

    if (selectedCoord) {
      const unit = raDecToUnitCartesian(selectedCoord.raHours, selectedCoord.decDeg);
      const proj = projectEqToImagePixel(unit, modelA);
      if (proj.inFront) {
        const cx = (proj.x / Math.max(1, modelA.width)) * reproj.width;
        const cy = (proj.y / Math.max(1, modelA.height)) * reproj.height;
        if (cx >= -12 && cx <= reproj.width + 12 && cy >= -12 && cy <= reproj.height + 12) {
          ctx.save();
          ctx.strokeStyle = "#38bdf8";
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(cx, cy, 11, 0, Math.PI * 2);
          ctx.moveTo(cx - 17, cy);
          ctx.lineTo(cx - 6, cy);
          ctx.moveTo(cx + 6, cy);
          ctx.lineTo(cx + 17, cy);
          ctx.moveTo(cx, cy - 17);
          ctx.lineTo(cx, cy - 6);
          ctx.moveTo(cx, cy + 6);
          ctx.lineTo(cx, cy + 17);
          ctx.stroke();

          ctx.font = "600 10px Inter, system-ui, sans-serif";
          ctx.fillStyle = "rgba(6, 10, 20, 0.85)";
          const labelW = ctx.measureText(selectedCoord.label).width + 8;
          const lx = Math.min(reproj.width - labelW - 4, Math.max(4, cx + 14));
          const ly = Math.max(14, cy - 12);
          ctx.fillRect(lx, ly - 10, labelW, 14);
          ctx.fillStyle = "#bae6fd";
          ctx.fillText(selectedCoord.label, lx + 4, ly);
          ctx.restore();
        }
      }
    }
  }, [alignedState, blendAlpha, mode, selectedCoord, showA, wipePos]);

  if (!sourceA || !sourceB) return null;

  const activeTag =
    mode === "wipe"
      ? `Split A (${String(wipePos)}%) | B`
      : mode === "blend"
        ? `Blend ${String(100 - blendAlpha)}% A / ${String(blendAlpha)}% B`
        : mode === "a"
          ? `A · ${sourceA.label}`
          : mode === "b"
            ? `B · ${sourceB.label} (aligned)`
            : mode === "diff"
              ? "Diff |A − B| (Amber = A, Cyan = B)"
              : showA
                ? `Epoch A · ${sourceA.label}`
                : `Epoch B · ${sourceB.label}`;

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-(--skyra-bg-canvas)/60 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-(--skyra-text-secondary)">
          <Layers size={12} strokeWidth={1.6} aria-hidden="true" />
          WCS Visual Blink
        </span>
        <div className="skyra-scroll-x flex items-center gap-1">
          {(
            [
              { id: "flicker", label: "Flicker" },
              { id: "wipe", label: "Wipe" },
              { id: "blend", label: "Blend" },
              { id: "a", label: "A" },
              { id: "b", label: "B" },
              { id: "diff", label: "Diff" }
            ] as const
          ).map((btn) => (
            <button
              key={btn.id}
              type="button"
              aria-pressed={mode === btn.id}
              onClick={() => {
                setMode(btn.id);
              }}
              className={`skyra-touch-btn shrink-0 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                mode === btn.id
                  ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                  : "bg-(--skyra-surface-hover)/40 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              {btn.label}
            </button>
          ))}
          {mode === "flicker" && (
            <button
              type="button"
              onClick={() => {
                setPaused((p) => !p);
              }}
              aria-label={paused ? "Resume flicker" : "Pause flicker"}
              className="skyra-touch-btn inline-flex shrink-0 items-center gap-1 rounded-md bg-(--skyra-surface-hover)/40 px-2 py-1 text-[11px] text-(--skyra-text-secondary) hover:text-(--skyra-text-primary)"
            >
              {paused ? <Play size={11} aria-hidden="true" /> : <Pause size={11} aria-hidden="true" />}
              {paused ? "Play" : "Pause"}
            </button>
          )}
        </div>
      </div>

      {alignedState && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-(--skyra-text-muted)">
          {mode === "flicker" && (
            <label className="flex items-center gap-2">
              <span>Speed</span>
              <input
                type="range"
                min={0.25}
                max={4}
                step={0.25}
                value={speedHz}
                onChange={(e) => {
                  setSpeedHz(Number(e.target.value));
                }}
                aria-label="Flicker speed in Hz"
                className="w-24 accent-(--skyra-accent)"
              />
              <span className="tabular-nums text-(--skyra-text-secondary)">{speedHz.toFixed(2)} Hz</span>
            </label>
          )}
          {mode === "wipe" && (
            <label className="flex flex-1 items-center gap-2">
              <span>Split</span>
              <input
                type="range"
                min={0}
                max={100}
                value={wipePos}
                onChange={(e) => {
                  setWipePos(Number(e.target.value));
                }}
                aria-label="A and B split curtain position"
                className="min-w-28 flex-1 accent-(--skyra-accent)"
              />
              <span className="tabular-nums text-(--skyra-text-secondary)">{String(wipePos)}%</span>
            </label>
          )}
          {mode === "blend" && (
            <label className="flex flex-1 items-center gap-2">
              <span>A → B</span>
              <input
                type="range"
                min={0}
                max={100}
                value={blendAlpha}
                onChange={(e) => {
                  setBlendAlpha(Number(e.target.value));
                }}
                aria-label="Blend opacity from frame A to frame B"
                className="min-w-28 flex-1 accent-(--skyra-accent)"
              />
              <span className="tabular-nums text-(--skyra-text-secondary)">{String(blendAlpha)}%</span>
            </label>
          )}
          {(mode === "a" || mode === "b" || mode === "diff") && (
            <span>Keys: Space pause · A / B / W / D</span>
          )}
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              aria-label="Zoom out blink canvas"
              onClick={() => {
                setZoom((z) => {
                  const next = Math.max(1, Number((z - 0.5).toFixed(1)));
                  if (next === 1) setPan({ x: 0, y: 0 });
                  return next;
                });
              }}
              className="skyra-touch-btn rounded bg-(--skyra-surface-hover)/40 p-1 text-(--skyra-text-secondary) hover:text-(--skyra-text-primary)"
            >
              <ZoomOut size={12} aria-hidden="true" />
            </button>
            <span className="min-w-8 text-center tabular-nums text-(--skyra-text-secondary)">{zoom.toFixed(1)}×</span>
            <button
              type="button"
              aria-label="Zoom in blink canvas"
              onClick={() => {
                setZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))));
              }}
              className="skyra-touch-btn rounded bg-(--skyra-surface-hover)/40 p-1 text-(--skyra-text-secondary) hover:text-(--skyra-text-primary)"
            >
              <ZoomIn size={12} aria-hidden="true" />
            </button>
            {zoom > 1 && (
              <button
                type="button"
                aria-label="Reset zoom and pan"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="skyra-touch-btn rounded bg-(--skyra-surface-hover)/40 p-1 text-(--skyra-text-secondary) hover:text-(--skyra-text-primary)"
              >
                <RotateCcw size={12} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              aria-label={expanded ? "Shrink blink viewport" : "Expand blink viewport"}
              onClick={() => {
                setExpanded((e) => !e);
              }}
              className="skyra-touch-btn rounded bg-(--skyra-surface-hover)/40 p-1 text-(--skyra-text-secondary) hover:text-(--skyra-text-primary)"
            >
              {expanded ? <Minimize2 size={12} aria-hidden="true" /> : <Maximize2 size={12} aria-hidden="true" />}
            </button>
          </div>
        </div>
      )}

      {loading && (
        <div className="skyra-skeleton rounded-lg px-3 py-10 text-center text-xs text-(--skyra-text-secondary)">
          Loading frames & warping WCS coordinates…
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-(--skyra-danger-bg) px-3 py-3 text-xs text-(--skyra-danger-text)">
          {error}
        </div>
      )}

      {alignedState && (
        <div className="relative overflow-hidden rounded-lg bg-(--skyra-media-bg)">
          <div
            onWheel={(e) => {
              e.preventDefault();
              setZoom((z) => {
                const next = Math.max(1, Math.min(4, Number((z + (e.deltaY < 0 ? 0.25 : -0.25)).toFixed(2))));
                if (next === 1) setPan({ x: 0, y: 0 });
                return next;
              });
            }}
            onPointerDown={(e) => {
              if (zoom <= 1) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              dragRef.current = { sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y };
            }}
            onPointerMove={(e) => {
              if (!dragRef.current) return;
              setPan({
                x: dragRef.current.px + (e.clientX - dragRef.current.sx),
                y: dragRef.current.py + (e.clientY - dragRef.current.sy)
              });
            }}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onPointerCancel={() => {
              dragRef.current = null;
            }}
            className={`flex items-center justify-center overflow-hidden ${expanded ? "h-[58dvh]" : "h-60"} ${zoom > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
          >
            <canvas
              ref={canvasRef}
              style={{
                transform: `translate(${String(pan.x)}px, ${String(pan.y)}px) scale(${String(zoom)})`,
                transformOrigin: "center center"
              }}
              className="block max-h-full w-auto max-w-full object-contain transition-transform duration-75"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 bg-(--skyra-bg-canvas)/90 px-2.5 py-1.5 text-[11px] tabular-nums text-(--skyra-text-secondary)">
            <span className="truncate">{activeTag}</span>
            <span className="shrink-0 text-(--skyra-text-muted)">
              Overlap {Math.round(alignedState.reproj.overlapFraction * 100)}%
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
