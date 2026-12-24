export interface PublishTicketPayload {
  readonly v: 1;
  readonly jti: string;
  readonly exp: number;
  readonly raDeg: number;
  readonly decDeg: number;
  readonly fovWDeg: number;
  readonly fovHDeg: number;
  readonly rollDeg: number;
  readonly parity: -1 | 1;
  readonly scaleArcsec: number;
  readonly inliers: number;
  readonly score: number;
  readonly rmsPx: number;
  readonly indexSource: string;
  readonly imageSha256?: string;
}

export const MIN_PUBLISH_INLIERS = 12;
export const MIN_PUBLISH_SCORE = 40;
export const MAX_PUBLISH_RMS_PX = 4.0;
export const PUBLISH_TICKET_TTL_MS = 15 * 60 * 1000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const pad = (4 - (input.length % 4)) % 4;
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(pad);
  try {
    const binary = atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

async function importHmacKey(secret: string): Promise<Awaited<ReturnType<typeof crypto.subtle.importKey>>> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret.trim()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function deriveDomainSecret(masterSecret: string, domain: string): Promise<string> {
  return sha256Hex(`skyra:kdf:v1:${domain}:${masterSecret.trim()}`);
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === "string" ? encoder.encode(input) : input;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isEligibleForGalleryPublish(stats: {
  readonly inliers: number;
  readonly score: number;
  readonly rmsPx: number;
}): boolean {
  return (
    Number.isFinite(stats.inliers) &&
    Number.isFinite(stats.score) &&
    Number.isFinite(stats.rmsPx) &&
    stats.inliers >= MIN_PUBLISH_INLIERS &&
    stats.score >= MIN_PUBLISH_SCORE &&
    stats.rmsPx <= MAX_PUBLISH_RMS_PX
  );
}

/**
 * Signs a short-lived proof-of-plate ticket binding verified astrometry to an upload
 * so clients cannot publish arbitrary non-sky images or spoof coordinates.
 */
export async function signPublishTicket(
  payload: Omit<PublishTicketPayload, "v" | "jti" | "exp">,
  secret: string,
  nowMs = Date.now()
): Promise<string> {
  const full: PublishTicketPayload = {
    v: 1,
    jti: crypto.randomUUID(),
    exp: nowMs + PUBLISH_TICKET_TTL_MS,
    ...payload
  };
  const bodyB64 = bytesToBase64Url(encoder.encode(JSON.stringify(full)));
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(bodyB64));
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
  return `${bodyB64}.${sigB64}`;
}

export async function verifyPublishTicket(
  ticket: string,
  secret: string,
  nowMs = Date.now()
): Promise<{ readonly ok: true; readonly payload: PublishTicketPayload } | { readonly ok: false; readonly reason: string }> {
  const parts = ticket.split(".");
  if (parts.length !== 2) return { ok: false, reason: "Malformed publish ticket." };
  const [bodyB64, sigB64] = parts;
  if (!bodyB64 || !sigB64) return { ok: false, reason: "Malformed publish ticket." };
  const sigBytes = base64UrlToBytes(sigB64);
  const bodyBytes = base64UrlToBytes(bodyB64);
  if (!sigBytes || !bodyBytes) return { ok: false, reason: "Invalid ticket encoding." };

  const key = await importHmacKey(secret);
  const sigCopy = new Uint8Array(sigBytes.byteLength);
  sigCopy.set(sigBytes);
  const valid = await crypto.subtle.verify("HMAC", key, sigCopy, encoder.encode(bodyB64));
  if (!valid) return { ok: false, reason: "Invalid publish ticket signature." };

  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(bodyBytes));
  } catch {
    return { ok: false, reason: "Corrupted publish ticket payload." };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, reason: "Invalid publish ticket payload." };
  }
  const p = parsed as Partial<PublishTicketPayload>;
  if (
    p.v !== 1 ||
    typeof p.jti !== "string" ||
    typeof p.exp !== "number" ||
    typeof p.raDeg !== "number" ||
    typeof p.decDeg !== "number" ||
    typeof p.fovWDeg !== "number" ||
    typeof p.fovHDeg !== "number" ||
    typeof p.rollDeg !== "number" ||
    (p.parity !== -1 && p.parity !== 1) ||
    typeof p.scaleArcsec !== "number" ||
    typeof p.inliers !== "number" ||
    typeof p.score !== "number" ||
    typeof p.rmsPx !== "number" ||
    typeof p.indexSource !== "string" ||
    (p.imageSha256 !== undefined &&
      (typeof p.imageSha256 !== "string" || !/^[0-9a-f]{64}$/i.test(p.imageSha256)))
  ) {
    return { ok: false, reason: "Incomplete publish ticket fields." };
  }
  const fullPayload = p as PublishTicketPayload;
  if (fullPayload.exp < nowMs) return { ok: false, reason: "Publish ticket expired; re-solve to publish." };
  if (!isEligibleForGalleryPublish(fullPayload)) {
    return { ok: false, reason: "Solve confidence is below public gallery threshold." };
  }
  return { ok: true, payload: fullPayload };
}
