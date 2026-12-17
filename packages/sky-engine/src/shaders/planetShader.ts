export const PLANET_VERTEX_SHADER = `
varying vec3 vNormalWorld;
varying vec3 vLocalPos;
varying vec2 vUv;

void main() {
  vUv = uv;
  vLocalPos = normalize(position);
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const PLANET_FRAGMENT_SHADER = `
uniform sampler2D uPlanetMap;
uniform float uHasMap;
uniform vec3 uSunDir;
uniform float uNightMode;
uniform float uPlanetKind;

varying vec3 vNormalWorld;
varying vec3 vLocalPos;
varying vec2 vUv;

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.27, 0.19));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
        mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
        mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y),
    f.z
  );
}

void main() {
  vec3 p = normalize(vLocalPos);
  vec3 normal = normalize(vNormalWorld);
  vec3 sunDir = normalize(uSunDir);
  float ndotl = dot(normal, sunDir);
  float lit = smoothstep(-0.06, 0.14, ndotl) * pow(max(ndotl, 0.0), 0.62);

  vec3 viewDir = normalize(cameraPosition - (normal * 99.0));
  float limb = pow(clamp(1.0 - max(dot(normal, viewDir), 0.0), 0.0, 1.0), 2.4);

  vec3 albedo = vec3(0.9);
  if (uHasMap > 0.5) {
    albedo = texture2D(uPlanetMap, vUv).rgb;
    if (uPlanetKind < 0.5 || (uPlanetKind > 2.5 && uPlanetKind < 3.5)) {
      albedo *= 1.0 - limb * 0.24;
    } else if (uPlanetKind > 0.5 && uPlanetKind < 2.5) {
      albedo += vec3(0.24, 0.18, 0.14) * limb * max(ndotl, 0.0);
    } else {
      albedo += vec3(0.14, 0.24, 0.34) * limb * max(ndotl, 0.0);
    }
  } else if (uPlanetKind < 0.5) {
    float band = sin((p.y + (noise3(p * 7.5) - 0.5) * 0.14) * 26.0) * 0.5 + 0.5;
    albedo = mix(vec3(0.94, 0.88, 0.76), vec3(0.74, 0.52, 0.38), band * 0.75) * (1.0 - limb * 0.22);
  } else if (uPlanetKind < 1.5) {
    albedo = mix(vec3(0.84, 0.42, 0.24), vec3(0.46, 0.25, 0.18), noise3(p * 4.0));
  } else if (uPlanetKind < 2.5) {
    albedo = mix(vec3(0.88, 0.78, 0.54), vec3(0.99, 0.94, 0.80), noise3(p * 5.0));
  } else if (uPlanetKind < 3.5) {
    albedo = mix(vec3(0.86, 0.78, 0.58), vec3(0.96, 0.89, 0.68), sin(p.y * 20.0) * 0.5 + 0.5);
  } else if (uPlanetKind < 4.5) {
    albedo = vec3(0.62, 0.88, 0.92);
  } else if (uPlanetKind < 5.5) {
    albedo = vec3(0.28, 0.52, 0.94);
  } else {
    albedo = vec3(0.68, 0.68, 0.70);
  }

  vec3 col = albedo * (lit * 1.15 + 0.05);
  if (uNightMode > 0.5) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = vec3(lum * 1.25, lum * 0.12, lum * 0.06);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;
