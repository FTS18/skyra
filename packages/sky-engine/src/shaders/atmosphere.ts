export const ATMOSPHERE_VERTEX_SHADER = `
varying vec3 vWorldDir;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

// Shared azimuthal urban light-dome profile so sky glow and ground mist stay seam-free.
const URBAN_LIGHT_DOME_GLSL = `
float urbanLightDomeFactor(vec3 dir) {
  float az = atan(dir.x, -dir.z);
  float lobeA = 0.5 + 0.5 * sin(az * 2.0 + 0.9);
  float lobeB = 0.5 + 0.5 * sin(az * 3.0 - 1.15);
  float lobeC = 0.5 + 0.5 * cos(az + 2.35);
  float composite = lobeA * 0.48 + lobeB * 0.30 + lobeC * 0.22;
  return 0.58 + composite * 0.84;
}
`;

export const ATMOSPHERE_FRAGMENT_SHADER = `
uniform vec3 uSunDir;
uniform float uBortleFactor;
uniform float uNightMode;
uniform float uAtmosphereEnabled;
uniform float uHorizonProfile;
uniform float uZoomGroundOpacity;
uniform float uGroundAlpha;

varying vec3 vWorldDir;
${URBAN_LIGHT_DOME_GLSL}
void main() {
  vec3 dir = normalize(vWorldDir);
  vec3 sunDir = normalize(uSunDir);
  float alt = dir.y;
  float sunAlt = sunDir.y;

  float dayFactor = smoothstep(-0.08, 0.24, sunAlt) * uAtmosphereEnabled;
  float twilightFactor = smoothstep(-0.32, -0.02, sunAlt) * (1.0 - smoothstep(-0.02, 0.14, sunAlt)) * uAtmosphereEnabled;
  float deepTwilight = smoothstep(-0.38, -0.10, sunAlt) * (1.0 - smoothstep(-0.10, 0.04, sunAlt)) * uAtmosphereEnabled;
  float posAlt = max(alt, 0.0);
  float subHorizonFade = smoothstep(-0.28, 0.0, alt);
  float airMass = 1.0 / (posAlt * 3.8 + 0.22);
  float horizonBand = clamp(exp(-posAlt * 3.2) * 0.72 + (airMass - 0.22) * 0.06, 0.0, 1.0) * subHorizonFade;
  float mistBand = exp(-posAlt * 14.0) * smoothstep(-0.08, 0.0, alt) * uAtmosphereEnabled;

  float sunDot = max(dot(dir, sunDir), 0.0);
  float antiSun = max(dot(dir, -sunDir), 0.0);

  float urbanMix = smoothstep(0.18, 0.96, uBortleFactor);
  float dome = urbanLightDomeFactor(dir);
  float domeNorm = clamp((dome - 0.65) / 0.70, 0.0, 1.0);

  // Dark sky -> LED-era slate (#0c1018 zenith, #2a2c32..#3d3a36 horizon domes).
  vec3 darkZenith = vec3(0.008, 0.016, 0.038);
  vec3 urbanZenith = vec3(0.047, 0.063, 0.094);
  vec3 nightZenith = mix(darkZenith, urbanZenith, pow(uBortleFactor, 1.35));

  vec3 darkHorizon = vec3(0.024, 0.046, 0.092);
  vec3 suburbHorizon = vec3(0.105, 0.120, 0.152);
  vec3 ledCoolSlate = vec3(0.165, 0.173, 0.196);
  vec3 ledDustyBeige = vec3(0.239, 0.227, 0.212);
  vec3 urbanHorizon = mix(ledCoolSlate, ledDustyBeige, domeNorm * 0.68) * mix(0.80, 1.18, domeNorm);
  vec3 nightHorizon = mix(darkHorizon, suburbHorizon, smoothstep(0.10, 0.55, uBortleFactor));
  nightHorizon = mix(nightHorizon, urbanHorizon, smoothstep(0.45, 1.0, uBortleFactor));

  // Mie-like exponential falloff: dense haze in 0-12 deg, faint wash past 40 deg.
  float mieTight = pow(1.0 - posAlt, 4.6) * subHorizonFade;
  float mieWide = pow(1.0 - posAlt, 2.0) * subHorizonFade;
  float urbanBand = clamp((mieTight * 0.88 + mieWide * 0.20) * mix(0.76, 1.16, domeNorm), 0.0, 1.0) * subHorizonFade;
  float nightBand = mix(horizonBand, urbanBand, urbanMix);
  vec3 nightSkyCol = mix(nightZenith, nightHorizon, nightBand);

  // Subtle warm sodium rim strictly below ~5 deg, cooling into neutral slate-blue by 15-25 deg.
  float warmLowRim = pow(1.0 - posAlt, 16.0) * subHorizonFade * urbanMix * uAtmosphereEnabled;
  nightSkyCol += vec3(0.31, 0.21, 0.13) * warmLowRim * mix(0.16, 0.34, domeNorm);
  float coolBridge = exp(-pow((posAlt - 0.24) * 5.2, 2.0)) * urbanMix * uAtmosphereEnabled;
  nightSkyCol += vec3(0.018, 0.026, 0.042) * coolBridge * mix(0.55, 1.0, domeNorm);

  vec3 twilightZenith = vec3(0.020, 0.045, 0.135);
  vec3 twilightSolar = vec3(0.76, 0.32, 0.13);
  vec3 twilightMid = vec3(0.12, 0.17, 0.34);
  vec3 twilightAntiSolar = vec3(0.36, 0.18, 0.32);
  vec3 twilightHorizon = mix(mix(twilightAntiSolar, twilightMid, 0.35), twilightSolar, pow(sunDot, 1.35));

  vec3 dayZenith = vec3(0.055, 0.20, 0.54);
  vec3 dayHorizon = vec3(0.38, 0.58, 0.78);

  vec3 zenithCol = mix(nightZenith, twilightZenith, twilightFactor);
  zenithCol = mix(zenithCol, dayZenith, dayFactor);

  vec3 horizonCol = mix(nightHorizon, twilightHorizon, twilightFactor);
  horizonCol = mix(horizonCol, dayHorizon, dayFactor);

  vec3 dayTwilightSky = mix(zenithCol, horizonCol, horizonBand);
  float nonNight = clamp(max(twilightFactor, dayFactor), 0.0, 1.0);
  vec3 skyCol = mix(nightSkyCol, dayTwilightSky, nonNight);
  skyCol += horizonCol * mistBand * mix(0.08, 0.22, nonNight);

  float darkClear = 1.0 - smoothstep(0.05, 0.65, uBortleFactor);
  // OH atmospheric airglow band around ~9 deg altitude under dark skies
  float airglowBand = exp(-pow((alt - 0.16) * 7.5, 2.0)) * (1.0 - dayFactor) * darkClear * uAtmosphereEnabled;
  skyCol += vec3(0.015, 0.036, 0.025) * airglowBand;

  // Zodiacal dust light cone extending above solar azimuth when Sun is well below horizon
  float darkSkyFactor = smoothstep(-0.75, -0.22, sunAlt) * (1.0 - smoothstep(-0.22, -0.09, sunAlt)) * darkClear * uAtmosphereEnabled;
  float zodiacalCone = pow(sunDot, 4.2) * exp(-max(alt - 0.15, 0.0) * 2.2) * smoothstep(-0.02, 0.08, alt);
  skyCol += vec3(0.075, 0.082, 0.105) * zodiacalCone * darkSkyFactor;

  // Directional golden-hour / sunrise-sunset horizon scattering (0..18 deg alt)
  float lowSunStrength = smoothstep(-0.22, -0.02, sunAlt) * (1.0 - smoothstep(0.08, 0.34, sunAlt)) * uAtmosphereEnabled;
  float warmHorizonScatter = exp(-max(alt, 0.0) * 9.5) * pow(sunDot, 2.2) * lowSunStrength * smoothstep(-0.04, 0.03, alt);
  skyCol += vec3(0.92, 0.42, 0.14) * warmHorizonScatter * 0.58;

  // Belt of Venus anti-twilight band & smooth Rayleigh/Mie solar scattering
  float venusBelt = exp(-pow((alt - 0.08) * 14.0, 2.0)) * pow(antiSun, 2.2) * max(twilightFactor, deepTwilight * 0.6);
  skyCol += vec3(0.28, 0.14, 0.22) * venusBelt;

  float broadSolarScatter = pow(sunDot, 3.6) * (0.14 * dayFactor + 0.22 * twilightFactor) * smoothstep(-0.03, 0.05, alt);
  float mieGlow = pow(sunDot, 10.0) * (0.34 * twilightFactor + 0.36 * dayFactor) + pow(sunDot, 42.0) * 0.18 * (dayFactor + twilightFactor);
  float sunDisk = pow(sunDot, 220.0) * (0.48 * dayFactor + 0.28 * twilightFactor);
  skyCol += vec3(0.98, 0.66, 0.36) * broadSolarScatter + vec3(1.0, 0.78, 0.48) * mieGlow + vec3(1.0, 0.96, 0.86) * sunDisk;

  if (uNightMode > 0.5) {
    float lum = dot(skyCol, vec3(0.299, 0.587, 0.114));
    skyCol = vec3(0.024 + lum * 1.45, lum * 0.085, lum * 0.04);
  }

  gl_FragColor = vec4(skyCol, 1.0);
}
`;

export const GROUND_FRAGMENT_SHADER = `
uniform vec3 uSunDir;
uniform float uBortleFactor;
uniform float uNightMode;
uniform float uAtmosphereEnabled;
uniform float uHorizonProfile;
uniform float uZoomGroundOpacity;
uniform float uGroundAlpha;

