import type { ObserverLocation } from "@skyra/astro-core";
import { HudButton, HudPanel } from "@skyra/ui";
import { Crosshair, MapPin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useIsMobile } from "../../hooks/useIsMobile.ts";
import { MobileSheet } from "./MobileSheet.tsx";

interface CityPreset {
  readonly label: string;
  readonly location: ObserverLocation;
}

const CITY_PRESETS: readonly CityPreset[] = [
  { label: "Mumbai", location: { latitudeDeg: 19.076, longitudeDeg: 72.8777 } },
  { label: "Delhi", location: { latitudeDeg: 28.6139, longitudeDeg: 77.209 } },
  { label: "Kanpur", location: { latitudeDeg: 26.4499, longitudeDeg: 80.3319 } },
  { label: "Bengaluru", location: { latitudeDeg: 12.9716, longitudeDeg: 77.5946 } },
  { label: "London", location: { latitudeDeg: 51.5074, longitudeDeg: -0.1278 } },
  { label: "Tokyo", location: { latitudeDeg: 35.6762, longitudeDeg: 139.6503 } },
  { label: "New York", location: { latitudeDeg: 40.7128, longitudeDeg: -74.006 } },
  { label: "Sydney", location: { latitudeDeg: -33.8688, longitudeDeg: 151.2093 } },
  { label: "Jaipur", location: { latitudeDeg: 26.9124, longitudeDeg: 75.7873 } }
];

const BORTLE_OPTIONS = [
  { label: "B2 Dark", value: 2 },
  { label: "B5 Suburb", value: 5 },
  { label: "B8 City", value: 8 }
] as const;

export interface LocationPopoverProps {
  readonly bortleClass: number;
  readonly initialLabel?: string;
  readonly initialLocation?: ObserverLocation;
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
  onChangeLocation,
  onChangeBortle
}: LocationPopoverProps) {
  const [open, setOpen] = useState(false);
  const [activeLabel, setActiveLabel] = useState(initialLabel);
  const [activeCoords, setActiveCoords] = useState<ObserverLocation>(initialLocation);
  const [gpsStatus, setGpsStatus] = useState<"idle" | "locating" | "error">("idle");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const isMobile = useIsMobile();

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
        <HudButton
          variant="surface"
          shape="control"
          onClick={handleUseGps}
          disabled={gpsStatus === "locating"}
          className="min-h-10 px-3 text-xs sm:min-h-8 sm:px-3 sm:text-xs"
        >
          <Crosshair size={14} strokeWidth={1.5} aria-hidden="true" />
          <span>
            {gpsStatus === "locating"
              ? "Locating..."
              : gpsStatus === "error"
                ? "GPS Blocked"
                : "Use GPS"}
          </span>
        </HudButton>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 sm:mt-2.5 sm:gap-1.5">
        {CITY_PRESETS.map((city) => (
          <HudButton
            key={city.label}
            variant="surface"
            shape="control"
            active={activeLabel === city.label}
            onClick={() => {
              setActiveLabel(city.label);
              setActiveCoords(city.location);
              onChangeLocation(city.location, city.label);
            }}
            className="min-h-11 py-2 text-xs transition-transform active:scale-[0.98] sm:min-h-8 sm:py-1.5"
          >
            {city.label}
          </HudButton>
        ))}
      </div>

      <div className="mt-4 sm:mt-3.5">
        <span className="text-[11px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          Light Pollution
        </span>
        <div className="mt-2 grid grid-cols-3 gap-2 sm:mt-1.5 sm:gap-1.5">
          {BORTLE_OPTIONS.map((opt) => (
            <HudButton
              key={opt.value}
              variant="surface"
              shape="control"
              active={bortleClass === opt.value}
              onClick={() => {
                onChangeBortle(opt.value);
              }}
              className="min-h-11 py-2 text-xs transition-transform active:scale-[0.98] sm:min-h-8 sm:py-1.5"
            >
              {opt.label}
            </HudButton>
          ))}
        </div>
      </div>
    </>
  );

  return (
    <div ref={containerRef} className="relative">
      <HudButton
        ref={triggerRef}
        shape="pill"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Observer location ${activeLabel}, Bortle class ${String(bortleClass)}`}
        onClick={() => {
          setOpen((prev) => !prev);
        }}
        className="h-9 min-h-0 shrink-0 gap-1 whitespace-nowrap px-2 py-1 text-[11px] sm:h-auto sm:min-h-8 sm:gap-2 sm:px-3.5 sm:py-2 sm:text-xs"
      >
        <MapPin size={13} strokeWidth={1.5} className="shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
        <span className="max-w-16 truncate sm:max-w-none">{activeLabel}</span>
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
            className="absolute top-full right-0 z-30 mt-2 w-76 p-3.5"
          >
            {locationContent}
          </HudPanel>
        )
      )}
    </div>
  );
}
