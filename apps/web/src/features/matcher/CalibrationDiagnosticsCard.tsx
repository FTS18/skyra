import {
  CAMERA_SENSOR_PRESETS,
  computeDistortionDiagnostics,
  computeRealFocalLengthMm,
  type PlateSolveSolution,
  type StarExtractionResult
} from "@skyra/astro-core";
import { Activity, Aperture } from "lucide-react";
import { useMemo, useState } from "react";

export interface CalibrationDiagnosticsCardProps {
  readonly solution: PlateSolveSolution;
  readonly extraction: StarExtractionResult | null;
}

interface SensorOption {
  readonly id: string;
  readonly label: string;
  readonly widthMm: number;
  readonly heightMm: number;
}

const SENSOR_OPTIONS: readonly SensorOption[] = [
  ...CAMERA_SENSOR_PRESETS.map((p) => ({
    id: p.id,
    label: p.label,
    widthMm: p.widthMm,
    heightMm: p.heightMm
  })),
  { id: "one-inch", label: '1" Type (13.2×8.8 mm)', widthMm: 13.2, heightMm: 8.8 },
  { id: "phone-1-13", label: 'Phone 1/1.3" (9.8×7.3 mm)', widthMm: 9.8, heightMm: 7.3 },
  { id: "custom", label: "Custom sensor width", widthMm: 36, heightMm: 24 }
];

export function CalibrationDiagnosticsCard({
  solution,
  extraction
}: CalibrationDiagnosticsCardProps) {
  const [sensorId, setSensorId] = useState("full-frame");
  const [customWidthMm, setCustomWidthMm] = useState("36");

  const distortion = useMemo(
    () => computeDistortionDiagnostics(solution, extraction),
    [extraction, solution]
  );

  const selectedSensor = SENSOR_OPTIONS.find((s) => s.id === sensorId) ?? SENSOR_OPTIONS[0];
  const parsedCustom = Number(customWidthMm);
  const effWidthMm =
    sensorId === "custom"
      ? Number.isFinite(parsedCustom) && parsedCustom > 0
        ? parsedCustom
        : 0
      : (selectedSensor?.widthMm ?? 36);
  const effHeightMm =
    sensorId === "custom"
      ? effWidthMm * (solution.projection.height / Math.max(1, solution.projection.width))
      : (selectedSensor?.heightMm ?? 24);
  const focalInfo = useMemo(
    () => computeRealFocalLengthMm(solution, effWidthMm, effHeightMm),
    [effHeightMm, effWidthMm, solution]
  );

  return (
    <div className="mt-2.5 flex flex-col gap-2 rounded-lg bg-(--skyra-bg-canvas)/45 p-2.5 text-[11px]">
      {distortion && (
        <div>
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
            <span className="flex items-center gap-1">
              <Activity size={11} strokeWidth={1.6} aria-hidden="true" />
              TAN vs {distortion.modelLabel}
            </span>
            <span className="tabular-nums text-(--skyra-text-secondary)">
              {String(distortion.sampleCount)} pairs
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-center tabular-nums">
            <div className="rounded-md bg-(--skyra-surface-hover)/25 px-1.5 py-1">
              <div className="text-[11px] text-(--skyra-text-muted)">TAN RMS</div>
              <div className="font-semibold text-(--skyra-warning-text)">{distortion.tanRmsPx.toFixed(2)}px</div>
            </div>
            <div className="rounded-md bg-(--skyra-surface-hover)/25 px-1.5 py-1">
              <div className="text-[11px] text-(--skyra-text-muted)">Fit RMS</div>
              <div className="font-semibold text-(--skyra-success-text)">{distortion.modelRmsPx.toFixed(2)}px</div>
            </div>
            <div className="rounded-md bg-(--skyra-surface-hover)/25 px-1.5 py-1">
              <div className="text-[11px] text-(--skyra-text-muted)">Improved</div>
              <div className="font-semibold text-(--skyra-accent)">
                {distortion.improvementPct >= 0.5 ? `-${distortion.improvementPct.toFixed(0)}%` : "0%"}
              </div>
            </div>
          </div>
        </div>
      )}

      <div>
        <label
          htmlFor="skyra-sensor-preset"
          className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)"
        >
          <Aperture size={11} strokeWidth={1.6} aria-hidden="true" />
          Real Focal Length (Sensor)
        </label>
        <div className="flex items-center gap-1.5">
          <select
            id="skyra-sensor-preset"
            value={sensorId}
            onChange={(e) => {
              setSensorId(e.target.value);
            }}
            className="min-w-0 flex-1 rounded-md bg-(--skyra-surface-hover)/45 px-2 py-1 text-[11px] text-(--skyra-text-primary) outline-none focus-visible:ring-1 focus-visible:ring-(--skyra-focus-ring)"
          >
            {SENSOR_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-(--skyra-bg-surface) text-(--skyra-text-primary)">
                {opt.label}
              </option>
            ))}
          </select>
          {sensorId === "custom" && (
            <input
              type="number"
              min="1"
              max="200"
              step="0.1"
              aria-label="Custom sensor width in millimeters"
              value={customWidthMm}
              onChange={(e) => {
                setCustomWidthMm(e.target.value);
              }}
              className="w-16 rounded-md bg-(--skyra-surface-hover)/45 px-1.5 py-1 text-right text-[11px] tabular-nums text-(--skyra-text-primary) outline-none focus-visible:ring-1 focus-visible:ring-(--skyra-focus-ring)"
            />
          )}
        </div>
        {focalInfo && (
          <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums text-(--skyra-text-secondary)">
            <span>Lens: {focalInfo.focalLengthMm.toFixed(1)} mm</span>
            <span>Pitch: {focalInfo.pixelPitchUm.toFixed(2)} µm/px</span>
          </div>
        )}
      </div>
    </div>
  );
}