varying vec3 vWorldDir;
${URBAN_LIGHT_DOME_GLSL}
float hash1(float x) {
  return fract(sin(x * 127.1) * 43758.5453123);
}

float valueNoise1(float x) {
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash1(i), hash1(i + 1.0), f);
}

float treeLine(float az) {
  float sideHills =
    0.024
    + 0.026 * sin(az + 0.45)
    + 0.020 * cos(az * 2.0 - 0.95)
    + 0.012 * sin(az * 3.0 + 1.85);

  float groveMask = smoothstep(0.28, 0.76, valueNoise1(az * 3.6 + 4.2));
  float treeClumps =
    pow(valueNoise1(az * 13.0 + 1.3), 1.35) * 0.072 +
    valueNoise1(az * 34.0 + 7.1) * 0.028 +
    valueNoise1(az * 86.0 + 2.4) * 0.012;

  float foliageLeaves = max(0.0, valueNoise1(az * 220.0) - 0.30) * 0.016;

  float barnOffset = atan(sin(az - 0.16), cos(az - 0.16));
  float barn = (1.0 - smoothstep(0.036, 0.042, abs(barnOffset)))
    * (0.042 + max(0.0, 0.018 - abs(barnOffset) * 0.38));

  return sideHills + groveMask * (treeClumps + foliageLeaves) + max(0.0, barn - sideHills);
}

