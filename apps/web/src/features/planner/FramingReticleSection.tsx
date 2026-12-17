import {
  CAMERA_SENSOR_PRESETS,
  computeFramingMetrics,
  computeOcularMetrics,
  EYEPIECE_FOCAL_PRESETS_MM,
  FOCAL_LENGTH_PRESETS_MM,
  OCULAR_PRESETS,
  type FramingConfig
} from "@skyra/astro-core";
import { HudButton } from "@skyra/ui";
import { Compass } from "lucide-react";

export interface FramingReticleSectionProps {
  readonly framing: FramingConfig;
  readonly onChangeFraming: (next: FramingConfig) => void;
  readonly onFitFramingFov: (fovDeg: number) => void;
}

export function FramingReticleSection({
  framing,
  onChangeFraming,
  onFitFramingFov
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
  const ocularMetrics = computeOcularMetrics(
    apertureMm,
    scopeFocalMm,
    eyepieceFocalMm,
    eyepieceAfovDeg
  );

  return (
    <section
      aria-label="Camera sensor and ocular eyepiece reticle"
      className="border-t border-(--skyra-border) pt-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          <Compass size={12} strokeWidth={1.5} aria-hidden="true" />
          <span>{mode === "eyepiece" ? "Telescope Ocular" : "Framing Reticle"}</span>
        </span>
        <div className="flex items-center gap-1">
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

      {mode === "eyepiece" ? (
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

          <div className="flex items-center justify-between rounded-(--skyra-radius-item) bg-(--skyra-surface-hover) px-2.5 py-1.5 tabular-nums">
            <span className="text-(--skyra-text-secondary)">
              {sensorMetrics.fovWidthDeg.toFixed(1)}° × {sensorMetrics.fovHeightDeg.toFixed(1)}° ·{" "}
              {sensorMetrics.imageScaleArcsecPx.toFixed(2)}&quot;/px
            </span>
            <HudButton
              variant="dock"
              onClick={() => {
                onFitFramingFov(Math.max(sensorMetrics.fovWidthDeg, sensorMetrics.fovHeightDeg) * 1.45);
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
