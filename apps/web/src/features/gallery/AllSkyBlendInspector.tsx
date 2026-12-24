import { Compass, Eye, GitCompareArrows, Layers, ScanSearch, X } from "lucide-react";
import { useEffect, useState } from "react";
import { resolveGalleryMediaUrl, type GalleryPlateView } from "../../lib/galleryClient.ts";
import { ImageCompareSlider, type CompareViewMode } from "../cosmos/ImageCompareSlider.tsx";

export interface AllSkyBlendInspectorProps {
  readonly plates: readonly GalleryPlateView[];
  readonly onOpenDetail: (plate: GalleryPlateView) => void;
  readonly onAnalyzePlate?: (plate: GalleryPlateView) => void;
  readonly onBlinkPair?: (plateA: GalleryPlateView, plateB: GalleryPlateView, pool: readonly GalleryPlateView[]) => void;
  readonly onJumpToCoords?: (raHours: number, decDeg: number, fovDeg: number, label: string) => void;
  readonly onClose: () => void;
}

const MODE_LABELS: readonly { readonly id: CompareViewMode; readonly label: string }[] = [
  { id: "overlay", label: "Blend" },
  { id: "slider", label: "Slider" },
  { id: "side", label: "Side" }
];

export function AllSkyBlendInspector({
  plates,
  onOpenDetail,
  onAnalyzePlate,
  onBlinkPair,
  onJumpToCoords,
  onClose
}: AllSkyBlendInspectorProps) {
  const [plateAId, setPlateAId] = useState(plates[0]?.id ?? "");
  const [plateBId, setPlateBId] = useState(plates[1]?.id ?? plates[0]?.id ?? "");
  const [mode, setMode] = useState<CompareViewMode>("overlay");

  useEffect(() => {
    setPlateAId(plates[0]?.id ?? "");
    setPlateBId(plates[1]?.id ?? plates[0]?.id ?? "");
  }, [plates]);

  const plateA = plates.find((p) => p.id === plateAId) ?? plates[0] ?? null;
  const plateB = plates.find((p) => p.id === plateBId) ?? plates[1] ?? null;
  if (!plateA) return null;

  const canBlend = Boolean(plateB && plateB.id !== plateA.id);

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-(--skyra-border) bg-(--skyra-bg-canvas)/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-(--skyra-text-primary)">
          <Layers size={13} strokeWidth={1.6} className="shrink-0 text-(--skyra-accent)" aria-hidden="true" />
          <span className="truncate">
            {canBlend ? `Blend ${String(plates.length)} Overlapping Plates` : plateA.title}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close plate inspector"
          className="skyra-touch-btn rounded-md p-1 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>

      {canBlend && plateB ? (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-center">
            <select
              aria-label="Base community plate"
              value={plateA.id}
              onChange={(e) => {
                setPlateAId(e.target.value);
              }}
              className="rounded-lg border border-(--skyra-border) bg-(--skyra-bg-surface) px-2 py-1 text-[11px] text-(--skyra-text-primary)"
            >
              {plates.map((p) => (
                <option key={p.id} value={p.id}>
                  A: {p.title} ({p.ownerName ?? "Anon"})
                </option>
              ))}
            </select>
            <select
              aria-label="Overlay community plate"
              value={plateB.id}
              onChange={(e) => {
                setPlateBId(e.target.value);
              }}
              className="rounded-lg border border-(--skyra-border) bg-(--skyra-bg-surface) px-2 py-1 text-[11px] text-(--skyra-text-primary)"
            >
              {plates.map((p) => (
                <option key={p.id} value={p.id}>
                  B: {p.title} ({p.ownerName ?? "Anon"})
                </option>
              ))}
            </select>
            <div className="flex gap-0.5 rounded-lg bg-(--skyra-bg-surface) p-0.5">
              {MODE_LABELS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={mode === item.id}
                  onClick={() => {
                    setMode(item.id);
                  }}
                  className={`skyra-touch-btn rounded-md px-2 py-1 text-[10.5px] font-medium whitespace-nowrap ${
                    mode === item.id
                      ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                      : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <ImageCompareSlider
            urlA={resolveGalleryMediaUrl(plateA.displayUrl)}
            urlB={resolveGalleryMediaUrl(plateB.displayUrl)}
            labelA={plateA.title.slice(0, 18)}
            labelB={plateB.title.slice(0, 18)}
            mode={mode}
            aspectClassName="aspect-[16/10] max-h-[34dvh]"
            fallbackMessage="Could not load one of the selected community plates."
          />
        </>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <img
            src={resolveGalleryMediaUrl(plateA.thumbUrl)}
            alt={plateA.title}
            className="h-24 w-full shrink-0 rounded-lg bg-(--skyra-media-bg) object-cover sm:w-36"
          />
          <div className="min-w-0 flex-1 text-[11px] text-(--skyra-text-secondary)">
            <div className="font-medium text-(--skyra-text-primary)">{plateA.ownerName ?? "Anonymous"}</div>
            <div className="mt-0.5 tabular-nums text-(--skyra-text-muted)">
              RA {(plateA.raDeg / 15).toFixed(2)}h · Dec {plateA.decDeg >= 0 ? "+" : ""}
              {plateA.decDeg.toFixed(1)}° · {plateA.fovWDeg.toFixed(1)}°×{plateA.fovHDeg.toFixed(1)}° ·{" "}
              {String(plateA.matchedInliers)} stars
            </div>
            {plateA.dsoTags.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {plateA.dsoTags.slice(0, 5).map((tag) => (
                  <span key={tag} className="rounded bg-(--skyra-surface-hover)/45 px-1.5 py-0.5 text-[10px]">
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            onOpenDetail(plateA);
          }}
          className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-surface-hover)/45 px-2.5 py-1 text-[11px] font-medium text-(--skyra-text-primary) hover:bg-(--skyra-surface-hover)"
        >
          <Eye size={11} aria-hidden="true" />
          Open Plate
        </button>
        {onAnalyzePlate && (
          <button
            type="button"
            onClick={() => {
              onAnalyzePlate(plateA);
            }}
            className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-accent)/20 px-2.5 py-1 text-[11px] font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
          >
            <ScanSearch size={11} aria-hidden="true" />
            Inspect WCS
          </button>
        )}
        {onJumpToCoords && (
          <button
            type="button"
            onClick={() => {
              onJumpToCoords(plateA.raDeg / 15, plateA.decDeg, Math.max(2.5, plateA.fovHDeg * 1.45), plateA.title);
            }}
            className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-surface-hover)/45 px-2.5 py-1 text-[11px] font-medium text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)"
          >
            <Compass size={11} aria-hidden="true" />
            Jump in 3D
          </button>
        )}
        {canBlend && plateB && onBlinkPair && (
          <button
            type="button"
            onClick={() => {
              onBlinkPair(plateA, plateB, plates);
            }}
            className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-warning-bg) px-2.5 py-1 text-[11px] font-medium text-(--skyra-warning-text) hover:bg-(--skyra-warning-text)/25"
          >
            <GitCompareArrows size={11} aria-hidden="true" />
            2-Epoch Blink
          </button>
        )}
      </div>
    </div>
  );
}
