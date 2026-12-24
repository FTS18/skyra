import type {
  HorizonLineSpec,
  NormalizedMaskRect,
  PhotoOverlayAnnotations,
  PlateSolveSolution,
  StarExtractionResult
} from "@skyra/astro-core";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { SearchableTarget } from "../sky-hud/SearchPanel.tsx";
import {
  drawPhotoAnnotations,
  type AnnotationLayerVisibility,
  type HoveredAnnotationTarget
} from "./drawPhotoAnnotations.ts";
import {
  buildSearchableFromProjectedBody,
  buildSearchableFromProjectedDso,
  buildSearchableFromProjectedStar
} from "./matcherUtils.ts";

export interface PhotoAnnotationCanvasProps {
  readonly previewUrl: string;
  readonly photoName: string;
  readonly photoWidth: number;
  readonly photoHeight: number;
  readonly extraction: StarExtractionResult | null;
  readonly solution: PlateSolveSolution | null;
  readonly annotations: PhotoOverlayAnnotations | null;
  readonly layers: AnnotationLayerVisibility;
  readonly horizonMaskBottomPct: number;
  readonly horizonMaskAutoApplied: boolean;
  readonly excludeRects: readonly NormalizedMaskRect[];
  readonly maskToolActive: boolean;
  readonly horizonToolActive: boolean;
  readonly horizonLine: HorizonLineSpec;
  readonly moonPinMode: boolean;
  readonly moonPinPixel: { readonly x: number; readonly y: number } | null;
  readonly activeTransientIdx?: number | null;
  readonly onAddExcludeRect: (rect: NormalizedMaskRect) => void;
  readonly onChangeHorizonLine: (next: HorizonLineSpec) => void;
  readonly onPickMoonPixel: (pt: { readonly x: number; readonly y: number }) => void;
  readonly onSelectTarget: (target: SearchableTarget) => void;
}

const HIT_RADIUS_PX = 16;

