import { useEffect, useRef } from "react";

interface MarqueeItem {
  readonly text: string;
  readonly lang: string;
  readonly dir?: "rtl" | "ltr";
  readonly fontFamily: string;
}

const MARQUEE_ITEMS: readonly MarqueeItem[] = [
  { text: "スカイラ", lang: "ja", fontFamily: "'Reggae One', sans-serif" },
  { text: "स्कायरा", lang: "hi", fontFamily: "'Yatra One', serif" },
  { text: "سكايرا", lang: "ar", dir: "rtl", fontFamily: "'Rakkas', serif" },
  { text: "스카이라", lang: "ko", fontFamily: "'Black Han Sans', sans-serif" },
  { text: "丝凯拉", lang: "zh", fontFamily: "'ZCOOL KuaiLe', sans-serif" },
  { text: "скайра", lang: "ru", fontFamily: "'Rubik Mono One', monospace" },
  { text: "σκάιρα", lang: "el", fontFamily: "'Comfortaa', sans-serif" },
  { text: "สกายรา", lang: "th", fontFamily: "'Chonburi', serif" },
  { text: "স্কাইরা", lang: "bn", fontFamily: "'Galada', cursive" },
  { text: "skyra", lang: "en", fontFamily: "'Dela Gothic One', sans-serif" },
];

const MARQUEE_SPEED_PX_PER_SEC = 36;

export interface LanguageMarqueeProps {
  readonly visible: boolean;
}

function MarqueeTrack({
  ariaHidden = false,
}: {
  readonly ariaHidden?: boolean;
}) {
  return (
    <div
      aria-hidden={ariaHidden}
      className="flex shrink-0 items-center gap-6 pr-6 sm:gap-9 sm:pr-9"
    >
      {MARQUEE_ITEMS.map((item) => (
        <span
          key={`${item.lang}-${ariaHidden ? "dup" : "main"}`}
          className="inline-flex items-center gap-6 sm:gap-9"
        >
          <span
            lang={item.lang}
            dir={item.dir}
            style={{ fontFamily: item.fontFamily, color: "#fafafa" }}
            className="text-[clamp(0.85rem,1.6vw,1.15rem)] leading-none tracking-[0.03em] whitespace-nowrap"
          >
            {item.text}
          </span>
          <span
            aria-hidden="true"
            className="text-[clamp(0.7rem,1.2vw,0.9rem)] text-[#fafafa] opacity-55"
          >
            |
          </span>
        </span>
      ))}
    </div>
  );
}

export function LanguageMarquee({ visible }: LanguageMarqueeProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!visible) return;
    let rafId = 0;
    let offset = 0;
    let prev = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - prev) / 1000));
      prev = now;
      const track = trackRef.current;
      if (track) {
        const halfWidth = track.scrollWidth / 2;
        if (halfWidth > 0) {
          offset = (offset + dt * MARQUEE_SPEED_PX_PER_SEC) % halfWidth;
          track.style.transform = `translate3d(-${offset.toFixed(2)}px, 0, 0)`;
        }
      }
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [visible]);

  return (
    <div
      style={{
        background: "rgba(80, 200, 120, 0.32)",
        backdropFilter: "blur(16px) saturate(160%)",
        WebkitBackdropFilter: "blur(16px) saturate(160%)",
        boxShadow: "inset 0 -1px 0 rgba(80, 200, 120, 0.25)"
      }}
      className={`pointer-events-none absolute inset-x-0 top-0 z-10 overflow-hidden py-1 mix-blend-difference transition-opacity duration-500 sm:py-1.5 ${
        visible ? "opacity-100" : "opacity-0"
      }`}
    >
      <div
        aria-hidden="true"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg, rgba(80,200,120,0.08) 0px, rgba(80,200,120,0.08) 1px, transparent 1px, transparent 3px)",
        }}
        className="pointer-events-none absolute inset-0"
      />
      <div ref={trackRef} className="relative flex w-max will-change-transform">
        <MarqueeTrack />
        <MarqueeTrack ariaHidden />
      </div>
    </div>
  );
}
