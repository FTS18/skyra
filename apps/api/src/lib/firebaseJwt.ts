export interface VerifiedFirebaseUser {
  readonly uid: string;
  readonly name: string | null;
  readonly email: string | null;
}

interface JwkRsaKey {
  readonly kid?: string;
  readonly kty?: string;
  readonly alg?: string;
  readonly n?: string;
  readonly e?: string;
}

interface JwksCache {
  readonly expiresAtMs: number;
  readonly fetchedAtMs: number;
  readonly keys: ReadonlyMap<string, JwkRsaKey>;
}

const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const JWKS_FORCE_REFRESH_COOLDOWN_MS = 60_000;
const decoder = new TextDecoder();

let cachedJwks: JwksCache | null = null;

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const pad = (4 - (input.length % 4)) % 4;
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(pad);
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function parseJsonObject(bytes: Uint8Array): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(decoder.decode(bytes));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function fetchFirebaseJwks(nowMs: number, forceRefresh = false): Promise<ReadonlyMap<string, JwkRsaKey>> {
  if (!forceRefresh && cachedJwks && cachedJwks.expiresAtMs > nowMs) {
    return cachedJwks.keys;
  }
  if (forceRefresh && cachedJwks && nowMs - cachedJwks.fetchedAtMs < JWKS_FORCE_REFRESH_COOLDOWN_MS) {
    return cachedJwks.keys;
  }
  const res = await fetch(FIREBASE_JWKS_URL, { signal: AbortSignal.timeout(8_000) });
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${String(res.status)}).`);
  }
  const cc = res.headers.get("cache-control") ?? "";
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  const body = (await res.json()) as { readonly keys?: readonly JwkRsaKey[] };
  const map = new Map<string, JwkRsaKey>();
  for (const k of body.keys ?? []) {
    if (k.kid && k.kty === "RSA" && k.n && k.e) {
      map.set(k.kid, k);
    }
  }
  cachedJwks = { expiresAtMs: nowMs + maxAgeSec * 1000, fetchedAtMs: nowMs, keys: map };
  return map;
}

/**
 * Verifies a Firebase Auth ID token (RS256) using Google's public JWKs via Web Crypto
 * so Cloudflare Workers and Node verify sessions with zero external admin SDKs.
 */
export async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<VerifiedFirebaseUser | null> {
  const parts = token.trim().split(".");
  if (parts.length !== 3) return null;
  const [hdrB64, payB64, sigB64] = parts;
  if (!hdrB64 || !payB64 || !sigB64) return null;

  const hdrBytes = base64UrlToBytes(hdrB64);
  const payBytes = base64UrlToBytes(payB64);
  const sigBytes = base64UrlToBytes(sigB64);
  if (!hdrBytes || !payBytes || !sigBytes) return null;

  const header = parseJsonObject(hdrBytes);
  const payload = parseJsonObject(payBytes);
  if (!header || !payload) return null;
  if (header["alg"] !== "RS256" || typeof header["kid"] !== "string") return null;

  const expectedIss = `https://securetoken.google.com/${projectId}`;
  const exp = typeof payload["exp"] === "number" ? payload["exp"] : 0;
  const iat = typeof payload["iat"] === "number" ? payload["iat"] : 0;
  const sub = typeof payload["sub"] === "string" ? payload["sub"] : "";
  if (
    payload["aud"] !== projectId ||
    payload["iss"] !== expectedIss ||
    !sub ||
    sub.length > 128 ||
    exp <= nowSec ||
    iat > nowSec + 300
  ) {
    return null;
  }

  let keys: ReadonlyMap<string, JwkRsaKey>;
  try {
    keys = await fetchFirebaseJwks(nowSec * 1000);
  } catch {
    return null;
  }
  let jwk = keys.get(header["kid"]);
  if (!jwk) {
    try {
      keys = await fetchFirebaseJwks(nowSec * 1000, true);
      jwk = keys.get(header["kid"]);
    } catch {
      return null;
    }
  }
  if (!jwk?.n || !jwk.e) return null;

  try {
    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const sigCopy = new Uint8Array(sigBytes.byteLength);
    sigCopy.set(sigBytes);
    const signedData = new TextEncoder().encode(`${hdrB64}.${payB64}`);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, sigCopy, signedData);
    if (!valid) return null;
  } catch {
    return null;
  }

  const name = typeof payload["name"] === "string" ? payload["name"].trim() || null : null;
  const email = typeof payload["email"] === "string" ? payload["email"].trim() || null : null;
  return { uid: sub, name, email };
}
