import type { ObserverLocation } from "@skyra/astro-core";
import { HudButton, HudPanel } from "@skyra/ui";
import { Crosshair, MapPin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useIsMobile } from "../../hooks/useIsMobile.ts";
import { MobileSheet } from "./MobileSheet.tsx";

type SiteRegion = "india" | "dark" | "world";

interface CityPreset {
  readonly label: string;
  readonly region: SiteRegion;
  readonly bortle: number;
  readonly location: ObserverLocation;
}

const SITE_REGIONS: readonly { readonly id: SiteRegion; readonly label: string }[] = [
  { id: "india", label: "India Cities" },
  { id: "dark", label: "Dark Skies" },
  { id: "world", label: "World" }
];

const CITY_PRESETS: readonly CityPreset[] = [
  { label: "Mumbai", region: "india", bortle: 8, location: { latitudeDeg: 19.076, longitudeDeg: 72.8777 } },
  { label: "Delhi", region: "india", bortle: 9, location: { latitudeDeg: 28.6139, longitudeDeg: 77.209 } },
  { label: "Bengaluru", region: "india", bortle: 8, location: { latitudeDeg: 12.9716, longitudeDeg: 77.5946 } },
  { label: "Kolkata", region: "india", bortle: 9, location: { latitudeDeg: 22.5726, longitudeDeg: 88.3639 } },
  { label: "Chennai", region: "india", bortle: 8, location: { latitudeDeg: 13.0827, longitudeDeg: 80.2707 } },
  { label: "Hyderabad", region: "india", bortle: 8, location: { latitudeDeg: 17.385, longitudeDeg: 78.4867 } },
  { label: "Pune", region: "india", bortle: 7, location: { latitudeDeg: 18.5204, longitudeDeg: 73.8567 } },
  { label: "Jaipur", region: "india", bortle: 7, location: { latitudeDeg: 26.9124, longitudeDeg: 75.7873 } },
  { label: "Kanpur", region: "india", bortle: 8, location: { latitudeDeg: 26.4499, longitudeDeg: 80.3319 } },
  { label: "Hanle", region: "dark", bortle: 1, location: { latitudeDeg: 32.7794, longitudeDeg: 78.9642 } },
  { label: "Spiti", region: "dark", bortle: 1, location: { latitudeDeg: 32.2461, longitudeDeg: 78.0349 } },
  { label: "Kavalur", region: "dark", bortle: 4, location: { latitudeDeg: 12.5747, longitudeDeg: 78.8286 } },
  { label: "Devasthal", region: "dark", bortle: 4, location: { latitudeDeg: 29.3614, longitudeDeg: 79.685 } },
  { label: "Rann Kutch", region: "dark", bortle: 3, location: { latitudeDeg: 23.7337, longitudeDeg: 69.8597 } },
  { label: "Mt Abu", region: "dark", bortle: 4, location: { latitudeDeg: 24.5926, longitudeDeg: 72.7156 } },
  { label: "London", region: "world", bortle: 8, location: { latitudeDeg: 51.5074, longitudeDeg: -0.1278 } },
  { label: "Tokyo", region: "world", bortle: 9, location: { latitudeDeg: 35.6762, longitudeDeg: 139.6503 } },
  { label: "New York", region: "world", bortle: 9, location: { latitudeDeg: 40.7128, longitudeDeg: -74.006 } },
  { label: "Sydney", region: "world", bortle: 7, location: { latitudeDeg: -33.8688, longitudeDeg: 151.2093 } },
  { label: "Atacama", region: "world", bortle: 1, location: { latitudeDeg: -24.6272, longitudeDeg: -70.4042 } },
  { label: "Mauna Kea", region: "world", bortle: 1, location: { latitudeDeg: 19.8207, longitudeDeg: -155.4681 } }
];

const BORTLE_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

function describeBortle(bortle: number): string {
  if (bortle <= 2) return `B${String(bortle)} Dark`;
  if (bortle <= 4) return `B${String(bortle)} Rural`;
  if (bortle <= 6) return `B${String(bortle)} Suburb`;
  return `B${String(bortle)} City`;
}

export interface LocationPopoverProps {
  readonly bortleClass: number;
  readonly initialLabel?: string;
  readonly initialLocation?: ObserverLocation;
  readonly compact?: boolean;
  readonly popoverAlign?: "left" | "right";
  readonly onChangeLocation: (location: ObserverLocation, label: string) => void;
  readonly onChangeBortle: (bortle: number) => void;
}

