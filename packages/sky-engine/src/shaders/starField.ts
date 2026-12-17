export const STAR_VERTEX_SHADER = `
attribute float aMagnitude;
attribute float aBvColor;

uniform float uPixelRatio;
uniform float uBaseSize;
uniform float uFovDeg;
uniform float uDaylightFade;
uniform float uBortleDimming;
uniform float uTime;
uniform float uHorizonClip;

varying float vBrightness;
varying vec3 vColor;
varying float vSpikeStrength;
varying float vTwinkle;

vec3 bvToRgb(float bv) {
  float t = clamp(bv, -0.4, 2.0);
  if (t < 0.0) {
    return mix(vec3(0.54, 0.72, 1.0), vec3(0.86, 0.92, 1.0), (t + 0.4) / 0.4);
  }
  if (t < 0.55) {
    return mix(vec3(0.86, 0.92, 1.0), vec3(1.0, 0.96, 0.84), t / 0.55);
  }
  if (t < 1.15) {
    return mix(vec3(1.0, 0.96, 0.84), vec3(1.0, 0.82, 0.54), (t - 0.55) / 0.60);
  }
  return mix(vec3(1.0, 0.82, 0.54), vec3(1.0, 0.60, 0.34), (t - 1.15) / 0.85);
}

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vec3 worldDir = normalize(worldPos.xyz);
  float altitude = worldDir.y;

  vec4 mvPosition = viewMatrix * worldPos;
  gl_Position = projectionMatrix * mvPosition;

  float horizonFade = uHorizonClip > 0.5 ? smoothstep(-0.015, 0.14, altitude) : 1.0;
  float zoomGain = clamp(log2(68.0 / max(uFovDeg, 0.05)) * 1.45, 0.0, 6.2);
  float limitingMag = mix(7.0, 4.1, uBortleDimming) + zoomGain - uDaylightFade * 6.5;
  float magDiff = limitingMag - aMagnitude;
  float visibility = smoothstep(-0.35, 1.4, magDiff) * horizonFade;

  float zoomSizeBoost = 1.0 + clamp(zoomGain * 0.11, 0.0, 0.65);
  float magScale = clamp(pow(1.38, 3.2 - aMagnitude), 0.90, 15.5);
  vSpikeStrength = smoothstep(2.0, -0.8, aMagnitude);
  gl_PointSize = max(
    3.6 * uPixelRatio,
    magScale * uBaseSize * zoomSizeBoost * uPixelRatio * (1.0 + vSpikeStrength * 0.85)
  );

  float lowAltFactor = 1.0 - smoothstep(0.0, 0.45, altitude);
  float phase = dot(position.xy, vec2(12.9898, 78.233));
  vTwinkle = 1.0 - lowAltFactor * 0.28 * (0.5 + 0.5 * sin(uTime * 5.2 + phase));

  float rawLum = pow(1.36, 2.5 - aMagnitude);
  float hdrLum = log2(1.0 + rawLum * 1.15);
  vBrightness = clamp(hdrLum, 0.22, 2.15) * visibility;
  vColor = bvToRgb(aBvColor);
}
`;

export const STAR_FRAGMENT_SHADER = `
uniform float uNightMode;

varying float vBrightness;
varying vec3 vColor;
varying float vSpikeStrength;
varying float vTwinkle;

void main() {
  if (vBrightness <= 0.01) discard;

  vec2 uv = (gl_PointCoord - vec2(0.5)) * 2.0;
  float dist = length(uv);
  if (dist > 1.0) discard;

  float coreTightness = mix(13.5, 8.0, vSpikeStrength);
  float core = exp(-dist * dist * coreTightness);
  float innerGlow = exp(-dist * dist * mix(4.2, 2.3, vSpikeStrength)) * 0.48;
  float halo = exp(-dist * 2.8) * 0.30 * (0.35 + 0.65 * vSpikeStrength);

  float spikeH = exp(-abs(uv.y) * 20.0) * exp(-abs(uv.x) * 3.0);
  float spikeV = exp(-abs(uv.x) * 20.0) * exp(-abs(uv.y) * 3.0);
  vec2 rot45 = vec2(uv.x * 0.7071 - uv.y * 0.7071, uv.x * 0.7071 + uv.y * 0.7071);
  float spikeDiag = (
    exp(-abs(rot45.y) * 26.0) * exp(-abs(rot45.x) * 4.5) +
    exp(-abs(rot45.x) * 26.0) * exp(-abs(rot45.y) * 4.5)
  ) * 0.38;
  float spikes = (spikeH + spikeV + spikeDiag) * 0.58 * vSpikeStrength;

  float alpha = clamp((core + innerGlow + halo + spikes) * vBrightness * vTwinkle, 0.0, 1.0);
  vec3 finalColor = mix(vColor, vec3(1.0, 0.99, 0.97), core * 0.72);
  finalColor *= (1.05 + core * 0.45);

  if (uNightMode > 0.5) {
    float lum = dot(finalColor, vec3(0.299, 0.587, 0.114));
    finalColor = vec3(lum * 1.25, lum * 0.11, lum * 0.06);
  }

  gl_FragColor = vec4(finalColor, alpha);
}
`;
