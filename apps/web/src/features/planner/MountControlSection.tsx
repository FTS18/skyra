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
import { HudButton } from "@skyra/ui";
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
      setStatusText(err instanceof Error ? err.message : "Mount connection failed");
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
      className="space-y-2 border-t border-(--skyra-border) pt-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          <Radio size={12} strokeWidth={1.5} aria-hidden="true" />
          <span>GOTO Telescope Bridge</span>
        </span>
        <div className="flex items-center gap-1">
          <HudButton
            variant="dock"
            active={protocol === "alpaca"}
            onClick={() => {
              setProtocol("alpaca");
            }}
            className="min-h-6 px-2 py-0.5 text-[10px]"
          >
            Alpaca
          </HudButton>
          <HudButton
            variant="dock"
            active={protocol === "webserial"}
            onClick={() => {
              setProtocol("webserial");
            }}
            className="min-h-6 px-2 py-0.5 text-[10px]"
          >
            LX200
          </HudButton>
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
          className="w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-2.5 py-1 text-[11px] text-(--skyra-text-primary)"
        />
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <HudButton
          variant="surface"
          shape="control"
          active={connectedLabel !== null}
          disabled={busy}
          onClick={() => {
            void handleConnect();
          }}
          className="min-h-8 px-2.5 py-1 text-[11px] sm:min-h-7 sm:text-[10px]"
        >
          {connectedLabel ? "Reconnect" : "Connect Mount"}
        </HudButton>
        <HudButton
          variant="surface"
          shape="control"
          disabled={busy || !connectedLabel || !selection}
          onClick={() => {
            void handleSlew();
          }}
          className="min-h-8 px-2.5 py-1 text-[11px] sm:min-h-7 sm:text-[10px]"
        >
          {selection ? `Slew ${selection.target.name}` : "Select Target"}
        </HudButton>
        <HudButton
          variant="surface"
          shape="control"
          disabled={busy || !connectedLabel || !selection}
          onClick={() => {
            void handleSync();
          }}
          className="min-h-8 px-2.5 py-1 text-[11px] sm:min-h-7 sm:text-[10px]"
        >
          <Compass size={11} strokeWidth={1.5} aria-hidden="true" />
          <span>Sync</span>
        </HudButton>
        <HudButton
          variant="surface"
          shape="control"
          disabled={busy || !connectedLabel}
          onClick={() => {
            void handleParkToggle();
          }}
          className="min-h-8 px-2.5 py-1 text-[11px] sm:min-h-7 sm:text-[10px]"
        >
          {liveTelemetry?.atPark ? "Unpark" : "Park"}
        </HudButton>
        <HudButton
          variant="surface"
          shape="control"
          disabled={busy || !connectedLabel}
          onClick={() => {
            void handleAbort();
          }}
          className="min-h-8 border-(--skyra-danger-border) px-2.5 py-1 text-[11px] text-(--skyra-danger-text) sm:min-h-7 sm:text-[10px]"
        >
          <StopCircle size={11} strokeWidth={1.5} aria-hidden="true" />
          <span>Abort</span>
        </HudButton>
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
