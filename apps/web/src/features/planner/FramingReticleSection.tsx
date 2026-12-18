import {
  CAMERA_SENSOR_PRESETS,
  computeFramingMetrics,
  computeOcularMetrics,
  estimateBortleSubExposure,
  EYEPIECE_FOCAL_PRESETS_MM,
  FOCAL_LENGTH_PRESETS_MM,
  OCULAR_PRESETS,
  parseAngularSizeArcmin,
  type FramingConfig,
  type PolarScopeAlignment
} from "@skyra/astro-core";
import { Compass } from "lucide-react";
import { useEffect, useState } from "react";

function chipClass(active: boolean): string {
  return `min-h-6 rounded-(--skyra-radius-item) px-2 py-0.5 text-[10px] font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
    active
      ? "bg-sky-400/20 text-(--skyra-text-primary)"
      : "bg-(--skyra-surface-hover)/40 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover)/75 hover:text-(--skyra-text-primary)"
  }`;
}

interface NumericFieldProps {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly onCommit: (next: number) => void;
}

function NumericField({ id, name, label, value, min, max, onCommit }: NumericFieldProps) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [focused, value]);

  return (
    <label className="block">
      <span className="text-[10px] text-(--skyra-text-muted)">{label}</span>
      <input
        id={id}
        name={name}
        type="number"
        min={min}
        max={max}
        value={draft}
        onFocus={() => {
          setFocused(true);
        }}
        onChange={(e) => {
          const nextDraft = e.target.value;
          setDraft(nextDraft);
          if (nextDraft.trim() === "") return;
          const parsed = Number(nextDraft);
          if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
            onCommit(parsed);
          }
        }}
        onBlur={() => {
          setFocused(false);
          const parsed = Number(draft);
          if (!Number.isFinite(parsed) || draft.trim() === "") {
            setDraft(String(value));
            return;
          }
          const clamped = Math.max(min, Math.min(max, Math.round(parsed)));
          setDraft(String(clamped));
          if (clamped !== value) {
            onCommit(clamped);
          }
        }}
        className="mt-0.5 w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2 py-1 text-[11px] tabular-nums text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
      />
    </label>
  );
}

export interface FramingReticleSectionProps {
  readonly framing: FramingConfig;
  readonly polarAlignment: PolarScopeAlignment;
  readonly bortleClass?: number;
  readonly selectedTargetName?: string;
  readonly selectedTargetAngularSize?: string;
  readonly onChangeFraming: (next: FramingConfig) => void;
  readonly onFitFramingFov: (fovDeg: number) => void;
  readonly onAimAtPole: () => void;
}

