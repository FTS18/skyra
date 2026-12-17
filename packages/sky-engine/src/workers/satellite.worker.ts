import {
  propagateSatelliteAt,
  twoline2satrec,
  type ObserverLocation,
  type SatRec,
  type SatelliteCategory,
  type TleRecord
} from "@skyra/astro-core";
import type {
  SatelliteVisibleEntry,
  SatelliteWorkerRequest,
  SatelliteWorkerResponse
} from "./satelliteProtocol.ts";

interface CompiledSatellite {
  readonly noradId: number;
  readonly name: string;
  readonly category: SatelliteCategory;
  readonly satrec: SatRec;
}

interface WorkerScope {
  postMessage: (message: SatelliteWorkerResponse, transfer?: Transferable[]) => void;
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<SatelliteWorkerRequest>) => void
  ) => void;
}

const SKY_SATELLITE_RADIUS = 97.5;
const scope = globalThis as unknown as WorkerScope;
let compiledSatellites: CompiledSatellite[] = [];

function categoryToFloat(cat: SatelliteCategory): number {
  if (cat === "station") return 0;
  if (cat === "visual") return 1;
  return 2;
}

function loadTles(records: readonly TleRecord[]): void {
  compiledSatellites = [];
  for (const record of records) {
    try {
      const satrec = twoline2satrec(record.line1, record.line2);
      compiledSatellites.push({
        noradId: record.noradId,
        name: record.name,
        category: record.category,
        satrec
      });
    } catch {
      continue;
    }
  }
}

function handlePropagate(simTimeMs: number, observer: ObserverLocation): void {
  const date = new Date(simTimeMs);
  const maxVisible = compiledSatellites.length;
  const rawPos = new Float32Array(maxVisible * 3);
  const rawCat = new Float32Array(maxVisible);
  const visibleEntries: SatelliteVisibleEntry[] = [];

  let visibleCount = 0;

  for (const sat of compiledSatellites) {
    const state = propagateSatelliteAt(sat.satrec, date, observer);
    if (!state || state.altitudeDeg < 0.0) continue;

    const base = visibleCount * 3;
    rawPos[base] = state.unitHorizontal.x * SKY_SATELLITE_RADIUS;
    rawPos[base + 1] = state.unitHorizontal.y * SKY_SATELLITE_RADIUS;
    rawPos[base + 2] = state.unitHorizontal.z * SKY_SATELLITE_RADIUS;
    rawCat[visibleCount] = categoryToFloat(sat.category);
    visibleCount += 1;

    visibleEntries.push({
      noradId: sat.noradId,
      name: sat.name,
      category: sat.category,
      altitudeDeg: state.altitudeDeg,
      azimuthDeg: state.azimuthDeg,
      rangeKm: state.rangeKm,
      orbitHeightKm: state.orbitHeightKm,
      speedKmS: state.speedKmS,
      isSunlit: state.isSunlit,
      unitHorizontal: state.unitHorizontal
    });
  }

  const positions = rawPos.slice(0, visibleCount * 3);
  const categories = rawCat.slice(0, visibleCount);

  scope.postMessage(
    {
      type: "PROPAGATED",
      totalCount: compiledSatellites.length,
      visibleCount,
      positions,
      categories,
      visibleEntries
    },
    [positions.buffer, categories.buffer]
  );
}

scope.addEventListener("message", (event) => {
  const msg = event.data;
  if (msg.type === "LOAD_TLES") {
    loadTles(msg.records);
    return;
  }
  handlePropagate(msg.simTimeMs, msg.observer);
});
