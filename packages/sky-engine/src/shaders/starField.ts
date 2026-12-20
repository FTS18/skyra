export const STAR_VERTEX_SHADER = `
attribute vec3 aVelocity;
attribute float aMagnitude;
attribute float aBvColor;

uniform float uPixelRatio;
uniform float uBaseSize;
uniform float uFovDeg;
uniform float uDaylightFade;
uniform float uBortleDimming;
uniform float uTime;
uniform float uEpochYears;
uniform float uSubHorizonVis;
uniform float uAtmosphereEnabled;
uniform float uMagOffset;

varying float vBrightness;
varying vec3 vColor;
varying float vSpikeStrength;
varying float vTwinkle;
varying float vChromaticShift;
varying float vNarrowSharpen;
varying float vSmogHalo;

vec3 bvToRgb(float bv) {
  float t = clamp(bv, -0.4, 2.0);
  if (t < 0.0) {
    return mix(vec3(0.56, 0.75, 1.0), vec3(0.88, 0.94, 1.0), (t + 0.4) / 0.4);
  }
  if (t < 0.55) {
    return mix(vec3(0.88, 0.94, 1.0), vec3(1.0, 0.96, 0.86), t / 0.55);
  }
  if (t < 1.15) {
    return mix(vec3(1.0, 0.96, 0.86), vec3(1.0, 0.80, 0.52), (t - 0.55) / 0.60);
  }
  return mix(vec3(1.0, 0.80, 0.52), vec3(1.0, 0.56, 0.30), (t - 1.15) / 0.85);
}

void main() {
  float radius = length(position);
  vec3 properPos = normalize(position + aVelocity * (uEpochYears * radius)) * radius;
  vec4 worldPos = modelMatrix * vec4(properPos, 1.0);
  vec3 worldDir = normalize(worldPos.xyz);
  float altDeg = degrees(asin(clamp(worldDir.y, -1.0, 1.0)));
  if (uAtmosphereEnabled > 0.5 && altDeg > -1.5 && abs(worldDir.y) < 0.9999) {
    float h = max(-0.5, altDeg);
    float argRad = radians(h + 7.31 / (h + 4.4));
    float rDeg = (1.0 / tan(argRad)) / 60.0;
    float fade = altDeg < 0.0 ? (altDeg + 1.5) / 1.5 : 1.0;
    vec3 tangentUp = normalize(vec3(0.0, 1.0, 0.0) - worldDir * worldDir.y);
    worldPos.xyz = normalize(worldDir + tangentUp * radians(rDeg * fade)) * radius;
    worldDir = normalize(worldPos.xyz);
  }
  float altitude = worldDir.y;

  vec4 mvPosition = viewMatrix * worldPos;
  gl_Position = projectionMatrix * mvPosition;

  float horizonFade = mix(uSubHorizonVis, 1.0, smoothstep(-0.02, 0.09, altitude));
  float positiveAlt = max(altitude, 0.02);
  float airmass = 1.0 / max(positiveAlt + 0.10, 0.10);
  float extinctionSlope = mix(0.11, 0.56, pow(uBortleDimming, 1.2));
  // Steep urban extinction below ~30 deg so Bortle 8-9 stars vanish under 15 deg except bright anchors.
  float urbanLowAltMag = smoothstep(0.25, 1.0, uBortleDimming) * pow(max(0.0, 1.0 - max(altitude, 0.0) / 0.50), 2.4) * 2.8;
  float extinctionMag = uAtmosphereEnabled > 0.5
    ? clamp((airmass - 1.0) * extinctionSlope + urbanLowAltMag, 0.0, 5.4)
    : 0.0;
  float extinctionWarmth = altitude > 0.0 ? clamp((airmass - 1.8) * 0.08, 0.0, 0.38) : 0.0;

  float zoomGain = clamp(log2(68.0 / max(uFovDeg, 0.05)) * 1.48, 0.0, 6.4);
  float limitingMag = mix(7.1, 3.65, pow(uBortleDimming, 1.15)) + uMagOffset + zoomGain - uDaylightFade * 6.5 - extinctionMag;
  float magDiff = limitingMag - aMagnitude;
  float visibility = smoothstep(-0.35, 1.35, magDiff) * horizonFade;

  float zoomSizeBoost = 1.0 + clamp(zoomGain * 0.12, 0.0, 0.72);
  float magScale = clamp(pow(1.37, 3.15 - aMagnitude), 0.88, 16.5);
  vSpikeStrength = smoothstep(1.85, -0.9, aMagnitude);
  // Subtle aerosol/smog halo around bright anchors (Sirius, Rigel, Betelgeuse, Capella) under urban skies.
  float brightAnchor = smoothstep(1.65, -0.6, aMagnitude);
  float smogAltBoost = 0.55 + 0.45 * (1.0 - smoothstep(0.08, 0.62, positiveAlt));
  vSmogHalo = brightAnchor * smoothstep(0.35, 1.0, uBortleDimming) * uAtmosphereEnabled * smogAltBoost;
  float haloPad = 1.0 + vSmogHalo * 0.65;
  gl_PointSize = max(
    3.4 * uPixelRatio,
    magScale * uBaseSize * zoomSizeBoost * uPixelRatio * (1.0 + vSpikeStrength * 1.05) * haloPad
  );

  float lowAltFactor = 1.0 - smoothstep(0.0, 0.42, positiveAlt);
  float phaseA = dot(position.xy, vec2(12.9898, 78.233));
  float phaseB = dot(position.yz, vec2(39.346, 11.135));
  float scint = 0.55 * sin(uTime * 6.4 + phaseA) + 0.45 * sin(uTime * 11.2 + phaseB);
  vTwinkle = 1.0 - lowAltFactor * 0.09 * (0.5 + 0.5 * scint);
  vChromaticShift = lowAltFactor * scint * (0.18 + 0.32 * vSpikeStrength);

  float rawLum = pow(1.37, 2.55 - aMagnitude);
  float hdrLum = log2(1.0 + rawLum * 1.25);
  vBrightness = clamp(hdrLum, 0.20, 2.35) * visibility;

  vec3 baseRgb = bvToRgb(aBvColor);
  vColor = mix(baseRgb, vec3(1.0, 0.72, 0.44), extinctionWarmth);
  vNarrowSharpen = clamp((14.0 - uFovDeg) / 12.0, 0.0, 1.0);
}
`;

