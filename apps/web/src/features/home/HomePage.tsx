import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CinematicStage } from "./CinematicStage.tsx";
import { buildReelScenes } from "./homeReelConfig.ts";
import { useHomeFonts } from "./useHomeFonts.ts";
import { useSiteViews } from "./useSiteViews.ts";

export interface HomePageProps {
  readonly onNavigateToSky: (targetUrl?: string) => void;
}

export function HomePage({ onNavigateToSky }: HomePageProps) {
  useHomeFonts();
  const totalViews = useSiteViews();

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef(0);
  const pointerRef = useRef({ x: 0, y: 0 });
  const gateUnlockedRef = useRef(false);
  const gateProgressRef = useRef(1);
  const showTitleRef = useRef(true);
  const showOutroRef = useRef(false);
  const [showTitle, setShowTitle] = useState(true);
  const [showOutro, setShowOutro] = useState(false);
  const [exiting, setExiting] = useState(false);
  const exitTimerRef = useRef<number | null>(null);
  const [isPortrait, setIsPortrait] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(max-width: 767px), (orientation: portrait)").matches
      : false
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px), (orientation: portrait)");
    const updateOrientation = () => {
      setIsPortrait(mq.matches);
    };
    updateOrientation();
    mq.addEventListener("change", updateOrientation);
    return () => {
      mq.removeEventListener("change", updateOrientation);
    };
  }, []);

  const scenes = useMemo(() => buildReelScenes(isPortrait), [isPortrait]);
  const titleThreshold = useMemo(() => Math.min(0.12, 0.75 / Math.max(1, scenes.length)), [scenes.length]);
  const outroThreshold = useMemo(() => {
    const lastScene = scenes[scenes.length - 1];
    return lastScene ? lastScene.start + 0.015 : 0.94;
  }, [scenes]);

  const gateProgress = useMemo(() => {
    const gateScene = scenes.find((s) => s.id === "20");
    if (!gateScene) return 1;
    // Clamp right in the middle of 20.mp4 so the enter button sits centered and readable.
    return (gateScene.start + gateScene.end) / 2;
  }, [scenes]);

  useEffect(() => {
    gateProgressRef.current = gateProgress;
  }, [gateProgress]);

  const handleUnlockScroll = useCallback(() => {
    gateUnlockedRef.current = true;
    const container = scrollRef.current;
    if (!container) return;
    const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
    const nextScene = scenes.find((s) => s.start > gateProgressRef.current - 0.01 && s.id !== "20");
    const targetProgress = nextScene
      ? (nextScene.start + nextScene.end) / 2
      : Math.min(1, gateProgressRef.current + 0.08);
    container.scrollTo({
      top: Math.round(targetProgress * maxScroll),
      behavior: "smooth"
    });
  }, [scenes]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;

    const onScroll = () => {
      const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
      if (!gateUnlockedRef.current) {
        const capTop = gateProgressRef.current * maxScroll;
        if (container.scrollTop > capTop) {
          container.scrollTop = capTop;
        }
      }
      const next = Math.max(0, Math.min(1, container.scrollTop / maxScroll));
      progressRef.current = next;

      // Only trigger React re-renders when boolean overlay visibility flips.
      const nextShowTitle = next < titleThreshold;
      if (nextShowTitle !== showTitleRef.current) {
        showTitleRef.current = nextShowTitle;
        setShowTitle(nextShowTitle);
      }
      const nextShowOutro = next >= outroThreshold;
      if (nextShowOutro !== showOutroRef.current) {
        showOutroRef.current = nextShowOutro;
        setShowOutro(nextShowOutro);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      pointerRef.current = {
        x: (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2,
        y: (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2
      };
    };

    container.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("resize", onScroll);
    onScroll();

    return () => {
      container.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("resize", onScroll);
    };
  }, [outroThreshold, titleThreshold]);

  const handleOpenSky = useCallback(() => {
    if (exiting) return;
    setExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      onNavigateToSky("/sky");
    }, 320);
  }, [exiting, onNavigateToSky]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  return (
    <div
      ref={scrollRef}
      className="relative h-dvh overflow-y-auto overflow-x-hidden select-none bg-black text-(--skyra-text-primary)"
    >
      <main
        style={{ height: `${String(Math.max(550, scenes.length * (isPortrait ? 90 : 115)))}dvh` }}
        className="relative w-full"
      >
        <CinematicStage
          scenes={scenes}
          progressRef={progressRef}
          pointerRef={pointerRef}
          showTitle={showTitle}
          showOutro={showOutro}
          totalViews={totalViews}
          onUnlockScroll={handleUnlockScroll}
          onOpenSky={handleOpenSky}
        />
      </main>
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-50 bg-black transition-opacity duration-300 ${
          exiting ? "opacity-100" : "opacity-0"
        }`}
      />
    </div>
  );
}
