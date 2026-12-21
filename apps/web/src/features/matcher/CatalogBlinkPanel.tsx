import {
  compareTwoSolveCatalogs,
  type BlinkFrameRecord,
  type BlinkMatchEntry,
  type PlateSolveSolution,
  type UnmatchedTransient
} from "@skyra/astro-core";
import { Crosshair, Download, ExternalLink, GitCompareArrows, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDialogFocus } from "../../hooks/useDialogFocus.ts";
import type { GalleryPlateView } from "../../lib/galleryClient.ts";
import { formatDecDms, formatRaHms, triggerTextDownload } from "./matcherUtils.ts";
import type { SolveHistoryEntry } from "./solveHistory.ts";
import {
  VisualBlinkViewport,
  type BlinkSelectedCoord,
  type BlinkVisualSource
} from "./VisualBlinkViewport.tsx";

export interface CatalogBlinkModalProps {
  readonly open: boolean;
  readonly history: readonly SolveHistoryEntry[];
  readonly currentPhotoName: string | null;
  readonly currentSolution: PlateSolveSolution | null;
  readonly currentImageElement?: HTMLImageElement | null;
  readonly nearbyPlates?: readonly GalleryPlateView[];
  readonly initialPlateAId?: string | null;
  readonly initialPlateBId?: string | null;
  readonly onClose: () => void;
}

function historyToBlink(e: SolveHistoryEntry): BlinkFrameRecord {
  return {
    id: e.id,
    label: e.photoName,
    savedAtMs: e.savedAtMs,
    centerRaHours: e.centerRaHours,
    centerDecDeg: e.centerDecDeg,
    fovWidthDeg: e.fovWidthDeg,
    fovHeightDeg: e.fovHeightDeg,
    transients: e.unmatchedTransients ?? []
  };
}

function toDeg(raHours: number): number {
  return (((raHours * 15) % 360) + 360) % 360;
}

function buildVsxUrl(raHours: number, decDeg: number): string {
  const raDeg = toDeg(raHours).toFixed(4);
  const signDec = decDeg >= 0 ? `+${decDeg.toFixed(4)}` : decDeg.toFixed(4);
  return `https://www.aavso.org/vsx/index.php?view=results.submit&coords=${encodeURIComponent(`${raDeg} ${signDec}`)}&size=5&unit=2`;
}

function buildSimbadUrl(raHours: number, decDeg: number): string {
  const raDeg = toDeg(raHours).toFixed(4);
  const signDec = decDeg >= 0 ? `+${decDeg.toFixed(4)}` : decDeg.toFixed(4);
  return `https://simbad.cds.unistra.fr/simbad/sim-coo?Coord=${encodeURIComponent(`${raDeg} ${signDec}`)}&Radius=3&Radius.unit=arcmin`;
}

