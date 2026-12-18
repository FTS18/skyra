import type { SearchableTarget } from "../../hooks/useSkyraEngine.ts";

export const CONSTELLATION_ALIASES: Readonly<Record<string, string>> = {
  Andromeda: "Chained Maiden",
  Aquarius: "Water Bearer Kumbha",
  Aquila: "The Eagle",
  Aries: "The Ram Mesha",
  Auriga: "Charioteer",
  Bootes: "Herdsman",
  Cancer: "The Crab Karka",
  "Canis Major": "Great Dog",
  "Canis Minor": "Little Dog",
  Capricornus: "Sea Goat Makara",
  Carina: "The Keel",
  Cassiopeia: "The Queen Sharmishtha",
  Centaurus: "Centaur",
  Cepheus: "The King",
  Cetus: "Sea Monster Whale",
  Corona: "Crown",
  Crux: "Southern Cross Trishanku",
  Cygnus: "Swan Northern Cross",
  Draco: "The Dragon",
  Gemini: "The Twins Mithuna",
  Hercules: "Kneeling Hero",
  Hydra: "Water Snake",
  Leo: "The Lion Simha",
  Libra: "The Scales Tula",
  Lyra: "The Harp Lyre",
  Ophiuchus: "Serpent Bearer",
  Orion: "The Hunter Kalpurush Mrigashira",
  Pegasus: "Winged Horse",
  Perseus: "The Hero",
  Pisces: "The Fishes Meena",
  Sagittarius: "The Archer Teapot Dhanu",
  Scorpius: "The Scorpion Vrishchika",
  Taurus: "The Bull Vrishabha",
  "Ursa Major": "Big Dipper Great Bear Plough Saptarishi Saptarshi",
  "Ursa Minor": "Little Dipper Little Bear Laghu Saptarishi",
  Virgo: "The Maiden Kanya"
};

export const PLANET_ALIASES: Readonly<Record<string, string>> = {
  sun: "Surya Ravi Aditya",
  moon: "Chandra Soma Chandrama",
  mercury: "Budh Budha",
  venus: "Shukra Bhrigu",
  mars: "Mangal Mangala Kuja",
  jupiter: "Brihaspati Guru",
  saturn: "Shani Shanidev"
};

export const STAR_ALIASES: Readonly<Record<string, string>> = {
  Polaris: "Dhruva Tara Pole Star",
  Sirius: "Vyadha Lubdhak Dog Star",
  Canopus: "Agastya",
  Vega: "Abhijit",
  Arcturus: "Swati",
  Spica: "Chitra",
  Aldebaran: "Rohini",
  Betelgeuse: "Ardra",
  Altair: "Shravana",
  Regulus: "Magha",
  Antares: "Jyeshtha",
  Denebola: "Uttara Phalguni",
  Rigel: "Bana Raja"
};

export const DSO_ALIASES: Readonly<Record<string, string>> = {
  "M 1": "Crab Nebula Taurus Supernova Remnant",
  "M 8": "Lagoon Nebula Sagittarius",
  "M 13": "Hercules Globular Cluster",
  "M 16": "Eagle Nebula Pillars of Creation",
  "M 17": "Omega Swan Nebula",
  "M 20": "Trifid Nebula",
  "M 27": "Dumbbell Nebula",
  "M 31": "Andromeda Galaxy Great Nebula",
  "M 33": "Triangulum Pinwheel Galaxy",
  "M 42": "Great Orion Nebula",
  "M 44": "Beehive Cluster Praesepe",
  "M 45": "Pleiades Seven Sisters Krittika",
  "M 51": "Whirlpool Galaxy",
  "M 57": "Ring Nebula Lyra",
  "M 81": "Bode's Galaxy",
  "M 82": "Cigar Galaxy",
  "M 101": "Pinwheel Galaxy",
  "M 104": "Sombrero Galaxy",
  "NGC 4755": "Herschel's Jewel Box Open Cluster",
  "NGC 4631": "Herring Galaxy Whale Galaxy",
  "NGC 1435": "Merope Nebula Pleiades",
  "NGC 1432": "Maia Nebula Pleiades",
  "NGC 7000": "North America Nebula",
  "NGC 2237": "Rosette Nebula"
};

export function findDsoAlias(id: string, name: string): string {
  for (const [prefix, alias] of Object.entries(DSO_ALIASES)) {
    if (name.startsWith(prefix) || id === prefix) {
      return alias;
    }
  }
  return "";
}

function compactToken(value: string): string {
  return value.toLowerCase().replace(/[\s\-_]+/g, "");
}

export function scoreSearchMatch(item: SearchableTarget, query: string): number | null {
  const nameLower = item.name.toLowerCase();
  const hintLower = item.searchHint?.toLowerCase() ?? "";
  const subLower = item.subtitle?.toLowerCase() ?? "";
  const compactQuery = compactToken(query);
  const compactName = compactToken(nameLower);
  const compactHint = compactToken(hintLower);

  let tier: number | null = null;
  if (nameLower === query || (compactQuery.length >= 2 && compactName === compactQuery)) {
    tier = 0;
  } else if (
    nameLower.startsWith(query) ||
    (compactQuery.length >= 2 && compactName.startsWith(compactQuery))
  ) {
    tier = 1;
  } else if (
    nameLower.includes(` ${query}`) ||
    nameLower.includes(`(${query}`) ||
    hintLower.startsWith(query) ||
    hintLower.includes(` ${query}`) ||
    (compactQuery.length >= 2 && compactHint.startsWith(compactQuery))
  ) {
    tier = 2;
  } else if (
    nameLower.includes(query) ||
    hintLower.includes(query) ||
    subLower.includes(query) ||
    (compactQuery.length >= 2 && (compactName.includes(compactQuery) || compactHint.includes(compactQuery)))
  ) {
    tier = 3;
  }

  if (tier === null) return null;

  const kindBoost =
    item.kind === "planet"
      ? -2.0
      : item.kind === "constellation"
        ? -1.2
        : item.kind === "dso" && item.name.startsWith("M ")
          ? -0.8
          : 0;
  const magPenalty = Math.min(12, Math.max(-4, item.magnitude)) * 0.08;
  return tier * 10 + kindBoost + magPenalty;
}
