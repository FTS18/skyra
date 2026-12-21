import { useEffect, useRef, useState } from "react";

export interface ProtectedImageProps {
  readonly src: string;
  readonly alt: string;
  readonly className?: string | undefined;
  readonly fit?: "cover" | "contain";
}

function drawFitted(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  fit: "cover" | "contain"
): void {
  const natW = img.naturalWidth || 1;
  const natH = img.naturalHeight || 1;
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round((rect.width || natW) * dpr));
  const h = Math.max(1, Math.round((rect.height || natH) * dpr));

  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);

  const imgRatio = natW / natH;
  const boxRatio = w / h;
  let drawW = w;
  let drawH = h;
  let offsetX = 0;
  let offsetY = 0;

  if (fit === "cover") {
    if (imgRatio > boxRatio) {
      drawH = h;
      drawW = h * imgRatio;
      offsetX = (w - drawW) / 2;
    } else {
      drawW = w;
      drawH = w / imgRatio;
      offsetY = (h - drawH) / 2;
    }
  } else if (imgRatio > boxRatio) {
    drawW = w;
    drawH = w / imgRatio;
    offsetY = (h - drawH) / 2;
  } else {
    drawH = h;
    drawW = h * imgRatio;
    offsetX = (w - drawW) / 2;
  }

  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
}

// Renders media onto a shielded canvas so Inspect Element does not expose a direct <img src> URL.
export function ProtectedImage({
  src,
  alt,
  className = "",
  fit = "cover"
}: ProtectedImageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      const canvas = canvasRef.current;
      if (canvas) {
        drawFitted(canvas, img, fit);
      }
      setLoaded(true);
    };
    img.src = src;

    const canvas = canvasRef.current;
    const ro =
      typeof ResizeObserver !== "undefined" && canvas
        ? new ResizeObserver(() => {
            if (imgRef.current && canvasRef.current) {
              drawFitted(canvasRef.current, imgRef.current, fit);
            }
          })
        : null;
    if (ro && canvas) {
      ro.observe(canvas);
    }

    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  }, [fit, src]);

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
      }}
      style={{ WebkitTouchCallout: "none", WebkitUserSelect: "none" }}
      className={`relative overflow-hidden select-none ${className}`}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={alt}
        draggable={false}
        onContextMenu={(e) => {
          e.preventDefault();
        }}
        className={`block h-full w-full transition-opacity duration-200 ${loaded ? "opacity-100" : "opacity-0"}`}
      />
      <div
        aria-hidden="true"
        onContextMenu={(e) => {
          e.preventDefault();
        }}
        className="pointer-events-auto absolute inset-0 bg-transparent"
      />
    </div>
  );
}
