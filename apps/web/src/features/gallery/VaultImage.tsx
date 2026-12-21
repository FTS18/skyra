import { useEffect, useState } from "react";
import { ProtectedImage } from "../../components/ProtectedImage.tsx";
import { getFirebaseIdToken } from "../../lib/firebaseAuth.ts";
import { resolveGalleryMediaUrl, type GalleryVisibility } from "../../lib/galleryClient.ts";

export interface VaultImageProps {
  readonly mediaPath: string;
  readonly visibility: GalleryVisibility;
  readonly alt: string;
  readonly className?: string;
}

export function VaultImage({ mediaPath, visibility, alt, className }: VaultImageProps) {
  const directUrl = resolveGalleryMediaUrl(mediaPath);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (visibility !== "private") {
      setBlobUrl(null);
      return;
    }
    const ctrl = new AbortController();
    const isAborted = (): boolean => ctrl.signal.aborted;
    let created: string | null = null;
    void (async () => {
      const token = await getFirebaseIdToken();
      if (!token || isAborted()) return;
      const res = await fetch(directUrl, {
        headers: { Authorization: `Bearer ${token}` },
        signal: ctrl.signal
      });
      if (!res.ok || isAborted()) return;
      const blob = await res.blob();
      if (isAborted()) return;
      created = URL.createObjectURL(blob);
      setBlobUrl(created);
    })().catch(() => undefined);

    return () => {
      ctrl.abort();
      if (created) URL.revokeObjectURL(created);
    };
  }, [directUrl, visibility]);

  const src = visibility === "private" ? blobUrl : directUrl;
  if (!src) {
    return <div className={`skyra-skeleton bg-(--skyra-media-bg) ${className ?? ""}`} aria-label={alt} />;
  }
  return <ProtectedImage src={src} alt={alt} className={className} />;
}
