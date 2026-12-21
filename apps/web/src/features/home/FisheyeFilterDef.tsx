import { useEffect, useState } from "react";

export const FISHEYE_FILTER_ID = "skyra-fisheye";

function buildBarrelDisplacementMap(size: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = (size - 1) / 2;

  for (let y = 0; y < size; y += 1) {
    const ny = (y - half) / half;
    for (let x = 0; x < size; x += 1) {
      const nx = (x - half) / half;
      const r2 = Math.min(2, nx * nx + ny * ny);
      // Radial fisheye curve: gentle near center, strong convex pull at the lens rim.
      const r = Math.sqrt(r2);
      const pull = r > 0.001 ? (0.34 * r2 + 0.32 * r2 * r2) : 0;
      const dx = Math.max(-1, Math.min(1, nx * pull));
      const dy = Math.max(-1, Math.min(1, ny * pull));
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(128 + dx * 127);
      data[idx + 1] = Math.round(128 + dy * 127);
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

export function FisheyeFilterDef() {
  const [mapUrl, setMapUrl] = useState("");
  const [filterScale, setFilterScale] = useState(220);

  useEffect(() => {
    setMapUrl(buildBarrelDisplacementMap(256));
    const updateScale = () => {
      setFilterScale(Math.round(Math.min(340, Math.max(130, window.innerWidth * 0.2))));
    };
    updateScale();
    window.addEventListener("resize", updateScale);
    return () => {
      window.removeEventListener("resize", updateScale);
    };
  }, []);

  if (!mapUrl) return null;

  return (
    <svg aria-hidden="true" className="pointer-events-none absolute h-0 w-0 overflow-hidden">
      <defs>
        <filter
          id={FISHEYE_FILTER_ID}
          x="-12%"
          y="-12%"
          width="124%"
          height="124%"
          colorInterpolationFilters="sRGB"
        >
          <feImage href={mapUrl} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale={filterScale}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}
