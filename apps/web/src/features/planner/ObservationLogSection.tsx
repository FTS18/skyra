import type { FramingConfig } from "@skyra/astro-core";
import { HudButton } from "@skyra/ui";
import { Bookmark, Download, Trash2 } from "lucide-react";
import {
  buildObservationsCsv,
  buildObservationsNinaJson,
  triggerTextDownload,
  type ObservationEntry
} from "../../lib/observationLog.ts";

export interface ObservationLogSectionProps {
  readonly entries: readonly ObservationEntry[];
  readonly framing?: FramingConfig;
  readonly onUpdateNote: (id: string, note: string) => void;
  readonly onDeleteEntry: (id: string) => void;
  readonly onCenterEntry: (entry: ObservationEntry) => void;
}

export function ObservationLogSection({
  entries,
  framing,
  onUpdateNote,
  onDeleteEntry,
  onCenterEntry
}: ObservationLogSectionProps) {
  return (
    <section
      aria-label="Session observation log and target list"
      className="border-t border-(--skyra-border) pt-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          <Bookmark size={12} strokeWidth={1.5} aria-hidden="true" />
          <span>Observation Log ({entries.length})</span>
        </span>
        {entries.length > 0 && (
          <div className="flex items-center gap-1">
            <HudButton
              variant="dock"
              onClick={() => {
                triggerTextDownload("skyra_targets.csv", buildObservationsCsv(entries), "text/csv;charset=utf-8");
              }}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              <Download size={10} strokeWidth={1.5} aria-hidden="true" />
              <span>CSV</span>
            </HudButton>
            <HudButton
              variant="dock"
              onClick={() => {
                triggerTextDownload(
                  "skyra_nina_targets.json",
                  buildObservationsNinaJson(entries, framing),
                  "application/json"
                );
              }}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              <Download size={10} strokeWidth={1.5} aria-hidden="true" />
              <span>N.I.N.A</span>
            </HudButton>
          </div>
        )}
      </div>

      {entries.length === 0 ? (
        <p className="mt-1.5 text-[10px] text-(--skyra-text-muted)">
          Select any target on the sky and click Log to save it for tonight&apos;s session.
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="space-y-1.5 rounded-(--skyra-radius-item) border border-(--skyra-border) px-2.5 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onCenterEntry(entry);
                  }}
                  className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
                >
                  <p className="truncate font-medium text-(--skyra-text-primary)">{entry.name}</p>
                  <p className="text-[10px] tabular-nums text-(--skyra-text-muted)">
                    Mag {entry.magnitude.toFixed(1)}
                    {entry.moonSeparationDeg !== undefined
                      ? ` · Moon ${entry.moonSeparationDeg.toFixed(0)}°`
                      : ""}
                  </p>
                </button>
                <HudButton
                  variant="ghost"
                  onClick={() => {
                    onDeleteEntry(entry.id);
                  }}
                  aria-label={`Remove ${entry.name} from log`}
                  className="min-h-6 min-w-6 px-1 py-0.5 text-(--skyra-text-muted)"
                >
                  <Trash2 size={12} strokeWidth={1.5} aria-hidden="true" />
                </HudButton>
              </div>
              <input
                id={`obs-note-${entry.id}`}
                name={`obsNote-${entry.id}`}
                type="text"
                value={entry.note}
                onChange={(e) => {
                  onUpdateNote(entry.id, e.target.value);
                }}
                placeholder="Session notes (filter, exposure, seeing)..."
                aria-label={`Notes for ${entry.name}`}
                className="w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2 py-1 text-[10px] text-(--skyra-text-primary) placeholder:text-(--skyra-text-muted)"
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
