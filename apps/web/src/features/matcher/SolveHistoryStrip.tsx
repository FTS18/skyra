import { Check, Compass, Copy, History, Trash2 } from "lucide-react";
import { useState } from "react";
import { formatDecDms, formatRaHms } from "./matcherUtils.ts";
import type { SolveHistoryEntry } from "./solveHistory.ts";

export interface SolveHistoryStripProps {
  readonly entries: readonly SolveHistoryEntry[];
  readonly onOpenEntry?: (entry: SolveHistoryEntry) => void;
  readonly onJumpEntry: (entry: SolveHistoryEntry) => void;
  readonly onDeleteEntry: (id: string) => void;
}

export function SolveHistoryStrip({
  entries,
  onOpenEntry,
  onJumpEntry,
  onDeleteEntry
}: SolveHistoryStripProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  if (entries.length === 0) return null;

  return (
    <div className="mt-4 w-full text-left">
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
        <History size={13} strokeWidth={1.6} aria-hidden="true" />
        Recent Local Solves ({String(entries.length)})
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {entries.slice(0, 6).map((entry) => (
          <div
            key={entry.id}
            className="flex items-center gap-2.5 rounded-xl bg-(--skyra-surface-hover)/30 p-2 transition-colors hover:bg-(--skyra-surface-hover)/45"
          >
            <button
              type="button"
              onClick={() => {
                onOpenEntry?.(entry);
              }}
              data-tip="Re-open full plate analysis in modal"
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
            >
              {entry.thumbnailUrl ? (
                <img
                  src={entry.thumbnailUrl}
                  alt={entry.photoName}
                  className="h-12 w-14 shrink-0 rounded-lg bg-(--skyra-bg-canvas) object-cover"
                />
              ) : (
                <div className="flex h-12 w-14 shrink-0 items-center justify-center rounded-lg bg-(--skyra-bg-canvas)/70 text-[10px] text-(--skyra-text-muted)">
                  FITS
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[11px] font-medium text-(--skyra-text-primary)">
                  {entry.photoName}
                </div>
                <div className="truncate text-[10px] tabular-nums text-(--skyra-text-muted)">
                  {formatRaHms(entry.centerRaHours)} · {formatDecDms(entry.centerDecDeg)}
                </div>
                <div className="text-[10px] tabular-nums text-(--skyra-text-secondary)">
                  {entry.fovWidthDeg.toFixed(1)}° × {entry.fovHeightDeg.toFixed(1)}° · {entry.pixelScaleArcsec.toFixed(0)}"/px
                </div>
              </div>
            </button>
            <div className="flex shrink-0 flex-col gap-1">
              <button
                type="button"
                onClick={() => {
                  onJumpEntry(entry);
                }}
                aria-label={`Jump to ${entry.photoName}`}
                data-tip="Jump to solved region in Skyra"
                className="rounded-md bg-(--skyra-accent)/15 p-1 text-(--skyra-accent) hover:bg-(--skyra-accent)/25"
              >
                <Compass size={12} strokeWidth={1.6} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(entry.wcsHeader)
                    .then(() => {
                      setCopiedId(entry.id);
                      window.setTimeout(() => {
                        setCopiedId((curr) => (curr === entry.id ? null : curr));
                      }, 1500);
                    })
                    .catch(() => undefined);
                }}
                aria-label={`Copy WCS for ${entry.photoName}`}
                data-tip="Copy saved WCS header"
                className="rounded-md bg-(--skyra-surface-hover)/50 p-1 text-(--skyra-text-secondary) hover:text-(--skyra-text-primary)"
              >
                {copiedId === entry.id ? (
                  <Check size={12} strokeWidth={1.7} className="text-emerald-300" aria-hidden="true" />
                ) : (
                  <Copy size={12} strokeWidth={1.5} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteEntry(entry.id);
                }}
                aria-label={`Remove ${entry.photoName} from history`}
                data-tip="Delete from local solve history"
                className="rounded-md bg-(--skyra-surface-hover)/50 p-1 text-(--skyra-text-muted) hover:text-rose-300"
              >
                <Trash2 size={12} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
