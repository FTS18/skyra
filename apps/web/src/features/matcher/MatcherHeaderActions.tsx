import { HudButton } from "@skyra/ui";
import {
  Camera,
  ChevronDown,
  Files,
  GitCompareArrows,
  Globe,
  Trash2,
  Upload
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

export interface MatcherHeaderActionsProps {
  readonly hasPreview: boolean;
  readonly onUploadClick: () => void;
  readonly onOpenBatch: () => void;
  readonly onOpenBlink: () => void;
  readonly onOpenGallery: () => void;
  readonly onCaptureLiveSky: () => void;
  readonly onClearPhoto: () => void;
}

export function MatcherHeaderActions({
  hasPreview,
  onUploadClick,
  onOpenBatch,
  onOpenBlink,
  onOpenGallery,
  onCaptureLiveSky,
  onClearPhoto
}: MatcherHeaderActionsProps) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!toolsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setToolsOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [toolsOpen]);

  const menuItemCls =
    "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-(--skyra-text-secondary) transition-colors hover:bg-(--skyra-surface-hover)/55 hover:text-(--skyra-text-primary)";

  return (
    <div className="order-3 flex w-full items-center justify-end gap-1.5 lg:order-2 lg:w-auto">
      <HudButton
        variant="surface"
        onClick={onUploadClick}
        data-tip="Upload a sky photo, FITS frame, or pre-extracted (x, y, flux) CSV/JSON source list"
        className="shrink-0 whitespace-nowrap gap-1.5 rounded-lg border-(--skyra-accent)/35 bg-(--skyra-accent)/18 px-3 py-1.5 text-xs font-semibold text-(--skyra-accent) hover:bg-(--skyra-accent)/28"
      >
        <Upload size={13} strokeWidth={1.6} aria-hidden="true" />
        {hasPreview ? "New Photo" : "Upload Photo"}
      </HudButton>

      <HudButton
        variant="ghost"
        onClick={onOpenGallery}
        data-tip="Browse verified opt-in community plates in Skyra Gallery"
        className="shrink-0 whitespace-nowrap gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
      >
        <Globe size={13} strokeWidth={1.5} aria-hidden="true" />
        Gallery
      </HudButton>

      <div ref={menuRef} className="relative shrink-0">
        <HudButton
          variant="ghost"
          aria-expanded={toolsOpen}
          onClick={() => {
            setToolsOpen((v) => !v);
          }}
          className="shrink-0 whitespace-nowrap gap-1 rounded-lg px-2.5 py-1.5 text-xs text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
        >
          <span>Tools</span>
          <ChevronDown
            size={12}
            strokeWidth={1.6}
            className={`transition-transform ${toolsOpen ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </HudButton>

        {toolsOpen && (
          <div
            role="menu"
            aria-label="More plate solver tools"
            className="absolute right-0 z-40 mt-1.5 flex w-48 flex-col gap-0.5 rounded-xl border border-(--skyra-border-strong) bg-(--skyra-bg-surface)/95 p-1.5 shadow-2xl backdrop-blur-xl"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setToolsOpen(false);
                onOpenBatch();
              }}
              className={menuItemCls}
            >
              <Files size={13} strokeWidth={1.5} aria-hidden="true" />
              Batch Auto-Tag
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setToolsOpen(false);
                onOpenBlink();
              }}
              className={menuItemCls}
            >
              <GitCompareArrows size={13} strokeWidth={1.5} aria-hidden="true" />
              2-Epoch Blink
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setToolsOpen(false);
                onCaptureLiveSky();
              }}
              className={menuItemCls}
            >
              <Camera size={13} strokeWidth={1.5} aria-hidden="true" />
              Test Current Sky
            </button>
            {hasPreview && (
              <>
                <div className="my-1 border-t border-(--skyra-border)/60" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setToolsOpen(false);
                    onClearPhoto();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-(--skyra-danger-text) transition-colors hover:bg-(--skyra-danger-bg)"
                >
                  <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                  Clear Photo
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
