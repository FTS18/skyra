import { ShieldCheck, X } from "lucide-react";
import { useRef } from "react";
import { useDialogFocus } from "../../hooks/useDialogFocus.ts";

export interface GalleryLegalModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function GalleryLegalModal({ open, onClose }: GalleryLegalModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(open, dialogRef, onClose);
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Skyra Gallery Privacy, Terms, and Takedown Notice"
      className="fixed inset-0 z-140 flex items-center justify-center bg-(--skyra-overlay-backdrop) p-3 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="flex max-h-[86dvh] w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-2xl border border-(--skyra-border) bg-(--skyra-surface-elevated) p-4 text-xs text-(--skyra-text-secondary) shadow-2xl focus:outline-none"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-(--skyra-text-primary)">
            <ShieldCheck size={16} className="text-(--skyra-success-text)" aria-hidden="true" />
            Privacy, Terms &amp; Content Policy
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal notice"
            className="skyra-touch-btn rounded-md p-1.5 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <section className="space-y-1">
          <h3 className="font-semibold text-(--skyra-text-primary)">1. Default Solving Is Private</h3>
          <p className="leading-relaxed">
            Running plate solving in Online mode sends only an anonymized list of extracted star coordinates
            (x, y, flux ~15 KB) to Skyra Cloud Solver. Raw photos, FITS headers, and device locations are never
            uploaded or retained during normal solving.
          </p>
        </section>

        <section className="space-y-1">
          <h3 className="font-semibold text-(--skyra-text-primary)">2. Opt-In Uploads &amp; Metadata Stripping</h3>
          <p className="leading-relaxed">
            Gallery &amp; Vault uploads occur only when you explicitly submit a plate. Images are re-encoded in your
            browser to WebP and stripped of EXIF, GPS, XMP, and MakerNote metadata both client-side and validated by
            the API before storage in Cloudflare R2 (standard sRGB color profiles may be preserved).
          </p>
        </section>

        <section className="space-y-1">
          <h3 className="font-semibold text-(--skyra-text-primary)">3. User Data, Vault Access &amp; Deletion</h3>
          <p className="leading-relaxed">
            Rate limits store only salted SHA-256 IP hashes—never raw IP addresses. Duplicate report prevention uses a
            persistent salted hash per plate. Likes and Vault access require verified Firebase ID token sign-in, and
            you can delete any owned or token-held upload immediately from Gallery or My Vault.
          </p>
        </section>

        <section className="space-y-1">
          <h3 className="font-semibold text-(--skyra-text-primary)">4. Licensing &amp; Takedowns (DPDP / DMCA)</h3>
          <p className="leading-relaxed">
            Public submissions are published under your chosen open license (CC-BY-4.0 or CC0) with copyright ownership
            confirmation. Any plate receiving 3 distinct community reports is automatically hidden from public feeds.
            To report copyright infringement or request removal, use the Report button on any plate or open an issue at{" "}
            <a
              href="https://github.com/FTS18/skyra/issues"
              target="_blank"
              rel="noreferrer"
              className="text-(--skyra-accent) underline"
            >
              github.com/FTS18/skyra/issues
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
