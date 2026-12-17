import { HudButton } from "@skyra/ui";
import { Sparkles } from "lucide-react";
import type { SearchableTarget } from "../../hooks/useSkyraEngine.ts";

export interface TonightHighlightItem {
  readonly target: SearchableTarget;
  readonly badge: string;
}

export interface TonightHighlightsSectionProps {
  readonly highlights: readonly TonightHighlightItem[];
  readonly onSelectTarget: (target: SearchableTarget) => void;
}

export function TonightHighlightsSection({
  highlights,
  onSelectTarget
}: TonightHighlightsSectionProps) {
  if (highlights.length === 0) return null;

  return (
    <section
      aria-label="Tonight's sky highlights"
      className="border-t border-(--skyra-border) pt-3"
    >
      <div className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
        <Sparkles size={12} strokeWidth={1.5} aria-hidden="true" />
        <span>Tonight&apos;s Highlights</span>
      </div>
      <ul className="mt-2 space-y-1.5">
        {highlights.map((item) => (
          <li
            key={item.target.id}
            className="flex items-center justify-between gap-2 rounded-(--skyra-radius-item) border border-(--skyra-border) px-2.5 py-1.5"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-(--skyra-text-primary)">{item.target.name}</p>
              <p className="truncate text-[10px] text-(--skyra-text-muted)">{item.badge}</p>
            </div>
            <HudButton
              variant="dock"
              onClick={() => {
                onSelectTarget(item.target);
              }}
              className="min-h-6 shrink-0 px-2 py-0.5 text-[10px]"
            >
              View
            </HudButton>
          </li>
        ))}
      </ul>
    </section>
  );
}
