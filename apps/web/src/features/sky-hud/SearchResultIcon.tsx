import type { SearchableTarget } from "../../hooks/useSkyraEngine.ts";

export interface SearchResultIconProps {
  readonly item: SearchableTarget;
}

export function SearchResultIcon({ item }: SearchResultIconProps) {
  const common = "h-5 w-5 shrink-0 text-(--skyra-text-secondary)";

  if (item.kind === "constellation") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className={common} aria-hidden="true">
        <path d="M5 17L11 6L19 14L5 17Z" opacity="0.7" />
        <circle cx="5" cy="17" r="1.7" fill="currentColor" />
        <circle cx="11" cy="6" r="1.7" fill="currentColor" />
        <circle cx="19" cy="14" r="1.7" fill="currentColor" />
      </svg>
    );
  }

  if (item.kind === "comet") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className={common} aria-hidden="true">
        <circle cx="8" cy="16" r="3" fill="currentColor" />
        <path d="M10.5 13.5L19.5 4.5" />
        <path d="M11 16L19 10" opacity="0.65" />
        <path d="M8 13L14 5" opacity="0.65" />
      </svg>
    );
  }

  if (item.kind === "meteor") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className={common} aria-hidden="true">
        <circle cx="12" cy="12" r="1.8" fill="currentColor" />
        <path d="M12 4V7.5M12 16.5V20M4 12H7.5M16.5 12H20" />
        <path d="M6.4 6.4L9 9M15 15L17.6 17.6M17.6 6.4L15 9M9 15L6.4 17.6" opacity="0.7" />
      </svg>
    );
  }

  if (item.kind === "satellite") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={common} aria-hidden="true">
        <path d="M13 7L17 3L21 7L17 11Z" fill="currentColor" opacity="0.2" />
        <path d="M3 17L7 13L11 17L7 21Z" fill="currentColor" opacity="0.2" />
        <path d="M8.5 11.5L12.5 15.5L16.5 11.5L12.5 7.5Z" fill="currentColor" />
        <path d="M5 5L8 8" />
        <path d="M16 16L19 19" />
      </svg>
    );
  }

  if (item.kind === "planet") {
    if (item.id === "saturn") {
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className={common} aria-hidden="true">
          <circle cx="12" cy="12" r="4.5" fill="currentColor" />
          <ellipse cx="12" cy="12" rx="9.5" ry="3" transform="rotate(-24 12 12)" />
        </svg>
      );
    }
    if (item.id === "moon") {
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={common} aria-hidden="true">
          <path d="M14.5 4.2A8 8 0 1 0 19.8 14.5A6.4 6.4 0 0 1 14.5 4.2Z" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={common} aria-hidden="true">
        <circle cx="12" cy="12" r="6.5" />
      </svg>
    );
  }

  if (item.kind === "dso") {
    const t = item.dsoType?.toLowerCase() ?? "";
    if (t === "gx" || t === "g" || t === "sd") {
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className={common} aria-hidden="true">
          <circle cx="12" cy="12" r="2" fill="currentColor" />
          <path d="M12 10C15.5 8.5 19.5 10.5 19.5 14C19.5 16.5 16.5 18 13.5 17.5" />
          <path d="M12 14C8.5 15.5 4.5 13.5 4.5 10C4.5 7.5 7.5 6 10.5 6.5" />
        </svg>
      );
    }
    if (t === "gc") {
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={common} aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <circle cx="12" cy="5.5" r="0.9" opacity="0.8" />
          <circle cx="12" cy="18.5" r="0.9" opacity="0.8" />
          <circle cx="5.5" cy="12" r="0.9" opacity="0.8" />
          <circle cx="18.5" cy="12" r="0.9" opacity="0.8" />
          <circle cx="7.5" cy="7.5" r="1" opacity="0.7" />
          <circle cx="16.5" cy="7.5" r="1" opacity="0.7" />
          <circle cx="7.5" cy="16.5" r="1" opacity="0.7" />
          <circle cx="16.5" cy="16.5" r="1" opacity="0.7" />
          <circle cx="9.2" cy="10" r="0.7" opacity="0.9" />
          <circle cx="14.8" cy="14" r="0.7" opacity="0.9" />
        </svg>
      );
    }
    if (t === "oc") {
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={common} aria-hidden="true">
          <circle cx="8" cy="8" r="1.3" />
          <circle cx="14.5" cy="7" r="1" />
          <circle cx="17" cy="12" r="1.4" />
          <circle cx="11.5" cy="12.5" r="1.2" />
          <circle cx="7" cy="15" r="1.1" />
          <circle cx="14" cy="17.5" r="1.2" />
          <circle cx="10" cy="17" r="0.8" opacity="0.8" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className={common} aria-hidden="true">
        <circle cx="12" cy="12" r="6.5" opacity="0.85" />
        <circle cx="12" cy="12" r="3" opacity="0.65" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={common} aria-hidden="true">
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="7.5" opacity="0.18" />
    </svg>
  );
}
