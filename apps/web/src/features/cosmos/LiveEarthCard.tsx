import { Globe, Pause, Play, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchEpicFrames, type EpicFrame } from "../../lib/spaceMediaClient.ts";

function formatUtcTimestamp(raw: string): string {
  const iso = raw.includes("T") ? raw : `${raw.replace(" ", "T")}Z`;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return raw;
  return new Date(parsed).toLocaleString(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short"
  });
}

function formatKmCompact(km: number | null): string {
  if (km === null) return "—";
  if (km >= 1_000_000) return `${(km / 1_000_000).toFixed(1)}M km`;
  return `${Math.round(km).toLocaleString()} km`;
}

export function LiveEarthCard() {
  const [epicFrames, setEpicFrames] = useState<readonly EpicFrame[]>([]);
  const [epicLoading, setEpicLoading] = useState(true);
  const [epicIndex, setEpicIndex] = useState(0);
  const [epicPlaying, setEpicPlaying] = useState(false);
  const [epicRefreshKey, setEpicRefreshKey] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setEpicLoading(true);
    void fetchEpicFrames(ctrl.signal)
      .then((frames) => {
        if (!ctrl.signal.aborted) {
          setEpicFrames(frames);
          setEpicIndex(0);
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setEpicLoading(false);
      });
    return () => {
      ctrl.abort();
    };
  }, [epicRefreshKey]);

  useEffect(() => {
    if (!epicPlaying || epicFrames.length < 2) return;
    const id = window.setInterval(() => {
      setEpicIndex((prev) => (prev + 1) % epicFrames.length);
    }, 900);
    return () => {
      window.clearInterval(id);
    };
  }, [epicFrames.length, epicPlaying]);

  const activeFrame = epicFrames[epicIndex] ?? null;

  return (
    <section
      aria-label="Live Earth monitor"
      className="flex flex-col gap-3 rounded-2xl border border-(--skyra-border) bg-(--skyra-surface-hover)/16 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe size={15} strokeWidth={1.6} className="text-(--skyra-accent)" aria-hidden="true" />
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-(--skyra-text-primary)">
              Live Earth · DSCOVR EPIC
            </h4>
            <p className="text-[11px] tabular-nums text-(--skyra-text-muted)">
              {activeFrame ? formatUtcTimestamp(activeFrame.date) : "Full-disk sunlit Earth from L1"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setEpicPlaying(false);
            setEpicRefreshKey((k) => k + 1);
          }}
          aria-label="Refresh live Earth frames"
          className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-surface-hover)/40 px-2 py-1 text-[11px] text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)"
        >
          <RefreshCw size={11} strokeWidth={1.5} aria-hidden="true" />
          Refresh
        </button>
      </div>

      <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-(--skyra-media-bg)">
        {epicLoading ? (
          <div className="skyra-skeleton h-full w-full" />
        ) : activeFrame ? (
          <img
            src={activeFrame.imageUrl}
            alt={`DSCOVR EPIC Earth view captured ${activeFrame.date}`}
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full items-center justify-center px-6 text-center text-xs text-(--skyra-text-muted)">
            EPIC full-disk frames are temporarily unreachable. Try refreshing later.
          </div>
        )}
      </div>

      {epicFrames.length > 0 && activeFrame && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEpicPlaying((p) => !p);
              }}
              aria-label={epicPlaying ? "Pause Earth rotation replay" : "Play Earth rotation replay"}
              className="skyra-touch-btn inline-flex shrink-0 items-center gap-1 rounded-lg bg-(--skyra-accent)/20 px-2.5 py-1 text-[11px] font-medium text-(--skyra-accent)"
            >
              {epicPlaying ? <Pause size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
              {epicPlaying ? "Pause" : "Play"}
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(0, epicFrames.length - 1)}
              value={epicIndex}
              onChange={(e) => {
                setEpicPlaying(false);
                setEpicIndex(Number(e.target.value));
              }}
              aria-label="Scrub through daily EPIC Earth frames"
              className="h-1.5 w-full accent-(--skyra-accent)"
            />
            <span className="shrink-0 text-[11px] tabular-nums text-(--skyra-text-muted)">
              {String(epicIndex + 1)}/{String(epicFrames.length)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-(--skyra-text-muted)">
            <span>
              Center{" "}
              {activeFrame.latDeg !== null && activeFrame.lonDeg !== null
                ? `${activeFrame.latDeg.toFixed(1)}°, ${activeFrame.lonDeg.toFixed(1)}°`
                : "—"}
            </span>
            <span>
              Sun {formatKmCompact(activeFrame.sunDistanceKm)} · Moon{" "}
              {formatKmCompact(activeFrame.moonDistanceKm)}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
