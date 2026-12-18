import { raDecToUnitCartesian, type CartesianVec3 } from "./spatialGrid.ts";

export type SkyCultureMode = "western" | "nakshatras" | "chinese" | "classical" | "both";

export interface CultureAsterism {
  readonly id: string;
  readonly name: string;
  readonly groupLabel: string;
  readonly center: CartesianVec3;
  readonly segments: readonly [CartesianVec3, CartesianVec3][];
}

export interface NakshatraAsterism extends CultureAsterism {
  readonly sanskrit: string;
  readonly rashi: string;
  readonly deity: string;
  readonly ruler: string;
}

interface RawAsterism {
  readonly id: string;
  readonly name: string;
  readonly gloss: string;
  readonly points: readonly [number, number][];
}

interface RawNakshatraMeta {
  readonly sanskrit: string;
  readonly rashi: string;
  readonly deity: string;
  readonly ruler: string;
}

const NAKSHATRA_META: readonly RawNakshatraMeta[] = [
  { sanskrit: "अश्विनी", rashi: "Mesha", deity: "Ashwini Kumaras", ruler: "Ketu" },
  { sanskrit: "भरणी", rashi: "Mesha", deity: "Yama", ruler: "Shukra" },
  { sanskrit: "कृत्तिका", rashi: "Mesha / Vrishabha", deity: "Agni", ruler: "Surya" },
  { sanskrit: "रोहिणी", rashi: "Vrishabha", deity: "Brahma / Prajapati", ruler: "Chandra" },
  { sanskrit: "मृगशिरा", rashi: "Vrishabha / Mithuna", deity: "Soma", ruler: "Mangal" },
  { sanskrit: "आर्द्रा", rashi: "Mithuna", deity: "Rudra", ruler: "Rahu" },
  { sanskrit: "पुनर्वसु", rashi: "Mithuna / Karka", deity: "Aditi", ruler: "Brihaspati" },
  { sanskrit: "पुष्य", rashi: "Karka", deity: "Brihaspati", ruler: "Shani" },
  { sanskrit: "अश्लेषा", rashi: "Karka", deity: "Nagas (Sarpa)", ruler: "Budh" },
  { sanskrit: "मघा", rashi: "Simha", deity: "Pitris", ruler: "Ketu" },
  { sanskrit: "पूर्व फाल्गुनी", rashi: "Simha", deity: "Bhaga", ruler: "Shukra" },
  { sanskrit: "उत्तर फाल्गुनी", rashi: "Simha / Kanya", deity: "Aryaman", ruler: "Surya" },
  { sanskrit: "हस्त", rashi: "Kanya", deity: "Savitr", ruler: "Chandra" },
  { sanskrit: "चित्रा", rashi: "Kanya / Tula", deity: "Vishvakarma", ruler: "Mangal" },
  { sanskrit: "स्वाति", rashi: "Tula", deity: "Vayu", ruler: "Rahu" },
  { sanskrit: "विशाखा", rashi: "Tula / Vrishchika", deity: "Indra-Agni", ruler: "Brihaspati" },
  { sanskrit: "अनुराधा", rashi: "Vrishchika", deity: "Mitra", ruler: "Shani" },
  { sanskrit: "ज्येष्ठा", rashi: "Vrishchika", deity: "Indra", ruler: "Budh" },
  { sanskrit: "मूल", rashi: "Dhanu", deity: "Nirriti", ruler: "Ketu" },
  { sanskrit: "पूर्वाषाढ़ा", rashi: "Dhanu", deity: "Apas", ruler: "Shukra" },
  { sanskrit: "उत्तराषाढ़ा", rashi: "Dhanu / Makara", deity: "Vishvadevas", ruler: "Surya" },
  { sanskrit: "श्रवण", rashi: "Makara", deity: "Vishnu", ruler: "Chandra" },
  { sanskrit: "धनिष्ठा", rashi: "Makara / Kumbha", deity: "Ashta Vasus", ruler: "Mangal" },
  { sanskrit: "शतभिषा", rashi: "Kumbha", deity: "Varuna", ruler: "Rahu" },
  { sanskrit: "पूर्व भाद्रपद", rashi: "Kumbha / Meena", deity: "Aja Ekapada", ruler: "Brihaspati" },
  { sanskrit: "उत्तर भाद्रपद", rashi: "Meena", deity: "Ahir Budhnya", ruler: "Shani" },
  { sanskrit: "रेवती", rashi: "Meena", deity: "Pushan", ruler: "Budh" }
];

