import {
  projectEqToImagePixel,
  raDecToUnitCartesian,
  reconstructCameraProjectionModel
} from "@skyra/astro-core";

export interface SampleStar {
  readonly raHours: number;
  readonly decDeg: number;
  readonly mag: number;
  readonly bv: number;
}

export interface SkySampleSpec {
  readonly id: "orion" | "crux";
  readonly label: string;
  readonly filename: string;
  readonly subtitle: string;
  readonly centerRaHours: number;
  readonly centerDecDeg: number;
  readonly fovHeightDeg: number;
  readonly rollDeg: number;
  readonly stars: readonly SampleStar[];
}

// Verified J2000 bright stars so synthetic samples genuinely blind-solve against HYG/Tycho-2.
const ORION_STARS: readonly SampleStar[] = [
  { raHours: 5.9195, decDeg: 7.407, mag: 0.45, bv: 1.85 },   // Betelgeuse
  { raHours: 5.2423, decDeg: -8.202, mag: 0.18, bv: -0.03 }, // Rigel
  { raHours: 5.4189, decDeg: 6.350, mag: 1.64, bv: -0.22 },  // Bellatrix
  { raHours: 5.6036, decDeg: -1.202, mag: 1.69, bv: -0.18 }, // Alnilam
  { raHours: 5.6793, decDeg: -1.943, mag: 1.74, bv: -0.21 }, // Alnitak
  { raHours: 5.5334, decDeg: -0.299, mag: 2.25, bv: -0.22 }, // Mintaka
  { raHours: 5.7959, decDeg: -9.670, mag: 2.07, bv: -0.17 }, // Saiph
  { raHours: 5.5881, decDeg: 9.934, mag: 3.39, bv: -0.18 },  // Meissa
  { raHours: 5.5892, decDeg: -5.910, mag: 2.75, bv: -0.24 }, // Hatysa
  { raHours: 5.5390, decDeg: -7.301, mag: 3.63, bv: -0.12 }, // Tau Ori
  { raHours: 5.0970, decDeg: -5.086, mag: 2.78, bv: 0.13 },  // Cursa
  { raHours: 5.2937, decDeg: -2.397, mag: 3.35, bv: -0.15 }, // Eta Ori
  { raHours: 4.8300, decDeg: 6.961, mag: 3.19, bv: 0.48 },   // Pi3 Ori
  { raHours: 4.8535, decDeg: 5.605, mag: 3.68, bv: -0.17 },  // Pi4 Ori
  { raHours: 5.1486, decDeg: 5.953, mag: 4.08, bv: -0.19 },  // Psi Ori
  { raHours: 5.5858, decDeg: -2.600, mag: 3.77, bv: -0.20 }, // Sigma Ori
  { raHours: 5.6033, decDeg: -5.421, mag: 4.58, bv: -0.09 }, // Theta1 Ori
  { raHours: 6.0315, decDeg: 9.647, mag: 4.13, bv: 0.13 },   // Mu Ori
  { raHours: 5.4526, decDeg: 1.714, mag: 4.41, bv: 0.96 },   // 25/32 Ori
  { raHours: 5.0595, decDeg: -6.283, mag: 3.69, bv: 0.85 },  // Beta Eri area
  { raHours: 5.6897, decDeg: 3.550, mag: 4.03, bv: -0.15 },  // Omega Ori
  { raHours: 5.7924, decDeg: 1.983, mag: 4.28, bv: 1.01 },   // 51 Ori
  { raHours: 6.1260, decDeg: -6.272, mag: 4.05, bv: -0.16 }, // Kappa Ori area
  { raHours: 5.3674, decDeg: 3.311, mag: 4.40, bv: -0.12 }
];

