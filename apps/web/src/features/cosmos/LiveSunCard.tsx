import { RefreshCw, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { SDO_CHANNELS } from "./cosmosCatalog.ts";

export function LiveSunCard() {
  const [sdoChannelId, setSdoChannelId] = useState(SDO_CHANNELS[0]?.id ?? "0171");
  const [sdoCacheBust, setSdoCacheBust] = useState(0);
  const [sdoLoaded, setSdoLoaded] = useState(false);
  const [sdoError, setSdoError] = useState(false);

  const channel = SDO_CHANNELS.find((c) => c.id === sdoChannelId) ?? SDO_CHANNELS[0];
  const sdoSrc = channel ? `${channel.imageUrl}${sdoCacheBust > 0 ? `?t=${String(sdoCacheBust)}` : ""}` : "";

  useEffect(() => {
    setSdoLoaded(false);
    setSdoError(false);
  }, [sdoSrc]);

  return (
    <section
      aria-label="Live Sun monitor"
      className="flex flex-col gap-3 rounded-2xl border border-(--skyra-border) bg-(--skyra-surface-hover)/16 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sun size={15} strokeWidth={1.6} className="text-(--skyra-warning-text)" aria-hidden="true" />
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-(--skyra-text-primary)">
              Live Sun · NASA SDO
            </h4>
            <p className="text-[11px] text-(--skyra-text-muted)">
              {channel?.wavelength} · {channel?.tempLabel}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setSdoCacheBust(Date.now());
          }}
          aria-label="Refresh live Sun image"
          className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-surface-hover)/40 px-2 py-1 text-[11px] text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)"
        >
          <RefreshCw size={11} strokeWidth={1.5} aria-hidden="true" />
          Refresh
        </button>
      </div>

      <div className="skyra-scroll-x flex items-center gap-1">
        {SDO_CHANNELS.map((ch) => {
          const active = ch.id === sdoChannelId;
          return (
            <button
              key={ch.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setSdoChannelId(ch.id);
              }}
              className={`skyra-touch-btn shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                active
                  ? "bg-(--skyra-warning-bg) text-(--skyra-warning-text)"
                  : "bg-(--skyra-surface-hover)/25 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              {ch.label}
            </button>
          );
        })}
      </div>

      <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-(--skyra-media-bg)">
        {!sdoLoaded && !sdoError && <div className="skyra-skeleton absolute inset-0" />}
        {sdoError ? (
          <div className="flex h-full items-center justify-center px-6 text-center text-xs text-(--skyra-text-muted)">
            Live SDO solar image unavailable right now. Try refreshing in a moment.
          </div>
        ) : (
          <img
            src={sdoSrc}
            alt={`NASA SDO Sun in ${channel?.wavelength ?? "EUV"}`}
            onLoad={() => {
              setSdoLoaded(true);
            }}
            onError={() => {
              setSdoError(true);
            }}
            className={`h-full w-full object-contain transition-opacity duration-300 ${
              sdoLoaded ? "opacity-100" : "opacity-0"
            }`}
          />
        )}
      </div>

      <p className="text-[11px] leading-relaxed text-(--skyra-text-secondary)">
        {channel?.description} Credit: NASA / SDO &amp; AIA/HMI science teams.
      </p>
    </section>
  );
}
