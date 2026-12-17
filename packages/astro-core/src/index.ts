export {
  computeHealpixTileCenter,
  decodeNestedPixel,
  encodeNestedPixel,
  healpixFracToEqCartesian,
  queryVisibleHealpixTiles,
  vecToHealpixNest
} from "./catalogs/healpix.ts";
export {
  buildAstroSummary,
  expandConstellationCode,
  formatDsoType,
  spectralColorHex,
  type StarMetadataEntry
} from "./catalogs/astroNotes.ts";
export {
  buildWikiSearchCandidates,
  isAstronomicalWikiSummary,
  type WikiLookupQuery,
  type WikiSummaryPayload
} from "./catalogs/wikiLookup.ts";
export {
  CATALOG_HEADER_BYTES,
  CATALOG_MAGIC,
  CATALOG_VERSION,
  STAR_RECORD_STRIDE_BYTES,
  decodeStarCatalog,
  encodeStarCatalog,
  type DecodedStarCatalog,
  type StarRecord
} from "./catalogs/binaryFormat.ts";
export {
  computeSpatialBucketKey,
  queryVisibleBucketKeys,
  raDecToUnitCartesian,
  unitCartesianToRaDec,
  type CartesianVec3,
  type EquatorialCoords
} from "./catalogs/spatialGrid.ts";
export {
  CAMERA_SENSOR_PRESETS,
  computeFramingMetrics,
  computeOcularMetrics,
  EYEPIECE_FOCAL_PRESETS_MM,
  FOCAL_LENGTH_PRESETS_MM,
  OCULAR_PRESETS,
  type CameraSensorPreset,
  type FramingAngularMetrics,
  type FramingConfig,
  type FramingMode,
  type OcularOpticalMetrics,
  type OcularPreset
} from "./sensors/astroFraming.ts";
export {
  isMeteorShowerActive,
  METEOR_SHOWERS,
  propagateComets,
  type CometTarget,
  type MeteorShowerTarget
} from "./catalogs/transientPhenomena.ts";
export {
  cameraQuaternionToHorizontal,
  complementaryFilterStep,
  deviceOrientationToWorldQuaternion,
  multiplyQuaternions,
  normalizeQuaternion,
  slerpQuaternion,
  type DeviceOrientationSample
} from "./sensors/orientationFusion.ts";
export {
  computeVisibilitySchedule,
  type VisibilitySchedule
} from "./coords/riseSet.ts";
export {
  computeSkyQuaternion,
  equatorialToHorizontal,
  horizontalToUnitCartesian,
  localSiderealTimeHours,
  rotateVecByQuaternion,
  unitCartesianToHorizontal,
  type HorizontalCoords,
  type ObserverLocation,
  type QuaternionTuple
} from "./coords/skyTransforms.ts";
export {
  getSolarSystemTargets,
  type SolarSystemTarget
} from "./coords/solarSystem.ts";
export { FALLBACK_TLE_RECORDS } from "./satellites/fallbackTle.ts";
export { twoline2satrec, type SatRec } from "satellite.js";
export {
  classifySatelliteCategory,
  computeOrbitalTrack,
  findNextPass,
  parseTleFeed,
  propagateSatelliteAt,
  type PropagatedSatellite,
  type SatelliteCategory,
  type SatellitePassWindow,
  type TleRecord
} from "./satellites/tleParser.ts";
