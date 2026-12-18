export interface StarMetadataEntry {
  readonly c?: string;
  readonly s?: string;
  readonly d?: number;
  readonly a?: number;
  readonly l?: number;
  readonly hd?: number;
  readonly v?: string;
}

const CONSTELLATION_NAMES: Readonly<Record<string, string>> = {
  And: "Andromeda", Ant: "Antlia", Aps: "Apus", Aqr: "Aquarius", Aql: "Aquila",
  Ara: "Ara", Ari: "Aries", Aur: "Auriga", Boo: "Bootes", Cae: "Caelum",
  Cam: "Camelopardalis", Cnc: "Cancer", CVn: "Canes Venatici", CMa: "Canis Major",
  CMi: "Canis Minor", Cap: "Capricornus", Car: "Carina", Cas: "Cassiopeia",
  Cen: "Centaurus", Cep: "Cepheus", Cet: "Cetus", Cha: "Chamaeleon", Cir: "Circinus",
  Col: "Columba", Com: "Coma Berenices", CrA: "Corona Australis", CrB: "Corona Borealis",
  Crv: "Corvus", Crt: "Crater", Cru: "Crux", Cyg: "Cygnus", Del: "Delphinus",
  Dor: "Dorado", Dra: "Draco", Equ: "Equuleus", Eri: "Eridanus", For: "Fornax",
  Gem: "Gemini", Gru: "Grus", Her: "Hercules", Hor: "Horologium", Hya: "Hydra",
  Hyi: "Hydrus", Ind: "Indus", Lac: "Lacerta", Leo: "Leo", LMi: "Leo Minor",
  Lep: "Lepus", Lib: "Libra", Lup: "Lupus", Lyn: "Lynx", Lyr: "Lyra",
  Men: "Mensa", Mic: "Microscopium", Mon: "Monoceros", Mus: "Musca", Nor: "Norma",
  Oct: "Octans", Oph: "Ophiuchus", Ori: "Orion", Pav: "Pavo", Peg: "Pegasus",
  Per: "Perseus", Phe: "Phoenix", Pic: "Pictor", Psc: "Pisces", PsA: "Piscis Austrinus",
  Pup: "Puppis", Pyx: "Pyxidis", Ret: "Reticulum", Sge: "Sagitta", Sgr: "Sagittarius",
  Sco: "Scorpius", Scl: "Sculptor", Sct: "Scutum", Ser: "Serpens", Sex: "Sextans",
  Tau: "Taurus", Tel: "Telescopium", Tri: "Triangulum", TrA: "Triangulum Australe",
  Tuc: "Tucana", UMa: "Ursa Major", UMi: "Ursa Minor", Vel: "Vela", Vir: "Virgo",
  Vol: "Volans", Vul: "Vulpecula"
};

const DSO_TYPE_LABELS: Readonly<Record<string, string>> = {
  gx: "Galaxy",
  g: "Galaxy",
  s: "Spiral Galaxy",
  sb: "Barred Spiral Galaxy",
  s0: "Lenticular Galaxy",
  sd: "Dwarf Galaxy",
  e: "Elliptical Galaxy",
  i: "Irregular Galaxy",
  oc: "Open Cluster",
  gc: "Globular Cluster",
  en: "Emission Nebula",
  rn: "Reflection Nebula",
  pn: "Planetary Nebula",
  bn: "Bright Nebula",
  sfr: "Star-Forming Region",
  snr: "Supernova Remnant",
  pos: "Galactic Region"
};