export function FramingReticleSection({
  framing,
  polarAlignment,
  bortleClass = 5,
  selectedTargetName,
  selectedTargetAngularSize,
  onChangeFraming,
  onFitFramingFov,
  onAimAtPole
}: FramingReticleSectionProps) {
  const mode = framing.mode ?? "sensor";
  const activePreset = CAMERA_SENSOR_PRESETS.find((p) => p.id === framing.sensorId);
  const sensorMetrics = computeFramingMetrics(
    framing.sensorWidthMm,
    framing.sensorHeightMm,
    framing.focalLengthMm,
    activePreset?.pixelSizeUm ?? 3.76
  );
  const parsedSize = parseAngularSizeArcmin(selectedTargetAngularSize);
  const cols = Math.max(1, framing.mosaicCols ?? 1);
  const rows = Math.max(1, framing.mosaicRows ?? 1);
  const ovl = Math.max(0, Math.min(0.45, (framing.mosaicOverlapPct ?? 15) / 100));
  const totalSensorWidthDeg = sensorMetrics.fovWidthDeg * (1 + (cols - 1) * (1 - ovl));
  const targetWidthCoveragePct = parsedSize
    ? Math.round((parsedSize.maxArcmin / 60 / Math.max(0.05, totalSensorWidthDeg)) * 100)
    : null;
  const subExposure = estimateBortleSubExposure({
    bortleClass,
    focalLengthMm: framing.focalLengthMm,
    apertureMm: framing.apertureMm ?? Math.max(25, Math.round(framing.focalLengthMm / 5)),
    pixelSizeUm: activePreset?.pixelSizeUm ?? 3.76
  });

  const apertureMm = framing.telescopeApertureMm ?? 200;
  const scopeFocalMm = framing.telescopeFocalLengthMm ?? 1200;
  const eyepieceFocalMm = framing.eyepieceFocalLengthMm ?? 25;
  const eyepieceAfovDeg = framing.eyepieceAfovDeg ?? 52;
  const barlowFactor = framing.barlowFactor ?? 1;
  const ocularMetrics = computeOcularMetrics(
    apertureMm,
    scopeFocalMm,
    eyepieceFocalMm,
    eyepieceAfovDeg,
    barlowFactor
  );

  return (
    <section
      aria-label="Camera sensor and ocular eyepiece reticle"
      className="space-y-2.5"
    >
      <div className="space-y-2">
        <span className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          <Compass size={12} strokeWidth={1.5} aria-hidden="true" />
          <span>{mode === "eyepiece" ? "Telescope Ocular" : "Framing Reticle"}</span>
        </span>
        <div
          role="group"
          aria-label="Reticle mode"
          className="grid grid-cols-5 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5"
        >
          {(
            [
              ["sensor", "Sensor"],
              ["eyepiece", "Ocular"],
              ["telrad", "Telrad"],
              ["polar", "Polar"]
            ] as const
          ).map(([id, label]) => {
            const active = framing.enabled && mode === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                data-tip={
                  id === "sensor"
                    ? "Camera sensor FOV & mosaic framing box"
                    : id === "eyepiece"
                      ? "Telescope + eyepiece true FOV circle"
                      : id === "telrad"
                        ? "Telrad 0.5° / 2° / 4° reflex finder rings"
                        : "Polar scope reticle with Polaris clock position"
                }
                onClick={() => {
                  onChangeFraming({ ...framing, mode: id, enabled: true });
                }}
                className={`min-h-6 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
                  active
                    ? "bg-sky-400/18 text-(--skyra-text-primary)"
                    : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                }`}
              >
                {label}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={!framing.enabled}
            onClick={() => {
              onChangeFraming({ ...framing, enabled: !framing.enabled });
            }}
            className={`min-h-6 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
              !framing.enabled
                ? "bg-sky-400/18 text-(--skyra-text-primary)"
                : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
            }`}
          >
            Off
          </button>
        </div>
      </div>

      {mode === "polar" ? (
        <div className="mt-2 space-y-2 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/30 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="font-medium text-(--skyra-text-primary)">
                {polarAlignment.poleName} ({polarAlignment.hemisphere === "north" ? "NCP" : "SCP"})
              </p>
              <p className="text-[10px] tabular-nums text-(--skyra-text-muted)">
                HA {polarAlignment.starHourAngleHours.toFixed(2)}h · Clock{" "}
                {polarAlignment.clockHours.toFixed(1)}h · Alt{" "}
                {polarAlignment.poleAltitudeDeg.toFixed(1)}°
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onChangeFraming({ ...framing, mode: "polar", enabled: true });
                onAimAtPole();
              }}
              data-tip="Slew sky view directly to the celestial pole"
              className={`shrink-0 ${chipClass(false)} bg-(--skyra-surface-hover)/70 text-(--skyra-text-primary)`}
            >
              Aim at Pole
            </button>
          </div>
        </div>
      ) : mode === "telrad" ? (
        <div className="mt-2 space-y-2 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/30 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-(--skyra-text-secondary)">
              Concentric 0.5° · 2.0° · 4.0° Finder Rings
            </span>
            <button
              type="button"
              onClick={() => {
                onChangeFraming({ ...framing, mode: "telrad", enabled: true });
                onFitFramingFov(7);
              }}
              className={`shrink-0 ${chipClass(false)} bg-(--skyra-surface-hover)/70 text-(--skyra-text-primary)`}
            >
              Fit 7°
            </button>
          </div>
        </div>
      ) : mode === "eyepiece" ? (
        <div className="mt-2 space-y-2.5">
          <label className="block">
            <span className="text-[10px] text-(--skyra-text-muted)">Telescope Setup</span>
            <select
              value={framing.ocularPresetId ?? OCULAR_PRESETS[0]?.id ?? "dob8-25mm"}
              onChange={(e) => {
                const preset = OCULAR_PRESETS.find((p) => p.id === e.target.value);
                if (!preset) return;
                onChangeFraming({
                  ...framing,
                  mode: "eyepiece",
                  ocularPresetId: preset.id,
                  telescopeApertureMm: preset.apertureMm,
                  telescopeFocalLengthMm: preset.scopeFocalMm,
                  eyepieceFocalLengthMm: preset.eyepieceFocalMm,
                  eyepieceAfovDeg: preset.eyepieceAfovDeg,
                  enabled: true
                });
              }}
              className="mt-1 w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2.5 py-1.5 text-xs text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
            >
              {OCULAR_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>

          <div>
            <div className="flex items-center justify-between text-[10px] text-(--skyra-text-muted)">
              <span>Eyepiece Focal Length</span>
              <span className="tabular-nums text-(--skyra-text-primary)">{eyepieceFocalMm} mm</span>
            </div>
            <div className="mt-1 grid grid-cols-7 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5">
              {EYEPIECE_FOCAL_PRESETS_MM.map((mm) => (
                <button
                  key={mm}
                  type="button"
                  aria-pressed={eyepieceFocalMm === mm}
                  onClick={() => {
                    onChangeFraming({
                      ...framing,
                      mode: "eyepiece",
                      eyepieceFocalLengthMm: mm,
                      enabled: true
                    });
                  }}
                  className={`min-h-6 rounded px-1 py-0.5 text-[10px] font-medium tabular-nums transition-colors ${
                    eyepieceFocalMm === mm
                      ? "bg-sky-400/18 text-(--skyra-text-primary)"
                      : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                  }`}
                >
                  {mm}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <NumericField
              id="skyra-scope-aperture"
              name="scopeAperture"
              label="Aperture (mm)"
              value={apertureMm}
              min={20}
              max={2000}
              onCommit={(val) => {
                onChangeFraming({ ...framing, mode: "eyepiece", telescopeApertureMm: val, enabled: true });
              }}
            />
            <NumericField
              id="skyra-scope-fl"
              name="scopeFocalLength"
              label="Scope FL (mm)"
              value={scopeFocalMm}
              min={50}
              max={8000}
              onCommit={(val) => {
                onChangeFraming({ ...framing, mode: "eyepiece", telescopeFocalLengthMm: val, enabled: true });
              }}
            />
            <NumericField
              id="skyra-eyepiece-fl"
              name="eyepieceFocalLength"
              label="Eyepiece (mm)"
              value={eyepieceFocalMm}
              min={2}
              max={65}
              onCommit={(val) => {
                onChangeFraming({ ...framing, mode: "eyepiece", eyepieceFocalLengthMm: val, enabled: true });
              }}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-(--skyra-text-muted)">Barlow</span>
              <div className="grid grid-cols-3 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5">
                {([1, 2, 3] as const).map((factor) => (
                  <button
                    key={factor}
                    type="button"
                    aria-pressed={barlowFactor === factor}
                    onClick={() => {
                      onChangeFraming({ ...framing, mode: "eyepiece", barlowFactor: factor, enabled: true });
                    }}
                    className={`min-h-6 rounded px-2 py-0.5 text-[10px] font-medium tabular-nums transition-colors ${
                      barlowFactor === factor
                        ? "bg-sky-400/18 text-(--skyra-text-primary)"
                        : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                    }`}
                  >
                    {factor}×
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              aria-pressed={Boolean(framing.telradEnabled)}
              data-tip="Overlay Telrad 0.5° / 2° / 4° finder rings"
              onClick={() => {
                onChangeFraming({ ...framing, telradEnabled: !framing.telradEnabled, enabled: true });
              }}
              className={chipClass(Boolean(framing.telradEnabled))}
            >
              + Telrad
            </button>
          </div>

          <div className="flex items-center justify-between rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/35 px-2.5 py-1.5 tabular-nums">
            <span className="text-(--skyra-text-secondary)">
              {ocularMetrics.magnification.toFixed(0)}× · {ocularMetrics.trueFovDeg.toFixed(2)}° ·{" "}
              {ocularMetrics.exitPupilMm.toFixed(1)}mm
            </span>
            <button
              type="button"
              onClick={() => {
                onChangeFraming({ ...framing, mode: "eyepiece", enabled: true });
                onFitFramingFov(Math.max(0.25, ocularMetrics.trueFovDeg * 1.45));
              }}
              className={`${chipClass(false)} bg-(--skyra-surface-hover)/70 text-(--skyra-text-primary)`}
            >
              View Eyepiece
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-2.5">
          <label className="block">
            <span className="text-[10px] text-(--skyra-text-muted)">Sensor Size</span>
            <select
              id="skyra-sensor-preset"
              name="sensorPreset"
              value={framing.sensorId}
              onChange={(e) => {
                const preset = CAMERA_SENSOR_PRESETS.find((p) => p.id === e.target.value);
                if (!preset) return;
                onChangeFraming({
                  ...framing,
                  sensorId: preset.id,
                  sensorWidthMm: preset.widthMm,
                  sensorHeightMm: preset.heightMm,
                  enabled: true
                });
              }}
              className="mt-1 w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2.5 py-1.5 text-xs text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
            >
              {CAMERA_SENSOR_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>

          <div>
            <div className="flex items-center justify-between text-[10px] text-(--skyra-text-muted)">
              <span>Focal Length</span>
              <span className="tabular-nums text-(--skyra-text-primary)">
                {framing.focalLengthMm} mm
              </span>
            </div>
            <div className="mt-1 grid grid-cols-7 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5">
              {FOCAL_LENGTH_PRESETS_MM.map((fl) => (
                <button
                  key={fl}
                  type="button"
                  aria-pressed={framing.focalLengthMm === fl}
                  onClick={() => {
                    onChangeFraming({ ...framing, focalLengthMm: fl, enabled: true });
                  }}
                  className={`min-h-6 rounded px-1 py-0.5 text-[10px] font-medium tabular-nums transition-colors ${
                    framing.focalLengthMm === fl
                      ? "bg-sky-400/18 text-(--skyra-text-primary)"
                      : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                  }`}
                >
                  {fl}
                </button>
              ))}
            </div>
          </div>

          <label className="block">
            <div className="flex items-center justify-between text-[10px] text-(--skyra-text-muted)">
              <span>Sensor Rotation</span>
              <span className="tabular-nums text-(--skyra-text-primary)">{framing.rotationDeg}°</span>
            </div>
            <input
              id="skyra-sensor-rotation"
              name="sensorRotation"
              type="range"
              min={-90}
              max={90}
              step={5}
              value={framing.rotationDeg}
              onChange={(e) => {
                onChangeFraming({ ...framing, rotationDeg: Number(e.target.value) });
              }}
              className="mt-1 w-full accent-sky-400"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span
                data-tip="Subdivide framing rectangle into multi-panel astrophotography grid"
                className="text-[10px] text-(--skyra-text-muted)"
              >
                Mosaic
              </span>
              <div className="grid grid-cols-4 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5">
                {([
                  [1, 1, "1×1"],
                  [2, 1, "2×1"],
                  [2, 2, "2×2"],
                  [3, 2, "3×2"]
                ] as const).map(([cols, rows, label]) => {
                  const active = (framing.mosaicCols ?? 1) === cols && (framing.mosaicRows ?? 1) === rows;
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        onChangeFraming({
                          ...framing,
                          mode: "sensor",
                          mosaicCols: cols,
                          mosaicRows: rows,
                          enabled: true
                        });
                      }}
                      className={`min-h-6 rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums transition-colors ${
                        active
                          ? "bg-sky-400/18 text-(--skyra-text-primary)"
                          : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                data-tip="Percentage overlap between adjacent mosaic panels"
                className="text-[10px] text-(--skyra-text-muted)"
              >
                Ovl
              </span>
              <div className="grid grid-cols-3 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5">
                {([10, 15, 25] as const).map((pct) => {
                  const active = (framing.mosaicOverlapPct ?? 15) === pct;
                  return (
                    <button
                      key={pct}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        onChangeFraming({ ...framing, mode: "sensor", mosaicOverlapPct: pct, enabled: true });
                      }}
                      className={`min-h-6 rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums transition-colors ${
                        active
                          ? "bg-sky-400/18 text-(--skyra-text-primary)"
                          : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                      }`}
                    >
                      {pct}%
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex items-end justify-between gap-2">
            <div className="w-28">
              <NumericField
                id="skyra-sensor-fl"
                name="sensorFocalLength"
                label="Custom FL (mm)"
                value={framing.focalLengthMm}
                min={10}
                max={8000}
                onCommit={(val) => {
                  onChangeFraming({ ...framing, mode: "sensor", focalLengthMm: val, enabled: true });
                }}
              />
            </div>
            <button
              type="button"
              aria-pressed={Boolean(framing.telradEnabled)}
              data-tip="Overlay Telrad 0.5° / 2° / 4° finder rings"
              onClick={() => {
                onChangeFraming({ ...framing, mode: "sensor", telradEnabled: !framing.telradEnabled, enabled: true });
              }}
              className={`mt-4 min-h-7 shrink-0 px-2.5 py-1 ${chipClass(Boolean(framing.telradEnabled))}`}
            >
              + Telrad
            </button>
          </div>

          <div className="flex items-center justify-between rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/35 px-2.5 py-1.5 tabular-nums">
            <span className="text-(--skyra-text-secondary)">
              {sensorMetrics.fovWidthDeg.toFixed(1)}° × {sensorMetrics.fovHeightDeg.toFixed(1)}° ·{" "}
              {sensorMetrics.imageScaleArcsecPx.toFixed(2)}&quot;/px
            </span>
            <button
              type="button"
              onClick={() => {
                const totalW = sensorMetrics.fovWidthDeg * (1 + (cols - 1) * (1 - ovl));
                const totalH = sensorMetrics.fovHeightDeg * (1 + (rows - 1) * (1 - ovl));
                onFitFramingFov(Math.max(totalW, totalH) * 1.78);
              }}
              data-tip="Zoom sky FOV to fit current framing rectangle"
              className={`${chipClass(false)} bg-(--skyra-surface-hover)/70 text-(--skyra-text-primary)`}
            >
              Fit View
            </button>
          </div>

          {selectedTargetName && targetWidthCoveragePct !== null && (
            <div className="flex items-center justify-between rounded-(--skyra-radius-item) bg-sky-500/10 px-2.5 py-1 text-[10px] text-sky-200 tabular-nums">
              <span className="truncate">{selectedTargetName} coverage</span>
              <span className="shrink-0 font-medium">
                {targetWidthCoveragePct > 100
                  ? `${String(targetWidthCoveragePct)}% (exceeds frame)`
                  : `${String(targetWidthCoveragePct)}% of sensor`}
              </span>
            </div>
          )}

          <div className="space-y-1.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/25 px-2.5 py-2">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span
                data-tip="Optics focal ratio & sky-fog limited sub-exposure guide for current Bortle class"
                className="text-(--skyra-text-muted)"
              >
                f-Ratio · B{String(bortleClass)} Sub Guide
              </span>
              <div className="flex items-center gap-0.5 rounded bg-(--skyra-surface-hover)/45 p-0.5 tabular-nums">
                {([2.8, 4, 5, 6.5, 8] as const).map((ratio) => {
                  const active = Math.abs(subExposure.fRatio - ratio) < 0.35;
                  return (
                    <button
                      key={ratio}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        onChangeFraming({
                          ...framing,
                          mode: "sensor",
                          apertureMm: Math.max(20, Math.round(framing.focalLengthMm / ratio))
                        });
                      }}
                      className={`rounded px-1.5 py-0.5 text-[9.5px] font-medium transition-colors ${
                        active
                          ? "bg-sky-400/20 text-(--skyra-text-primary)"
                          : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                      }`}
                    >
                      f/{ratio}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center justify-between text-[10px] tabular-nums text-(--skyra-text-secondary)">
              <span>RGB: {subExposure.broadbandMinSec}–{subExposure.broadbandMaxSec}s</span>
              <span>Ha/OIII: {subExposure.narrowbandMinSec}–{subExposure.narrowbandMaxSec}s</span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
