export const DSO_VERTEX_SHADER = `
attribute float aMagnitude;
attribute vec3 aColor;
attribute float aMorphology;

uniform float uPixelRatio;
uniform float uFovDeg;
uniform float uDaylightFade;
uniform float uBortleDimming;
uniform float uHorizonClip;

varying float vAlpha;
varying vec3 vColor;
varying float vMorphology;
varying float vZoomFactor;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  float altitude = normalize(worldPos.xyz).y;
  gl_Position = projectionMatrix * viewMatrix * worldPos;

  float horizonFade = uHorizonClip > 0.5 ? smoothstep(-0.01, 0.12, altitude) : 1.0;
  float zoomLimit = 5.5 + max(0.0, 75.0 - uFovDeg) * 0.095;
  float limitingMag = zoomLimit - uBortleDimming * 2.4 - uDaylightFade * 8.0;
  float vis = smoothstep(-0.6, 1.2, limitingMag - aMagnitude) * horizonFade;

  float zoomBoost = clamp(65.0 / max(uFovDeg, 1.5), 0.75, 6.5);
  float magScale = clamp(pow(1.24, 6.5 - aMagnitude), 0.75, 4.0);
  gl_PointSize = clamp(9.5 * magScale * zoomBoost * uPixelRatio, 5.0, 148.0 * uPixelRatio);

  vZoomFactor = clamp((60.0 - uFovDeg) / 50.0, 0.0, 1.0);
  float surveyHandoff = smoothstep(5.0, 18.0, uFovDeg);
  vAlpha = vis * clamp(0.24 + (8.0 - aMagnitude) * 0.05, 0.16, 0.74) * surveyHandoff;
  vColor = aColor;
  vMorphology = aMorphology;
}
`;

export const DSO_FRAGMENT_SHADER = `
uniform float uNightMode;

varying float vAlpha;
varying vec3 vColor;
varying float vMorphology;
varying float vZoomFactor;

float hash2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
    mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  if (vAlpha <= 0.01) discard;

  vec2 uv = (gl_PointCoord - vec2(0.5)) * 2.0;
  float dist = length(uv);
  if (dist > 1.0) discard;

  float pattern = 0.0;
  vec3 col = vColor;

  if (vMorphology < 0.5) {
    vec2 rotUv = vec2(uv.x * 0.80 - uv.y * 0.60, (uv.x * 0.60 + uv.y * 0.80) * 2.25);
    float eDist = length(rotUv);
    float angle = atan(rotUv.y, rotUv.x);
    float arm = 0.5 + 0.5 * sin(eDist * 14.0 - angle * 2.0 + noise2(rotUv * 4.0) * 2.4);
    float bulge = exp(-dist * dist * 16.0);
    float disk = exp(-eDist * eDist * 3.4) * mix(0.65, 0.45 + arm * 0.65, vZoomFactor);
    pattern = disk * 0.82 + bulge * 0.72;
    col = mix(vColor, vec3(1.0, 0.92, 0.78), bulge * 0.65);
  } else if (vMorphology < 1.5) {
    float n1 = noise2(uv * 3.2 + vec2(1.7, 4.3));
    float n2 = noise2(uv * 7.2 + vec2(5.1, 2.8));
    float wisp = n1 * 0.62 + n2 * 0.38;
    float dustLane = smoothstep(0.45, 0.78, noise2(uv * 4.5 + vec2(9.2, 1.4))) * vZoomFactor * 0.45;
    pattern = exp(-dist * dist * 2.2) * (0.42 + wisp * 0.78) * (1.0 - dustLane);
  } else if (vMorphology < 2.5) {
    float veil = exp(-dist * dist * 2.8) * 0.36;
    float cell = noise2(uv * 9.5);
    float sparkle = smoothstep(0.66, 0.95, cell) * (1.0 - dist * 0.85);
    float coreStars = smoothstep(0.62, 0.94, noise2(uv * 18.0 + vec2(3.1))) * exp(-dist * 2.2);
    pattern = veil + (sparkle * 0.72 + coreStars * 0.85) * (0.55 + 0.45 * vZoomFactor);
  } else {
    pattern = exp(-dist * dist * 8.5) * 0.95 + exp(-dist * 3.2) * 0.35;
  }

  float alpha = clamp(pattern * vAlpha, 0.0, 0.88);
  if (uNightMode > 0.5) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = vec3(lum * 1.25, lum * 0.10, lum * 0.06);
  }

  gl_FragColor = vec4(col, alpha);
}
`;
