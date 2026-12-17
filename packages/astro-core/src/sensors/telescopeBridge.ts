export type MountProtocol = "alpaca" | "webserial";

export interface MountConnectionState {
  readonly protocol: MountProtocol;
  readonly connected: boolean;
  readonly label: string;
}

export interface MountLiveTelemetry {
  readonly raHours: number;
  readonly decDeg: number;
  readonly slewing: boolean;
  readonly atPark: boolean;
  readonly tracking: boolean;
}

export interface SerialPortLike {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
}

function padTwo(value: number): string {
  return String(Math.floor(value)).padStart(2, "0");
}

export function formatLx200Ra(raHours: number): string {
  const normalized = ((raHours % 24) + 24) % 24;
  const hours = Math.floor(normalized);
  const remMinutes = (normalized - hours) * 60;
  const minutes = Math.floor(remMinutes);
  const seconds = Math.min(59, Math.round((remMinutes - minutes) * 60));
  return `${padTwo(hours)}:${padTwo(minutes)}:${padTwo(seconds)}`;
}

export function formatLx200Dec(decDeg: number): string {
  const clamped = Math.max(-90, Math.min(90, decDeg));
  const sign = clamped < 0 ? "-" : "+";
  const abs = Math.abs(clamped);
  const deg = Math.floor(abs);
  const min = Math.min(59, Math.round((abs - deg) * 60));
  return `${sign}${padTwo(deg)}*${padTwo(min)}`;
}

export function parseLx200Ra(raw: string): number | null {
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(raw);
  if (!m) return null;
  return Number(m[1]) + Number(m[2]) / 60 + Number(m[3] ?? 0) / 3600;
}

export function parseLx200Dec(raw: string): number | null {
  const m = /([+-]?\d{1,2})[*°:](\d{2})(?::(\d{2}))?/.exec(raw);
  if (!m) return null;
  const deg = Number(m[1]);
  const sign = deg < 0 || raw.trim().startsWith("-") ? -1 : 1;
  return sign * (Math.abs(deg) + Number(m[2]) / 60 + Number(m[3] ?? 0) / 3600);
}

export function buildLx200SlewCommands(raHours: number, decDeg: number): readonly string[] {
  return [`:Sr${formatLx200Ra(raHours)}#`, `:Sd${formatLx200Dec(decDeg)}#`, ":MS#"];
}

export function buildLx200SyncCommands(raHours: number, decDeg: number): readonly string[] {
  return [`:Sr${formatLx200Ra(raHours)}#`, `:Sd${formatLx200Dec(decDeg)}#`, ":CM#"];
}

async function fetchAlpacaNumber(url: string): Promise<number> {
  const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
  if (!res.ok) throw new Error(`HTTP ${String(res.status)}`);
  const data = (await res.json()) as { readonly Value?: unknown };
  return typeof data.Value === "number" ? data.Value : 0;
}

async function fetchAlpacaBoolean(url: string): Promise<boolean> {
  const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
  if (!res.ok) return false;
  const data = (await res.json()) as { readonly Value?: unknown };
  return Boolean(data.Value);
}

export async function pollAlpacaMountState(baseUrl: string, deviceNumber = 0): Promise<MountLiveTelemetry> {
  const prefix = `${baseUrl.replace(/\/+$/, "")}/api/v1/telescope/${String(deviceNumber)}`;
  const [raHours, decDeg, slewing, atPark, tracking] = await Promise.all([
    fetchAlpacaNumber(`${prefix}/rightascension`),
    fetchAlpacaNumber(`${prefix}/declination`),
    fetchAlpacaBoolean(`${prefix}/slewing`),
    fetchAlpacaBoolean(`${prefix}/atpark`),
    fetchAlpacaBoolean(`${prefix}/tracking`)
  ]);
  return { raHours, decDeg, slewing, atPark, tracking };
}

export async function syncAlpacaMount(
  baseUrl: string,
  raHours: number,
  decDeg: number,
  deviceNumber = 0
): Promise<void> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const normalizedRa = ((raHours % 24) + 24) % 24;
  const clampedDec = Math.max(-90, Math.min(90, decDeg));
  const body = new URLSearchParams({
    RightAscension: normalizedRa.toFixed(6),
    Declination: clampedDec.toFixed(6),
    ClientID: "4201",
    ClientTransactionID: String(Math.floor(Date.now() % 100000))
  });
  const res = await fetch(`${cleanBase}/api/v1/telescope/${String(deviceNumber)}/synctocoordinates`, {
    method: "PUT",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(4500)
  });
  if (!res.ok) throw new Error(`Alpaca sync failed (${String(res.status)})`);
}

export async function setAlpacaParkState(
  baseUrl: string,
  park: boolean,
  deviceNumber = 0
): Promise<void> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const endpoint = park ? "park" : "unpark";
  const body = new URLSearchParams({
    ClientID: "4201",
    ClientTransactionID: String(Math.floor(Date.now() % 100000))
  });
  const res = await fetch(`${cleanBase}/api/v1/telescope/${String(deviceNumber)}/${endpoint}`, {
    method: "PUT",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) throw new Error(`Alpaca ${endpoint} failed (${String(res.status)})`);
}

export async function verifyAlpacaMount(baseUrl: string, deviceNumber = 0): Promise<string> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const res = await fetch(`${cleanBase}/api/v1/telescope/${String(deviceNumber)}/name`, {
    signal: AbortSignal.timeout(4500)
  });
  if (!res.ok) throw new Error(`Alpaca HTTP ${String(res.status)}`);
  const data = (await res.json()) as { readonly Value?: unknown };
  const name = typeof data.Value === "string" && data.Value.trim() ? data.Value.trim() : "ASCOM Alpaca Mount";
  const putBody = new URLSearchParams({ Connected: "true", ClientID: "4201", ClientTransactionID: "1" });
  await fetch(`${cleanBase}/api/v1/telescope/${String(deviceNumber)}/connected`, {
    method: "PUT",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: putBody,
    signal: AbortSignal.timeout(4500)
  });
  return name;
}

export async function slewAlpacaMount(
  baseUrl: string,
  raHours: number,
  decDeg: number,
  deviceNumber = 0
): Promise<void> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const normalizedRa = ((raHours % 24) + 24) % 24;
  const clampedDec = Math.max(-90, Math.min(90, decDeg));
  const body = new URLSearchParams({
    RightAscension: normalizedRa.toFixed(6),
    Declination: clampedDec.toFixed(6),
    ClientID: "4201",
    ClientTransactionID: String(Math.floor(Date.now() % 100000))
  });
  const res = await fetch(`${cleanBase}/api/v1/telescope/${String(deviceNumber)}/slewtocoordinatesasync`, {
    method: "PUT",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) throw new Error(`Alpaca slew failed (${String(res.status)})`);
}

export async function abortAlpacaMountSlew(baseUrl: string, deviceNumber = 0): Promise<void> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const body = new URLSearchParams({ ClientID: "4201", ClientTransactionID: "99" });
  await fetch(`${cleanBase}/api/v1/telescope/${String(deviceNumber)}/abortslew`, {
    method: "PUT",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(4000)
  });
}

export async function sendSerialCommands(port: SerialPortLike, commands: readonly string[]): Promise<void> {
  if (!port.writable) throw new Error("Serial port is not writable");
  const writer = port.writable.getWriter();
  const encoder = new TextEncoder();
  try {
    for (const cmd of commands) {
      await writer.write(encoder.encode(cmd));
    }
  } finally {
    writer.releaseLock();
  }
}