export const STAR_FRAGMENT_SHADER = `
uniform float uNightMode;

varying float vBrightness;
varying vec3 vColor;
varying float vSpikeStrength;
varying float vTwinkle;
varying float vChromaticShift;
varying float vNarrowSharpen;
varying float vSmogHalo;

void main() {
  if (vBrightness <= 0.01) discard;

  vec2 uv = (gl_PointCoord - vec2(0.5)) * 2.0;
  float dist = length(uv);
  if (dist > 1.0) discard;

  // Keep sharp star core scale constant while letting smogVeil spread smoothly into the padded sprite.
  float haloPad = 1.0 + vSmogHalo * 0.65;
  vec2 coreUv = uv * haloPad;
  float coreDist = dist * haloPad;

  float coreTightness = mix(15.5, 9.2, vSpikeStrength) + vNarrowSharpen * 6.5;
  float core = exp(-coreDist * coreDist * coreTightness);
  float airyInner = exp(-coreDist * coreDist * (mix(4.8, 2.6, vSpikeStrength) + vNarrowSharpen * 2.2)) * mix(0.52, 0.36, vNarrowSharpen);
  float outerBloom = exp(-coreDist * 3.1) * 0.34 * (0.30 + 0.70 * vSpikeStrength) * (1.0 - vNarrowSharpen * 0.32);

  float rayFade = smoothstep(1.0, 0.22, coreDist);
  float spikeH = exp(-abs(coreUv.y) * 24.0) * exp(-abs(coreUv.x) * 2.6);
  float spikeV = exp(-abs(coreUv.x) * 24.0) * exp(-abs(coreUv.y) * 2.6);
  vec2 rot45 = vec2(coreUv.x * 0.7071 - coreUv.y * 0.7071, coreUv.x * 0.7071 + coreUv.y * 0.7071);
  float spikeDiag = (
    exp(-abs(rot45.y) * 30.0) * exp(-abs(rot45.x) * 4.2) +
    exp(-abs(rot45.x) * 30.0) * exp(-abs(rot45.y) * 4.2)
  ) * 0.42;
  float spikes = (spikeH + spikeV + spikeDiag) * 0.62 * vSpikeStrength * rayFade;
  float smogVeil = exp(-dist * dist * 2.6) * (1.0 - smoothstep(0.58, 1.0, dist)) * 0.24 * vSmogHalo;

  float alpha = clamp((core + airyInner + outerBloom + spikes + smogVeil) * vBrightness * vTwinkle, 0.0, 1.0);
  vec3 tintShift = vec3(
    1.0 + vChromaticShift * 0.10,
    1.0,
    1.0 - vChromaticShift * 0.10
  );
  vec3 saturatedHalo = vColor * tintShift;
  vec3 haloCol = mix(saturatedHalo, vec3(0.88, 0.90, 0.96), clamp(smogVeil * 1.6, 0.0, 0.35));
  vec3 finalColor = mix(haloCol, vec3(1.0, 0.99, 0.97), clamp(core * 0.82, 0.0, 1.0));
  finalColor *= 1.08 + core * 0.55;

  if (uNightMode > 0.5) {
    float lum = dot(finalColor, vec3(0.299, 0.587, 0.114));
    finalColor = vec3(lum * 1.25, lum * 0.11, lum * 0.06);
  }

  gl_FragColor = vec4(finalColor, alpha);
}
`;
