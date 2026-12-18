import type { UpcomingAstroEvent } from "@skyra/astro-core";
import { Calendar, ChevronRight } from "lucide-react";

export interface UpcomingEventsSectionProps {
  readonly events: readonly UpcomingAstroEvent[];
  readonly indiaMode?: boolean;
  readonly onJumpToEvent: (event: UpcomingAstroEvent) => void;
}

function formatEventDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

export function UpcomingEventsSection({
  events,
  indiaMode = false,
  onJumpToEvent
}: UpcomingEventsSectionProps) {
  if (events.length === 0) return null;

  return (
    <section aria-label="Upcoming astronomical events" className="space-y-2">
      <div className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
        <Calendar size={12} strokeWidth={1.5} aria-hidden="true" />
        <span>Upcoming Sky Events</span>
      </div>
      <ul className="space-y-1">
        {events.map((event) => (
          <li key={event.id}>
            <button
              type="button"
              onClick={() => {
                onJumpToEvent(event);
              }}
              aria-label={`Jump to ${event.title}`}
              className="group flex w-full items-center justify-between gap-2 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/25 px-2.5 py-2 text-left transition-colors hover:bg-(--skyra-surface-hover)/65 focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate font-medium text-(--skyra-text-primary)">{event.title}</p>
                  {indiaMode && event.category === "eclipse" && event.visibleLocally !== undefined && (
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-medium ${
                        event.visibleLocally
                          ? "bg-emerald-400/20 text-emerald-300"
                          : "bg-(--skyra-surface-hover)/60 text-(--skyra-text-muted)"
                      }`}
                    >
                      {event.visibleLocally ? "Grahan in India" : "Not in India"}
                    </span>
                  )}
                </div>
                <p className="truncate text-[10px] text-(--skyra-text-muted)">
                  {formatEventDate(event.peakTimeMs)} · {event.detail}
                </p>
                {event.contactTimeline && (
                  <p className="truncate text-[10px] tabular-nums text-sky-300">
                    {event.contactTimeline}
                  </p>
                )}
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
    </section>
  );
}
