export const ATMOSPHERE_VERTEX_SHADER = `
varying vec3 vWorldDir;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const ATMOSPHERE_FRAGMENT_SHADER = `
uniform vec3 uSunDir;
uniform float uBortleFactor;
uniform float uNightMode;
uniform float uAtmosphereEnabled;

varying vec3 vWorldDir;

void main() {
  vec3 dir = normalize(vWorldDir);
  float alt = dir.y;
  float sunAlt = uSunDir.y;

  float dayFactor = smoothstep(-0.08, 0.24, sunAlt) * uAtmosphereEnabled;
  float twilightFactor = smoothstep(-0.30, -0.02, sunAlt) * (1.0 - smoothstep(-0.02, 0.14, sunAlt)) * uAtmosphereEnabled;
  float horizonBand = exp(-max(alt, 0.0) * 4.4);
  float mistBand = exp(-max(alt, 0.0) * 13.0) * uAtmosphereEnabled;

  vec3 nightZenith = vec3(0.012, 0.022, 0.052);
  vec3 nightHorizon = mix(vec3(0.042, 0.078, 0.148), vec3(0.14, 0.18, 0.26), uBortleFactor);

  vec3 twilightZenith = vec3(0.04, 0.07, 0.19);
  vec3 twilightHorizon = vec3(0.68, 0.30, 0.16);

  vec3 dayZenith = vec3(0.08, 0.26, 0.62);
  vec3 dayHorizon = vec3(0.46, 0.68, 0.88);

  vec3 zenithCol = mix(nightZenith, twilightZenith, twilightFactor);
  zenithCol = mix(zenithCol, dayZenith, dayFactor);

  vec3 horizonCol = mix(nightHorizon, twilightHorizon, twilightFactor);
  horizonCol = mix(horizonCol, dayHorizon, dayFactor);

  vec3 skyCol = mix(zenithCol, horizonCol, horizonBand);
  skyCol += horizonCol * mistBand * 0.28;

  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
  float mieGlow = pow(sunDot, 12.0) * (0.28 * twilightFactor + 0.35 * dayFactor);
  float sunDisk = pow(sunDot, 420.0) * (0.65 * dayFactor + 0.35 * twilightFactor);
  skyCol += vec3(1.0, 0.78, 0.48) * mieGlow + vec3(1.0, 0.96, 0.86) * sunDisk;

  if (uNightMode > 0.5) {
    float lum = dot(skyCol, vec3(0.299, 0.587, 0.114));
    skyCol = vec3(0.026 + lum * 1.45, lum * 0.09, lum * 0.04);
  }

  gl_FragColor = vec4(skyCol, 1.0);
}
`;

export const GROUND_FRAGMENT_SHADER = `
uniform vec3 uSunDir;
uniform float uBortleFactor;
uniform float uNightMode;
uniform float uAtmosphereEnabled;

varying vec3 vWorldDir;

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

  float ridgeH = treeLine(az);
  float horizonSilhouette = 1.0 - smoothstep(ridgeH - 0.0024, ridgeH + 0.0024, alt);

  vec3 nightMist = mix(vec3(0.072, 0.118, 0.205), vec3(0.17, 0.21, 0.31), uBortleFactor);
  vec3 horizonGlow = mix(nightMist, vec3(0.58, 0.28, 0.16), twilightFactor);
  horizonGlow = mix(horizonGlow, vec3(0.40, 0.58, 0.78), dayFactor);

  float topFade = 1.0 - smoothstep(0.15, 0.215, alt);
  float skyScatter =
    exp(-max(alt - ridgeH, 0.0) * 26.0) *
    (1.0 - horizonSilhouette) *
    (0.24 + 0.20 * uAtmosphereEnabled) *
    topFade;

  float depth = clamp(ridgeH - alt, 0.0, 1.0);
  float canopyBand = smoothstep(0.0, 0.055, depth);
  vec3 canopyCol = mix(vec3(0.012, 0.015, 0.018), vec3(0.038, 0.052, 0.044), dayFactor);
  vec3 meadowCol = mix(vec3(0.022, 0.026, 0.024), vec3(0.065, 0.095, 0.058), dayFactor) * hillDetail(dir);
  vec3 deepGround = mix(vec3(0.010, 0.012, 0.014), vec3(0.032, 0.046, 0.032), dayFactor);

  vec3 groundCol = mix(canopyCol, meadowCol, smoothstep(0.02, 0.18, depth));
  groundCol = mix(groundCol, deepGround, smoothstep(0.18, 0.70, depth));
  groundCol += horizonGlow * exp(-depth * 32.0) * 0.12 * canopyBand;

  float groundAlpha = mix(0.93, 0.89, smoothstep(0.02, 0.45, depth)) * horizonSilhouette;
  float finalAlpha = clamp(max(groundAlpha, skyScatter), 0.0, 0.94);
  vec3 finalCol = mix(horizonGlow * 0.75, groundCol, horizonSilhouette);

  if (uNightMode > 0.5) {
    float lum = dot(finalCol, vec3(0.299, 0.587, 0.114));
    finalCol = vec3(0.02 + lum * 1.35, lum * 0.07, lum * 0.035);
  }

  gl_FragColor = vec4(finalCol, finalAlpha);
}
`;
