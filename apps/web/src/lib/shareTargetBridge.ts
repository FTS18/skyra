const SHARE_TARGET_CACHE = "skyra-share-target-v1";
const SHARE_TARGET_KEY = "./_shared_image";

interface NativeSharedPayload {
  readonly mimeType?: string;
  readonly name?: string;
  readonly base64?: string;
}

interface ShareBridgeWindow extends Window {
  SkyraNative?: {
    readonly consumePendingSharedImage?: () => string;
  };
}

function consumeAndroidSharedImage(): File | null {
  try {
    const raw = (window as ShareBridgeWindow).SkyraNative?.consumePendingSharedImage?.();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as NativeSharedPayload;
    if (!parsed.base64) return null;
    const binary = atob(parsed.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const mime = parsed.mimeType || "image/jpeg";
    const name = parsed.name || "shared-sky.jpg";
    return new File([bytes], name, { type: mime });
  } catch {
    return null;
  }
}

async function consumePwaSharedImage(): Promise<File | null> {
  if (typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(SHARE_TARGET_CACHE);
    const res = await cache.match(SHARE_TARGET_KEY);
    if (!res) return null;
    await cache.delete(SHARE_TARGET_KEY);
    const blob = await res.blob();
    const rawName = res.headers.get("X-Shared-Filename");
    const name = rawName ? decodeURIComponent(rawName) : "shared-sky.jpg";
    return new File([blob], name, { type: res.headers.get("Content-Type") || blob.type || "image/jpeg" });
  } catch {
    return null;
  }
}

/**
 * Checks for an image shared into Skyra via Android ACTION_SEND or PWA Web Share Target.
 */
export async function consumePendingSharedImage(): Promise<File | null> {
  const nativeFile = consumeAndroidSharedImage();
  if (nativeFile) return nativeFile;

  const url = new URL(window.location.href);
  if (url.searchParams.get("shared") === "1") {
    url.searchParams.delete("shared");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    return consumePwaSharedImage();
  }
  return null;
}