const CURATED_NOTES: Readonly<Record<string, string>> = {
  Sirius: "Brightest star in Earth's night sky, a binary pair in Canis Major just 8.6 light-years away.",
  Polaris: "The North Star in Ursa Minor, aligned within 1 degree of the North Celestial Pole.",
  Betelgeuse: "Red supergiant marking Orion's shoulder, nearing the end of its stellar life cycle.",
  Rigel: "Luminous blue supergiant anchoring Orion's foot, shining tens of thousands of times brighter than the Sun.",
  Vega: "Bright blue-white star in Lyra that served as Earth's northern pole star around 12,000 BCE.",
  Algol: "Famous eclipsing binary ('Demon Star') in Perseus whose brightness dips sharply every 2.87 days.",
  Aldebaran: "Orange giant marking the eye of Taurus, appearing in front of the Hyades star cluster.",
  Capella: "Brightest star in Auriga, composed of two giant yellow stars orbiting closely together.",
  Arcturus: "Brightest star in the northern celestial hemisphere, an orange giant drifting fast through the Milky Way.",
  Antares: "Red supergiant at the heart of Scorpius whose name means 'rival of Mars'.",
  Spica: "Hot blue binary star system marking the brightest point in Virgo.",
  Procyon: "Nearby binary star in Canis Minor, 11.5 light-years from Earth.",
  Mirfak: "Yellow-white supergiant at the center of the Alpha Persei open star cluster.",
  Deneb: "Extremely distant, ultra-luminous blue-white supergiant at the tail of Cygnus.",
  Altair: "Rapidly spinning A-type star in Aquila, flattened at its poles by high-speed rotation.",
  "M 31 (Andromeda Galaxy)": "Nearest major spiral galaxy to the Milky Way, spanning over 220,000 light-years.",
  "M 42 (Orion Nebula)": "Massive nearby stellar nursery visible to the naked eye below Orion's Belt.",
  "M 45 (Pleiades)": "The Seven Sisters open star cluster in Taurus, wrapped in faint blue reflection nebulosity.",
  "VdB 23": "Blue reflection nebulosity in the Pleiades star cluster (Alcyone/Merope region) scattering hot B-type starlight through interstellar dust.",
  "NGC 1435": "Merope Nebula: faint reflection nebula in the Pleiades illuminated by the star Merope.",
  "NGC 1432": "Maia Nebula: reflection nebula enveloping the hot blue star Maia inside the Pleiades cluster.",
  "Ced 19o": "Fine interstellar dust filament illuminated by Electra inside the Pleiades reflection complex.",
  "Ced 19p": "Reflection nebulosity surrounding Merope in the southern Pleiades.",
  "M 1 (Crab Nebula)": "Expanding supernova remnant in Taurus observed by astronomers in 1054 CE.",
  "M 13 (Hercules Cluster)": "One of the brightest globular clusters in the northern sky, holding hundreds of thousands of stars.",
  "M 57 (Ring Nebula)": "Classic planetary nebula in Lyra formed from the shed outer layers of a dying star.",
  Sun: "Our G2V main-sequence star at the center of the Solar System.",
  Moon: "Earth's natural satellite, cycling through illumination phases every 29.5 days.",
  Mercury: "Innermost rocky planet, visible low near the horizon shortly after sunset or before sunrise.",
  Venus: "Brightest planet in the sky due to its dense, reflective sulfuric-acid cloud layer.",
  Mars: "Iron-oxide-rich fourth planet from the Sun, notable for its distinct ochre hue.",
  Jupiter: "Largest gas giant in the Solar System, accompanied by four bright Galilean moons.",
  Saturn: "Gas giant famous for its icy ring system, resolvable even in small telescopes.",
  Uranus: "Ice giant tilted nearly sideways on its axis, glowing pale cyan in binoculars and small telescopes.",
  Neptune: "Outermost major planet of the Solar System, a deep-blue ice giant driven by supersonic methane winds."
};

export function expandConstellationCode(code: string | undefined): string | undefined {
  if (!code) return undefined;
  return CONSTELLATION_NAMES[code] ?? code;
}

export function formatDsoType(dsoType: string | undefined): string {
  if (!dsoType) return "Deep-Sky Object";
  return DSO_TYPE_LABELS[dsoType.toLowerCase()] ?? "Deep-Sky Object";
}

