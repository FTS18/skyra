export type SceneOrientation = "landscape" | "square" | "portrait" | "all";

export interface ReelScene {
  readonly id: string;
  readonly act: 1 | 2 | 3 | 4;
  readonly actLabel: string;
  readonly caption: string;
  readonly src: string;
  readonly poster?: string;
  readonly kind: "image" | "video";
  readonly orientation: SceneOrientation;
  readonly start: number;
  readonly end: number;
  readonly maxTimeSec?: number;
  readonly autoplay?: boolean;
  readonly cover?: boolean;
  readonly retro?: boolean;
  readonly clean?: boolean;
  readonly playbackRate?: number;
  readonly loopForward?: boolean;
  readonly scrollScrub?: boolean;
  readonly durationWeight?: number;
}

export interface ActMarker {
  readonly act: 1 | 2 | 3 | 4;
  readonly label: string;
  readonly targetProgress: number;
}

export const ACT_MARKERS: readonly ActMarker[] = [
  { act: 1, label: "1", targetProgress: 0.02 },
  { act: 2, label: "2", targetProgress: 0.28 },
  { act: 3, label: "3", targetProgress: 0.56 },
  { act: 4, label: "4", targetProgress: 0.85 }
];

const HOME_MEDIA_BASE_URL = "https://pub-ba41a5d72b61487b866f6339633656da.r2.dev/home-media";

