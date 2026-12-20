export const DSO_VERTEX_SHADER = `
attribute float aMagnitude;
attribute vec3 aColor;
attribute float aMorphology;
attribute float aMajArcmin;
attribute float aMinArcmin;
attribute float aPaRad;

uniform float uPixelRatio;
uniform float uViewportHeight;
uniform float uFovDeg;
uniform float uDaylightFade;
uniform float uBortleDimming;
uniform float uSubHorizonVis;

varying float vAlpha;
varying vec3 vColor;
varying float vMorphology;
varying float vZoomFactor;
varying vec2 vMajorAxisUv;
varying float vAspect;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  float altitude = normalize(worldPos.xyz).y;
  gl_Position = projectionMatrix * viewMatrix * worldPos;

  float horizonFade = mix(uSubHorizonVis, 1.0, smoothstep(-0.015, 0.09, altitude));
  float zoomLimit = 5.6 + max(0.0, 75.0 - uFovDeg) * 0.095;
  float limitingMag = zoomLimit - uBortleDimming * 3.4 - uDaylightFade * 8.0;
  float bortleHazeMask = 1.0 - smoothstep(0.45, 0.86, uBortleDimming);
  float vis = smoothstep(-0.6, 1.2, limitingMag - aMagnitude) * horizonFade * bortleHazeMask;

  float pxPerDeg = uViewportHeight / max(uFovDeg, 0.05);
  float physicalPx = (max(aMajArcmin, 8.0) / 60.0) * pxPerDeg * uPixelRatio * 1.25;
  float zoomBoost = clamp(65.0 / max(uFovDeg, 1.5), 0.75, 6.8);
  float magScale = clamp(pow(1.24, 6.5 - aMagnitude), 0.75, 4.0);
  float fallbackPx = 9.5 * magScale * zoomBoost * uPixelRatio;
  gl_PointSize = clamp(max(physicalPx, fallbackPx * 0.55), 6.0 * uPixelRatio, 180.0 * uPixelRatio);

  vec3 eqDir = normalize(position);
  vec3 eqNorth = abs(eqDir.y) < 0.999 ? normalize(vec3(0.0, 1.0, 0.0) - eqDir * eqDir.y) : vec3(1.0, 0.0, 0.0);
  vec3 eqEast = normalize(vec3(eqDir.z, 0.0, -eqDir.x));
  mat3 mvMat3 = mat3(viewMatrix * modelMatrix);
  vec2 scrN = (mvMat3 * eqNorth).xy;
  vec2 scrE = (mvMat3 * eqEast).xy;
  vec2 scrNuv = vec2(scrN.x, -scrN.y);
  vec2 scrEuv = vec2(scrE.x, -scrE.y);
  vec2 axisDir = scrNuv * cos(aPaRad) + scrEuv * sin(aPaRad);
  vMajorAxisUv = length(axisDir) > 1e-4 ? normalize(axisDir) : vec2(1.0, 0.0);
  vAspect = clamp(aMajArcmin / max(aMinArcmin, 1.0), 1.0, 4.2);

  vZoomFactor = clamp((60.0 - uFovDeg) / 50.0, 0.0, 1.0);
  float surveyHandoff = smoothstep(8.0, 22.0, uFovDeg);
  vAlpha = vis * clamp(0.24 + (8.0 - aMagnitude) * 0.05, 0.16, 0.76) * surveyHandoff;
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
varying vec2 vMajorAxisUv;
varying float vAspect;

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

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

float clusterPinpoints(vec2 uv, float gridScale, float density, float sharpness) {
  vec2 scaled = uv * gridScale;
  vec2 cell = floor(scaled);
  vec2 local = fract(scaled);
  vec2 rnd = hash22(cell);
  if (rnd.x > density) return 0.0;
  vec2 starPos = vec2(0.22) + rnd * 0.56;
  float d = length(local - starPos);
  return exp(-d * d * sharpness) * (0.45 + 0.55 * rnd.y);
}

void main() {
  if (vAlpha <= 0.01) discard;

  vec2 uv = (gl_PointCoord - vec2(0.5)) * 2.0;
  float dist = length(uv);
  if (dist > 1.0) discard;

  vec2 minorAxisUv = vec2(-vMajorAxisUv.y, vMajorAxisUv.x);
  vec2 rotUv = vec2(dot(uv, vMajorAxisUv), dot(uv, minorAxisUv) * vAspect);
  float eDist = length(rotUv);

  float pattern = 0.0;
  vec3 col = vColor;

  if (vMorphology < 0.5) {
    float angle = atan(rotUv.y, rotUv.x);
    float swirl = noise2(rotUv * 3.8) * 2.2;
    float arm = 0.5 + 0.5 * sin(eDist * 13.0 - angle * 2.0 + swirl);
    float dustRing = smoothstep(0.58, 0.86, sin(eDist * 13.0 - angle * 2.0 + 3.1 + swirl)) * 0.35 * vZoomFactor;
    float bulge = exp(-eDist * eDist * 14.0);
    float disk = exp(-eDist * eDist * 3.2) * mix(0.66, 0.42 + arm * 0.68 - dustRing, vZoomFactor);
    pattern = disk * 0.82 + bulge * 0.78;
    col = mix(vColor, vec3(1.0, 0.93, 0.80), clamp(bulge * 0.75, 0.0, 1.0));
  } else if (vMorphology < 1.5) {
    float n1 = noise2(rotUv * 3.1 + vec2(1.7, 4.3));
    float n2 = noise2(rotUv * 6.8 + vec2(5.1, 2.8));
    float wisp = n1 * 0.60 + n2 * 0.40;
    float dustLane = smoothstep(0.46, 0.78, noise2(rotUv * 4.4 + vec2(9.2, 1.4))) * vZoomFactor * 0.48;
    float falloff = exp(-eDist * eDist * 2.4);
    pattern = falloff * (0.40 + wisp * 0.82) * (1.0 - dustLane);
    col = mix(vColor, vec3(0.48, 0.82, 0.96), clamp((1.0 - wisp) * 0.38 * (1.0 - dist), 0.0, 1.0));
  } else if (vMorphology < 2.5) {
    float veil = exp(-eDist * eDist * 3.1) * 0.24;
    float starsA = clusterPinpoints(uv, 7.5, 0.56, 36.0);
    float starsB = clusterPinpoints(uv + vec2(0.37, 0.19), 13.0, 0.44, 48.0);
    float radialMask = smoothstep(1.0, 0.15, dist);
    pattern = veil + (starsA * 0.85 + starsB * 0.65) * radialMask * (0.55 + 0.45 * vZoomFactor);
  } else if (vMorphology < 3.5) {
    float core = exp(-dist * dist * 11.0) * 0.92;
    float halo = exp(-dist * 3.5) * 0.34;
    float grain = clusterPinpoints(uv, 16.0, 0.72, 42.0) * exp(-dist * 2.0) * 0.58;
    pattern = core + halo + grain;
  } else {
    float ring = exp(-pow((eDist - 0.44) * 5.2, 2.0)) * 0.85;
    float innerFill = exp(-eDist * eDist * 4.5) * 0.30;
    float centralStar = exp(-dist * dist * 36.0) * 0.72;
    pattern = ring + innerFill + centralStar;
    col = mix(vec3(0.32, 0.90, 0.86), vec3(0.95, 0.44, 0.58), smoothstep(0.35, 0.78, dist));
  }

  float alpha = clamp(pattern * vAlpha, 0.0, 0.88);
  if (uNightMode > 0.5) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = vec3(lum * 1.25, lum * 0.10, lum * 0.06);
  }

  gl_FragColor = vec4(col, alpha);
}
`;
