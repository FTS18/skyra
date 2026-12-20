import {
  projectEqToImagePixel,
  raDecToUnitCartesian,
  reconstructCameraProjectionModel,
  type CameraProjectionModel
} from "@skyra/astro-core";
import { Layers, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { GalleryPlateView } from "../../lib/galleryClient.ts";
import {
  buildWcsAlignedBlinkPair,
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
}

type BlinkViewMode = "flicker" | "a" | "b" | "diff";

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
  const { sourceA, sourceB, selectedCoord = null } = props;
  const [mode, setMode] = useState<BlinkViewMode>("flicker");
  const [paused, setPaused] = useState(false);
  const [showA, setShowA] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alignedState, setAlignedState] = useState<{
    readonly reproj: WcsBlinkReprojection;
    readonly modelA: CameraProjectionModel;
  } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!sourceA || !sourceB) {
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

    void (async () => {
      try {
        const [resolvedA, resolvedB] = await Promise.all([
          resolveBlinkSource(sourceA, ac.signal),
          resolveBlinkSource(sourceB, ac.signal)
        ]);
        revokers.push(resolvedA.revoke, resolvedB.revoke);
        if (ac.signal.aborted) return;

        const reproj = buildWcsAlignedBlinkPair(resolvedA.frame, resolvedB.frame);
        setAlignedState({ reproj, modelA: resolvedA.frame.model });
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
  }, [sourceA, sourceB]);

  useEffect(() => {
    if (!alignedState || mode !== "flicker" || paused) return;
    const timer = window.setInterval(() => {
      setShowA((prev) => !prev);
    }, 450);
    return () => {
      window.clearInterval(timer);
    };
  }, [alignedState, mode, paused]);

  useEffect(() => {
    const target = canvasRef.current;
    if (!target || !alignedState) return;
    const { reproj, modelA } = alignedState;
    target.width = reproj.width;
    target.height = reproj.height;
    const ctx = target.getContext("2d");
    if (!ctx) return;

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

    if (selectedCoord) {
      const unit = raDecToUnitCartesian(selectedCoord.raHours, selectedCoord.decDeg);
      const proj = projectEqToImagePixel(unit, modelA);
      if (proj.inFront) {
        const cx = (proj.x / Math.max(1, modelA.width)) * reproj.width;
        const cy = (proj.y / Math.max(1, modelA.height)) * reproj.height;
        if (cx >= -12 && cx <= reproj.width + 12 && cy >= -12 && cy <= reproj.height + 12) {
          ctx.save();
          ctx.strokeStyle = "#38bdf8";
          ctx.lineWidth = 1.6;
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
          ctx.fillStyle = "rgba(5, 9, 20, 0.8)";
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
  }, [alignedState, mode, selectedCoord, showA]);

  if (!sourceA || !sourceB) return null;

  const activeTag =
    mode === "a"
      ? `A · ${sourceA.label}`
      : mode === "b"
        ? `B · ${sourceB.label} (WCS aligned)`
        : mode === "diff"
          ? "Diff |A - B| (Amber = A, Cyan = B)"
          : showA
            ? `Epoch A · ${sourceA.label}`
            : `Epoch B · ${sourceB.label}`;

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-(--skyra-bg-canvas)/55 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.05em] text-(--skyra-text-secondary)">
          <Layers size={11} strokeWidth={1.6} aria-hidden="true" />
          WCS Visual Flicker
        </span>
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: "flicker", label: "Flicker" },
              { id: "a", label: "Show A" },
              { id: "b", label: "Show B" },
              { id: "diff", label: "Diff |A-B|" }
            ] as const
          ).map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => {
                setMode(btn.id);
              }}
              className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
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
              className="inline-flex items-center gap-1 rounded bg-(--skyra-surface-hover)/40 px-2 py-0.5 text-[10px] text-(--skyra-text-secondary) hover:text-(--skyra-text-primary)"
            >
              {paused ? <Play size={10} aria-hidden="true" /> : <Pause size={10} aria-hidden="true" />}
              {paused ? "Play" : "Pause"}
            </button>
          )}
        </div>
      </div>

      {loading && (
        <div className="rounded-lg bg-(--skyra-surface-hover)/25 px-3 py-6 text-center text-[11px] text-(--skyra-text-secondary)">
          Loading images & warping WCS coordinates…
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-rose-500/10 px-3 py-3 text-[11px] text-rose-300">
          {error}
        </div>
      )}

      {alignedState && (
        <div className="relative overflow-hidden rounded-lg bg-[#050914]">
          <canvas
            ref={canvasRef}
            className="mx-auto block max-h-56 w-auto max-w-full object-contain"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#050914]/85 px-2.5 py-1 text-[10px] tabular-nums text-(--skyra-text-secondary)">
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
