import {
  computePixelScaleArcsec,
  formatFitsWcsHeader,
  patchFitsBufferWithWcs,
  type OverlayConstellationInput,
  type OverlayDsoInput,
  type PlateSolveSolution
} from "@skyra/astro-core";
import { Check, Cloud, Download, Files, Loader2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useDialogFocus } from "../../hooks/useDialogFocus.ts";
import { decodeSourcePhoto, DEFAULT_DECODE_DIMENSION_PX } from "../../hooks/platePhotoDecode.ts";
import { hasCloudSolverConfigured, type SolveExecutionMode } from "../../lib/apiClient.ts";
import { prewarmCloudSolver, requestCloudPlateSolve } from "../../lib/cloudSolveClient.ts";
import { getInstalledTychoPackIds, getPlatePackBaseUrl } from "../../lib/platePackStore.ts";
import type { PlateSolverWorkerRequest, PlateSolverWorkerResponse } from "../../workers/plateSolverProtocol.ts";
import { formatDecDms, formatRaHms, triggerTextDownload } from "./matcherUtils.ts";

export interface BatchSolveModalProps {
  readonly open: boolean;
  readonly solveMode?: SolveExecutionMode;
  readonly constellations: readonly OverlayConstellationInput[];
  readonly dsos: readonly OverlayDsoInput[];
  readonly onClose: () => void;
}

type BatchRowStatus = "queued" | "solving" | "solved" | "unmatched" | "error";

interface BatchRow {
  readonly id: string;
  readonly file: File;
  readonly isFits: boolean;
  readonly status: BatchRowStatus;
  readonly solvedOn: "local" | "cloud" | null;
  readonly solution: PlateSolveSolution | null;
  readonly message: string | null;
}

interface BatchSolveOutcome {
  readonly solution: PlateSolveSolution | null;
  readonly solvedOn: "local" | "cloud" | null;
  readonly status: BatchRowStatus;
  readonly message: string | null;
}

