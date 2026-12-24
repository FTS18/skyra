import {
  isPointInsidePlate,
  unprojectSkyCoords,
  type AllSkyFrame
} from "@skyra/astro-core";
import { useCallback, useEffect, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { resolveGalleryMediaUrl, type GalleryPlateView } from "../../lib/galleryClient.ts";
import { drawAllSkyMap, getEllipseMetrics } from "./allSkyCanvasDraw.ts";

export interface AllSkyMapClickPayload {
  readonly raDeg: number;
  readonly decDeg: number;
  readonly plates: readonly GalleryPlateView[];
}

export interface AllSkyMapCanvasProps {
  readonly frame: AllSkyFrame;
  readonly plates: readonly GalleryPlateView[];
  readonly unclaimedIds: ReadonlySet<string>;
  readonly showLandmarks: boolean;
  readonly showThumbnails: boolean;
  readonly zoom: number;
  readonly onZoomChange: (zoom: number) => void;
  readonly resetToken: number;
  readonly selectedPlateIds: ReadonlySet<string>;
  readonly onHoverCoord: (coord: { readonly raDeg: number; readonly decDeg: number; readonly lonDeg: number; readonly latDeg: number } | null) => void;
  readonly onHoverPlate: (plate: GalleryPlateView | null) => void;
  readonly onClickSky: (payload: AllSkyMapClickPayload) => void;
}

export function AllSkyMapCanvas({
  frame,
  plates,
  unclaimedIds,
  showLandmarks,
  showThumbnails,
  zoom,
  onZoomChange,
  resetToken,
  selectedPlateIds,
  onHoverCoord,
  onHoverPlate,
  onClickSky
}: AllSkyMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbsRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const failedThumbsRef = useRef<Set<string>>(new Set());
  const dragRef = useRef<{ startX: number; startY: number; panX: number; panY: number; moved: boolean } | null>(null);
  const [size, setSize] = useState({ width: 720, height: 360 });
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoveredPlateId, setHoveredPlateId] = useState<string | null>(null);
  const [thumbTick, setThumbTick] = useState(0);

  useEffect(() => {
    setPan({ x: 0, y: 0 });
  }, [resetToken]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!showThumbnails) return;
    let active = true;
    for (const plate of plates.slice(0, 80)) {
      if (thumbsRef.current.has(plate.id) || failedThumbsRef.current.has(plate.id)) continue;
      const img = new Image();
      img.onload = () => {
        if (!active) return;
        thumbsRef.current.set(plate.id, img);
        setThumbTick((n) => n + 1);
      };
      img.onerror = () => {
        failedThumbsRef.current.add(plate.id);
      };
      img.src = resolveGalleryMediaUrl(plate.thumbUrl);
    }
    return () => {
      active = false;
    };
  }, [plates, showThumbnails]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(size.width * dpr));
    canvas.height = Math.max(1, Math.round(size.height * dpr));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawAllSkyMap(
      ctx,
      { width: size.width, height: size.height, zoom, panX: pan.x, panY: pan.y },
      { frame, plates, unclaimedIds, showLandmarks, showThumbnails, hoveredPlateId, selectedPlateIds, thumbs: thumbsRef.current }
    );
  }, [frame, hoveredPlateId, pan.x, pan.y, plates, selectedPlateIds, showLandmarks, showThumbnails, size.height, size.width, thumbTick, unclaimedIds, zoom]);

  const hitTestSky = useCallback(
    (clientX: number, clientY: number) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return null;
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const m = getEllipseMetrics({ width: size.width, height: size.height, zoom, panX: pan.x, panY: pan.y });
      const nx = (px - m.cx) / m.rx;
      const ny = (m.cy - py) / m.ry;
      const coord = unprojectSkyCoords(nx, ny, frame);
      if (!coord) return null;
      const minHitDeg = Math.max(1.2, 5.5 / zoom);
      const hits = plates
        .filter((p) => isPointInsidePlate(coord.raDeg, coord.decDeg, p, minHitDeg))
        .sort((a, b) => a.fovWDeg * a.fovHDeg - b.fovWDeg * b.fovHDeg);
      return { coord, hits };
    },
    [frame, pan.x, pan.y, plates, size.height, size.width, zoom]
  );

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y, moved: false };
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (drag) {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.hypot(dx, dy) > 4) drag.moved = true;
      if (drag.moved && zoom > 1.01) {
        const m = getEllipseMetrics({ width: size.width, height: size.height, zoom, panX: 0, panY: 0 });
        const limit = Math.max(0.15, (zoom - 1) * 0.65);
        setPan({
          x: Math.max(-limit, Math.min(limit, drag.panX + dx / m.rx)),
          y: Math.max(-limit, Math.min(limit, drag.panY + dy / m.ry))
        });
      }
      return;
    }
    const hit = hitTestSky(e.clientX, e.clientY);
    onHoverCoord(hit?.coord ?? null);
    const topPlate = hit?.hits[0] ?? null;
    setHoveredPlateId(topPlate?.id ?? null);
    onHoverPlate(topPlate);
  };

  const handlePointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.moved) return;
    const hit = hitTestSky(e.clientX, e.clientY);
    if (!hit) return;
    onClickSky({ raDeg: hit.coord.raDeg, decDeg: hit.coord.decDeg, plates: hit.hits });
  };

  const handleWheel = (e: WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
    const next = Math.max(1, Math.min(8, zoom * factor));
    onZoomChange(next);
    if (next <= 1.01) setPan({ x: 0, y: 0 });
  };

  return (
    <div ref={containerRef} className="relative h-64 w-full overflow-hidden rounded-xl border border-(--skyra-border) bg-[#070c18] sm:h-80 lg:h-96">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`All-sky ${frame} Mollweide coverage map showing ${String(plates.length)} community plates`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          dragRef.current = null;
          setHoveredPlateId(null);
          onHoverCoord(null);
          onHoverPlate(null);
        }}
        onWheel={handleWheel}
        className={`block h-full w-full touch-none ${hoveredPlateId ? "cursor-pointer" : zoom > 1.01 ? "cursor-grab" : "cursor-crosshair"}`}
      />
    </div>
  );
}
