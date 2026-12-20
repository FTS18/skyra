import type { CartesianVec3 } from "@skyra/astro-core";
import { Ruler, X } from "lucide-react";
import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";

export interface AngularRulerOverlayProps {
  readonly active: boolean;
  readonly onExit: () => void;
  readonly unprojectClientPointToEq: (clientX: number, clientY: number) => CartesianVec3 | null;
}

interface RulerMeasurement {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly sepDeg: number;
  readonly paDeg: number | null;
}

function computeSeparationAndPa(
  start: CartesianVec3,
  end: CartesianVec3
): { readonly sepDeg: number; readonly paDeg: number | null } {
  const dot = Math.max(-1, Math.min(1, start.x * end.x + start.y * end.y + start.z * end.z));
  const sepDeg = (Math.acos(dot) * 180) / Math.PI;
  if (sepDeg < 0.01) return { sepDeg: 0, paDeg: null };

  // Project Celestial North (+Y) and East (+Y x start) onto the tangent plane at start.
  const nDot = start.y;
  const nx = -nDot * start.x;
  const ny = 1 - nDot * start.y;
  const nz = -nDot * start.z;
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen < 1e-4) return { sepDeg, paDeg: null };
  const north = { x: nx / nLen, y: ny / nLen, z: nz / nLen };
  const ex = north.y * start.z - north.z * start.y;
  const ey = north.z * start.x - north.x * start.z;
  const ez = north.x * start.y - north.y * start.x;
  const eLen = Math.hypot(ex, ey, ez) || 1;
  const east = { x: ex / eLen, y: ey / eLen, z: ez / eLen };

  const dx = end.x - dot * start.x;
  const dy = end.y - dot * start.y;
  const dz = end.z - dot * start.z;
  const northComp = dx * north.x + dy * north.y + dz * north.z;
  const eastComp = dx * east.x + dy * east.y + dz * east.z;
  const paDeg = ((Math.atan2(eastComp, northComp) * 180) / Math.PI + 360) % 360;
  return { sepDeg, paDeg };
}

function formatAngularSeparation(deg: number): string {
  if (deg >= 1) {
    const whole = Math.floor(deg);
    const arcmin = Math.round((deg - whole) * 60);
    return `${deg.toFixed(2)}° (${String(whole)}° ${String(arcmin).padStart(2, "0")}')`;
  }
  const arcminTotal = deg * 60;
  const wholeM = Math.floor(arcminTotal);
  const arcsec = Math.round((arcminTotal - wholeM) * 60);
  return `${String(wholeM)}' ${String(arcsec).padStart(2, "0")}"`;
}

/**
 * Interactive angular separation & position-angle ruler activated via M key or Shift+Drag.
 */
