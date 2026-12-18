import { ChevronRight, Sparkles } from "lucide-react";
import type { SearchableTarget } from "../../hooks/useSkyraEngine.ts";
import type { ObservingEquipment } from "./tonightHighlights.ts";

export interface TonightHighlightItem {
  readonly target: SearchableTarget;
  readonly badge: string;
}

export interface TonightHighlightsSectionProps {
  readonly highlights: readonly TonightHighlightItem[];
  readonly equipment: ObservingEquipment;
  readonly onChangeEquipment: (next: ObservingEquipment) => void;
  readonly onSelectTarget: (target: SearchableTarget) => void;
}

const EQUIPMENT_OPTIONS: ReadonlyArray<{ readonly id: ObservingEquipment; readonly label: string }> = [
  { id: "all", label: "Best" },
  { id: "naked", label: "Eye" },
  { id: "binoculars", label: "Binos" },
  { id: "telescope", label: "Scope" }
];

function getTargetIndicatorColor(target: SearchableTarget): string {
  const id = target.id.toLowerCase();
  if (id === "mars") return "bg-orange-500";
  if (id === "uranus" || id === "neptune") return "bg-cyan-400";
  if (id === "jupiter" || id === "saturn" || id === "venus") return "bg-amber-300";
  if (id === "moon") return "bg-slate-200";
  switch (target.kind) {
    case "meteor":
      return "bg-yellow-300";
    case "dso":
      return "bg-sky-400";
    case "comet":
      return "bg-emerald-400";
    case "satellite":
      return "bg-cyan-300";
    default:
      return "bg-indigo-300";
  }
}

export function TonightHighlightsSection({
  highlights,
  equipment,
  onChangeEquipment,
  onSelectTarget
}: TonightHighlightsSectionProps) {
  return (
    <section aria-label="What's Tonight Guided Observing Wizard" className="space-y-2">
      <div className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
        <Sparkles size={12} strokeWidth={1.5} aria-hidden="true" />
        <span>Tonight&apos;s Picks</span>
      </div>

      <div
        role="group"
        aria-label="Filter targets by optical instrument"
        className="grid grid-cols-4 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5"
      >
        {EQUIPMENT_OPTIONS.map((opt) => {
          const active = equipment === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                onChangeEquipment(opt.id);
              }}
              aria-pressed={active}
              data-tip={
                opt.id === "all"
                  ? "Best visible targets across all gear"
                  : opt.id === "naked"
                    ? "Bright naked-eye planets, stars & showers"
                    : opt.id === "binoculars"
                      ? "Targets ideal for 7×–10× binoculars"
                      : "Deep-sky objects & details for telescopes"
              }
              className={`min-h-6 rounded px-2 py-0.5 text-[10px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
                active
                  ? "bg-sky-400/18 text-(--skyra-text-primary)"
                  : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {highlights.length > 0 ? (
        <ul className="space-y-1">
          {highlights.map((item) => (
            <li key={item.target.id}>
              <button
                type="button"
                onClick={() => {
                  onSelectTarget(item.target);
                }}
                className="group flex w-full items-center justify-between gap-2.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/25 px-2.5 py-1.5 text-left transition-colors hover:bg-(--skyra-surface-hover)/65 focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${getTargetIndicatorColor(item.target)}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-(--skyra-text-primary)">{item.target.name}</p>
                  <p className="truncate text-[10px] tabular-nums text-(--skyra-text-muted)">
                    {item.badge}
                  </p>
                </div>
                <ChevronRight
                  size={13}
                  strokeWidth={1.5}
                  aria-hidden="true"
                  className="shrink-0 text-(--skyra-text-muted) opacity-45 transition-all group-hover:translate-x-0.5 group-hover:text-(--skyra-accent) group-hover:opacity-100"
                />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-(--skyra-text-muted)">
          No targets above 10° match this optical filter right now.
        </p>
      )}
    </section>
  );
}