export function getDsoFilterRecommendation(dsoType: string | undefined): string | null {
  if (!dsoType) return null;
  const key = dsoType.toLowerCase();
  if (key === "en" || key === "snr" || key === "sfr" || key === "bn") {
    return "Ha / OIII Dual-Band · SII";
  }
  if (key === "pn") {
    return "OIII + Ha Narrowband";
  }
  if (
    key === "gx" ||
    key === "g" ||
    key === "s" ||
    key === "sb" ||
    key === "s0" ||
    key === "sd" ||
    key === "e" ||
    key === "i" ||
    key === "oc" ||
    key === "gc" ||
    key === "rn"
  ) {
    return "Broadband RGB / UV-IR Cut";
  }
  return null;
}

export interface ParsedAngularSize {
  readonly widthArcmin: number;
  readonly heightArcmin: number;
  readonly maxArcmin: number;
}

export function parseAngularSizeArcmin(dim: string | undefined): ParsedAngularSize | null {
  if (!dim) return null;
  const match = /(\d+(?:\.\d+)?)\s*(?:[x×]\s*(\d+(?:\.\d+)?))?/i.exec(dim);
  if (!match) return null;
  const w = Number(match[1]);
  const h = match[2] ? Number(match[2]) : w;
  if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) return null;
  return {
    widthArcmin: w,
    heightArcmin: h,
    maxArcmin: Math.max(w, h)
  };
}

export function spectralColorHex(spectralType: string | undefined): string {
  const first = spectralType?.trim().charAt(0).toUpperCase();
  switch (first) {
    case "O":
    case "B":
      return "#93c5fd";
    case "A":
      return "#e0f2fe";
    case "F":
      return "#fef9c3";
    case "G":
      return "#fde68a";
    case "K":
      return "#fdba74";
    case "M":
      return "#fca5a5";
    default:
      return "#cbd5e1";
  }
}

export function buildAstroSummary(params: {
  readonly name: string;
  readonly kind: "planet" | "dso" | "star" | "constellation" | "comet" | "meteor" | "satellite";
  readonly magnitude: number;
  readonly constellation?: string;
  readonly spectralType?: string;
  readonly distanceLy?: number;
  readonly dsoTypeLabel?: string;
  readonly orbitHeightKm?: number;
  readonly speedKmS?: number;
}): string {
  const curated = CURATED_NOTES[params.name];
  if (curated) return curated;

  if (params.kind === "satellite") {
    const alt =
      params.orbitHeightKm !== undefined
        ? ` at ~${String(Math.round(params.orbitHeightKm))} km altitude`
        : "";
    const spd = params.speedKmS !== undefined ? ` moving at ${params.speedKmS.toFixed(2)} km/s` : "";
    return `Earth-orbiting spacecraft${alt}${spd}.`;
  }

  if (params.kind === "constellation") {
    return `${params.name} constellation boundary and primary asterism stars.`;
  }

  if (params.kind === "comet") {
    return `Active solar system comet currently modeled along its heliocentric orbit at magnitude ${params.magnitude.toFixed(1)}.`;
  }

  if (params.kind === "meteor") {
    return `Annual meteor shower radiant marking where meteors appear to originate in the night sky.`;
  }

  if (params.kind === "dso") {
    const typeText = params.dsoTypeLabel ?? "Deep-sky object";
    return `${typeText} with apparent magnitude ${params.magnitude.toFixed(1)}.`;
  }

  if (params.kind === "star") {
    const con = expandConstellationCode(params.constellation);
    const spect = params.spectralType ? `${params.spectralType} ` : "";
    const where = con ? ` in ${con}` : "";
    const dist =
      params.distanceLy !== undefined && params.distanceLy > 0
        ? `, approximately ${params.distanceLy.toLocaleString()} light-years away`
        : "";
    return `Magnitude ${params.magnitude.toFixed(1)} ${spect}star${where}${dist}.`;
  }

  return `Solar System body at apparent magnitude ${params.magnitude.toFixed(1)}.`;
}
