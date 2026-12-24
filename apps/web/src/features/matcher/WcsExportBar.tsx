import {
  formatCorrespondenceCsv,
  formatFitsWcsHeader,
  formatObjsCsv,
  formatRdlsCsv,
  formatSolutionJson,
  patchFitsBufferWithWcs,
  renderAnnotatedSvg,
  type PhotoOverlayAnnotations,
  type PlateSolveSolution,
  type StarExtractionResult
} from "@skyra/astro-core";
import { Check, ChevronDown, Copy, Download, Image } from "lucide-react";
import { useState } from "react";
import type { AnnotationLayerVisibility } from "./drawPhotoAnnotations.ts";
import { exportAnnotatedPng } from "./exportAnnotatedPng.ts";
import { triggerTextDownload } from "./matcherUtils.ts";

export interface WcsExportBarProps {
  readonly photoName: string;
  readonly isFits: boolean;
  readonly imageElement: HTMLImageElement | null;
  readonly layers: AnnotationLayerVisibility;
  readonly horizonMaskBottomPct: number;
  readonly solution: PlateSolveSolution;
  readonly annotations: PhotoOverlayAnnotations | null;
  readonly extraction: StarExtractionResult | null;
  readonly getRawSourceFile: () => File | null;
}

function stemName(photoName: string): string {
  return photoName.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "_") || "skyra-solve";
}

function triggerBinaryDownload(filename: string, buffer: ArrayBuffer, mimeType: string): void {
  const blob = new Blob([buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

export function WcsExportBar({
  photoName,
  isFits,
  imageElement,
  layers,
  horizonMaskBottomPct,
  solution,
  annotations,
  extraction,
  getRawSourceFile
}: WcsExportBarProps) {
  const [copied, setCopied] = useState(false);
  const [fitsBusy, setFitsBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const base = stemName(photoName);

  const handleCopyWcs = () => {
    const header = formatFitsWcsHeader(solution, photoName);
    void navigator.clipboard
      .writeText(header)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => {
          setCopied(false);
        }, 1800);
      })
      .catch(() => undefined);
  };

  const handleDownloadFitsWcs = () => {
    const file = getRawSourceFile();
    if (!file || fitsBusy) return;
    setFitsBusy(true);
    void file
      .arrayBuffer()
      .then((buf) => {
        const patched = patchFitsBufferWithWcs(buf, solution, photoName);
        triggerBinaryDownload(`${base}.wcs.fits`, patched, "application/fits");
      })
      .catch(() => undefined)
      .finally(() => {
        setFitsBusy(false);
      });
  };

  const btnCls =
    "flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-(--skyra-text-secondary) transition-colors hover:bg-(--skyra-surface-hover)/60 hover:text-(--skyra-text-primary) disabled:opacity-50";

  return (
    <div className="flex flex-col gap-1.5 rounded-xl bg-(--skyra-bg-canvas)/40 p-2">
      <button
        type="button"
        aria-expanded={menuOpen}
        onClick={() => {
          setMenuOpen((v) => !v);
        }}
        className="flex w-full items-center justify-between gap-2 rounded-lg px-1.5 py-0.5 text-left transition-colors hover:bg-(--skyra-surface-hover)/40"
      >
        <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-(--skyra-text-muted)">
          <Download size={11} strokeWidth={1.6} aria-hidden="true" />
          Export
          <span className="font-normal normal-case tracking-normal text-(--skyra-text-muted)/80">
            (WCS, PNG, CSV, JSON, SVG)
          </span>
        </span>
        <ChevronDown
          size={12}
          strokeWidth={1.6}
          className={`shrink-0 text-(--skyra-text-muted) transition-transform ${menuOpen ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {menuOpen && (
        <div className="grid grid-cols-3 gap-1 border-t border-(--skyra-border)/60 pt-1.5">
          <button
            type="button"
            onClick={() => {
              triggerTextDownload(
                `${base}.wcs`,
                formatFitsWcsHeader(solution, photoName),
                "text/plain;charset=utf-8"
              );
            }}
            data-tip="Download FITS TAN-SIP WCS header for Siril, PixInsight, DS9 or Astropy"
            className={btnCls}
          >
            <Download size={11} strokeWidth={1.6} aria-hidden="true" />
            WCS
          </button>
          <button
            type="button"
            onClick={handleCopyWcs}
            data-tip="Copy FITS WCS header cards to clipboard"
            className={btnCls}
          >
            {copied ? (
              <Check size={11} strokeWidth={1.7} className="text-emerald-300" aria-hidden="true" />
            ) : (
              <Copy size={11} strokeWidth={1.6} aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            onClick={() => {
              exportAnnotatedPng(
                imageElement,
                photoName,
                solution.projection.width,
                solution.projection.height,
                extraction,
                solution,
                annotations,
                layers,
                horizonMaskBottomPct
              );
            }}
            data-tip="Download shareable annotated PNG with photo, overlays, N/E compass, and calibration bar"
            className={btnCls}
          >
            <Image size={11} strokeWidth={1.6} aria-hidden="true" />
            PNG
          </button>
          <button
            type="button"
            onClick={() => {
              triggerTextDownload(
                `${base}.corr.csv`,
                formatCorrespondenceCsv(solution, extraction),
                "text/csv;charset=utf-8"
              );
            }}
            data-tip="Download matched star correspondences CSV (x, y, RA, Dec, residual px)"
            className={btnCls}
          >
            <Download size={11} strokeWidth={1.6} aria-hidden="true" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => {
              triggerTextDownload(
                `${base}.astrometry.json`,
                formatSolutionJson(solution, photoName, extraction),
                "application/json;charset=utf-8"
              );
            }}
            data-tip="Download full calibration, matched stars, and transient metadata as JSON"
            className={btnCls}
          >
            <Download size={11} strokeWidth={1.6} aria-hidden="true" />
            JSON
          </button>
          <button
            type="button"
            onClick={() => {
              triggerTextDownload(
                `${base}.annotated.svg`,
                renderAnnotatedSvg(solution, annotations, photoName),
                "image/svg+xml;charset=utf-8"
              );
            }}
            data-tip="Download standalone annotated SVG star chart with N/E compass and plate scale"
            className={btnCls}
          >
            <Download size={11} strokeWidth={1.6} aria-hidden="true" />
            SVG
          </button>
          <button
            type="button"
            disabled={!extraction || extraction.stars.length === 0}
            onClick={() => {
              if (!extraction) return;
              triggerTextDownload(
                `${base}.objs.csv`,
                formatObjsCsv(extraction),
                "text/csv;charset=utf-8"
              );
            }}
            data-tip="Download extracted image source list (objs CSV: x, y, flux, FWHM, SNR)"
            className={btnCls}
          >
            <Download size={11} strokeWidth={1.6} aria-hidden="true" />
            objs
          </button>
          <button
            type="button"
            onClick={() => {
              triggerTextDownload(
                `${base}.rdls.csv`,
                formatRdlsCsv(solution),
                "text/csv;charset=utf-8"
              );
            }}
            data-tip="Download projected catalog reference stars (rdls CSV: RA, Dec, mag, x, y)"
            className={btnCls}
          >
            <Download size={11} strokeWidth={1.6} aria-hidden="true" />
            rdls
          </button>
          {isFits && (
            <button
              type="button"
              disabled={fitsBusy}
              onClick={handleDownloadFitsWcs}
              data-tip="Inject solved WCS / TAN-SIP header directly into a copy of the original FITS file"
              className={btnCls}
            >
              <Download size={11} strokeWidth={1.6} aria-hidden="true" />
              {fitsBusy ? "Patching..." : "FITS+WCS"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