const CRUX_STARS: readonly SampleStar[] = [
  { raHours: 12.4433, decDeg: -63.099, mag: 0.77, bv: -0.24 }, // Acrux
  { raHours: 12.7953, decDeg: -59.689, mag: 1.25, bv: -0.23 }, // Mimosa
  { raHours: 12.5194, decDeg: -57.113, mag: 1.59, bv: 1.60 },  // Gacrux
  { raHours: 12.2525, decDeg: -58.749, mag: 2.79, bv: -0.23 }, // Imai
  { raHours: 12.3561, decDeg: -60.401, mag: 3.59, bv: 1.43 },  // Epsilon Cru
  { raHours: 12.8886, decDeg: -60.373, mag: 4.04, bv: -0.20 }, // Mu1 Cru
  { raHours: 11.8256, decDeg: -61.180, mag: 3.13, bv: 1.50 },  // Zeta Cen/Mus side
  { raHours: 12.0111, decDeg: -63.168, mag: 4.02, bv: -0.18 }, // Eta Cru
  { raHours: 12.6600, decDeg: -62.583, mag: 4.18, bv: -0.12 }, // Beta Mus area
  { raHours: 12.7717, decDeg: -68.108, mag: 2.69, bv: -0.18 }, // Alpha Mus
  { raHours: 12.1642, decDeg: -64.614, mag: 3.84, bv: 1.38 },  // Theta1 Cru
  { raHours: 11.8294, decDeg: -66.729, mag: 3.58, bv: 0.25 },  // Lambda Mus
  { raHours: 13.0258, decDeg: -65.306, mag: 3.04, bv: -0.18 }, // Beta Mus
  { raHours: 13.2597, decDeg: -56.178, mag: 3.88, bv: -0.14 }, // Xi1 Cen
  { raHours: 11.5844, decDeg: -63.019, mag: 3.13, bv: 0.19 },  // Lambda Cen
  { raHours: 12.0497, decDeg: -50.722, mag: 2.58, bv: -0.20 }, // Delta Cen
  { raHours: 11.9883, decDeg: -55.025, mag: 3.92, bv: -0.14 }, // Rho Cen
  { raHours: 12.8156, decDeg: -57.178, mag: 4.25, bv: 0.10 }
];

export const SKY_SAMPLES: readonly SkySampleSpec[] = [
  {
    id: "orion",
    label: "Orion Wide Field",
    filename: "sample_orion_wide_32deg.png",
    subtitle: "32° widefield · Belt & Rigel",
    centerRaHours: 5.55,
    centerDecDeg: -1.2,
    fovHeightDeg: 32,
    rollDeg: 8,
    stars: ORION_STARS
  },
  {
    id: "crux",
    label: "Southern Cross (Crux)",
    filename: "sample_crux_26deg.png",
    subtitle: "26° southern sky · Acrux",
    centerRaHours: 12.48,
    centerDecDeg: -60.5,
    fovHeightDeg: 26,
    rollDeg: -6,
    stars: CRUX_STARS
  }
];

function bvToRgb(bv: number): readonly [number, number, number] {
  if (bv < 0) return [186, 214, 255];
  if (bv < 0.4) return [242, 246, 255];
  if (bv < 0.9) return [255, 240, 212];
  return [255, 198, 152];
}

export async function generateSyntheticSkySampleFile(spec: SkySampleSpec): Promise<File> {
  const width = 960;
  const height = 720;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize sample canvas.");
  }

  // Deep twilight gradient so extraction noise/background stats match a real dark-sky photo.
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, "#050914");
  grad.addColorStop(1, "#0b152a");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const model = reconstructCameraProjectionModel({
    centerRaHours: spec.centerRaHours,
    centerDecDeg: spec.centerDecDeg,
    fovHeightDeg: spec.fovHeightDeg,
    rollDeg: spec.rollDeg,
    parity: 1,
    width,
    height
  });

  // Deterministic micro-texture noise prevents flat-background clipping in star extractor.
  const img = ctx.getImageData(0, 0, width, height);
  let seed = spec.id === "orion" ? 1942 : 4109;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const n = (seed >>> 29) - 3;
    img.data[i] = Math.max(0, Math.min(255, (img.data[i] ?? 0) + n));
    img.data[i + 1] = Math.max(0, Math.min(255, (img.data[i + 1] ?? 0) + n));
    img.data[i + 2] = Math.max(0, Math.min(255, (img.data[i + 2] ?? 0) + n));
  }
  ctx.putImageData(img, 0, 0);

  for (const s of spec.stars) {
    const unit = raDecToUnitCartesian(s.raHours, s.decDeg);
    const p = projectEqToImagePixel(unit, model);
    if (!p.inFront || p.x < 8 || p.x > width - 8 || p.y < 8 || p.y > height - 8) continue;
    const [r, g, b] = bvToRgb(s.bv);
    const radius = Math.max(2.6, Math.min(11, 8.6 - s.mag * 1.1));
    const halo = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, radius * 2.1);
    halo.addColorStop(0, "rgba(255,255,255,1)");
    halo.addColorStop(0.28, `rgba(${String(r)},${String(g)},${String(b)},0.95)`);
    halo.addColorStop(1, `rgba(${String(r)},${String(g)},${String(b)},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius * 2.1, 0, Math.PI * 2);
    ctx.fill();
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((out) => {
      if (out) resolve(out);
      else reject(new Error("Could not encode sample sky image."));
    }, "image/png");
  });

  return new File([blob], spec.filename, { type: "image/png" });
}