async function resolveCityName(lat: number, lon: number): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, 3000);
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${String(lat)}&longitude=${String(lon)}&localityLanguage=en`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      readonly city?: string;
      readonly locality?: string;
      readonly principalSubdivision?: string;
    };
    const name = data.city?.trim() || data.locality?.trim() || data.principalSubdivision?.trim();
    return name || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function LocationPopover({
  bortleClass,
  initialLabel = "Mumbai",
  initialLocation = { latitudeDeg: 19.076, longitudeDeg: 72.8777 },
  compact = false,
  popoverAlign = "right",
  onChangeLocation,
  onChangeBortle
}: LocationPopoverProps) {
  const [open, setOpen] = useState(false);
  const [activeLabel, setActiveLabel] = useState(initialLabel);
  const [activeCoords, setActiveCoords] = useState<ObserverLocation>(initialLocation);
  const [latDraft, setLatDraft] = useState(initialLocation.latitudeDeg.toFixed(4));
  const [lonDraft, setLonDraft] = useState(initialLocation.longitudeDeg.toFixed(4));
  const [coordError, setCoordError] = useState<string | null>(null);
  const [gpsStatus, setGpsStatus] = useState<"idle" | "locating" | "error">("idle");
  const [siteRegion, setSiteRegion] = useState<SiteRegion>(() => {
    const matched = CITY_PRESETS.find((c) => c.label === initialLabel);
    return matched?.region ?? "india";
  });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const isMobile = useIsMobile();

  useEffect(() => {
    setActiveLabel(initialLabel);
    setActiveCoords(initialLocation);
    setLatDraft(initialLocation.latitudeDeg.toFixed(4));
    setLonDraft(initialLocation.longitudeDeg.toFixed(4));
  }, [initialLabel, initialLocation]);

  useEffect(() => {
    if (!open || isMobile) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isMobile, open]);

  const handleUseGps = () => {
    if (!("geolocation" in navigator)) {
      setGpsStatus("error");
      return;
    }
    setGpsStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const loc: ObserverLocation = { latitudeDeg: lat, longitudeDeg: lon };
        const fallbackLabel = `${lat.toFixed(1)}°, ${lon.toFixed(1)}°`;
        setActiveCoords(loc);
        setActiveLabel(fallbackLabel);
        onChangeLocation(loc, fallbackLabel);
        setGpsStatus("idle");

        void resolveCityName(lat, lon).then((city) => {
          if (!city) return;
          setActiveLabel(city);
          onChangeLocation(loc, city);
        });
      },
      () => {
        setGpsStatus("error");
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const locationContent = (
    <>
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="text-[11px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
            Observer Site
          </span>
          <p className="text-xs tabular-nums text-(--skyra-text-secondary) sm:text-[10px]">
            {Math.abs(activeCoords.latitudeDeg).toFixed(2)}°
            {activeCoords.latitudeDeg >= 0 ? "N" : "S"},{" "}
            {Math.abs(activeCoords.longitudeDeg).toFixed(2)}°
            {activeCoords.longitudeDeg >= 0 ? "E" : "W"}
          </p>
        </div>
        <button
          type="button"
          onClick={handleUseGps}
          disabled={gpsStatus === "locating"}
          data-tip="Detect current GPS coordinates & city name"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/50 px-3 text-[11px] font-medium text-(--skyra-text-primary) transition-colors hover:bg-(--skyra-surface-hover) disabled:pointer-events-none disabled:opacity-50 sm:min-h-7 sm:px-2.5 sm:text-[10px]"
        >
          <Crosshair size={13} strokeWidth={1.5} aria-hidden="true" />
          <span>
            {gpsStatus === "locating"
              ? "Locating..."
              : gpsStatus === "error"
                ? "GPS Blocked"
                : "Use GPS"}
          </span>
        </button>
      </div>

      <div
        role="group"
        aria-label="Observer region filter"
        className="mt-3 grid grid-cols-3 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5 sm:mt-2.5"
      >
        {SITE_REGIONS.map((reg) => {
          const active = siteRegion === reg.id;
          return (
            <button
              key={reg.id}
              type="button"
              onClick={() => {
                setSiteRegion(reg.id);
              }}
              aria-pressed={active}
              className={`min-h-7 rounded px-2 py-1 text-[10px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
                active
                  ? "bg-sky-400/22 text-(--skyra-text-primary)"
                  : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              {reg.label}
            </button>
          );
        })}
      </div>

      <div className="mt-2 grid grid-cols-3 gap-1 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/30 p-1">
        {CITY_PRESETS.filter((city) => city.region === siteRegion).map((city) => {
          const active = activeLabel === city.label;
          return (
            <button
              key={city.label}
              type="button"
              onClick={() => {
                setActiveLabel(city.label);
                setActiveCoords(city.location);
                setLatDraft(city.location.latitudeDeg.toFixed(4));
                setLonDraft(city.location.longitudeDeg.toFixed(4));
                setCoordError(null);
                onChangeLocation(city.location, city.label);
                onChangeBortle(city.bortle);
              }}
              aria-pressed={active}
              className={`min-h-9 rounded-(--skyra-radius-item) px-1.5 py-1.5 text-xs font-medium transition-colors active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) sm:min-h-7 sm:text-[11px] ${
                active
                  ? "bg-sky-400/22 text-(--skyra-text-primary)"
                  : "text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover)/50 hover:text-(--skyra-text-primary)"
              }`}
            >
              {city.label}
            </button>
          );
        })}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const lat = Number(latDraft);
          const lon = Number(lonDraft);
          if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
            setCoordError("Lat must be -90..90 and Lon -180..180");
            return;
          }
          setCoordError(null);
          const loc: ObserverLocation = { latitudeDeg: lat, longitudeDeg: lon };
          const label = `${lat.toFixed(1)}°, ${lon.toFixed(1)}°`;
          setActiveCoords(loc);
          setActiveLabel(label);
          onChangeLocation(loc, label);
          void resolveCityName(lat, lon).then((city) => {
            if (!city) return;
            setActiveLabel(city);
            onChangeLocation(loc, city);
          });
        }}
        className="mt-3 border-t border-(--skyra-border) pt-2.5"
      >
        <div className="flex items-end gap-1.5">
          <label className="min-w-0 flex-1">
            <span className="text-[10px] text-(--skyra-text-muted)">Lat (°)</span>
            <input
              type="number"
              step="any"
              min={-90}
              max={90}
              value={latDraft}
              onChange={(e) => {
                setLatDraft(e.target.value);
              }}
              className="mt-0.5 w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2 py-1 text-[11px] tabular-nums text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
            />
          </label>
          <label className="min-w-0 flex-1">
            <span className="text-[10px] text-(--skyra-text-muted)">Lon (°)</span>
            <input
              type="number"
              step="any"
              min={-180}
              max={180}
              value={lonDraft}
              onChange={(e) => {
                setLonDraft(e.target.value);
              }}
              className="mt-0.5 w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2 py-1 text-[11px] tabular-nums text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
            />
          </label>
          <HudButton
            type="submit"
            variant="surface"
            shape="control"
            className="min-h-7 shrink-0 px-2.5 py-1 text-[10px]"
          >
            Set
          </HudButton>
        </div>
        {coordError && (
          <p className="mt-1 text-[10px] text-(--skyra-danger-text)">{coordError}</p>
        )}
      </form>

      <div className="mt-3.5 sm:mt-3">
        <div className="flex items-center justify-between">
          <span
            data-tip="Bortle sky darkness scale (1 = pristine dark sky, 9 = inner city glare)"
            className="text-[11px] font-medium tracking-wider uppercase text-(--skyra-text-muted)"
          >
            Light Pollution
          </span>
          <span className="text-[10px] font-medium tabular-nums text-(--skyra-accent)">
            {describeBortle(bortleClass)}
          </span>
        </div>
        <div
          role="group"
          aria-label="Select Bortle light pollution class 1 to 9"
          className="mt-2 grid grid-cols-9 gap-1 sm:mt-1.5"
        >
          {BORTLE_LEVELS.map((level) => {
            const active = bortleClass === level;
            return (
              <button
                key={level}
                type="button"
                onClick={() => {
                  onChangeBortle(level);
                }}
                aria-pressed={active}
                aria-label={`Bortle class ${String(level)}`}
                data-tip={`Bortle ${String(level)} · ${describeBortle(level).replace(/^B\d+\s*/, "")}`}
                className={`min-h-9 rounded-(--skyra-radius-item) text-[11px] font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) sm:min-h-7 ${
                  active
                    ? "bg-sky-400/22 text-(--skyra-text-primary) ring-1 ring-sky-400/50"
                    : "bg-(--skyra-surface-hover)/45 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
                }`}
              >
                {level}
              </button>
            );
          })}
        </div>
        <div className="mt-1 flex justify-between text-[9px] text-(--skyra-text-muted)">
          <span>Dark sky</span>
          <span>Suburb</span>
          <span>City</span>
        </div>
      </div>
    </>
  );

  return (
    <div ref={containerRef} className="relative">
      <HudButton
        ref={triggerRef}
        shape={compact ? "control" : "pill"}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Observer location ${activeLabel}, Bortle class ${String(bortleClass)}`}
        data-tip="Change observer site & Bortle sky darkness (1–9)"
        onClick={() => {
          setOpen((prev) => !prev);
        }}
        className={
          compact
            ? "h-7 min-h-0 max-w-36 shrink-0 gap-1.5 whitespace-nowrap px-2 py-0.5 text-[11px]"
            : "h-9 min-h-0 shrink-0 gap-1 whitespace-nowrap px-2 py-1 text-[11px] sm:h-auto sm:min-h-8 sm:gap-2 sm:px-3.5 sm:py-2 sm:text-xs"
        }
      >
        <MapPin size={12} strokeWidth={1.5} className="shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
        <span className={compact ? "max-w-20 truncate" : "max-w-16 truncate sm:max-w-none"}>
          {activeLabel}
        </span>
        <span className="rounded bg-(--skyra-surface-hover) px-1.5 py-0.5 text-[10px] tabular-nums text-(--skyra-text-muted)">
          B{bortleClass}
        </span>
      </HudButton>

      {isMobile ? (
        <MobileSheet
          open={open}
          title="Location & Sky Quality"
          ariaLabel="Location and sky darkness settings"
          icon={<MapPin size={15} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />}
          onClose={() => {
            setOpen(false);
          }}
        >
          {locationContent}
        </MobileSheet>
      ) : (
        open && (
          <HudPanel
            role="dialog"
            aria-label="Location and sky darkness settings"
            className={`absolute top-full ${popoverAlign === "left" ? "left-0" : "right-0"} z-40 mt-2 w-76 p-3.5`}
          >
            {locationContent}
          </HudPanel>
        )
      )}
    </div>
  );
}
