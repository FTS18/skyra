import type { UpcomingAstroEvent } from "@skyra/astro-core";
import { HudButton } from "@skyra/ui";
import { Calendar } from "lucide-react";

export interface UpcomingEventsSectionProps {
  readonly events: readonly UpcomingAstroEvent[];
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
  onJumpToEvent
}: UpcomingEventsSectionProps) {
  if (events.length === 0) return null;

  return (
    <section
      aria-label="Upcoming astronomical events"
      className="border-t border-(--skyra-border) pt-3"
    >
      <div className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
        <Calendar size={12} strokeWidth={1.5} aria-hidden="true" />
        <span>Upcoming Sky Events</span>
      </div>
      <ul className="mt-2 space-y-1.5">
        {events.map((event) => (
          <li
            key={event.id}
            className="flex items-center justify-between gap-2 rounded-(--skyra-radius-item) border border-(--skyra-border) px-2.5 py-1.5"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-(--skyra-text-primary)">{event.title}</p>
              <p className="truncate text-[10px] text-(--skyra-text-muted)">
                {formatEventDate(event.peakTimeMs)} · {event.detail}
              </p>
              {event.contactTimeline && (
                <p className="truncate text-[10px] tabular-nums text-sky-300">
                  {event.contactTimeline}
                </p>
              )}
            </div>
            <HudButton
              variant="dock"
              onClick={() => {
                onJumpToEvent(event);
              }}
              aria-label={`Jump to ${event.title}`}
              className="min-h-6 shrink-0 px-2 py-0.5 text-[10px]"
            >
              Jump
            </HudButton>
          </li>
        ))}
      </ul>
    </section>
  );
}