// Landscape & square stay crisp on desktop; portrait & square fit mobile/Android.
const BASE_SCENES: readonly Omit<ReelScene, "start" | "end">[] = [
  { id: "08", act: 1, actLabel: "08", caption: "oops, wrong feed", src: `${HOME_MEDIA_BASE_URL}/08.mp4`, poster: "./home-posters/08.webp", kind: "video", orientation: "portrait", maxTimeSec: 5, autoplay: true, cover: true, retro: true },
  { id: "15", act: 1, actLabel: "15", caption: "", src: `${HOME_MEDIA_BASE_URL}/15.mp4`, poster: "./home-posters/15.webp", kind: "video", orientation: "landscape", autoplay: true, cover: true, retro: true },
  { id: "13", act: 2, actLabel: "13", caption: "oops, wrong feed", src: `${HOME_MEDIA_BASE_URL}/13.mp4`, kind: "video", orientation: "square", playbackRate: 1 },
  { id: "06", act: 2, actLabel: "06", caption: "hold on", src: `${HOME_MEDIA_BASE_URL}/06.mp4`, kind: "video", orientation: "portrait", durationWeight: 2.0 },
  { id: "16", act: 2, actLabel: "16", caption: "not like this", src: `${HOME_MEDIA_BASE_URL}/16.mp4`, kind: "video", orientation: "landscape", scrollScrub: true, durationWeight: 2.2 },
  { id: "18", act: 3, actLabel: "18", caption: "hold on", src: `${HOME_MEDIA_BASE_URL}/18.mp4`, kind: "video", orientation: "square", durationWeight: 2.0 },
  { id: "19", act: 3, actLabel: "19", caption: "okay, stop. look up.", src: `${HOME_MEDIA_BASE_URL}/19.mp4`, kind: "video", orientation: "landscape", loopForward: true },
  { id: "20", act: 3, actLabel: "20", caption: "", src: `${HOME_MEDIA_BASE_URL}/20.mp4`, kind: "video", orientation: "square", loopForward: true },
  { id: "raw-m45", act: 3, actLabel: "M45", caption: "unedited", src: `${HOME_MEDIA_BASE_URL}/17516279.webp`, kind: "image", orientation: "portrait" },
  { id: "solved-m45", act: 3, actLabel: "M45", caption: "444 light-years away", src: `${HOME_MEDIA_BASE_URL}/M_45_Pleiades_.annotated.webp`, kind: "image", orientation: "all", clean: true },
  { id: "raw-sky-p", act: 3, actLabel: "RAW", caption: "", src: `${HOME_MEDIA_BASE_URL}/17515134.webp`, kind: "image", orientation: "portrait" },
  { id: "solved-lmc", act: 3, actLabel: "LMC", caption: "a whole other galaxy", src: `${HOME_MEDIA_BASE_URL}/LMC.annotated.webp`, kind: "image", orientation: "all", clean: true },
  { id: "raw-veil", act: 3, actLabel: "RAW", caption: "a star that died 10,000 years ago", src: `${HOME_MEDIA_BASE_URL}/17515128.webp`, kind: "image", orientation: "landscape" },
  { id: "solved-141", act: 3, actLabel: "WCS", caption: "solved to the star", src: `${HOME_MEDIA_BASE_URL}/17515141.annotated.webp`, kind: "image", orientation: "all", clean: true },
  { id: "raw-wide", act: 3, actLabel: "RAW", caption: "", src: `${HOME_MEDIA_BASE_URL}/17519928.webp`, kind: "image", orientation: "landscape" },
  { id: "solved-mel25", act: 3, actLabel: "Mel 25", caption: "closest cluster to earth", src: `${HOME_MEDIA_BASE_URL}/Mel_25.annotated.webp`, kind: "image", orientation: "all", clean: true },
  { id: "21", act: 3, actLabel: "21", caption: "straight off the lens", src: `${HOME_MEDIA_BASE_URL}/21.mp4`, kind: "video", orientation: "landscape", loopForward: true },
  { id: "07", act: 4, actLabel: "07", caption: "close enough to orbit", src: `${HOME_MEDIA_BASE_URL}/07.mp4`, kind: "video", orientation: "portrait" },
  { id: "10", act: 4, actLabel: "10", caption: "step outside", src: `${HOME_MEDIA_BASE_URL}/10.mp4`, kind: "video", orientation: "portrait" },
  { id: "14", act: 4, actLabel: "14", caption: "", src: `${HOME_MEDIA_BASE_URL}/14.mp4`, kind: "video", orientation: "portrait" },
  { id: "25", act: 4, actLabel: "25", caption: "step outside", src: `${HOME_MEDIA_BASE_URL}/25.webp`, kind: "image", orientation: "landscape" },
  { id: "17", act: 4, actLabel: "17", caption: "", src: `${HOME_MEDIA_BASE_URL}/17.mp4`, kind: "video", orientation: "landscape", maxTimeSec: 11.35 },
  // 22.mp4 is square so it serves as the closing thankyou background on both desktop and mobile.
  { id: "22", act: 4, actLabel: "22", caption: "", src: `${HOME_MEDIA_BASE_URL}/22.mp4`, kind: "video", orientation: "square", loopForward: true }
];

export function buildReelScenes(isPortrait: boolean): readonly ReelScene[] {
  const filtered = BASE_SCENES.filter((scene) =>
    scene.orientation === "all" ||
    (isPortrait
      ? scene.orientation === "portrait" || scene.orientation === "square"
      : scene.orientation === "landscape" || scene.orientation === "square")
  );
  const count = Math.max(1, filtered.length);
  // Give the final thankyou frame 1.5x hold duration so the ending lands calmly.
  const weights = filtered.map((scene, index) =>
    index === count - 1 ? 1.5 : (scene.durationWeight ?? 1)
  );
  const totalUnits = weights.reduce((sum, w) => sum + w, 0);
  const unitSpan = 1 / Math.max(1, totalUnits);
  const overlap = Math.min(0.024, unitSpan * 0.35);

  let cursor = 0;
  return filtered.map((scene, index) => {
    const isLast = index === count - 1;
    const width = unitSpan * (weights[index] ?? 1);
    const start = index === 0 ? 0 : Number(Math.max(0, cursor - overlap).toFixed(4));
    const end = isLast ? 1 : Number(Math.min(1, cursor + width + overlap).toFixed(4));
    cursor += width;
    return { ...scene, start, end };
  });
}

export const MAIN_REEL_SCENES: readonly ReelScene[] = buildReelScenes(false);