function triggerBinDownload(filename: string, buffer: ArrayBuffer): void {
  const blob = new Blob([buffer], { type: "application/fits" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

function resolveUrls() {
  const base = typeof document !== "undefined" ? document.baseURI : window.location.href;
  return {
    wideIndexUrl: new URL("./data/astrometry/plate_index_wide.bin", base).href,
    midIndexUrl: new URL("./data/astrometry/plate_index_mid.bin.chunks.json", base).href,
    deepIndexUrl: new URL("./data/astrometry/plate_index_deep.bin.chunks.json", base).href,
    starsBinUrl: new URL("./data/stars_base.bin", base).href,
    starNamesUrl: new URL("./data/stars_names.json", base).href,
    wasmUrl: new URL("./wasm/skyra_wasm_astrometry_bg.wasm", base).href
  };
}

export function BatchSolveModal({
  open,
  solveMode: initialSolveMode = "offline",
  constellations,
  dsos,
  onClose
}: BatchSolveModalProps) {
  const [rows, setRows] = useState<readonly BatchRow[]>([]);
  const [running, setRunning] = useState(false);
  const [batchMode, setBatchMode] = useState<SolveExecutionMode>(() =>
    initialSolveMode === "online" && hasCloudSolverConfigured() ? "online" : "offline"
  );
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef(false);
  const workerRef = useRef<Worker | null>(null);

  useDialogFocus(open, dialogRef, onClose);

  useEffect(() => {
    if (open) {
      const next: SolveExecutionMode =
        initialSolveMode === "online" && hasCloudSolverConfigured() ? "online" : "offline";
      setBatchMode(next);
      if (next === "online" && navigator.onLine) {
        prewarmCloudSolver();
      }
      return () => {
        cancelRef.current = true;
        workerRef.current?.terminate();
        workerRef.current = null;
      };
    }
    cancelRef.current = true;
    workerRef.current?.terminate();
    workerRef.current = null;
    setRunning(false);
    return undefined;
  }, [initialSolveMode, open]);

  if (!open) return null;

  const ensureWorker = (): Worker => {
    if (!workerRef.current) {
      workerRef.current = new Worker(
        new URL("../../workers/plateSolver.worker.ts", import.meta.url),
        { type: "module" }
      );
    }
    return workerRef.current;
  };

  const runWorkerPass = (
    worker: Worker,
    decoded: Awaited<ReturnType<typeof decodeSourcePhoto>>,
    reqId: number,
    extractOnly: boolean
  ): Promise<{
    readonly extractedOnly: boolean;
    readonly extraction: Extract<PlateSolverWorkerResponse, { readonly type: "SOLVE_RESULT" }>["extraction"] | null;
    readonly solution: PlateSolveSolution | null;
    readonly status: BatchRowStatus;
    readonly message: string | null;
  }> =>
    new Promise((resolve) => {
      const onMsg = (ev: MessageEvent<PlateSolverWorkerResponse>) => {
        const msg = ev.data;
        if (msg.type === "SOLVE_RESULT" && msg.requestId === reqId) {
          worker.removeEventListener("message", onMsg);
          if (msg.extractedOnly) {
            resolve({
              extractedOnly: true,
              extraction: msg.extraction,
              solution: null,
              status: "solving",
              message: null
            });
            return;
          }
          if (msg.outcome.ok) {
            resolve({
              extractedOnly: false,
              extraction: msg.extraction,
              solution: msg.outcome.solution,
              status: "solved",
              message: null
            });
          } else {
            resolve({
              extractedOnly: false,
              extraction: msg.extraction,
              solution: null,
              status: "unmatched",
              message: msg.outcome.message
            });
          }
        } else if (msg.type === "WORKER_ERROR" && msg.requestId === reqId) {
          worker.removeEventListener("message", onMsg);
          resolve({
            extractedOnly: false,
            extraction: null,
            solution: null,
            status: "error",
            message: msg.message
          });
        }
      };
      worker.addEventListener("message", onMsg);
      const urls = resolveUrls();
      const rgbaBuffer = decoded.rgbaCopy.slice().buffer;
      const linearLumBuffer = decoded.linearLumCopy ? decoded.linearLumCopy.slice().buffer : undefined;
      const transfer: Transferable[] = linearLumBuffer ? [rgbaBuffer, linearLumBuffer] : [rgbaBuffer];
      const req: PlateSolverWorkerRequest = {
        type: "SOLVE_PHOTO",
        requestId: reqId,
        wideIndexUrl: urls.wideIndexUrl,
        midIndexUrl: urls.midIndexUrl,
        deepIndexUrl: urls.deepIndexUrl,
        starsBinUrl: urls.starsBinUrl,
        starNamesUrl: urls.starNamesUrl,
        wasmUrl: urls.wasmUrl,
        rgbaBuffer,
        ...(linearLumBuffer ? { linearLumBuffer } : {}),
        width: decoded.width,
        height: decoded.height,
        horizonMaskBottomPct: 0,
        autoMaskHorizon: true,
        excludeRects: [],
        channelMode: "auto",
        extractOnly,
        useDeepIndex: false,
        packBaseUrl: getPlatePackBaseUrl(),
        installedTychoPacks: getInstalledTychoPackIds(),
        hintedVerticalFovDeg: decoded.exif?.estimatedVerticalFovDeg ?? null,
        fovHintSource: decoded.exif?.estimatedVerticalFovDeg ? "exif" : "none",
        parityMode: "both",
        extraReferenceBodies: [],
        constellations,
        dsos
      };
      worker.postMessage(req, transfer);
    });

  const solveOneFrame = async (
    worker: Worker,
    file: File,
    reqId: number,
    useOnline: boolean
  ): Promise<BatchSolveOutcome> => {
    let decoded: Awaited<ReturnType<typeof decodeSourcePhoto>> | null = null;
    try {
      decoded = await decodeSourcePhoto(file, file.name, DEFAULT_DECODE_DIMENSION_PX);
      const first = await runWorkerPass(worker, decoded, reqId, useOnline);
      if (!first.extractedOnly || !first.extraction) {
        return {
          solution: first.solution,
          solvedOn: first.status === "solved" ? "local" : null,
          status: first.status,
          message: first.message
        };
      }
      try {
        const cloudRes = await requestCloudPlateSolve({
          width: decoded.width,
          height: decoded.height,
          stars: first.extraction.stars,
          hintedVerticalFovDeg: decoded.exif?.estimatedVerticalFovDeg ?? null,
          fovHintSource: decoded.exif?.estimatedVerticalFovDeg ? "exif" : "none",
          parityMode: "both"
        });
        if (cloudRes.outcome.ok) {
          return {
            solution: {
              ...cloudRes.outcome.solution,
              ...(cloudRes.indexSource ? { indexSource: cloudRes.indexSource } : {})
            },
            solvedOn: "cloud",
            status: "solved",
            message: null
          };
        }
        return {
          solution: null,
          solvedOn: null,
          status: "unmatched",
          message: cloudRes.outcome.message
        };
      } catch {
        // Gracefully fall back to local bundled/downloaded packs if cloud is unreachable.
        const fallback = await runWorkerPass(worker, decoded, reqId + 100_000, false);
        return {
          solution: fallback.solution,
          solvedOn: fallback.status === "solved" ? "local" : null,
          status: fallback.status,
          message: fallback.message
        };
      }
    } catch (err: unknown) {
      return {
        solution: null,
        solvedOn: null,
        status: "error",
        message: err instanceof Error ? err.message : "Failed to decode file."
      };
    } finally {
      if (decoded?.isObjectUrl) URL.revokeObjectURL(decoded.previewUrl);
    }
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: BatchRow[] = Array.from(fileList).map((file, idx) => ({
      id: `${file.name}-${String(Date.now())}-${String(idx)}`,
      file,
      isFits: /\.(fit|fits|fts)$/i.test(file.name),
      status: "queued",
      solvedOn: null,
      solution: null,
      message: null
    }));
    setRows((prev) => [...prev, ...added]);
    cancelRef.current = false;
    setRunning(true);
    const worker = ensureWorker();
    const useOnline = batchMode === "online" && hasCloudSolverConfigured() && navigator.onLine;
    const isCancelled = () => cancelRef.current;
    for (let i = 0; i < added.length; i += 1) {
      if (isCancelled()) break;
      const item = added[i];
      if (!item) continue;
      setRows((prev) => prev.map((r) => (r.id === item.id ? { ...r, status: "solving" } : r)));
      const res = await solveOneFrame(worker, item.file, Date.now() + i, useOnline);
      setRows((prev) =>
        prev.map((r) =>
          r.id === item.id
            ? { ...r, status: res.status, solvedOn: res.solvedOn, solution: res.solution, message: res.message }
            : r
        )
      );
    }
    setRunning(false);
  };

  const handleExportCsv = () => {
    const lines = ["filename,status,solved_on,ra_deg,dec_deg,fov_w_deg,fov_h_deg,scale_arcsec_px,inliers,rms_px,index"];
    for (const r of rows) {
      if (r.solution) {
        const s = r.solution;
        const raDeg = (((s.centerRaHours * 15) % 360) + 360) % 360;
        lines.push(
          [
            JSON.stringify(r.file.name),
            "solved",
            r.solvedOn ?? "local",
            raDeg.toFixed(6),
            s.centerDecDeg.toFixed(6),
            s.fovWidthDeg.toFixed(3),
            s.fovHeightDeg.toFixed(3),
            computePixelScaleArcsec(s).toFixed(3),
            String(s.matchedInliers),
            s.residualRmsPx.toFixed(3),
            s.indexSource ?? "runtime"
          ].join(",")
        );
      } else {
        lines.push([JSON.stringify(r.file.name), r.status, "", "", "", "", "", "", "", "", ""].join(","));
      }
    }
    triggerTextDownload("skyra_batch_wcs.csv", lines.join("\n"), "text/csv;charset=utf-8");
  };

  const handleDownloadFitsWcs = (row: BatchRow) => {
    if (!row.solution) return;
    const stem = row.file.name.replace(/\.[^.]+$/, "") || "skyra";
    void row.file.arrayBuffer().then((buf) => {
      if (!row.solution) return;
      triggerBinDownload(`${stem}.wcs.fits`, patchFitsBufferWithWcs(buf, row.solution, row.file.name));
    });
  };

  const solvedCount = rows.filter((r) => r.status === "solved").length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-solve-title"
      className="fixed inset-0 z-60 flex items-center justify-center bg-(--skyra-overlay-backdrop) p-3 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-(--skyra-border) bg-(--skyra-bg-surface) p-3 shadow-2xl focus:outline-none sm:max-h-[82dvh] sm:p-4"
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 pb-3">
          <div className="order-1 flex min-w-0 flex-1 items-center gap-2">
            <Files size={16} strokeWidth={1.6} className="shrink-0 text-(--skyra-accent)" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h3 id="batch-solve-title" className="truncate text-sm font-semibold text-(--skyra-text-primary)">
                Batch Auto-Tagger (FITS / JPEG)
              </h3>
              <p className="truncate text-[11px] text-(--skyra-text-muted)">
                {rows.length > 0
                  ? `${String(solvedCount)}/${String(rows.length)} solved (${batchMode === "online" ? "Cloud" : "Offline"})`
                  : batchMode === "online"
                    ? "Queue frames to solve via ~15 KB cloud star lists (0 MB downloads)."
                    : "Queue multiple unlabeled frames to auto-generate WCS headers & summary CSV."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Batch Auto-Tagger"
            className="skyra-touch-btn order-2 shrink-0 rounded-lg p-1.5 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary) sm:order-3"
          >
            <X size={15} aria-hidden="true" />
          </button>
          <div className="skyra-scroll-x order-3 flex w-full items-center gap-1.5 overflow-x-auto pb-0.5 sm:order-2 sm:w-auto sm:pb-0">
            {hasCloudSolverConfigured() && (
              <div className="flex shrink-0 gap-0.5 rounded-lg bg-(--skyra-bg-canvas)/60 p-0.5">
                {(["online", "offline"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={running}
                    aria-pressed={batchMode === m}
                    onClick={() => {
                      setBatchMode(m);
                    }}
                    className={`skyra-touch-btn rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${
                      batchMode === m
                        ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                        : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                    }`}
                  >
                    {m === "online" ? "Online" : "Offline"}
                  </button>
                ))}
              </div>
            )}
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/*,.fit,.fits,.fts,.dng,.tif,.tiff,.webp"
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={running}
              onClick={() => {
                inputRef.current?.click();
              }}
              className="skyra-touch-btn inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-(--skyra-accent)/20 px-2.5 py-1.5 text-[11px] font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30 disabled:opacity-50"
            >
              <Upload size={12} aria-hidden="true" />
              Add Files
            </button>
            {rows.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="skyra-touch-btn inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-(--skyra-surface-hover)/50 px-2.5 py-1.5 text-[11px] font-medium text-(--skyra-text-primary) hover:bg-(--skyra-surface-hover)"
              >
                <Download size={12} aria-hidden="true" />
                Summary CSV
              </button>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-(--skyra-bg-canvas)/45 p-2">
          {rows.length === 0 ? (
            <div className="py-12 text-center text-xs text-(--skyra-text-muted)">
              Click <span className="font-medium text-(--skyra-text-primary)">Add Files</span> to select 2 or more FITS/JPEG/PNG frames.
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {rows.map((row) => (
                <div
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-(--skyra-surface-hover)/25 px-2.5 py-2 text-[11px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {row.status === "solving" ? (
                        <Loader2 size={12} className="shrink-0 animate-spin text-(--skyra-accent)" aria-hidden="true" />
                      ) : row.status === "solved" ? (
                        <Check size={12} className="shrink-0 text-(--skyra-success-text)" aria-hidden="true" />
                      ) : null}
                      <span className="truncate font-medium text-(--skyra-text-primary)">{row.file.name}</span>
                      {row.solvedOn === "cloud" && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-(--skyra-accent)/18 px-1.5 py-0.5 text-[11px] font-medium text-(--skyra-accent)">
                          <Cloud size={10} strokeWidth={1.7} aria-hidden="true" />
                          Cloud
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] tabular-nums text-(--skyra-text-muted)">
                      {row.solution
                        ? `${formatRaHms(row.solution.centerRaHours)} ${formatDecDms(row.solution.centerDecDeg)} · ${row.solution.fovWidthDeg.toFixed(2)}°×${row.solution.fovHeightDeg.toFixed(2)}° · ${computePixelScaleArcsec(row.solution).toFixed(1)}"/px · RMS ${row.solution.residualRmsPx.toFixed(2)}px`
                        : row.message ?? row.status}
                    </div>
                  </div>
                  {row.solution && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (!row.solution) return;
                          const stem = row.file.name.replace(/\.[^.]+$/, "") || "skyra";
                          triggerTextDownload(`${stem}.wcs`, formatFitsWcsHeader(row.solution, row.file.name), "text/plain;charset=utf-8");
                        }}
                        className="skyra-touch-btn rounded bg-(--skyra-bg-canvas)/60 px-2.5 py-1 text-[11px] text-(--skyra-text-secondary) hover:text-(--skyra-accent)"
                      >
                        .wcs
                      </button>
                      {row.isFits && (
                        <button
                          type="button"
                          onClick={() => {
                            handleDownloadFitsWcs(row);
                          }}
                          className="skyra-touch-btn rounded bg-(--skyra-accent)/20 px-2.5 py-1 text-[11px] text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
                        >
                          .wcs.fits
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
