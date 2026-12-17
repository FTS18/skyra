import {
  CAMERA_SENSOR_PRESETS,
  computeFramingMetrics,
  computeOcularMetrics,
  EYEPIECE_FOCAL_PRESETS_MM,
  FOCAL_LENGTH_PRESETS_MM,
  OCULAR_PRESETS,
  type FramingConfig,
  type PolarScopeAlignment
} from "@skyra/astro-core";
import { HudButton } from "@skyra/ui";
import { Compass } from "lucide-react";

export interface FramingReticleSectionProps {
  readonly framing: FramingConfig;
  readonly polarAlignment: PolarScopeAlignment;
  readonly onChangeFraming: (next: FramingConfig) => void;
  readonly onFitFramingFov: (fovDeg: number) => void;
  readonly onAimAtPole: () => void;
}

export function FramingReticleSection({
  framing,
  polarAlignment,
  onChangeFraming,
  onFitFramingFov,
  onAimAtPole
}: FramingReticleSectionProps) {
  const mode = framing.mode ?? "sensor";
  const sensorMetrics = computeFramingMetrics(
    framing.sensorWidthMm,
    framing.sensorHeightMm,
    framing.focalLengthMm
  );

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
      className="border-t border-(--skyra-border) pt-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          <Compass size={12} strokeWidth={1.5} aria-hidden="true" />
          <span>{mode === "eyepiece" ? "Telescope Ocular" : "Framing Reticle"}</span>
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <HudButton
            variant="dock"
            active={mode === "sensor"}
            onClick={() => {
              onChangeFraming({ ...framing, mode: "sensor", enabled: true });
            }}
            className="min-h-6 px-2 py-0.5 text-[10px]"
          >
            Sensor
          </HudButton>
          <HudButton
            variant="dock"
            active={mode === "eyepiece"}
            onClick={() => {
              onChangeFraming({ ...framing, mode: "eyepiece", enabled: true });
            }}
            className="min-h-6 px-2 py-0.5 text-[10px]"
          >
            Ocular
          </HudButton>
          <HudButton
            variant="dock"
            active={mode === "telrad"}
            onClick={() => {
              onChangeFraming({ ...framing, mode: "telrad", enabled: true });
            }}
            className="min-h-6 px-2 py-0.5 text-[10px]"
          >
            Telrad
          </HudButton>
          <HudButton
            variant="dock"
            active={mode === "polar"}
            onClick={() => {
              onChangeFraming({ ...framing, mode: "polar", enabled: true });
            }}
            className="min-h-6 px-2 py-0.5 text-[10px]"
          >
            Polar
          </HudButton>
          <HudButton
            variant="dock"
            active={framing.enabled}
            onClick={() => {
              onChangeFraming({ ...framing, enabled: !framing.enabled });
            }}
            aria-pressed={framing.enabled}
            className="min-h-6 px-2 py-0.5 text-[10px]"
          >
            {framing.enabled ? "On" : "Off"}
          </HudButton>
        </div>
      </div>

      {mode === "polar" ? (
        <div className="mt-2 space-y-2 rounded-(--skyra-radius-item) border border-(--skyra-border) px-2.5 py-2">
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
            <HudButton
              variant="dock"
              onClick={() => {
                onChangeFraming({ ...framing, mode: "polar", enabled: true });
                onAimAtPole();
              }}
              className="min-h-6 shrink-0 px-2 py-0.5 text-[10px]"
            >
              Aim at Pole
            </HudButton>
          </div>
        </div>
      ) : mode === "telrad" ? (
        <div className="mt-2 space-y-2 rounded-(--skyra-radius-item) border border-(--skyra-border) px-2.5 py-2">
          <div className="flex items-center justify-between">
            <span className="text-(--skyra-text-secondary)">
              Concentric 0.5° · 2.0° · 4.0° Finder Rings
            </span>
            <HudButton
              variant="dock"
              onClick={() => {
                onChangeFraming({ ...framing, mode: "telrad", enabled: true });
                onFitFramingFov(7);
              }}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              Fit 7°
            </HudButton>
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
            <div className="mt-1 flex flex-wrap gap-1">
              {EYEPIECE_FOCAL_PRESETS_MM.map((mm) => (
                <HudButton
                  key={mm}
                  variant="dock"
                  active={eyepieceFocalMm === mm}
                  onClick={() => {
                    onChangeFraming({
                      ...framing,
                      mode: "eyepiece",
                      eyepieceFocalLengthMm: mm,
                      enabled: true
                    });
                  }}
                  className="min-h-6 px-2 py-0.5 text-[10px] tabular-nums"
                >
                  {mm}mm
                </HudButton>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="block">
              <span className="text-[10px] text-(--skyra-text-muted)">Aperture (mm)</span>
              <input
                id="skyra-scope-aperture"
                name="scopeAperture"
                type="number"
                min={20}
                max={2000}
                value={apertureMm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 20) {
                    onChangeFraming({ ...framing, mode: "eyepiece", telescopeApertureMm: val, enabled: true });
                  }
                }}
                className="mt-0.5 w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2 py-1 text-[11px] tabular-nums text-(--skyra-text-primary)"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-(--skyra-text-muted)">Scope FL (mm)</span>
              <input
                id="skyra-scope-fl"
                name="scopeFocalLength"
                type="number"
                min={50}
                max={8000}
                value={scopeFocalMm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 50) {
                    onChangeFraming({ ...framing, mode: "eyepiece", telescopeFocalLengthMm: val, enabled: true });
                  }
                }}
                className="mt-0.5 w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2 py-1 text-[11px] tabular-nums text-(--skyra-text-primary)"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-(--skyra-text-muted)">Eyepiece (mm)</span>
              <input
                id="skyra-eyepiece-fl"
                name="eyepieceFocalLength"
                type="number"
                min={2}
                max={65}
                value={eyepieceFocalMm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 2) {
                    onChangeFraming({ ...framing, mode: "eyepiece", eyepieceFocalLengthMm: val, enabled: true });
                  }
                }}
                className="mt-0.5 w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2 py-1 text-[11px] tabular-nums text-(--skyra-text-primary)"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-(--skyra-text-muted)">Barlow</span>
              {([1, 2, 3] as const).map((factor) => (
                <HudButton
                  key={factor}
                  variant="dock"
                  active={barlowFactor === factor}
                  onClick={() => {
                    onChangeFraming({ ...framing, mode: "eyepiece", barlowFactor: factor, enabled: true });
                  }}
                  className="min-h-6 px-2 py-0.5 text-[10px] tabular-nums"
                >
                  {factor}×
                </HudButton>
              ))}
            </div>
            <HudButton
              variant="dock"
              active={Boolean(framing.telradEnabled)}
              onClick={() => {
                onChangeFraming({ ...framing, telradEnabled: !framing.telradEnabled, enabled: true });
              }}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              + Telrad
            </HudButton>
          </div>

          <div className="flex items-center justify-between rounded-(--skyra-radius-item) bg-(--skyra-surface-hover) px-2.5 py-1.5 tabular-nums">
            <span className="text-(--skyra-text-secondary)">
              {ocularMetrics.magnification.toFixed(0)}× · {ocularMetrics.trueFovDeg.toFixed(2)}° ·{" "}
              {ocularMetrics.exitPupilMm.toFixed(1)}mm
            </span>
            <HudButton
              variant="dock"
              onClick={() => {
                onChangeFraming({ ...framing, mode: "eyepiece", enabled: true });
                onFitFramingFov(Math.max(0.25, ocularMetrics.trueFovDeg * 1.45));
              }}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              View Eyepiece
            </HudButton>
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
            <div className="mt-1 flex flex-wrap gap-1">
              {FOCAL_LENGTH_PRESETS_MM.map((fl) => (
                <HudButton
                  key={fl}
                  variant="dock"
                  active={framing.focalLengthMm === fl}
                  onClick={() => {
                    onChangeFraming({ ...framing, focalLengthMm: fl, enabled: true });
                  }}
                  className="min-h-6 px-2 py-0.5 text-[10px] tabular-nums"
                >
                  {fl}
                </HudButton>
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
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-(--skyra-text-muted)">Mosaic</span>
              {([
                [1, 1, "1×1"],
                [2, 1, "2×1"],
                [2, 2, "2×2"],
                [3, 2, "3×2"]
              ] as const).map(([cols, rows, label]) => {
                const active = (framing.mosaicCols ?? 1) === cols && (framing.mosaicRows ?? 1) === rows;
                return (
                  <HudButton
                    key={label}
                    variant="dock"
                    active={active}
                    onClick={() => {
                      onChangeFraming({
                        ...framing,
                        mode: "sensor",
                        mosaicCols: cols,
                        mosaicRows: rows,
                        enabled: true
                      });
                    }}
                    className="min-h-6 px-2 py-0.5 text-[10px] tabular-nums"
                  >
                    {label}
                  </HudButton>
                );
              })}
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-(--skyra-text-muted)">Ovl</span>
              {([10, 15, 25] as const).map((pct) => (
                <HudButton
                  key={pct}
                  variant="dock"
                  active={(framing.mosaicOverlapPct ?? 15) === pct}
                  onClick={() => {
                    onChangeFraming({ ...framing, mode: "sensor", mosaicOverlapPct: pct, enabled: true });
                  }}
                  className="min-h-6 px-1.5 py-0.5 text-[10px] tabular-nums"
                >
                  {pct}%
                </HudButton>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="block">
              <span className="text-[10px] text-(--skyra-text-muted)">Aperture (mm)</span>
              <input
                id="skyra-scope-aperture"
                name="scopeAperture"
                type="number"
                min={20}
                max={2000}
                value={apertureMm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 20) {
                    onChangeFraming({ ...framing, mode: "eyepiece", telescopeApertureMm: val, enabled: true });
                  }
                }}
                className="mt-0.5 w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2 py-1 text-[11px] tabular-nums text-(--skyra-text-primary)"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-(--skyra-text-muted)">Scope FL (mm)</span>
              <input
                id="skyra-scope-fl"
                name="scopeFocalLength"
                type="number"
                min={50}
                max={8000}
                value={scopeFocalMm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 50) {
                    onChangeFraming({ ...framing, mode: "eyepiece", telescopeFocalLengthMm: val, enabled: true });
                  }
                }}
                className="mt-0.5 w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2 py-1 text-[11px] tabular-nums text-(--skyra-text-primary)"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-(--skyra-text-muted)">Eyepiece (mm)</span>
              <input
                id="skyra-eyepiece-fl"
                name="eyepieceFocalLength"
                type="number"
                min={2}
                max={65}
                value={eyepieceFocalMm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 2) {
                    onChangeFraming({ ...framing, mode: "eyepiece", eyepieceFocalLengthMm: val, enabled: true });
                  }
                }}
                className="mt-0.5 w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2 py-1 text-[11px] tabular-nums text-(--skyra-text-primary)"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-(--skyra-text-muted)">Barlow</span>
              {([1, 2, 3] as const).map((factor) => (
                <HudButton
                  key={factor}
                  variant="dock"
                  active={barlowFactor === factor}
                  onClick={() => {
                    onChangeFraming({ ...framing, mode: "eyepiece", barlowFactor: factor, enabled: true });
                  }}
                  className="min-h-6 px-2 py-0.5 text-[10px] tabular-nums"
                >
                  {factor}×
                </HudButton>
              ))}
            </div>
            <HudButton
              variant="dock"
              active={Boolean(framing.telradEnabled)}
              onClick={() => {
                onChangeFraming({ ...framing, telradEnabled: !framing.telradEnabled, enabled: true });
              }}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              + Telrad
            </HudButton>
          </div>

          <div className="flex items-center justify-between rounded-(--skyra-radius-item) bg-(--skyra-surface-hover) px-2.5 py-1.5 tabular-nums">
            <span className="text-(--skyra-text-secondary)">
              {sensorMetrics.fovWidthDeg.toFixed(1)}° × {sensorMetrics.fovHeightDeg.toFixed(1)}° ·{" "}
              {sensorMetrics.imageScaleArcsecPx.toFixed(2)}&quot;/px
            </span>
            <HudButton
              variant="dock"
              onClick={() => {
                const cols = Math.max(1, framing.mosaicCols ?? 1);
                const rows = Math.max(1, framing.mosaicRows ?? 1);
                const ovl = Math.max(0, Math.min(0.45, (framing.mosaicOverlapPct ?? 15) / 100));
                const totalW = sensorMetrics.fovWidthDeg * (1 + (cols - 1) * (1 - ovl));
                const totalH = sensorMetrics.fovHeightDeg * (1 + (rows - 1) * (1 - ovl));
                onFitFramingFov(Math.max(totalW, totalH) * 1.78);
              }}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              Fit View
            </HudButton>
          </div>
        </div>
      )}
    </section>
  );
}
