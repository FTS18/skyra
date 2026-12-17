import type { ObserverLocation } from "@skyra/astro-core";
import { HudButton, HudPanel } from "@skyra/ui";
import { Crosshair, MapPin } from "lucide-react";
import { useEffect, useRef, useState } from "react";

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

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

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
        className="gap-2 px-3.5 py-2"
      >
        <MapPin size={14} strokeWidth={1.5} aria-hidden="true" />
        <span>{activeLabel}</span>
        <span className="rounded bg-(--skyra-surface-hover) px-1.5 py-0.5 text-[10px] tabular-nums text-(--skyra-text-muted)">
          B{bortleClass}
        </span>
      </HudButton>

      {open && (
        <HudPanel
          role="dialog"
          aria-label="Location and sky darkness settings"
          className="absolute top-full right-0 z-30 mt-2 w-76 p-3.5"
        >
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[11px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
                Observer Site
              </span>
              <p className="text-[10px] tabular-nums text-(--skyra-text-secondary)">
                {Math.abs(activeCoords.latitudeDeg).toFixed(2)}°
                {activeCoords.latitudeDeg >= 0 ? "N" : "S"},{" "}
                {Math.abs(activeCoords.longitudeDeg).toFixed(2)}°
                {activeCoords.longitudeDeg >= 0 ? "E" : "W"}
              </p>
            </div>
            <HudButton
              variant="dock"
              onClick={handleUseGps}
              disabled={gpsStatus === "locating"}
            >
              <Crosshair size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>
                {gpsStatus === "locating"
                  ? "Locating..."
                  : gpsStatus === "error"
                    ? "GPS Blocked"
                    : "Use GPS"}
              </span>
            </HudButton>
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-1.5">
            {CITY_PRESETS.map((city) => (
              <HudButton
                key={city.label}
                variant="dock"
                active={activeLabel === city.label}
                onClick={() => {
                  setActiveLabel(city.label);
                  setActiveCoords(city.location);
                  onChangeLocation(city.location, city.label);
                }}
                className="rounded-(--skyra-radius-item) py-1.5"
              >
                {city.label}
              </HudButton>
            ))}
          </div>

          <div className="mt-3.5">
            <span className="text-[11px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
              Light Pollution
            </span>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {BORTLE_OPTIONS.map((opt) => (
                <HudButton
                  key={opt.value}
                  variant="dock"
                  active={bortleClass === opt.value}
                  onClick={() => {
                    onChangeBortle(opt.value);
                  }}
                  className="rounded-(--skyra-radius-item) py-1.5"
                >
                  {opt.label}
                </HudButton>
              ))}
            </div>
          </div>
        </HudPanel>
      )}
    </div>
  );
}