function buildCultureGeometry(points: readonly [number, number][]): {
  readonly center: CartesianVec3;
  readonly segments: readonly [CartesianVec3, CartesianVec3][];
} {
  const vecs = points.map(([ra, dec]) => raDecToUnitCartesian(ra, dec));
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const v of vecs) {
    sx += v.x;
    sy += v.y;
    sz += v.z;
  }
  const len = Math.hypot(sx, sy, sz) || 1;
  const center: CartesianVec3 = { x: sx / len, y: sy / len, z: sz / len };

  const segments: [CartesianVec3, CartesianVec3][] = [];
  for (let i = 0; i < vecs.length - 1; i += 1) {
    const a = vecs[i];
    const b = vecs[i + 1];
    if (a && b) segments.push([a, b]);
  }
  return { center, segments };
}

const RAW_NAKSHATRAS: readonly RawAsterism[] = [
  { id: "nak-01", name: "Ashwini", gloss: "Beta-Gamma Arietis", points: [[1.91, 20.8], [1.89, 19.3], [2.12, 23.46]] },
  { id: "nak-02", name: "Bharani", gloss: "35-39-41 Arietis", points: [[2.72, 27.7], [2.83, 29.2], [2.83, 27.26], [2.72, 27.7]] },
  { id: "nak-03", name: "Krittika", gloss: "Pleiades", points: [[3.79, 24.11], [3.75, 24.1], [3.82, 24.0], [3.79, 24.11]] },
  { id: "nak-04", name: "Rohini", gloss: "Aldebaran & Hyades", points: [[4.598, 16.5], [4.47, 15.96], [4.38, 17.54], [4.48, 19.18]] },
  { id: "nak-05", name: "Mrigashira", gloss: "Orion Head", points: [[5.58, 9.93], [5.53, 9.8], [5.62, 9.5], [5.58, 9.93]] },
  { id: "nak-06", name: "Ardra", gloss: "Betelgeuse", points: [[5.919, 7.41], [6.06, 9.65]] },
  { id: "nak-07", name: "Punarvasu", gloss: "Castor & Pollux", points: [[7.58, 31.89], [7.755, 28.03]] },
  { id: "nak-08", name: "Pushya", gloss: "Delta-Gamma Cancri", points: [[8.72, 21.47], [8.74, 18.15], [8.62, 18.0]] },
  { id: "nak-09", name: "Ashlesha", gloss: "Hydra Head", points: [[8.62, 5.7], [8.78, 6.4], [8.89, 5.95], [8.92, 2.7], [8.64, 3.3], [8.62, 5.7]] },
  { id: "nak-10", name: "Magha", gloss: "Regulus Sickle", points: [[10.14, 11.97], [10.12, 16.76], [10.33, 19.84], [10.28, 23.4]] },
  { id: "nak-11", name: "Purva Phalguni", gloss: "Zosma-Chertan", points: [[11.23, 20.52], [11.237, 15.43]] },
  { id: "nak-12", name: "Uttara Phalguni", gloss: "Denebola", points: [[11.817, 14.57], [11.35, 10.5]] },
  { id: "nak-13", name: "Hasta", gloss: "Corvus Bowl", points: [[12.26, -17.5], [12.14, -22.6], [12.57, -23.4], [12.49, -16.5], [12.26, -17.5]] },
  { id: "nak-14", name: "Chitra", gloss: "Spica", points: [[13.42, -11.16], [13.17, -5.5]] },
  { id: "nak-15", name: "Swati", gloss: "Arcturus", points: [[14.26, 19.18], [14.53, 30.3]] },
  { id: "nak-16", name: "Vishakha", gloss: "Libra Scales", points: [[14.848, -16.04], [15.28, -9.38], [15.59, -14.79]] },
  { id: "nak-17", name: "Anuradha", gloss: "Scorpius Crown", points: [[15.98, -22.62], [16.0, -26.1], [16.09, -19.8]] },
  { id: "nak-18", name: "Jyeshtha", gloss: "Antares Row", points: [[16.35, -25.6], [16.49, -26.43], [16.59, -28.2]] },
  { id: "nak-19", name: "Mula", gloss: "Scorpius Sting", points: [[16.86, -34.29], [17.56, -37.1], [17.62, -42.99], [16.9, -38.05]] },
  { id: "nak-20", name: "Purva Ashadha", gloss: "Kaus Australis Bow", points: [[18.35, -29.8], [18.4, -34.38]] },
  { id: "nak-21", name: "Uttara Ashadha", gloss: "Nunki-Sigma Sgr", points: [[18.92, -26.3], [19.04, -27.67], [19.16, -21.0]] },
  { id: "nak-22", name: "Shravana", gloss: "Altair Trio", points: [[19.77, 10.61], [19.85, 8.87], [19.92, 6.41]] },
  { id: "nak-23", name: "Dhanishta", gloss: "Delphinus Diamond", points: [[20.55, 14.6], [20.66, 15.9], [20.72, 16.1], [20.63, 14.9], [20.55, 14.6]] },
  { id: "nak-24", name: "Shatabhisha", gloss: "Water Jar", points: [[22.48, -0.02], [22.36, -1.39], [22.42, -0.7], [22.62, -0.1]] },
  { id: "nak-25", name: "Purva Bhadrapada", gloss: "Markab-Scheat", points: [[23.08, 15.2], [23.06, 28.08]] },
  { id: "nak-26", name: "Uttara Bhadrapada", gloss: "Algenib-Alpheratz", points: [[0.14, 29.09], [0.22, 15.18]] },
  { id: "nak-27", name: "Revati", gloss: "Zeta Piscium Ring", points: [[1.23, 7.58], [1.05, 7.89], [0.85, 7.6], [0.68, 7.2]] }
];