export function AngularRulerOverlay({
  active,
  onExit,
  unprojectClientPointToEq
}: AngularRulerOverlayProps) {
  const [dragging, setDragging] = useState(false);
  const [startEq, setStartEq] = useState<CartesianVec3 | null>(null);
  const [measurement, setMeasurement] = useState<RulerMeasurement | null>(null);

  useEffect(() => {
    if (!active) {
      setDragging(false);
      setStartEq(null);
      setMeasurement(null);
    }
  }, [active]);

  // Allow instant Shift+Drag measuring directly on the sky canvas without entering M mode.
  useEffect(() => {
    let shiftStart: { readonly x: number; readonly y: number; readonly eq: CartesianVec3 } | null = null;

    const onPointerDown = (e: PointerEvent) => {
      if (active || !e.shiftKey || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target || target.tagName !== "CANVAS") return;
      const eq = unprojectClientPointToEq(e.clientX, e.clientY);
      if (!eq) return;
      e.stopPropagation();
      e.preventDefault();
      shiftStart = { x: e.clientX, y: e.clientY, eq };
      setStartEq(eq);
      setDragging(true);
      setMeasurement({ x1: e.clientX, y1: e.clientY, x2: e.clientX, y2: e.clientY, sepDeg: 0, paDeg: null });
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!shiftStart) return;
      const eq = unprojectClientPointToEq(e.clientX, e.clientY);
      if (!eq) return;
      const { sepDeg, paDeg } = computeSeparationAndPa(shiftStart.eq, eq);
      setMeasurement({
        x1: shiftStart.x,
        y1: shiftStart.y,
        x2: e.clientX,
        y2: e.clientY,
        sepDeg,
        paDeg
      });
    };

    const onPointerUp = () => {
      if (!shiftStart) return;
      shiftStart = null;
      setDragging(false);
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerUp, true);
    };
  }, [active, unprojectClientPointToEq]);

  const handleModeDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!active) return;
    const eq = unprojectClientPointToEq(e.clientX, e.clientY);
    if (!eq) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setStartEq(eq);
    setDragging(true);
    setMeasurement({ x1: e.clientX, y1: e.clientY, x2: e.clientX, y2: e.clientY, sepDeg: 0, paDeg: null });
  };

  const handleModeMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!active || !dragging || !startEq || !measurement) return;
    const eq = unprojectClientPointToEq(e.clientX, e.clientY);
    if (!eq) return;
    const { sepDeg, paDeg } = computeSeparationAndPa(startEq, eq);
    setMeasurement({ ...measurement, x2: e.clientX, y2: e.clientY, sepDeg, paDeg });
  };

  const handleModeUp = () => {
    setDragging(false);
  };

  if (!active && !measurement) return null;

  const midX = measurement ? (measurement.x1 + measurement.x2) * 0.5 : 0;
  const midY = measurement ? (measurement.y1 + measurement.y2) * 0.5 : 0;

  return (
    <div
      onPointerDown={handleModeDown}
      onPointerMove={handleModeMove}
      onPointerUp={handleModeUp}
      className={`fixed inset-0 z-15 ${active ? "cursor-crosshair" : "pointer-events-none"}`}
    >
      {measurement && (
        <svg className="pointer-events-none h-full w-full">
          <line
            x1={measurement.x1}
            y1={measurement.y1}
            x2={measurement.x2}
            y2={measurement.y2}
            stroke="#7dd3fc"
            strokeWidth="1.75"
            strokeDasharray="6 4"
          />
          <circle cx={measurement.x1} cy={measurement.y1} r="4.5" fill="#0f172a" stroke="#7dd3fc" strokeWidth="1.8" />
          <circle cx={measurement.x2} cy={measurement.y2} r="4.5" fill="#7dd3fc" />
        </svg>
      )}

      {measurement && measurement.sepDeg >= 0.01 && (
        <div
          style={{
            left: `${String(Math.max(16, Math.min(window.innerWidth - 220, midX + 12)))}px`,
            top: `${String(Math.max(64, Math.min(window.innerHeight - 96, midY - 22)))}px`
          }}
          className="pointer-events-auto fixed flex items-center gap-2 rounded-full border border-(--skyra-border-strong) bg-(--skyra-surface-elevated) px-3 py-1 text-[11px] font-medium tabular-nums text-(--skyra-text-primary) shadow-lg backdrop-blur-md"
        >
          <Ruler size={12} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />
          <span>{formatAngularSeparation(measurement.sepDeg)}</span>
          {measurement.paDeg !== null && (
            <span className="text-(--skyra-text-muted)">PA {measurement.paDeg.toFixed(0)}°</span>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMeasurement(null);
              if (active) onExit();
            }}
            aria-label="Clear angular measurement"
            className="rounded-full p-0.5 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
          >
            <X size={11} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>
      )}

      {active && (
        <div className="pointer-events-auto fixed top-16 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-(--skyra-border) bg-(--skyra-surface-elevated) px-3 py-1 text-[11px] text-(--skyra-text-secondary) shadow-md backdrop-blur-md">
          <Ruler size={12} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />
          <span>Measure mode: drag between two stars · Esc / M to exit</span>
        </div>
      )}
    </div>
  );
}