float mountainLine(float az) {
  float ridge =
    0.042
    + 0.038 * abs(sin(az * 1.5 + 0.3))
    + 0.024 * valueNoise1(az * 5.2 + 2.1)
    + 0.015 * abs(cos(az * 11.0 - 0.8))
    + 0.008 * valueNoise1(az * 28.0);
  return ridge;
}

float urbanSkyline(float az) {
  float blockIdx = floor((az + 3.14159) * 5.5);
  float h1 = hash1(blockIdx * 1.7 + 0.5);
  float h2 = hash1(blockIdx * 3.1 + 9.2);
  float tower = h1 > 0.35 ? (0.018 + h2 * 0.056) : 0.014;
  return tower;
}

float horizonHeight(float az) {
  if (uHorizonProfile > 2.5) return 0.0;
  if (uHorizonProfile > 1.5) return urbanSkyline(az);
  if (uHorizonProfile > 0.5) return mountainLine(az);
  return treeLine(az);
}

float hillDetail(vec3 dir) {
  float a = valueNoise1(dir.x * 24.0 + dir.z * 19.0);
  float b = valueNoise1(dir.z * 58.0 - dir.y * 44.0);
  return 0.86 + 0.14 * mix(a, b, 0.5);
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float alt = dir.y;
  if (alt > 0.22) discard;

  float az = atan(dir.x, -dir.z);
  float sunAlt = uSunDir.y;
  float dayFactor = smoothstep(-0.08, 0.24, sunAlt) * uAtmosphereEnabled;
  float twilightFactor = smoothstep(-0.30, -0.02, sunAlt) * (1.0 - smoothstep(-0.02, 0.14, sunAlt)) * uAtmosphereEnabled;

  float ridgeH = horizonHeight(az);
  float horizonSilhouette = 1.0 - smoothstep(ridgeH - 0.0024, ridgeH + 0.0024, alt);

  float dome = urbanLightDomeFactor(dir);
  float domeNorm = clamp((dome - 0.65) / 0.70, 0.0, 1.0);
  vec3 darkMist = vec3(0.038, 0.068, 0.125);
  vec3 suburbMist = vec3(0.110, 0.124, 0.154);
  vec3 urbanLedMist = mix(vec3(0.165, 0.173, 0.196), vec3(0.239, 0.227, 0.212), domeNorm * 0.68) * mix(0.80, 1.16, domeNorm);
  vec3 nightMist = mix(darkMist, suburbMist, smoothstep(0.10, 0.55, uBortleFactor));
  nightMist = mix(nightMist, urbanLedMist, smoothstep(0.45, 1.0, uBortleFactor));
  // Keep warm sodium tint tightly clamped to the ridge line so no broad brown strip appears.
  nightMist += vec3(0.12, 0.08, 0.05) * smoothstep(0.35, 1.0, uBortleFactor) * exp(-max(alt - ridgeH, 0.0) * 38.0) * mix(0.5, 1.0, domeNorm);
  vec3 horizonGlow = mix(nightMist, vec3(0.62, 0.30, 0.16), twilightFactor);
  horizonGlow = mix(horizonGlow, vec3(0.40, 0.58, 0.78), dayFactor);

  float topFade = 1.0 - smoothstep(0.12, 0.215, alt);
  float skyScatter =
    exp(-max(alt - ridgeH, 0.0) * 32.0) *
    (1.0 - horizonSilhouette) *
    (0.16 + 0.18 * uAtmosphereEnabled) *
    topFade;

  float depth = clamp(ridgeH - alt, 0.0, 1.0);
  float canopyBand = smoothstep(0.0, 0.055, depth);
  vec3 canopyCol = mix(vec3(0.022, 0.030, 0.044), vec3(0.042, 0.058, 0.052), dayFactor);
  vec3 meadowCol = mix(vec3(0.034, 0.044, 0.054), vec3(0.070, 0.102, 0.066), dayFactor) * hillDetail(dir);
  vec3 deepGround = mix(vec3(0.018, 0.024, 0.036), vec3(0.036, 0.052, 0.038), dayFactor);

  vec3 groundCol = mix(canopyCol, meadowCol, smoothstep(0.02, 0.18, depth));
  groundCol = mix(groundCol, deepGround, smoothstep(0.18, 0.70, depth));
  groundCol += horizonGlow * exp(-depth * 24.0) * 0.22 * canopyBand;

  float groundAlpha = horizonSilhouette * uGroundAlpha;
  float finalAlpha = clamp(max(groundAlpha, skyScatter * uZoomGroundOpacity), 0.0, 1.0);
  vec3 finalCol = mix(horizonGlow * 0.76, groundCol, horizonSilhouette);

  if (uNightMode > 0.5) {
    float lum = dot(finalCol, vec3(0.299, 0.587, 0.114));
    finalCol = vec3(0.02 + lum * 1.35, lum * 0.07, lum * 0.035);
  }

  gl_FragColor = vec4(finalCol, finalAlpha);
}
`;