const RAW_CHINESE_MANSIONS: readonly RawAsterism[] = [
  { id: "xiu-01", name: "Jiao (Horn)", gloss: "Azure Dragon", points: [[13.42, -11.16], [13.91, -0.6]] },
  { id: "xiu-02", name: "Kang (Neck)", gloss: "Azure Dragon", points: [[14.21, -10.27], [14.3, -13.37], [14.41, -5.8], [14.12, -10.0]] },
  { id: "xiu-03", name: "Di (Root)", gloss: "Azure Dragon", points: [[14.85, -16.04], [15.28, -9.38], [15.59, -14.79], [15.07, -25.28], [14.85, -16.04]] },
  { id: "xiu-04", name: "Fang (Room)", gloss: "Azure Dragon", points: [[15.98, -22.62], [15.95, -26.1], [16.0, -29.2], [16.09, -19.8]] },
  { id: "xiu-05", name: "Xin (Heart)", gloss: "Azure Dragon", points: [[16.35, -25.6], [16.49, -26.43], [16.59, -28.22]] },
  { id: "xiu-06", name: "Wei (Tail)", gloss: "Azure Dragon", points: [[16.86, -34.29], [16.9, -38.05], [17.2, -43.2], [17.62, -42.99], [17.56, -37.1]] },
  { id: "xiu-07", name: "Ji (Basket)", gloss: "Azure Dragon", points: [[18.09, -30.42], [18.35, -29.83], [18.4, -34.38], [18.19, -36.76], [18.09, -30.42]] },
  { id: "xiu-08", name: "Dou (Dipper)", gloss: "Black Tortoise", points: [[18.76, -27.0], [18.92, -26.3], [18.67, -25.4], [18.46, -25.4], [18.34, -21.0], [18.23, -21.0]] },
  { id: "xiu-09", name: "Niu (Ox)", gloss: "Black Tortoise", points: [[20.35, -14.78], [20.29, -12.5], [20.47, -17.6], [20.33, -18.0]] },
  { id: "xiu-10", name: "Nu (Girl)", gloss: "Black Tortoise", points: [[20.79, -9.5], [20.89, -8.9], [20.92, -5.3], [20.79, -9.5]] },
  { id: "xiu-11", name: "Xu (Emptiness)", gloss: "Black Tortoise", points: [[21.52, -5.57], [21.37, 4.9]] },
  { id: "xiu-12", name: "Wei (Rooftop)", gloss: "Black Tortoise", points: [[22.09, -0.32], [22.17, 6.2], [22.05, 13.1]] },
  { id: "xiu-13", name: "Shi (Encampment)", gloss: "Black Tortoise", points: [[23.08, 15.2], [23.06, 28.08]] },
  { id: "xiu-14", name: "Bi (Wall)", gloss: "Black Tortoise", points: [[0.22, 15.18], [0.14, 29.09]] },
  { id: "xiu-15", name: "Kui (Legs)", gloss: "White Tiger", points: [[0.85, 24.3], [0.65, 30.86], [0.95, 38.5], [1.16, 35.6]] },
  { id: "xiu-16", name: "Lou (Bond)", gloss: "White Tiger", points: [[1.91, 20.8], [1.89, 19.3], [2.12, 23.46]] },
  { id: "xiu-17", name: "Wei (Stomach)", gloss: "White Tiger", points: [[2.72, 27.7], [2.83, 29.2], [2.83, 27.26], [2.72, 27.7]] },
  { id: "xiu-18", name: "Mao (Hairy Head)", gloss: "White Tiger", points: [[3.79, 24.11], [3.75, 24.1], [3.82, 24.0]] },
  { id: "xiu-19", name: "Bi (Net)", gloss: "White Tiger", points: [[4.598, 16.51], [4.47, 15.96], [4.38, 17.54], [4.48, 19.18]] },
  { id: "xiu-20", name: "Zui (Turtle Beak)", gloss: "White Tiger", points: [[5.58, 9.93], [5.53, 9.8], [5.62, 9.5], [5.58, 9.93]] },
  { id: "xiu-21", name: "Shen (Three Stars)", gloss: "White Tiger", points: [[5.53, -0.3], [5.6, -1.2], [5.68, -1.94], [5.92, 7.41], [5.42, 6.35], [5.24, -8.2], [5.79, -9.67]] },
  { id: "xiu-22", name: "Jing (Well)", gloss: "Vermilion Bird", points: [[6.38, 22.51], [6.63, 16.4], [6.75, 25.1], [7.07, 20.57], [6.38, 22.51]] },
  { id: "xiu-23", name: "Gui (Ghosts)", gloss: "Vermilion Bird", points: [[8.53, 18.1], [8.72, 21.47], [8.74, 18.15], [8.48, 17.0], [8.53, 18.1]] },
  { id: "xiu-24", name: "Liu (Willow)", gloss: "Vermilion Bird", points: [[8.62, 5.7], [8.78, 6.4], [8.89, 5.95], [8.92, 2.7], [8.64, 3.3], [8.73, 4.1]] },
  { id: "xiu-25", name: "Xing (Star)", gloss: "Vermilion Bird", points: [[9.46, -8.66], [9.57, -1.1], [9.62, -14.8]] },
  { id: "xiu-26", name: "Zhang (Extended Net)", gloss: "Vermilion Bird", points: [[9.89, -14.84], [10.05, -12.3], [10.32, -16.8], [9.89, -14.84]] },
  { id: "xiu-27", name: "Yi (Wings)", gloss: "Vermilion Bird", points: [[10.99, -18.3], [11.2, -22.8], [11.39, -14.78], [10.99, -18.3]] },
  { id: "xiu-28", name: "Zhen (Chariot)", gloss: "Vermilion Bird", points: [[12.26, -17.5], [12.14, -22.6], [12.57, -23.4], [12.49, -16.5], [12.26, -17.5]] }
];

