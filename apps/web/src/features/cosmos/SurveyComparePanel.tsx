import { RotateCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  buildSurveyCutoutUrl,
  isBandAvailableForDec,
  SURVEY_BANDS,
  type SurveyBandId
} from "./cosmosCatalog.ts";
import { ImageCompareSlider, type CompareViewMode } from "./ImageCompareSlider.tsx";

export interface SurveyComparePanelProps {
  readonly imageUrl: string | null;
  readonly title: string;
  readonly raDeg: number;
  readonly decDeg: number;
  readonly fovDeg: number;
  readonly rollDeg: number;
  readonly parity: -1 | 1;
  readonly photoLabel?: string;
}

const SURVEY_ORDER: readonly SurveyBandId[] = [
  "panstarrs",
  "dss2",
  "legacy",
  "2mass",
  "wise",
  "halpha",
  "xray"
];

export function SurveyComparePanel({
  imageUrl,
  title,
  raDeg,
  decDeg,
  fovDeg,
  rollDeg,
  parity,
  photoLabel = "Photo"
}: SurveyComparePanelProps) {
  const availableBands = useMemo(
    () =>
      SURVEY_ORDER.map((id) => SURVEY_BANDS.find((b) => b.id === id)).filter(
        (b): b is NonNullable<typeof b> => Boolean(b && isBandAvailableForDec(b, decDeg))
      ),
    [decDeg]
  );

  const [bandId, setBandId] = useState<SurveyBandId>(() => availableBands[0]?.id ?? "dss2");
  const [mode, setMode] = useState<CompareViewMode>("slider");
  const [matchRoll, setMatchRoll] = useState(true);

  useEffect(() => {
    if (!availableBands.some((b) => b.id === bandId)) {
      setBandId(availableBands[0]?.id ?? "dss2");
    }
  }, [availableBands, bandId]);

  const surveyUrl = useMemo(
    () => buildSurveyCutoutUrl(bandId, raDeg, decDeg, fovDeg, 768),
    [bandId, decDeg, fovDeg, raDeg]
  );
  const activeBand = availableBands.find((b) => b.id === bandId) ?? availableBands[0] ?? SURVEY_BANDS[0];
  const activeBandLabel = activeBand?.label ?? "Survey";
  const activeBandShort = activeBand?.shortLabel ?? "Survey";
  const activeBandCredit = activeBand?.credit ?? "CDS";

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--skyra-surface-hover)/22 p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Choose official sky survey"
            value={bandId}
            onChange={(e) => {
              setBandId(e.target.value as SurveyBandId);
            }}
            className="skyra-touch-btn rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/70 px-2 py-1 text-[11px] text-(--skyra-text-primary)"
          >
            {availableBands.map((b) => (
              <option key={b.id} value={b.id} className="bg-(--skyra-bg-surface) text-(--skyra-text-primary)">
                {b.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            aria-pressed={matchRoll}
            onClick={() => {
              setMatchRoll((v) => !v);
            }}
            className={`skyra-touch-btn inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
              matchRoll
                ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                : "bg-(--skyra-surface-hover)/35 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
            }`}
          >
            <RotateCw size={11} strokeWidth={1.5} aria-hidden="true" />
            Match Roll ({rollDeg.toFixed(0)}°)
          </button>
        </div>

        <div className="flex items-center gap-0.5 rounded-lg bg-(--skyra-bg-canvas)/60 p-0.5">
          {(
            [
              { id: "slider", label: "Slider" },
              { id: "overlay", label: "Fade" },
              { id: "side", label: "Side by Side" }
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={mode === opt.id}
              onClick={() => {
                setMode(opt.id);
              }}
              className={`skyra-touch-btn rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                mode === opt.id
                  ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                  : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {imageUrl ? (
        <ImageCompareSlider
          urlA={imageUrl}
          urlB={surveyUrl}
          labelA={photoLabel}
          labelB={activeBandShort}
          altA={title}
          altB={`${activeBandLabel} cutout at solved coordinates`}
          mode={mode}
          rotateBDeg={matchRoll ? rollDeg : 0}
          flipBX={matchRoll && parity < 0}
          aspectClassName="aspect-square max-h-[50dvh] max-w-[600px]"
        />
      ) : (
        <div className="skyra-skeleton mx-auto aspect-square max-h-[50dvh] w-full max-w-[600px] rounded-xl" />
      )}

      <p
        data-tip={`Comparing against ${activeBandCredit} centered at RA ${raDeg.toFixed(3)}°, Dec ${decDeg.toFixed(3)}° (${fovDeg.toFixed(2)}° field). Roll alignment is approximate for non-square frames.`}
        className="truncate text-[11px] tabular-nums text-(--skyra-text-muted)"
      >
        {activeBandCredit} · RA {raDeg.toFixed(3)}° · Dec {decDeg.toFixed(3)}° · {fovDeg.toFixed(2)}° FOV · Approx. roll
      </p>
    </div>
  );
}
