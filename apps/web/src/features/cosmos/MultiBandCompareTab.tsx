import { Compass, Download } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { CompareToolbar } from "./CompareToolbar.tsx";
import {
  buildSurveyCutoutUrl,
  CURATED_COMPARE_TARGETS,
  isBandAvailableForDec,
  SURVEY_BANDS,
  type CompareTargetSpec,
  type SurveyBandId
} from "./cosmosCatalog.ts";
import { exportSplitComparePng } from "./exportCard.ts";
import { ImageCompareSlider, type CompareViewMode } from "./ImageCompareSlider.tsx";
import { DEFAULT_COMPARE_TARGET, FALLBACK_BAND_A, FALLBACK_BAND_B } from "./multiBandDefaults.ts";

export interface MultiBandCompareTabProps {
  readonly initialTarget?: CompareTargetSpec | null;
  readonly onJumpToCoords?: (raHours: number, decDeg: number, fovDeg: number, label: string) => void;
}

export function MultiBandCompareTab({ initialTarget, onJumpToCoords }: MultiBandCompareTabProps) {
  const [target, setTarget] = useState<CompareTargetSpec>(initialTarget ?? DEFAULT_COMPARE_TARGET);
  const [bandA, setBandA] = useState<SurveyBandId>(initialTarget?.defaultBandA ?? "dss2");
  const [bandB, setBandB] = useState<SurveyBandId>(initialTarget?.defaultBandB ?? "2mass");
  const [mode, setMode] = useState<CompareViewMode>("slider");
  const [splitPct, setSplitPct] = useState(50);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!initialTarget) return;
    setTarget(initialTarget);
    setBandA(initialTarget.defaultBandA ?? "dss2");
    setBandB(initialTarget.defaultBandB ?? "2mass");
    setSplitPct(50);
    setExportStatus(null);
  }, [initialTarget]);

  const availableBands = useMemo(
    () => SURVEY_BANDS.filter((b) => isBandAvailableForDec(b, target.decDeg)),
    [target.decDeg]
  );

  useEffect(() => {
    if (!availableBands.some((b) => b.id === bandA)) {
      setBandA(availableBands[0]?.id ?? "dss2");
    }
    if (!availableBands.some((b) => b.id === bandB)) {
      setBandB(availableBands.find((b) => b.id === "2mass")?.id ?? "dss2");
    }
  }, [availableBands, bandA, bandB]);

  const bandAConfig = SURVEY_BANDS.find((b) => b.id === bandA) ?? FALLBACK_BAND_A;
  const bandBConfig = SURVEY_BANDS.find((b) => b.id === bandB) ?? FALLBACK_BAND_B;

  const urlA = useMemo(
    () => buildSurveyCutoutUrl(bandA, target.raDeg, target.decDeg, target.fovDeg, 768),
    [bandA, target]
  );
  const urlB = useMemo(
    () => buildSurveyCutoutUrl(bandB, target.raDeg, target.decDeg, target.fovDeg, 768),
    [bandB, target]
  );

  const selectTarget = (next: CompareTargetSpec) => {
    setTarget(next);
    if (next.defaultBandA) setBandA(next.defaultBandA);
    if (next.defaultBandB) setBandB(next.defaultBandB);
    setExportStatus(null);
  };

  const handleExport = async () => {
    setExporting(true);
    setExportStatus(null);
    const ok = await exportSplitComparePng({
      urlA,
      urlB,
      labelA: bandAConfig.shortLabel,
      labelB: bandBConfig.shortLabel,
      title: target.name,
      splitPct
    });
    setExporting(false);
    setExportStatus(
      ok
        ? "Saved wavelength comparison PNG."
        : "Cross-origin canvas export was blocked by the survey host."
    );
  };

  const targetChips = useMemo(() => {
    if (initialTarget && !CURATED_COMPARE_TARGETS.some((t) => t.id === initialTarget.id)) {
      return [initialTarget, ...CURATED_COMPARE_TARGETS];
    }
    return CURATED_COMPARE_TARGETS;
  }, [initialTarget]);

  return (
    <div className="flex flex-col gap-3">
      <div className="skyra-scroll-x flex items-center gap-1.5 pb-0.5">
        {targetChips.map((item) => {
          const active = item.id === target.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                selectTarget(item);
              }}
              className={`skyra-touch-btn shrink-0 rounded-full px-3 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                active
                  ? "bg-(--skyra-accent)/22 text-(--skyra-accent)"
                  : "bg-(--skyra-surface-hover)/25 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              {item.name}
            </button>
          );
        })}
      </div>

      <CompareToolbar
        availableBands={availableBands}
        bandA={bandA}
        bandB={bandB}
        mode={mode}
        onChangeBandA={setBandA}
        onChangeBandB={setBandB}
        onSwapBands={() => {
          setBandA(bandB);
          setBandB(bandA);
        }}
        onChangeMode={setMode}
      />

      <ImageCompareSlider
        urlA={urlA}
        urlB={urlB}
        labelA={bandAConfig.shortLabel}
        labelB={bandBConfig.shortLabel}
        altA={`${target.name} in ${bandAConfig.label}`}
        altB={`${target.name} in ${bandBConfig.label}`}
        mode={mode}
        splitPct={splitPct}
        onSplitPctChange={setSplitPct}
        aspectClassName="aspect-square max-h-[50dvh] max-w-[540px]"
      />

      <div className="flex flex-col gap-2 rounded-xl bg-(--skyra-surface-hover)/18 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-(--skyra-text-primary)">
            <span>{target.name}</span>
            <span className="text-[11px] font-normal tabular-nums text-(--skyra-text-muted)">
              {target.subtitle} · FOV {target.fovDeg.toFixed(2)}°
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-(--skyra-text-secondary)">
            {bandBConfig.explainer} Sources: {bandAConfig.credit} &amp; {bandBConfig.credit}.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={exporting}
            onClick={() => {
              void handleExport();
            }}
            className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-surface-hover)/45 px-2.5 py-1.5 text-[11px] font-medium text-(--skyra-text-primary) hover:bg-(--skyra-surface-hover) disabled:opacity-50"
          >
            <Download size={12} strokeWidth={1.5} aria-hidden="true" />
            {exporting ? "Saving…" : "Save Split PNG"}
          </button>
          {onJumpToCoords && (
            <button
              type="button"
              onClick={() => {
                onJumpToCoords(target.raDeg / 15, target.decDeg, Math.max(0.5, target.fovDeg * 1.4), target.name);
              }}
              className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-accent)/20 px-2.5 py-1.5 text-[11px] font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
            >
              <Compass size={12} strokeWidth={1.5} aria-hidden="true" />
              Jump in 3D
            </button>
          )}
        </div>
      </div>

      {exportStatus && (
        <p role="status" className="text-[11px] text-(--skyra-text-muted)">
          {exportStatus}
        </p>
      )}
    </div>
  );
}
