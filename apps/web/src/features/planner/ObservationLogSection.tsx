import type { FramingConfig } from "@skyra/astro-core";
import { HudButton } from "@skyra/ui";
import { Bookmark, Download, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import {
  buildObservationsCsv,
  buildObservationsNinaJson,
  triggerTextDownload,
  type ObservationEntry
} from "../../lib/observationLog.ts";

export interface ObservationLogSectionProps {
  readonly entries: readonly ObservationEntry[];
  readonly framing?: FramingConfig;
  readonly customCatalogCount?: number;
  readonly onImportCustomCatalog?: (rawText: string) => {
    readonly totalCount: number;
    readonly addedCount: number;
    readonly skippedLines: number;
  };
  readonly onClearCustomCatalog?: () => void;
  readonly onUpdateNote: (id: string, note: string) => void;
  readonly onDeleteEntry: (id: string) => void;
  readonly onCenterEntry: (entry: ObservationEntry) => void;
}

export function ObservationLogSection({
  entries,
  framing,
  customCatalogCount = 0,
  onImportCustomCatalog,
  onClearCustomCatalog,
  onUpdateNote,
  onDeleteEntry,
  onCenterEntry
}: ObservationLogSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  return (
    <section
      aria-label="Session observation log and target list"
      className="space-y-2.5"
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
              data-tip="Download logged targets as CSV"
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
              data-tip="Export framing list for N.I.N.A sequencer"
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
              className="space-y-1.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/30 px-2.5 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onCenterEntry(entry);
                  }}
                  data-tip={`Center Sky Dome on ${entry.name}`}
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
                  data-tip="Delete log entry"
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

      {onImportCustomCatalog && (
        <div className="mt-3 space-y-1.5 border-t border-(--skyra-border) pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-medium uppercase tracking-wider text-(--skyra-text-muted)">
              Custom List {customCatalogCount > 0 ? `(${String(customCatalogCount)} on sky)` : ""}
            </span>
            <div className="flex items-center gap-1">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt,.tsv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  void file.text().then((txt) => {
                    const res = onImportCustomCatalog(txt);
                    setImportStatus(
                      res.addedCount > 0
                        ? `Imported ${String(res.addedCount)} targets onto Sky Dome${res.skippedLines > 0 ? ` (${String(res.skippedLines)} skipped)` : ""}.`
                        : "No valid Name, RA, Dec rows found."
                    );
                  });
                }}
              />
              <HudButton
                variant="dock"
                onClick={() => {
                  fileInputRef.current?.click();
                }}
                data-tip="Import CSV or TXT catalog (Name, RA, Dec, Mag, Type) onto Sky Dome & Search"
                className="min-h-6 gap-1 px-2 py-0.5 text-[10px]"
              >
                <Upload size={10} strokeWidth={1.5} aria-hidden="true" />
                <span>Import CSV</span>
              </HudButton>
              {customCatalogCount > 0 && onClearCustomCatalog && (
                <HudButton
                  variant="ghost"
                  onClick={() => {
                    onClearCustomCatalog();
                    setImportStatus("Cleared custom sky markers.");
                  }}
                  data-tip="Remove imported custom targets from Sky Dome"
                  className="min-h-6 px-1.5 py-0.5 text-[10px] text-(--skyra-text-muted)"
                >
                  Clear
                </HudButton>
              )}
            </div>
          </div>
          <p className="text-[9.5px] text-(--skyra-text-muted)">
            {importStatus ?? "Accepts CSV/TSV rows: Name, RA (HMS or hrs), Dec (DMS or deg), Mag, Type."}
          </p>
        </div>
      )}
    </section>
  );
}
