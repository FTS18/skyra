import { HudButton } from "@skyra/ui";
import { Sparkles } from "lucide-react";
import type { SearchableTarget } from "../../hooks/useSkyraEngine.ts";
import type { ObservingEquipment } from "./tonightHighlights.ts";

export interface TonightHighlightItem {
  readonly target: SearchableTarget;
  readonly badge: string;
}

export interface TonightHighlightsSectionProps {
  readonly highlights: readonly TonightHighlightItem[];
  readonly equipment: ObservingEquipment;
  readonly bortleClass: number;
  readonly onChangeEquipment: (next: ObservingEquipment) => void;
  readonly onSelectTarget: (target: SearchableTarget) => void;
}

const EQUIPMENT_OPTIONS: ReadonlyArray<{ readonly id: ObservingEquipment; readonly label: string }> = [
  { id: "all", label: "Best" },
  { id: "naked", label: "Eye" },
  { id: "binoculars", label: "Binos" },
  { id: "telescope", label: "Scope" }
];

export function TonightHighlightsSection({
  highlights,
  equipment,
  bortleClass,
  onChangeEquipment,
  onSelectTarget
}: TonightHighlightsSectionProps) {
  return (
    <section
      aria-label="What's Tonight Guided Observing Wizard"
      className="border-t border-(--skyra-border) pt-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          <Sparkles size={12} strokeWidth={1.5} aria-hidden="true" />
          <span>What&apos;s Tonight Wizard</span>
        </div>
        <span className="rounded bg-(--skyra-surface-hover) px-1.5 py-0.5 text-[10px] tabular-nums text-(--skyra-text-secondary)">
          Bortle {bortleClass}
        </span>
      </div>

      <div role="group" aria-label="Filter targets by optical instrument" className="mt-2 grid grid-cols-4 gap-1">
        {EQUIPMENT_OPTIONS.map((opt) => (
          <HudButton
            key={opt.id}
            variant="dock"
            active={equipment === opt.id}
            onClick={() => {
              onChangeEquipment(opt.id);
            }}
            className="min-h-6 px-1.5 py-0.5 text-[10px]"
          >
            {opt.label}
          </HudButton>
        ))}
      </div>

      {highlights.length > 0 ? (
        <ul className="mt-2 space-y-1.5">
          {highlights.map((item) => (
            <li
              key={item.target.id}
              className="flex items-center justify-between gap-2 rounded-(--skyra-radius-item) border border-(--skyra-border) px-2.5 py-1.5"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-(--skyra-text-primary)">{item.target.name}</p>
                <p className="truncate text-[10px] tabular-nums text-(--skyra-text-muted)">
                  {item.badge}
                </p>
              </div>
              <HudButton
                variant="dock"
                onClick={() => {
                  onSelectTarget(item.target);
                }}
                className="min-h-6 shrink-0 px-2 py-0.5 text-[10px]"
              >
                Frame
              </HudButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-(--skyra-text-muted)">
          No targets above 10° match this optical filter right now.
        </p>
      )}
    </section>
  );
}