export function CatalogBlinkModal({
  open,
  history,
  currentPhotoName,
  currentSolution,
  currentImageElement = null,
  nearbyPlates = [],
  initialPlateAId = null,
  initialPlateBId = null,
  onClose
}: CatalogBlinkModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const frames = useMemo<readonly BlinkFrameRecord[]>(() => {
    const out: BlinkFrameRecord[] = [];
    if (currentSolution) {
      out.push({
        id: "__current__",
        label: `${currentPhotoName ?? "Current solve"} (active)`,
        savedAtMs: Date.now(),
        centerRaHours: currentSolution.centerRaHours,
        centerDecDeg: currentSolution.centerDecDeg,
        fovWidthDeg: currentSolution.fovWidthDeg,
        fovHeightDeg: currentSolution.fovHeightDeg,
        transients: currentSolution.unmatchedTransients ?? []
      });
    }
    for (const plate of nearbyPlates) {
      out.push({
        id: `community:${plate.id}`,
        label: `[Atlas] ${plate.title}`,
        savedAtMs: plate.createdAt,
        centerRaHours: toDeg(plate.raDeg / 15) / 15,
        centerDecDeg: plate.decDeg,
        fovWidthDeg: plate.fovWDeg,
        fovHeightDeg: plate.fovHDeg,
        transients: (plate.unmatchedTransients ?? []).map((t) => ({
          x: 0,
          y: 0,
          raHours: t.raHours,
          decDeg: t.decDeg,
          snr: t.snr,
          flux: t.flux,
          ...(typeof t.estimatedMag === "number" ? { estimatedMag: t.estimatedMag } : {}),
          ...(typeof t.estimatedMagErr === "number" ? { estimatedMagErr: t.estimatedMagErr } : {})
        }))
      });
    }
    for (const h of history) {
      if (currentSolution && h.photoName === currentPhotoName && out.length === 1) continue;
      out.push(historyToBlink(h));
    }
    return out;
  }, [currentPhotoName, currentSolution, history, nearbyPlates]);

  const [idA, setIdA] = useState<string>("");
  const [idB, setIdB] = useState<string>("");
  const [matchRadius, setMatchRadius] = useState(15);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [fallbackStars, setFallbackStars] = useState<Record<string, readonly UnmatchedTransient[]>>({});

  useDialogFocus(open, dialogRef, onClose);

  useEffect(() => {
    if (!open) return;
    setSelectedIdx(null);
    if (initialPlateAId) {
      setIdA(`community:${initialPlateAId}`);
    } else if (currentSolution) {
      setIdA("__current__");
    } else {
      setIdA("");
    }
    setIdB(initialPlateBId ? `community:${initialPlateBId}` : "");
  }, [currentSolution, initialPlateAId, initialPlateBId, open]);

  const frameA = frames.find((f) => f.id === idA) ?? frames[0] ?? null;
  const frameB =
    frames.find((f) => f.id === idB) ?? frames.find((f) => f.id !== frameA?.id) ?? frames[1] ?? frames[0] ?? null;

  const resolveVisualSource = useMemo(() => {
    return (frameId: string | undefined): BlinkVisualSource | null => {
      if (!frameId) return null;
      if (frameId === "__current__") {
        if (!currentSolution || !currentImageElement) return null;
        return {
          kind: "element",
          label: currentPhotoName ?? "Current solve",
          image: currentImageElement,
          model: currentSolution.projection
        };
      }
      if (frameId.startsWith("community:")) {
        const plate = nearbyPlates.find((p) => p.id === frameId.slice("community:".length));
        return plate ? { kind: "plate", label: plate.title, plate } : null;
      }
      const hist = history.find((h) => h.id === frameId);
      const url = hist?.analysisImageUrl ?? hist?.thumbnailUrl;
      if (!hist || !url) return null;
      return {
        kind: "local",
        label: hist.photoName,
        imageUrl: url,
        centerRaHours: hist.centerRaHours,
        centerDecDeg: hist.centerDecDeg,
        fovHeightDeg: hist.fovHeightDeg,
        rollDeg: hist.rollDeg,
        parity: hist.parity ?? 1,
        width: hist.width,
        height: hist.height
      };
    };
  }, [currentImageElement, currentPhotoName, currentSolution, history, nearbyPlates]);

  const frameAId = frameA?.id;
  const frameBId = frameB && frameB.id !== frameA?.id ? frameB.id : undefined;
  const sourceA = useMemo(() => resolveVisualSource(frameAId), [resolveVisualSource, frameAId]);
  const sourceB = useMemo(() => resolveVisualSource(frameBId), [resolveVisualSource, frameBId]);
  const hasCommunityFrame = Boolean(frameA?.id.startsWith("community:") || frameB?.id.startsWith("community:"));

  const effectiveFrameA = useMemo(
    () =>
      frameA && frameA.transients.length < 3 && fallbackStars[frameA.id]
        ? { ...frameA, transients: fallbackStars[frameA.id] ?? [] }
        : frameA,
    [fallbackStars, frameA]
  );
  const effectiveFrameB = useMemo(
    () =>
      frameB && frameB.transients.length < 3 && fallbackStars[frameB.id]
        ? { ...frameB, transients: fallbackStars[frameB.id] ?? [] }
        : frameB,
    [fallbackStars, frameB]
  );

  const result = useMemo(
    () =>
      effectiveFrameA && effectiveFrameB && effectiveFrameA.id !== effectiveFrameB.id
        ? compareTwoSolveCatalogs(effectiveFrameA, effectiveFrameB, matchRadius, 300)
        : null,
    [effectiveFrameA, effectiveFrameB, matchRadius]
  );

  const selectedCoord = useMemo<BlinkSelectedCoord | null>(() => {
    if (!result || selectedIdx === null) return null;
    const entry: BlinkMatchEntry | undefined = result.entries[selectedIdx];
    if (!entry) return null;
    const raHours = entry.raHoursB ?? entry.raHoursA;
    const decDeg = entry.decDegB ?? entry.decDegA;
    if (raHours === null || decDeg === null) return null;
    const magStr = typeof entry.estimatedMag === "number" ? ` ${entry.estimatedMag.toFixed(1)}m` : "";
    return {
      raHours,
      decDeg,
      label: `${entry.kind.replace("_", " ").toUpperCase()}${magStr}`
    };
  }, [result, selectedIdx]);

  if (!open) return null;

  const handleExport = () => {
    if (!result) return;
    const lines = ["kind,ra_a_deg,dec_a_deg,ra_b_deg,dec_b_deg,sep_arcsec,pa_deg,rate_arcsec_hr,snr,est_mag"];
    for (const e of result.entries) {
      lines.push(
        [
          e.kind,
          e.raHoursA !== null ? toDeg(e.raHoursA).toFixed(6) : "",
          e.decDegA !== null ? e.decDegA.toFixed(6) : "",
          e.raHoursB !== null ? toDeg(e.raHoursB).toFixed(6) : "",
          e.decDegB !== null ? e.decDegB.toFixed(6) : "",
          e.sepArcsec !== null ? e.sepArcsec.toFixed(2) : "",
          e.positionAngleDeg !== null ? e.positionAngleDeg.toFixed(1) : "",
          e.rateArcsecPerHour !== null ? e.rateArcsecPerHour.toFixed(2) : "",
          e.snr.toFixed(1),
          typeof e.estimatedMag === "number" ? e.estimatedMag.toFixed(2) : ""
        ].join(",")
      );
    }
    triggerTextDownload("skyra_catalog_blink.csv", lines.join("\n"), "text/csv;charset=utf-8");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="catalog-blink-title"
      className="fixed inset-0 z-60 flex items-center justify-center bg-(--skyra-overlay-backdrop) p-3 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-(--skyra-border) bg-(--skyra-bg-surface) p-3 shadow-2xl focus:outline-none sm:max-h-[85dvh] sm:p-4"
      >
        <div className="flex shrink-0 items-start justify-between gap-2 pb-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <GitCompareArrows size={16} strokeWidth={1.6} className="shrink-0 text-(--skyra-accent)" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h3 id="catalog-blink-title" className="truncate text-sm font-semibold text-(--skyra-text-primary)">
                2-Frame Catalog &amp; WCS Visual Blink
              </h3>
              <p className="text-[11px] leading-snug text-(--skyra-text-muted)">
                Cross-match unmatched detections, flicker aligned pixels, and verify candidates in VSX / SIMBAD / MPC.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close 2-Frame Catalog Blink"
            className="skyra-touch-btn shrink-0 rounded-lg p-1.5 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        {frames.length < 2 ? (
          <div className="rounded-xl bg-(--skyra-bg-canvas)/45 py-10 text-center text-xs text-(--skyra-text-muted)">
            Solve at least 2 frames (or have an overlapping Community Atlas plate) to run 2-epoch blink.
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-0.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <select
                aria-label="Blink Frame A"
                value={frameA?.id ?? ""}
                onChange={(e) => {
                  setSelectedIdx(null);
                  setIdA(e.target.value);
                }}
                className="min-w-0 w-full rounded-lg bg-(--skyra-bg-canvas)/60 px-2 py-1.5 text-[11px] text-(--skyra-text-primary)"
              >
                {frames.map((f) => (
                  <option key={f.id} value={f.id} className="bg-(--skyra-bg-surface) text-(--skyra-text-primary)">
                    A: {f.label} ({String(f.transients.length)})
                  </option>
                ))}
              </select>
              <select
                aria-label="Blink Frame B"
                value={frameB?.id ?? ""}
                onChange={(e) => {
                  setSelectedIdx(null);
                  setIdB(e.target.value);
                }}
                className="min-w-0 w-full rounded-lg bg-(--skyra-bg-canvas)/60 px-2 py-1.5 text-[11px] text-(--skyra-text-primary)"
              >
                {frames.map((f) => (
                  <option key={f.id} value={f.id} className="bg-(--skyra-bg-surface) text-(--skyra-text-primary)">
                    B: {f.label} ({String(f.transients.length)})
                  </option>
                ))}
              </select>
              <select
                aria-label="Stationary match radius"
                value={String(matchRadius)}
                onChange={(e) => {
                  setMatchRadius(Number(e.target.value));
                }}
                className="w-full rounded-lg bg-(--skyra-bg-canvas)/60 px-2 py-1.5 text-[11px] tabular-nums text-(--skyra-text-primary) sm:w-auto"
              >
                <option value="5" className="bg-(--skyra-bg-surface) text-(--skyra-text-primary)">≤ 5&quot;</option>
                <option value="15" className="bg-(--skyra-bg-surface) text-(--skyra-text-primary)">≤ 15&quot;</option>
                <option value="30" className="bg-(--skyra-bg-surface) text-(--skyra-text-primary)">≤ 30&quot;</option>
              </select>
            </div>

            {sourceA && sourceB && (
              <VisualBlinkViewport
                sourceA={sourceA}
                sourceB={sourceB}
                selectedCoord={selectedCoord}
                needsFallbackA={Boolean(frameA && frameA.transients.length < 3)}
                needsFallbackB={Boolean(frameB && frameB.transients.length < 3)}
                onExtractedFallback={(extA, extB) => {
                  setFallbackStars((prev) => {
                    const next = { ...prev };
                    if (frameA && extA) next[frameA.id] = extA;
                    if (frameB && extB) next[frameB.id] = extB;
                    return next;
                  });
                }}
              />
            )}

            {result && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                  <div className="flex flex-wrap gap-1.5">
                    <span className={`rounded px-2 py-0.5 ${result.overlapping ? "bg-(--skyra-success-bg) text-(--skyra-success-text)" : "bg-(--skyra-warning-bg) text-(--skyra-warning-text)"}`}>
                      {result.overlapping ? "Overlapping" : "Separate"} ({result.centerSeparationDeg.toFixed(2)}°)
                    </span>
                    <span className="rounded bg-(--skyra-warning-bg) px-2 py-0.5 text-(--skyra-warning-text)">
                      Moved {String(result.movedCount)}
                    </span>
                    <span className="rounded bg-(--skyra-accent)/15 px-2 py-0.5 text-(--skyra-accent)">
                      New B {String(result.onlyBCount)}
                    </span>
                    <span className="rounded bg-(--skyra-danger-bg) px-2 py-0.5 text-(--skyra-danger-text)">
                      Only A {String(result.onlyACount)}
                    </span>
                    <span className="rounded bg-(--skyra-surface-hover)/40 px-2 py-0.5 text-(--skyra-text-muted)">
                      Stationary {String(result.stationaryCount)}
                    </span>
                  </div>
                  {result.entries.length > 0 && (
                    <button
                      type="button"
                      onClick={handleExport}
                      className="skyra-touch-btn inline-flex items-center gap-1 rounded bg-(--skyra-surface-hover)/45 px-2.5 py-1 text-[11px] text-(--skyra-text-secondary) hover:text-(--skyra-accent)"
                    >
                      <Download size={11} aria-hidden="true" />
                      CSV
                    </button>
                  )}
                </div>

                <div className="min-h-28 max-h-56 overflow-y-auto rounded-xl bg-(--skyra-bg-canvas)/45 p-2">
                  {result.entries.length === 0 ? (
                    <div className="py-6 text-center text-xs text-(--skyra-text-muted)">
                      {hasCommunityFrame
                        ? "No recorded catalog transients on these plates — inspect live sky differences in WCS Visual Flicker above."
                        : "Both frames have 0 unmatched transient detections."}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1 text-[11px] tabular-nums">
                      {result.entries.map((entry, idx) => {
                        const ra = entry.raHoursB ?? entry.raHoursA ?? 0;
                        const dec = entry.decDegB ?? entry.decDegA ?? 0;
                        const activeRow = selectedIdx === idx;
                        return (
                          <div
                            key={`${entry.kind}-${String(idx)}`}
                            className={`flex flex-wrap items-center justify-between gap-2 rounded-md px-2.5 py-1.5 transition-colors ${
                              activeRow
                                ? "bg-(--skyra-accent)/20 ring-1 ring-(--skyra-accent)/50"
                                : "bg-(--skyra-surface-hover)/25 hover:bg-(--skyra-surface-hover)/40"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedIdx(activeRow ? null : idx);
                              }}
                              className="skyra-touch-btn inline-flex items-center gap-1.5 text-left font-medium uppercase tracking-[0.04em] text-(--skyra-text-primary)"
                            >
                              <Crosshair size={12} className={activeRow ? "text-(--skyra-accent)" : "text-(--skyra-text-muted)"} aria-hidden="true" />
                              {entry.kind.replace("_", " ")}
                            </button>
                            <span className="text-(--skyra-text-secondary)">
                              {formatRaHms(ra)} {formatDecDms(dec)}
                            </span>
                            <span className="text-(--skyra-text-muted)">
                              {typeof entry.estimatedMag === "number"
                                ? `~${entry.estimatedMag.toFixed(1)}m${typeof entry.estimatedMagErr === "number" ? ` ±${entry.estimatedMagErr.toFixed(1)}` : ""} · `
                                : ""}
                              {entry.sepArcsec !== null
                                ? `${entry.sepArcsec.toFixed(1)}" · PA ${entry.positionAngleDeg?.toFixed(0) ?? "0"}°`
                                : `SNR ${entry.snr.toFixed(0)}`}
                            </span>
                            <div className="flex items-center gap-1">
                              <a
                                href={buildVsxUrl(ra, dec)}
                                target="_blank"
                                rel="noreferrer noopener"
                                className="skyra-touch-btn inline-flex items-center gap-0.5 rounded bg-(--skyra-bg-canvas)/60 px-2 py-1 text-[11px] text-(--skyra-accent) hover:brightness-110"
                              >
                                VSX <ExternalLink size={10} aria-hidden="true" />
                              </a>
                              <a
                                href={buildSimbadUrl(ra, dec)}
                                target="_blank"
                                rel="noreferrer noopener"
                                className="skyra-touch-btn inline-flex items-center gap-0.5 rounded bg-(--skyra-bg-canvas)/60 px-2 py-1 text-[11px] text-(--skyra-accent) hover:brightness-110"
                              >
                                SIMBAD <ExternalLink size={10} aria-hidden="true" />
                              </a>
                              <a
                                href="https://minorplanetcenter.net/cgi-bin/checkmp.cgi"
                                target="_blank"
                                rel="noreferrer noopener"
                                title="Open Minor Planet Center MPChecker"
                                className="skyra-touch-btn inline-flex items-center gap-0.5 rounded bg-(--skyra-bg-canvas)/60 px-2 py-1 text-[11px] text-(--skyra-warning-text) hover:brightness-110"
                              >
                                MPC <ExternalLink size={10} aria-hidden="true" />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