const RAW_CLASSICAL_GREEK: readonly RawAsterism[] = [
  { id: "grk-01", name: "Arctophylax", gloss: "Bear Warden", points: [[14.26, 19.18], [14.53, 30.37], [13.91, 18.4], [14.75, 27.07]] },
  { id: "grk-02", name: "Helike (Big Bear)", gloss: "Ptolemaic", points: [[11.06, 61.75], [11.03, 56.38], [11.9, 53.69], [12.26, 57.03], [12.9, 55.96], [13.4, 54.93], [13.79, 49.31]] },
  { id: "grk-03", name: "Kynosoura (Little Bear)", gloss: "Ptolemaic", points: [[2.53, 89.26], [17.53, 86.58], [16.76, 82.04], [15.35, 71.83], [14.85, 74.15], [15.73, 77.79]] },
  { id: "grk-04", name: "Kyknos (Swan)", gloss: "Ptolemaic", points: [[20.69, 45.28], [20.37, 40.26], [19.51, 27.96], [20.37, 40.26], [19.75, 45.13], [20.77, 33.97]] },
  { id: "grk-05", name: "Kassiopeia (Throne)", gloss: "Ptolemaic", points: [[0.15, 59.15], [0.68, 56.54], [0.95, 60.72], [1.43, 60.23], [1.91, 63.67]] },
  { id: "grk-06", name: "Hyades (Rainy Ones)", gloss: "Classical Trio", points: [[4.598, 16.51], [4.48, 15.63], [4.38, 17.54], [4.33, 15.96], [4.48, 19.18]] },
  { id: "grk-07", name: "Argo Navis (Keel)", gloss: "Classical Mega", points: [[6.4, -52.7], [8.37, -59.51], [9.22, -69.72], [9.37, -55.0], [8.13, -47.34]] },
  { id: "grk-08", name: "Chelyx (Tortoise Lyre)", gloss: "Ptolemaic", points: [[18.615, 38.78], [18.83, 33.36], [18.98, 32.69], [18.91, 36.9], [18.74, 37.6]] },
  { id: "grk-09", name: "Stephanos (Crown)", gloss: "Ariadne Crown", points: [[15.58, 26.71], [15.46, 29.1], [15.71, 26.3], [15.88, 26.8], [15.96, 25.9]] },
  { id: "grk-10", name: "Gorgonion (Medusa)", gloss: "Perseus Head", points: [[3.14, 40.96], [2.98, 39.2], [3.08, 44.8], [3.41, 49.86]] },
  { id: "grk-11", name: "Pleiades (Atlantides)", gloss: "Seven Sisters", points: [[3.79, 24.11], [3.75, 24.1], [3.73, 24.37], [3.82, 23.95]] },
  { id: "grk-12", name: "Prokyon & Seirios", gloss: "Dog Stars", points: [[7.655, 5.22], [6.752, -16.71]] }
];

