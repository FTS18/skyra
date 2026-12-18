import type { VedicPanchangSnapshot } from "@skyra/astro-core";
import { ChevronDown, ChevronUp, Crosshair, Sparkles } from "lucide-react";
import { useState } from "react";

export interface VedicPanchangSectionProps {
  readonly panchang: VedicPanchangSnapshot;
  readonly onLocateNode: (node: "rahu" | "ketu") => void;
  readonly onLocateNakshatra: () => void;
}

export function VedicPanchangSection({
  panchang,
  onLocateNode,
  onLocateNakshatra
}: VedicPanchangSectionProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section aria-label="Vedic Sky and Panchang for India" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-amber-200/90">
          <Sparkles size={12} strokeWidth={1.5} aria-hidden="true" />
          <span>India Sky &amp; Panchang</span>
        </span>
        <button
          type="button"
          onClick={() => {
            setExpanded((prev) => !prev);
          }}
          aria-expanded={expanded}
          data-tip="Show Rahu, Ketu, Shani Gochar, Sade Sati & Dhaiya details"
          className="inline-flex min-h-6 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-(--skyra-text-muted) transition-colors hover:bg-(--skyra-surface-hover)/60 hover:text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
        >
          <span>{expanded ? "Less" : "Rahu · Shani · Bhadra"}</span>
          {expanded ? (
            <ChevronUp size={11} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <ChevronDown size={11} strokeWidth={1.5} aria-hidden="true" />
          )}
        </button>
      </div>

      <div className="space-y-2 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/30 p-2.5 text-[11px]">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div>
            <span className="text-[10px] uppercase tracking-wider text-(--skyra-text-muted)">
              Tithi &amp; Karana
            </span>
            <p className="font-medium text-(--skyra-text-primary)">
              {panchang.paksha} {panchang.tithiName} · {panchang.karanaName}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {panchang.bhadraActive && (
              <span
                data-tip="Vishti Karana (half-tithi) is active in Vedic Panchang"
                className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-200"
              >
                Bhadra Active
              </span>
            )}
            {panchang.panchakActive && (
              <span
                data-tip="Moon is transiting Dhanishta–Revati Nakshatras (Kumbha/Meena)"
                className="rounded bg-sky-400/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-200"
              >
                Panchak
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-(--skyra-border) pt-2">
          <div className="min-w-0">
            <span className="text-[10px] uppercase tracking-wider text-(--skyra-text-muted)">
              Chandra Nakshatra · Rashi
            </span>
            <p className="truncate font-medium text-(--skyra-text-primary)">
              {panchang.moonNakshatra.name} ({panchang.moonNakshatra.sanskrit}) · Pada{" "}
              {panchang.moonPada} · {panchang.moonRashi.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onLocateNakshatra}
            data-tip="Point Sky Dome to the Moon's current Nakshatra"
            className="inline-flex min-h-6 shrink-0 items-center gap-1 rounded bg-(--skyra-surface-hover)/55 px-2 py-0.5 text-[10px] font-medium text-(--skyra-text-secondary) transition-colors hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
          >
            <Crosshair size={10} strokeWidth={1.5} aria-hidden="true" />
            <span>View</span>
          </button>
        </div>

        {expanded && (
          <div className="space-y-2 border-t border-(--skyra-border) pt-2 text-[10px]">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onLocateNode("rahu");
                }}
                data-tip="Locate ascending lunar ecliptic node (Rahu) on the sky"
                className="flex items-center justify-between rounded bg-(--skyra-surface-hover)/40 px-2 py-1.5 text-left transition-colors hover:bg-(--skyra-surface-hover)/75 focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
              >
                <div className="min-w-0">
                  <p className="font-medium text-(--skyra-text-primary)">
                    Rahu ({panchang.rahu.sanskrit})
                  </p>
                  <p className="truncate text-(--skyra-text-muted)">
                    {panchang.rahu.rashi.name} · {panchang.rahu.nakshatra.name}
                  </p>
                </div>
                <Crosshair size={11} strokeWidth={1.5} className="shrink-0 text-(--skyra-accent)" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => {
                  onLocateNode("ketu");
                }}
                data-tip="Locate descending lunar ecliptic node (Ketu) on the sky"
                className="flex items-center justify-between rounded bg-(--skyra-surface-hover)/40 px-2 py-1.5 text-left transition-colors hover:bg-(--skyra-surface-hover)/75 focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
              >
                <div className="min-w-0">
                  <p className="font-medium text-(--skyra-text-primary)">
                    Ketu ({panchang.ketu.sanskrit})
                  </p>
                  <p className="truncate text-(--skyra-text-muted)">
                    {panchang.ketu.rashi.name} · {panchang.ketu.nakshatra.name}
                  </p>
                </div>
                <Crosshair size={11} strokeWidth={1.5} className="shrink-0 text-(--skyra-accent)" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-1 rounded bg-(--skyra-surface-hover)/25 p-2 text-(--skyra-text-secondary)">
              <div className="flex items-center justify-between">
                <span className="text-(--skyra-text-muted)">Surya / Shani Gochar (Lahiri)</span>
                <span className="tabular-nums font-medium">
                  Surya {panchang.sunRashi.name} · Shani {panchang.shaniRashi.name}
                </span>
              </div>
              <p className="text-(--skyra-text-muted)">
                <strong className="font-medium text-(--skyra-text-primary)">Sade Sati</strong>:{" "}
                {panchang.sadeSati.settingRashi.name}, {panchang.sadeSati.peakRashi.name},{" "}
                {panchang.sadeSati.risingRashi.name} ·{" "}
                <strong className="font-medium text-(--skyra-text-primary)">Dhaiya</strong>:{" "}
                {panchang.sadeSati.dhaiyaFourthRashi.name},{" "}
                {panchang.sadeSati.dhaiyaEighthRashi.name}
              </p>
              <p className="leading-relaxed text-(--skyra-text-muted)">
                Rahu/Ketu are the Moon&apos;s ascending &amp; descending ecliptic nodes (eclipse axis).
                Bhadra (Vishti) is the 7th Karana half-tithi; Panchak is Moon in Dhanishta–Revati.
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
