import {
  abortAlpacaMountSlew,
  buildLx200SlewCommands,
  buildLx200SyncCommands,
  pollAlpacaMountState,
  sendSerialCommands,
  setAlpacaParkState,
  slewAlpacaMount,
  syncAlpacaMount,
  verifyAlpacaMount,
  type MountLiveTelemetry,
  type MountProtocol,
  type SerialPortLike
} from "@skyra/astro-core";
import { Compass, Radio, StopCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { EnrichedSelection } from "../../hooks/useSkyraEngine.ts";

interface NavigatorWithSerial {
  readonly serial?: {
    requestPort: () => Promise<SerialPortLike>;
  };
}

export interface MountControlSectionProps {
  readonly selection: EnrichedSelection | null;
  readonly onMountPointerChange?: (raHours: number | null, decDeg: number | null) => void;
}

function formatMountError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const msg = err.message;
  if (msg.includes("No port selected")) return "Serial port selection canceled.";
  if (msg.includes("Failed to fetch") || msg.includes("NetworkError")) {
    return "Mount endpoint unreachable. Check Alpaca server URL.";
  }
  if (msg.includes("timed out") || msg.includes("AbortError")) {
    return "Mount connection timed out.";
  }
  return msg;
}

export function MountControlSection({
  selection,
  onMountPointerChange
}: MountControlSectionProps) {
  const [protocol, setProtocol] = useState<MountProtocol>("alpaca");
  const [alpacaUrl, setAlpacaUrl] = useState("http://127.0.0.1:11111");
  const [connectedLabel, setConnectedLabel] = useState<string | null>(null);
  const [liveTelemetry, setLiveTelemetry] = useState<MountLiveTelemetry | null>(null);
  const [statusText, setStatusText] = useState("Disconnected");
  const [busy, setBusy] = useState(false);
  const serialPortRef = useRef<SerialPortLike | null>(null);

  useEffect(() => {
    if (!connectedLabel || protocol !== "alpaca") {
      setLiveTelemetry(null);
      onMountPointerChange?.(null, null);
      return;
    }
    let cancelled = false;
    const poll = (): void => {
      void pollAlpacaMountState(alpacaUrl)
        .then((t) => {
          if (cancelled) return;
          setLiveTelemetry(t);
          onMountPointerChange?.(t.raHours, t.decDeg);
        })
        .catch(() => {
          // Preserve last mount crosshair sample if a poll tick drops.
        });
    };
    poll();
    const id = window.setInterval(poll, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [alpacaUrl, connectedLabel, onMountPointerChange, protocol]);

  const handleConnect = async (): Promise<void> => {
    setBusy(true);
    try {
      if (protocol === "alpaca") {
        const name = await verifyAlpacaMount(alpacaUrl);
        setConnectedLabel(name);
        setStatusText(`Connected: ${name}`);
      } else {
        const nav = navigator as unknown as NavigatorWithSerial;
        if (!nav.serial) {
          setStatusText("WebSerial unavailable in this browser");
          return;
        }
        const port = await nav.serial.requestPort();
        await port.open({ baudRate: 9600 });
        serialPortRef.current = port;
        setConnectedLabel("LX200 Serial");
        setStatusText("Connected: Serial 9600 baud");
      }
    } catch (err: unknown) {
      setConnectedLabel(null);
      setStatusText(formatMountError(err, "Mount connection failed"));
    } finally {
      setBusy(false);
    }
  };

  const handleSlew = async (): Promise<void> => {
    if (!selection || !connectedLabel) return;
    setBusy(true);
    try {
      const { raHours, decDeg, name } = selection.target;
      if (protocol === "alpaca") {
        await slewAlpacaMount(alpacaUrl, raHours, decDeg);
      } else if (serialPortRef.current) {
        await sendSerialCommands(serialPortRef.current, buildLx200SlewCommands(raHours, decDeg));
        onMountPointerChange?.(raHours, decDeg);
      }
      setStatusText(`Slewing to ${name}`);
    } catch (err: unknown) {
      setStatusText(err instanceof Error ? err.message : "Mount slew failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async (): Promise<void> => {
    if (!selection || !connectedLabel) return;
    setBusy(true);
    try {
      const { raHours, decDeg, name } = selection.target;
      if (protocol === "alpaca") {
        await syncAlpacaMount(alpacaUrl, raHours, decDeg);
      } else if (serialPortRef.current) {
        await sendSerialCommands(serialPortRef.current, buildLx200SyncCommands(raHours, decDeg));
        onMountPointerChange?.(raHours, decDeg);
      }
      setStatusText(`Synced mount to ${name}`);
    } catch (err: unknown) {
      setStatusText(err instanceof Error ? err.message : "Mount sync failed");
    } finally {
      setBusy(false);
    }
  };

  const handleParkToggle = async (): Promise<void> => {
    if (!connectedLabel) return;
    setBusy(true);
    const nextPark = !(liveTelemetry?.atPark ?? false);
    try {
      if (protocol === "alpaca") {
        await setAlpacaParkState(alpacaUrl, nextPark);
      } else if (serialPortRef.current) {
        await sendSerialCommands(serialPortRef.current, [":hP#"]);
      }
      setStatusText(nextPark ? "Mount parked" : "Mount unparked");
    } catch (err: unknown) {
      setStatusText(err instanceof Error ? err.message : "Park command failed");
    } finally {
      setBusy(false);
    }
  };

  const handleAbort = async (): Promise<void> => {
    if (!connectedLabel) return;
    setBusy(true);
    try {
      if (protocol === "alpaca") {
        await abortAlpacaMountSlew(alpacaUrl);
      } else if (serialPortRef.current) {
        await sendSerialCommands(serialPortRef.current, [":Q#"]);
      }
      setStatusText("Slew aborted");
    } catch (err: unknown) {
      setStatusText(err instanceof Error ? err.message : "Abort failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="GOTO telescope mount bridge"
      className="space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          <Radio size={12} strokeWidth={1.5} aria-hidden="true" />
          <span>GOTO Telescope Bridge</span>
        </span>
        <div
          role="group"
          aria-label="Mount protocol"
          className="grid grid-cols-2 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5"
        >
          <button
            type="button"
            onClick={() => {
              setProtocol("alpaca");
            }}
            aria-pressed={protocol === "alpaca"}
            data-tip="Connect via ASCOM Alpaca REST API over Wi-Fi/LAN"
            className={`min-h-6 rounded px-2.5 py-0.5 text-[10px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
              protocol === "alpaca"
                ? "bg-sky-400/18 text-(--skyra-text-primary)"
                : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
            }`}
          >
            Alpaca
          </button>
          <button
            type="button"
            onClick={() => {
              setProtocol("webserial");
            }}
            aria-pressed={protocol === "webserial"}
            data-tip="Connect via Meade LX200 USB-Serial (WebSerial)"
            className={`min-h-6 rounded px-2.5 py-0.5 text-[10px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
              protocol === "webserial"
                ? "bg-sky-400/18 text-(--skyra-text-primary)"
                : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
            }`}
          >
            LX200
          </button>
        </div>
      </div>

      {protocol === "alpaca" && (
        <input
          id="skyra-alpaca-url"
          name="alpacaUrl"
          type="url"
          value={alpacaUrl}
          onChange={(e) => {
            setAlpacaUrl(e.target.value);
          }}
          aria-label="ASCOM Alpaca endpoint URL"
          className="w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2.5 py-1.5 text-[11px] text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
        />
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void handleConnect();
          }}
          data-tip="Establish connection with telescope mount"
          className={`min-h-8 rounded-(--skyra-radius-item) px-2.5 py-1 text-[11px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-45 sm:min-h-7 sm:text-[10px] ${
            connectedLabel !== null
              ? "bg-sky-400/18 text-(--skyra-accent)"
              : "bg-(--skyra-surface-hover)/45 text-(--skyra-text-primary) hover:bg-(--skyra-surface-hover)/80"
          }`}
        >
          {connectedLabel ? "Reconnect" : "Connect Mount"}
        </button>
        <button
          type="button"
          disabled={busy || !connectedLabel || !selection}
          onClick={() => {
            void handleSlew();
          }}
          data-tip="Move telescope mount to selected sky target"
          className="min-h-8 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/45 px-2.5 py-1 text-[11px] font-medium text-(--skyra-text-primary) transition-colors hover:bg-(--skyra-surface-hover)/80 disabled:pointer-events-none disabled:opacity-45 sm:min-h-7 sm:text-[10px]"
        >
          {selection ? `Slew ${selection.target.name}` : "Select Target"}
        </button>
        <button
          type="button"
          disabled={busy || !connectedLabel || !selection}
          onClick={() => {
            void handleSync();
          }}
          data-tip="Calibrate mount alignment using selected object"
          className="inline-flex min-h-8 items-center gap-1 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/45 px-2.5 py-1 text-[11px] font-medium text-(--skyra-text-primary) transition-colors hover:bg-(--skyra-surface-hover)/80 disabled:pointer-events-none disabled:opacity-45 sm:min-h-7 sm:text-[10px]"
        >
          <Compass size={11} strokeWidth={1.5} aria-hidden="true" />
          <span>Sync</span>
        </button>
        <button
          type="button"
          disabled={busy || !connectedLabel}
          onClick={() => {
            void handleParkToggle();
          }}
          data-tip={liveTelemetry?.atPark ? "Unpark mount for slewing" : "Slew mount to home park position"}
          className="min-h-8 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/45 px-2.5 py-1 text-[11px] font-medium text-(--skyra-text-primary) transition-colors hover:bg-(--skyra-surface-hover)/80 disabled:pointer-events-none disabled:opacity-45 sm:min-h-7 sm:text-[10px]"
        >
          {liveTelemetry?.atPark ? "Unpark" : "Park"}
        </button>
        <button
          type="button"
          disabled={busy || !connectedLabel}
          onClick={() => {
            void handleAbort();
          }}
          data-tip="Immediately halt mount slew"
          className="inline-flex min-h-8 items-center gap-1 rounded-(--skyra-radius-item) bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium text-(--skyra-danger-text) transition-colors hover:bg-rose-500/25 disabled:pointer-events-none disabled:opacity-45 sm:min-h-7 sm:text-[10px]"
        >
          <StopCircle size={11} strokeWidth={1.5} aria-hidden="true" />
          <span>Abort</span>
        </button>
      </div>

      {liveTelemetry && (
        <p className="text-[10px] tabular-nums text-sky-300">
          Mount RA {liveTelemetry.raHours.toFixed(2)}h · Dec {liveTelemetry.decDeg.toFixed(2)}° ·{" "}
          {liveTelemetry.atPark ? "Parked" : liveTelemetry.slewing ? "Slewing" : liveTelemetry.tracking ? "Tracking" : "Idle"}
        </p>
      )}
      <p className="text-[10px] text-(--skyra-text-muted)">{statusText}</p>
    </section>
  );
}
