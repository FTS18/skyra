import { useEffect, useState } from "react";

export type ThermalTheme = "purple" | "yellow";

export interface RetroThermalOverlayProps {
  readonly theme: ThermalTheme;
  readonly subtle?: boolean;
}

const THERMAL_STYLES: Record<
  ThermalTheme,
  {
    readonly mesh: string;
    readonly colorWash: string;
    readonly scanAndVignette: string;
    readonly grainOpacity: string;
  }
> = {
  purple: {
    mesh: [
      "radial-gradient(ellipse 68% 60% at 18% 22%, rgba(168, 85, 247, 0.56) 0%, transparent 66%)",
      "radial-gradient(ellipse 72% 64% at 84% 78%, rgba(76, 29, 149, 0.66) 0%, transparent 68%)",
      "radial-gradient(ellipse 52% 44% at 62% 28%, rgba(217, 70, 140, 0.32) 0%, transparent 64%)",
      "linear-gradient(145deg, rgba(24, 10, 46, 0.66) 0%, rgba(56, 20, 92, 0.42) 52%, rgba(14, 8, 28, 0.72) 100%)"
    ].join(", "),
    colorWash:
      "linear-gradient(135deg, rgba(139, 92, 246, 0.52) 0%, rgba(192, 132, 252, 0.3) 48%, rgba(46, 16, 101, 0.6) 100%)",
    scanAndVignette:
      "radial-gradient(ellipse at center, rgba(168, 85, 247, 0.1) 0%, transparent 48%, rgba(8, 3, 18, 0.8) 100%), repeating-linear-gradient(0deg, rgba(8, 2, 18, 0.22) 0px, rgba(8, 2, 18, 0.22) 1px, transparent 1px, transparent 3px)",
    grainOpacity: "opacity-45"
  },
  yellow: {
    mesh: [
      "radial-gradient(ellipse 68% 58% at 78% 20%, rgba(80, 200, 120, 0.58) 0%, transparent 66%)",
      "radial-gradient(ellipse 70% 62% at 22% 82%, rgba(16, 185, 129, 0.52) 0%, transparent 68%)",
      "radial-gradient(ellipse 54% 48% at 38% 36%, rgba(167, 243, 208, 0.38) 0%, transparent 64%)",
      "linear-gradient(145deg, rgba(5, 150, 105, 0.38) 0%, rgba(80, 200, 120, 0.26) 50%, rgba(6, 78, 59, 0.56) 100%)"
    ].join(", "),
    colorWash:
      "linear-gradient(135deg, rgba(80, 200, 120, 0.54) 0%, rgba(16, 185, 129, 0.34) 52%, rgba(6, 95, 70, 0.48) 100%)",
    scanAndVignette:
      "radial-gradient(ellipse at center, rgba(167, 243, 208, 0.12) 0%, transparent 52%, rgba(4, 32, 22, 0.72) 100%), repeating-linear-gradient(0deg, rgba(4, 28, 18, 0.22) 0px, rgba(4, 28, 18, 0.22) 1px, transparent 1px, transparent 3px)",
    grainOpacity: "opacity-45"
  }
};

let cachedGrainDataUrl = "";

function getBakedGrainUrl(): string {
  if (cachedGrainDataUrl) return cachedGrainDataUrl;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.floor(Math.random() * 255);
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 90;
  }
  ctx.putImageData(img, 0, 0);
  cachedGrainDataUrl = `url("${canvas.toDataURL("image/png")}")`;
  return cachedGrainDataUrl;
}

export function RetroThermalOverlay({ theme, subtle = false }: RetroThermalOverlayProps) {
  const styles = THERMAL_STYLES[theme];
  const [grainUrl, setGrainUrl] = useState(cachedGrainDataUrl);

  useEffect(() => {
    if (!grainUrl) {
      setGrainUrl(getBakedGrainUrl());
    }
  }, [grainUrl]);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-300 ${
        subtle ? "opacity-16" : "opacity-100"
      }`}
    >
      <div
        style={{ backgroundImage: styles.colorWash }}
        className="absolute inset-0 mix-blend-color"
      />
      <div
        style={{ backgroundImage: styles.mesh }}
        className="absolute inset-0 opacity-75 mix-blend-soft-light"
      />
      <div
        style={{ backgroundImage: styles.scanAndVignette }}
        className="absolute inset-0"
      />
      <div
        style={{
          backgroundImage:
            "linear-gradient(90deg, rgba(6,4,10,0.45) 0%, transparent 14%, transparent 86%, rgba(6,4,10,0.45) 100%)"
        }}
        className="absolute inset-0"
      />
      {grainUrl && (
        <div
          style={{ backgroundImage: grainUrl, backgroundRepeat: "repeat" }}
          className={`absolute inset-0 mix-blend-overlay ${styles.grainOpacity}`}
        />
      )}
    </div>
  );
}