export function PhotoAnnotationCanvas({
  previewUrl,
  photoName,
  photoWidth,
  photoHeight,
  extraction,
  solution,
  annotations,
  layers,
  horizonMaskBottomPct,
  horizonMaskAutoApplied,
  excludeRects,
  maskToolActive,
  horizonToolActive,
  horizonLine,
  moonPinMode,
  moonPinPixel,
  activeTransientIdx = null,
  onAddExcludeRect,
  onChangeHorizonLine,
  onPickMoonPixel,
  onSelectTarget
}: PhotoAnnotationCanvasProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitTargetsRef = useRef<readonly HoveredAnnotationTarget[]>([]);
  const draggingHorizonRef = useRef(false);
  const maskDragStartRef = useRef<{ readonly x: number; readonly y: number } | null>(null);
  const [draftMaskRect, setDraftMaskRect] = useState<NormalizedMaskRect | null>(null);
  const [hovered, setHovered] = useState<HoveredAnnotationTarget | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ readonly w: number; readonly h: number }>({
    w: 0,
    h: 0
  });

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      setCanvasSize((prev) =>
        Math.abs(prev.w - rect.width) < 0.5 && Math.abs(prev.h - rect.height) < 0.5
          ? prev
          : { w: rect.width, h: rect.height }
      );
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, [previewUrl, photoWidth, photoHeight]);

  useEffect(() => {
    setHovered(null);
  }, [previewUrl, solution]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvasSize.w <= 0 || canvasSize.h <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const backingW = Math.max(1, Math.round(canvasSize.w * dpr));
    const backingH = Math.max(1, Math.round(canvasSize.h * dpr));
    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    hitTargetsRef.current = drawPhotoAnnotations(
      ctx,
      canvasSize.w,
      canvasSize.h,
      photoWidth,
      photoHeight,
      extraction,
      solution,
      annotations,
      layers,
      hovered,
      {
        horizonMaskBottomPct,
        horizonMaskAutoApplied,
        excludeRects,
        draftMaskRect,
        horizonLine: horizonToolActive ? horizonLine : null,
        moonPinPixel,
        activeTransientIdx
      }
    );
  }, [
    activeTransientIdx,
    annotations,
    canvasSize.h,
    canvasSize.w,
    draftMaskRect,
    excludeRects,
    extraction,
    horizonLine,
    horizonMaskAutoApplied,
    horizonMaskBottomPct,
    horizonToolActive,
    hovered,
    layers,
    moonPinPixel,
    photoHeight,
    photoWidth,
    solution
  ]);

  const findNearestHit = (clientX: number, clientY: number): HoveredAnnotationTarget | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: HoveredAnnotationTarget | null = null;
    let bestDistSq = HIT_RADIUS_PX * HIT_RADIUS_PX;
    for (const candidate of hitTargetsRef.current) {
      const dx = candidate.x - x;
      const dy = candidate.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = candidate;
      }
    }
    return best;
  };

  const updateHorizonFromClientY = (clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const yNorm = Math.max(0.08, Math.min(0.96, (clientY - rect.top) / Math.max(1, rect.height)));
    onChangeHorizonLine({ ...horizonLine, yCenterNorm: yNorm });
  };

  const toNormalizedPt = (clientX: number, clientY: number): { readonly x: number; readonly y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)))
    };
  };

  const handlePointerDown = (e: MouseEvent<HTMLCanvasElement>) => {
    if (maskToolActive && !moonPinMode) {
      const pt = toNormalizedPt(e.clientX, e.clientY);
      if (pt) {
        maskDragStartRef.current = pt;
        setDraftMaskRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
      }
      return;
    }
    if (!horizonToolActive || moonPinMode) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (Math.abs(relY - horizonLine.yCenterNorm) <= 0.14) {
      draggingHorizonRef.current = true;
      updateHorizonFromClientY(e.clientY);
    }
  };

  const handlePointerMove = (e: MouseEvent<HTMLCanvasElement>) => {
    if (maskDragStartRef.current && maskToolActive) {
      const pt = toNormalizedPt(e.clientX, e.clientY);
      if (pt) {
        const s = maskDragStartRef.current;
        setDraftMaskRect({
          x: Math.min(s.x, pt.x),
          y: Math.min(s.y, pt.y),
          w: Math.abs(pt.x - s.x),
          h: Math.abs(pt.y - s.y)
        });
      }
      return;
    }
    if (draggingHorizonRef.current && horizonToolActive) {
      updateHorizonFromClientY(e.clientY);
      return;
    }
    if (moonPinMode || maskToolActive) {
      setHovered(null);
      return;
    }
    const next = findNearestHit(e.clientX, e.clientY);
    setHovered((prev) => {
      if (!prev && !next) return prev;
      if (prev && next && prev.title === next.title && Math.abs(prev.x - next.x) < 1) return prev;
      return next;
    });
  };

  const handlePointerUp = () => {
    if (maskDragStartRef.current && draftMaskRect) {
      if (draftMaskRect.w >= 0.03 && draftMaskRect.h >= 0.03) {
        onAddExcludeRect(draftMaskRect);
      }
      maskDragStartRef.current = null;
      setDraftMaskRect(null);
      return;
    }
    draggingHorizonRef.current = false;
  };

  const handleClick = (e: MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (maskToolActive) return;
    if (moonPinMode) {
      const rect = canvas.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * photoWidth;
      const py = ((e.clientY - rect.top) / Math.max(1, rect.height)) * photoHeight;
      onPickMoonPixel({ x: px, y: py });
      return;
    }
    if (horizonToolActive) return;

    const target = findNearestHit(e.clientX, e.clientY);
    if (!target) return;
    if (target.body) {
      onSelectTarget(buildSearchableFromProjectedBody(target.body));
    } else if (target.dso) {
      onSelectTarget(buildSearchableFromProjectedDso(target.dso));
    } else if (target.star) {
      onSelectTarget(buildSearchableFromProjectedStar(target.star));
    }
  };

  const isClickable =
    !maskToolActive &&
    !moonPinMode &&
    !horizonToolActive &&
    (hovered?.star !== undefined || hovered?.dso !== undefined || hovered?.body !== undefined);

  const cursorClass = maskToolActive
    ? "cursor-crosshair"
    : moonPinMode
      ? "cursor-cell"
      : horizonToolActive
        ? "cursor-ns-resize"
        : isClickable
          ? "cursor-pointer"
          : "cursor-crosshair";

  return (
    <div className="relative flex w-full items-center justify-center overflow-hidden rounded-xl bg-(--skyra-bg-canvas) p-2">
      <div
        ref={frameRef}
        className="relative inline-flex max-h-[min(54vh,500px)] max-w-full overflow-hidden rounded-lg"
      >
        <img
          src={previewUrl}
          alt={photoName}
          draggable={false}
          className="block h-auto max-h-[min(54vh,500px)] w-auto max-w-full select-none object-contain"
        />
        <canvas
          ref={canvasRef}
          onMouseDown={handlePointerDown}
          onMouseMove={handlePointerMove}
          onMouseUp={handlePointerUp}
          onMouseLeave={() => {
            draggingHorizonRef.current = false;
            maskDragStartRef.current = null;
            setDraftMaskRect(null);
            setHovered(null);
          }}
          onClick={handleClick}
          aria-label={`Annotated sky photo: ${photoName}`}
          className={`absolute inset-0 h-full w-full ${cursorClass}`}
        />

        {hovered && (
          <div
            className="pointer-events-none absolute z-10 rounded-lg border border-(--skyra-border-strong) bg-(--skyra-surface-elevated) px-2.5 py-1.5 text-left shadow-lg backdrop-blur-md"
            style={{
              left: `${String(Math.max(8, Math.min(Math.max(8, canvasSize.w - 196), hovered.x + 12)))}px`,
              top: `${String(Math.max(8, hovered.y > canvasSize.h - 64 ? hovered.y - 54 : hovered.y + 12))}px`,
              maxWidth: "190px"
            }}
          >
            <div className="truncate text-[11px] font-semibold text-(--skyra-text-primary)">
              {hovered.title}
            </div>
            <div className="truncate text-[10px] text-(--skyra-text-muted)">{hovered.detail}</div>
            {isClickable && (
              <div className="mt-0.5 text-[10px] text-(--skyra-accent)">
                Click to inspect in Skyra
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
