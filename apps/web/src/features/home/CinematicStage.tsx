import { Eye } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ProtectedImage } from "../../components/ProtectedImage.tsx";
import { EnterMayflyButton } from "./EnterMayflyButton.tsx";
import { FISHEYE_FILTER_ID, FisheyeFilterDef } from "./FisheyeFilterDef.tsx";
import { MAIN_REEL_SCENES, type ReelScene } from "./homeReelConfig.ts";
import { LanguageMarquee } from "./LanguageMarquee.tsx";
import { RetroThermalOverlay, type ThermalTheme } from "./RetroThermalOverlay.tsx";

const RETRO_MEDIA_FILTER: Record<ThermalTheme, string> = {
  purple: "contrast-[1.16] brightness-[0.86] saturate-[1.18] sepia-[0.08] hue-rotate-[-10deg]",
  yellow: "contrast-[1.08] brightness-[1.05] saturate-[1.12] sepia-[0.28]"
};

const TEXT_COLOR_BY_THEME: Record<ThermalTheme, string> = {
  purple: "#d1f5dc",
  yellow: "#4f46e5"
};

function QuickLinksNav({ className = "" }: { readonly className?: string }) {
  return (
    <nav
      aria-label="Quick links"
      style={{ color: "#d1f5dc", textShadow: "0 2px 10px rgba(0,0,0,0.45)" }}
      className={`flex items-center justify-center font-semibold tracking-[0.06em] whitespace-nowrap ${className}`}
    >
      <a
        href="https://github.com/FTS18/skyra/releases/latest/download/skyra-android.apk"
        target="_blank"
        rel="noopener noreferrer"
        className="text-inherit underline underline-offset-4 transition-opacity hover:opacity-75 focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
      >
        download
      </a>
      <span aria-hidden="true" className="opacity-55">|</span>
      <a
        href="https://github.com/FTS18/skyra"
        target="_blank"
        rel="noopener noreferrer"
        className="text-inherit underline underline-offset-4 transition-opacity hover:opacity-75 focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
      >
        contribute
      </a>
    </nav>
  );
}

export interface CinematicStageProps {
  readonly scenes?: readonly ReelScene[];
  readonly progressRef: React.RefObject<number>;
  readonly pointerRef: React.RefObject<{ x: number; y: number }>;
  readonly showTitle: boolean;
  readonly showOutro: boolean;
  readonly totalViews?: number | null;
  readonly onUnlockScroll: () => void;
  readonly onOpenSky: () => void;
}

function sceneWeight(
  p: number,
  scene: ReelScene
): { readonly opacity: number; readonly local: number } {
  const span = Math.max(0.001, scene.end - scene.start);
  const local = Math.max(0, Math.min(1, (p - scene.start) / span));
  if (p < scene.start - 0.02 || p > scene.end + 0.02) {
    return { opacity: 0, local };
  }
  const fade = 0.018;
  const inAlpha = scene.start === 0 ? 1 : Math.max(0, Math.min(1, (p - scene.start) / fade));
  const outAlpha = scene.end === 1 ? 1 : Math.max(0, Math.min(1, (scene.end - p) / fade));
  return { opacity: Math.min(inAlpha, outAlpha), local };
}