function buildAsterisms(raw: readonly RawAsterism[]): readonly CultureAsterism[] {
  return raw.map((item) => {
    const geom = buildCultureGeometry(item.points);
    return {
      id: item.id,
      name: item.name,
      groupLabel: item.gloss,
      center: geom.center,
      segments: geom.segments
    };
  });
}

export const INDIAN_NAKSHATRAS: readonly NakshatraAsterism[] = RAW_NAKSHATRAS.map((item, idx) => {
  const geom = buildCultureGeometry(item.points);
  const meta = NAKSHATRA_META[idx];
  return {
    id: item.id,
    name: item.name,
    sanskrit: meta?.sanskrit ?? item.name,
    rashi: meta?.rashi ?? "",
    deity: meta?.deity ?? "",
    ruler: meta?.ruler ?? "",
    groupLabel: item.gloss,
    center: geom.center,
    segments: geom.segments
  };
});

const abhijitGeom = buildCultureGeometry([
  [18.615, 38.78],
  [18.745, 37.6],
  [18.835, 36.9]
]);

export const ABHIJIT_NAKSHATRA: NakshatraAsterism = {
  id: "nak-28-abhijit",
  name: "Abhijit",
  sanskrit: "अभिजित्",
  rashi: "Makara",
  deity: "Brahma / Vishnu",
  ruler: "Surya",
  groupLabel: "Vega (28th Nakshatra)",
  center: abhijitGeom.center,
  segments: abhijitGeom.segments
};

export const CHINESE_MANSIONS: readonly CultureAsterism[] = buildAsterisms(RAW_CHINESE_MANSIONS);

export const CLASSICAL_GREEK_ASTERISMS: readonly CultureAsterism[] = buildAsterisms(RAW_CLASSICAL_GREEK);
