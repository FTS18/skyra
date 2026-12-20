import {
  compareTwoSolveCatalogs,
  type BlinkFrameRecord,
  type PlateSolveSolution
} from "@skyra/astro-core";
import { Download, GitCompareArrows, X } from "lucide-react";
import { useMemo, useState } from "react";
import { formatDecDms, formatRaHms, triggerTextDownload } from "./matcherUtils.ts";
import type { SolveHistoryEntry } from "./solveHistory.ts";

export interface CatalogBlinkModalProps {
  readonly open: boolean;
  readonly history: readonly SolveHistoryEntry[];
  readonly currentPhotoName: string | null;
  readonly currentSolution: PlateSolveSolution | null;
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

export function CatalogBlinkModal({
  open,
  history,
  currentPhotoName,
  currentSolution,
  onClose
}: CatalogBlinkModalProps) {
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
    for (const h of history) {
      if (currentSolution && h.photoName === currentPhotoName && out.length === 1) continue;
      out.push(historyToBlink(h));
    }
    return out;
  }, [currentPhotoName, currentSolution, history]);

  const [idA, setIdA] = useState<string>("");
  const [idB, setIdB] = useState<string>("");
  const [matchRadius, setMatchRadius] = useState(15);

  const frameA = frames.find((f) => f.id === idA) ?? frames[1] ?? frames[0] ?? null;
  const frameB = frames.find((f) => f.id === idB) ?? frames[0] ?? null;

  const result = useMemo(
    () => (frameA && frameB && frameA.id !== frameB.id ? compareTwoSolveCatalogs(frameA, frameB, matchRadius, 300) : null),
    [frameA, frameB, matchRadius]
  );

  if (!open) return null;

  const handleExport = () => {
    if (!result) return;
    const lines = ["kind,ra_a_deg,dec_a_deg,ra_b_deg,dec_b_deg,sep_arcsec,pa_deg,rate_arcsec_hr,snr"];
    for (const e of result.entries) {
      lines.push(
        [
          e.kind,
          e.raHoursA !== null ? ((((e.raHoursA * 15) % 360) + 360) % 360).toFixed(6) : "",
          e.decDegA !== null ? e.decDegA.toFixed(6) : "",
          e.raHoursB !== null ? ((((e.raHoursB * 15) % 360) + 360) % 360).toFixed(6) : "",
          e.decDegB !== null ? e.decDegB.toFixed(6) : "",
          e.sepArcsec !== null ? e.sepArcsec.toFixed(2) : "",
          e.positionAngleDeg !== null ? e.positionAngleDeg.toFixed(1) : "",
          e.rateArcsecPerHour !== null ? e.rateArcsecPerHour.toFixed(2) : "",
          e.snr.toFixed(1)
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
      className="fixed inset-0 z-60 flex items-center justify-center bg-[#020617]/80 p-3 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-(--skyra-border) bg-(--skyra-bg-surface) p-3 shadow-2xl sm:max-h-[82dvh] sm:p-4">
        <div className="flex shrink-0 items-start justify-between gap-2 pb-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <GitCompareArrows size={16} strokeWidth={1.6} className="shrink-0 text-(--skyra-accent)" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h3 id="catalog-blink-title" className="truncate text-sm font-semibold text-(--skyra-text-primary)">
                2-Frame Catalog Blink
              </h3>
              <p className="text-[10.5px] leading-snug text-(--skyra-text-muted)">
                Cross-match unmatched detections in RA/Dec to spot moving or newly appearing objects.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close 2-Frame Catalog Blink"
            className="shrink-0 rounded-lg p-1.5 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        {frames.length < 2 ? (
          <div className="rounded-xl bg-(--skyra-bg-canvas)/45 py-10 text-center text-xs text-(--skyra-text-muted)">
            Solve at least 2 frames (stored automatically in Solve History) to blink their unmatched sources.
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <select
                aria-label="Blink Frame A"
                value={frameA?.id ?? ""}
                onChange={(e) => {
                  setIdA(e.target.value);
                }}
                className="min-w-0 w-full rounded-lg bg-(--skyra-bg-canvas)/60 px-2 py-1.5 text-[11px] text-(--skyra-text-primary)"
              >
                {frames.map((f) => (
                  <option key={f.id} value={f.id} className="bg-[#0f172a] text-[#e2e8f0]">
                    A: {f.label} ({String(f.transients.length)})
                  </option>
                ))}
              </select>
              <select
                aria-label="Blink Frame B"
                value={frameB?.id ?? ""}
                onChange={(e) => {
                  setIdB(e.target.value);
                }}
                className="min-w-0 w-full rounded-lg bg-(--skyra-bg-canvas)/60 px-2 py-1.5 text-[11px] text-(--skyra-text-primary)"
              >
                {frames.map((f) => (
                  <option key={f.id} value={f.id} className="bg-[#0f172a] text-[#e2e8f0]">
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
                <option value="5" className="bg-[#0f172a] text-[#e2e8f0]">≤ 5&quot;</option>
                <option value="15" className="bg-[#0f172a] text-[#e2e8f0]">≤ 15&quot;</option>
                <option value="30" className="bg-[#0f172a] text-[#e2e8f0]">≤ 30&quot;</option>
              </select>
            </div>

            {result && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] tabular-nums">
                  <div className="flex flex-wrap gap-1.5">
                    <span className={`rounded px-2 py-0.5 ${result.overlapping ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-200"}`}>
                      {result.overlapping ? "Overlapping" : "Separate"} ({result.centerSeparationDeg.toFixed(2)}°)
                    </span>
                    <span className="rounded bg-amber-500/15 px-2 py-0.5 text-amber-200">
                      Moved {String(result.movedCount)}
                    </span>
                    <span className="rounded bg-sky-500/15 px-2 py-0.5 text-sky-200">
                      New B {String(result.onlyBCount)}
                    </span>
                    <span className="rounded bg-rose-500/15 px-2 py-0.5 text-rose-200">
                      Only A {String(result.onlyACount)}
                    </span>
                    <span className="rounded bg-slate-500/20 px-2 py-0.5 text-(--skyra-text-muted)">
                      Stationary {String(result.stationaryCount)}
                    </span>
                  </div>
                  {result.entries.length > 0 && (
                    <button
                      type="button"
                      onClick={handleExport}
                      className="inline-flex items-center gap-1 rounded bg-(--skyra-surface-hover)/45 px-2 py-0.5 text-[10px] text-(--skyra-text-secondary) hover:text-(--skyra-accent)"
                    >
                      <Download size={10} aria-hidden="true" />
                      CSV
                    </button>
                  )}
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-(--skyra-bg-canvas)/45 p-2">
                  {result.entries.length === 0 ? (
                    <div className="py-8 text-center text-xs text-(--skyra-text-muted)">
                      Both frames have 0 unmatched transient detections.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1 text-[10.5px] tabular-nums">
                      {result.entries.map((entry, idx) => {
                        const ra = entry.raHoursB ?? entry.raHoursA ?? 0;
                        const dec = entry.decDegB ?? entry.decDegA ?? 0;
                        return (
                          <div
                            key={`${entry.kind}-${String(idx)}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-(--skyra-surface-hover)/25 px-2.5 py-1.5"
                          >
                            <span className="font-medium uppercase tracking-[0.04em] text-(--skyra-text-primary)">
                              {entry.kind.replace("_", " ")}
                            </span>
                            <span className="text-(--skyra-text-secondary)">
                              {formatRaHms(ra)} {formatDecDms(dec)}
                            </span>
                            <span className="text-(--skyra-text-muted)">
                              {entry.sepArcsec !== null
                                ? `${entry.sepArcsec.toFixed(1)}" · PA ${entry.positionAngleDeg?.toFixed(0) ?? "0"}°`
                                : `SNR ${entry.snr.toFixed(0)}`}
                            </span>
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