export function CinematicStage({
  scenes = MAIN_REEL_SCENES,
  progressRef,
  pointerRef,
  showTitle,
  showOutro,
  totalViews = null,
  onUnlockScroll,
  onOpenSky
}: CinematicStageProps) {
  const layerRefs = useRef<(HTMLDivElement | null)[]>([]);
  const captionRefs = useRef<(HTMLDivElement | null)[]>([]);
  const bridgeRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const pingPongRefs = useRef<{ time: number; dir: 1 | -1; lastSeek: number }[]>([]);
  const activeIdxRef = useRef(0);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    pingPongRefs.current = scenes.map(() => ({ time: -1, dir: 1, lastSeek: 0 }));
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;

    const render = (now: number) => {
      const p = progressRef.current;
      const ptr = pointerRef.current;
      let peakOpacity = 0;
      let peakIdx = activeIdxRef.current;

      for (let i = 0; i < scenes.length; i += 1) {
        const scene = scenes[i];
        const layer = layerRefs.current[i];
        if (!scene || !layer) continue;

        const { opacity, local } = sceneWeight(p, scene);
        if (opacity > peakOpacity) {
          peakOpacity = opacity;
          peakIdx = i;
        }
        layer.style.opacity = opacity.toFixed(3);
        layer.style.visibility = opacity > 0.005 ? "visible" : "hidden";

        const isLast = i === scenes.length - 1;
        // Ease motion down to near-zero on the final thankyou scene so the reel lands.
        const motionFactor = reducedMotion ? 0 : isLast ? 0.15 : 1;
        const dir = i % 2 === 0 ? 1 : -1;
        const driftX = (0.5 - local) * 28 * dir * motionFactor;
        const driftY = (0.5 - local) * 14 * dir * motionFactor;
        const scale = isLast ? 1.04 + (1 - local) * 0.025 : 1.05 + local * 0.06;
        const tx = driftX - ptr.x * 12 * motionFactor * (0.4 + local * 0.6);
        const ty = driftY - ptr.y * 8 * motionFactor * (0.4 + local * 0.6);
        layer.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;

        const captionEl = captionRefs.current[i];
        if (captionEl) {
          const capIn = Math.max(0, Math.min(1, (local - 0.14) / 0.18));
          const capOut = Math.max(0, Math.min(1, (0.82 - local) / 0.18));
          const capAlpha = opacity > 0.05 ? Math.min(capIn, capOut) : 0;
          const capShiftY = (0.5 - local) * 18;
          captionEl.style.opacity = capAlpha.toFixed(3);
          captionEl.style.transform = `translate3d(0, ${capShiftY.toFixed(1)}px, 0)`;
        }

        if (scene.kind === "video" && opacity > 0.01) {
          const vid = videoRefs.current[i];
          const state = pingPongRefs.current[i];
          if (vid && state && Number.isFinite(vid.duration) && vid.duration > 0 && vid.readyState >= 1) {
            const effectiveDur = scene.maxTimeSec ? Math.min(vid.duration, scene.maxTimeSec) : vid.duration;
            const minOffset = Math.min(0.25, effectiveDur * 0.08);
            const maxOffset = Math.max(minOffset + 0.05, effectiveDur - 0.08);
            const rate = scene.playbackRate ?? 1;

            if (scene.scrollScrub) {
              if (!vid.paused) vid.pause();
              const targetT = minOffset + local * Math.max(0.05, maxOffset - minOffset);
              const nextT = state.time < 0 ? targetT : state.time + (targetT - state.time) * 0.22;
              if (!vid.seeking && (state.time < 0 || Math.abs(nextT - state.time) > 0.015)) {
                state.time = nextT;
                vid.currentTime = Math.max(minOffset, Math.min(maxOffset, nextT));
              }
            } else if (scene.loopForward) {
              if (!vid.loop) vid.loop = true;
              if (vid.playbackRate !== rate) vid.playbackRate = rate;
              if (vid.paused) {
                void vid.play().catch(() => undefined);
              }
            } else if (state.time < 0) {
              state.time = minOffset;
              state.dir = 1;
              vid.playbackRate = rate;
              vid.currentTime = minOffset;
              void vid.play().catch(() => undefined);
            } else if (state.dir === 1) {
              if (vid.playbackRate !== rate) vid.playbackRate = rate;
              if (vid.paused) {
                void vid.play().catch(() => undefined);
              }
              state.time = vid.currentTime;
              if (state.time >= maxOffset) {
                vid.pause();
                state.dir = -1;
                state.time = maxOffset;
                state.lastSeek = now;
              }
            } else if (!vid.seeking && now - state.lastSeek >= 40) {
              const elapsed = Math.min(0.1, Math.max(0.04, (now - state.lastSeek) / 1000));
              state.time = Math.max(minOffset, state.time - elapsed * rate);
              state.lastSeek = now;
              vid.currentTime = state.time;
              if (state.time <= minOffset) {
                state.dir = 1;
                void vid.play().catch(() => undefined);
              }
            }
          }
        } else if (scene.kind === "video") {
          const vid = videoRefs.current[i];
          if (vid && !vid.paused) vid.pause();
        }
      }

      if (peakIdx !== activeIdxRef.current) {
        activeIdxRef.current = peakIdx;
        setActiveIndex(peakIdx);
      }

      if (bridgeRef.current) {
        // Brief dark vignette dip at scene handoffs hides texture clashes.
        const bridgeAlpha = Math.max(0, Math.min(0.42, (0.94 - peakOpacity) * 0.85));
        bridgeRef.current.style.opacity = bridgeAlpha.toFixed(3);
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [pointerRef, progressRef, scenes]);

  const activeScene = scenes[activeIndex];
  const activeTheme: ThermalTheme =
    activeIndex === scenes.length - 1 || activeIndex % 2 === 0 ? "purple" : "yellow";
  const activeIsSubtle =
    activeIndex < scenes.length - 1 &&
    (activeScene?.kind === "image" || Boolean(activeScene?.clean));
  const outroColor = TEXT_COLOR_BY_THEME.purple;

  return (
    <div className="sticky top-0 h-dvh w-full overflow-hidden bg-black">
      <FisheyeFilterDef />
      {scenes.map((scene, idx) => {
        // Mount only a small sliding window around the active scene to slash GPU/decoder memory.
        if (idx < activeIndex - 1 || idx > activeIndex + 2) {
          return null;
        }
        const thermalTheme: ThermalTheme =
          idx === scenes.length - 1 || idx % 2 === 0 ? "purple" : "yellow";
        const mediaFilter = RETRO_MEDIA_FILTER[thermalTheme];
        const isPhotoOrAnnotated = scene.kind === "image" || Boolean(scene.clean);
        const applyFisheye = Math.abs(idx - activeIndex) <= 1;

        return (
          <div
            key={scene.id}
            ref={(el) => {
              layerRefs.current[idx] = el;
            }}
            style={{
              opacity: idx === activeIndex ? 1 : 0,
              willChange: applyFisheye ? "transform, opacity" : undefined
            }}
            className="absolute inset-0 flex h-full w-full items-center justify-center p-0"
          >
            <div
              style={applyFisheye ? { filter: `url(#${FISHEYE_FILTER_ID})` } : undefined}
              className="h-full w-full scale-[1.16]"
            >
              {scene.kind === "video" ? (
                <video
                  ref={(el) => {
                    videoRefs.current[idx] = el;
                  }}
                  src={scene.src}
                  poster={scene.poster}
                  muted
                  playsInline
                  draggable={false}
                  controlsList="nodownload noremoteplayback"
                  disablePictureInPicture
                  onContextMenu={(e) => {
                    e.preventDefault();
                  }}
                  preload={Math.abs(idx - activeIndex) <= 1 ? "auto" : "metadata"}
                  aria-label={`Scene ${scene.id}`}
                  className={`h-full w-full object-cover ${scene.clean ? "" : mediaFilter}`}
                />
              ) : (
                <ProtectedImage
                  src={scene.src}
                  alt={`Scene ${scene.id}`}
                  className={`h-full w-full ${scene.clean ? "" : mediaFilter}`}
                />
              )}
            </div>
            {scene.caption && idx > 0 && idx < scenes.length - 1 && (
              <>
                {isPhotoOrAnnotated && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[28vh] bg-linear-to-t from-black/70 via-black/30 to-transparent"
                  />
                )}
                <div
                  ref={(el) => {
                    captionRefs.current[idx] = el;
                  }}
                  style={{ opacity: 0 }}
                  className={`pointer-events-none absolute inset-0 flex items-center justify-center px-6 ${
                    isPhotoOrAnnotated ? "" : "mix-blend-difference"
                  }`}
                >
                  <p
                    style={{
                      color: isPhotoOrAnnotated ? "#d1f5dc" : TEXT_COLOR_BY_THEME[thermalTheme],
                      fontFamily: "'Dela Gothic One', sans-serif",
                      textShadow: isPhotoOrAnnotated
                        ? "0 2px 18px rgba(0,0,0,0.92)"
                        : "0 2px 14px rgba(0,0,0,0.45)"
                    }}
                    className={`text-center font-normal leading-tight tracking-[0.02em] ${
                      isPhotoOrAnnotated
                        ? "max-w-[min(82vw,26rem)] text-[clamp(1.25rem,3.2vw,2.35rem)]"
                        : "max-w-[85vw] text-[clamp(1.6rem,4.5vw,3.4rem)]"
                    }`}
                  >
                    {scene.caption}
                  </p>
                </div>
              </>
            )}
            {scene.id === "20" && Math.abs(idx - activeIndex) <= 1 && (
              <div className="pointer-events-auto absolute inset-0 flex items-center justify-center">
                <EnterMayflyButton label="enter" onClick={onUnlockScroll} />
              </div>
            )}
          </div>
        );
      })}

      {/* Single hoisted optical bezel & retro thermal overlay instead of duplicating per scene. */}
      <div
        aria-hidden="true"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 64% 64% at 50% 50%, transparent 56%, rgba(8,4,14,0.42) 76%, rgba(2,2,4,0.92) 90%, #000000 100%)",
          boxShadow: "inset 0 0 80px rgba(0,0,0,0.85)"
        }}
        className="pointer-events-none absolute inset-0"
      />
      <RetroThermalOverlay theme={activeTheme} subtle={activeIsSubtle} />

      <div
        ref={bridgeRef}
        aria-hidden="true"
        style={{
          opacity: 0,
          backgroundImage:
            "radial-gradient(ellipse at center, rgba(6,4,12,0.55) 0%, rgba(2,2,6,0.92) 100%)"
        }}
        className="pointer-events-none absolute inset-0"
      />

      <LanguageMarquee visible={showTitle} />

      <div className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-center px-4 py-3 sm:hidden">
        <QuickLinksNav className="gap-5 text-sm" />
      </div>

      <div
        aria-hidden={!showTitle}
        inert={!showTitle ? true : undefined}
        className={`absolute inset-0 flex flex-col items-center justify-center px-6 transition-opacity duration-500 ${
          showTitle ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={onOpenSky}
            style={{
              color: TEXT_COLOR_BY_THEME.purple,
              fontFamily: "'Dela Gothic One', sans-serif",
              textShadow: "0 4px 24px rgba(0,0,0,0.45)"
            }}
            className="cursor-pointer bg-transparent text-[clamp(4rem,13.5vw,10.5rem)] font-normal leading-none tracking-[0.02em] opacity-[0.92] transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
          >
            skyra
          </button>
          <div className="mt-9 hidden items-center justify-center sm:flex">
            <QuickLinksNav className="gap-6 text-base" />
          </div>
          <p
            style={{ color: "#d1f5dc" }}
            className="pointer-events-none mt-3 text-center text-xs tracking-[0.14em] opacity-85 sm:hidden"
          >
            scroll &middot; click skyra to enter
          </p>
        </div>
      </div>

      <div
        aria-hidden={!showOutro}
        inert={!showOutro ? true : undefined}
        className={`absolute inset-0 flex flex-col items-center justify-center mix-blend-difference transition-opacity duration-500 ${
          showOutro ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <button
          type="button"
          onClick={onOpenSky}
          style={{
            color: outroColor,
            fontFamily: "'Dela Gothic One', sans-serif",
            WebkitTextStroke: "1px rgba(255,255,255,0.45)"
          }}
          className="cursor-pointer bg-transparent text-[clamp(2.5rem,8vw,6rem)] font-normal leading-none tracking-[0.02em] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
        >
          thankyou
        </button>
        <p
          style={{
            color: outroColor,
            fontFamily: "'Dela Gothic One', sans-serif"
          }}
          className="pointer-events-none mt-3 text-[clamp(0.95rem,2vw,1.35rem)] font-normal leading-none tracking-[0.03em] opacity-90 sm:mt-4"
        >
          see you up there
        </p>
        {totalViews !== null && totalViews > 0 && (
          <div
            style={{ color: outroColor, fontFamily: "'Dela Gothic One', sans-serif" }}
            aria-label={`${totalViews.toLocaleString("en-US")} unique visitors`}
            className="pointer-events-none mt-6 inline-flex items-center gap-3 text-[clamp(1.35rem,3vw,2.25rem)] font-normal leading-none tracking-[0.04em] tabular-nums opacity-95"
          >
            <Eye className="h-[1.05em] w-[1.05em] shrink-0" strokeWidth={2} aria-hidden="true" />
            <span>{totalViews.toLocaleString("en-US")}</span>
          </div>
        )}
      </div>
    </div>
  );
}
