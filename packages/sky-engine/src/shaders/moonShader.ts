export const MOON_VERTEX_SHADER = `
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

export const MOON_FRAGMENT_SHADER = `
uniform sampler2D uMoonMap;
uniform float uHasMap;
uniform vec3 uSunDir;
uniform vec3 uMoonDirWorld;
uniform float uMoonDistKm;
uniform float uNightMode;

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
  vec3 albedo;
  float relief;
  if (uHasMap > 0.5) {
    albedo = texture2D(uMoonMap, vUv).rgb;
    relief = dot(albedo, vec3(0.299, 0.587, 0.114));
  } else {
    float maria = noise3(vLocalPos * 2.6) * 0.65 + noise3(vLocalPos * 6.0) * 0.35;
    float highlands = noise3(vLocalPos * 14.0);
    albedo = mix(vec3(0.38, 0.40, 0.45), vec3(0.88, 0.89, 0.91), smoothstep(0.36, 0.68, maria));
    relief = highlands;
  }

  vec3 normal = normalize(vNormalWorld);
  vec3 sunDir = normalize(uSunDir);
  float ndotl = dot(normal, sunDir);
  float terminator = smoothstep(-0.04, 0.12, ndotl) * pow(max(ndotl, 0.0), 0.64);
  float craterRelief = 1.0 + (relief - 0.5) * 0.28 * (1.0 - smoothstep(0.04, 0.48, abs(ndotl)));
  float earthshine = 0.042;

  vec3 col = albedo * craterRelief * (terminator * 1.18 + earthshine);

  vec3 shadowAxis = normalize(-sunDir);
  vec3 moonCenterKm = normalize(uMoonDirWorld) * max(uMoonDistKm, 350000.0);
  vec3 pointKm = moonCenterKm + normal * 1737.4;
  float alongShadow = dot(pointKm, shadowAxis);
  if (alongShadow > 0.0) {
    float perpKm = length(pointKm - shadowAxis * alongShadow);
    float rUmbraKm = 6371.0 - alongShadow * 0.004651;
    float rPenumbraKm = 6371.0 + alongShadow * 0.004694;
    if (perpKm < rPenumbraKm + 400.0) {
      float penumbraFactor = smoothstep(rUmbraKm, rPenumbraKm, perpKm);
      float umbraFactor = 1.0 - smoothstep(max(0.0, rUmbraKm - 220.0), rUmbraKm + 140.0, perpKm);
      float penumbraShade = mix(0.26, 1.0, penumbraFactor);
      float coreDepth = clamp(1.0 - perpKm / max(rUmbraKm, 1.0), 0.0, 1.0);
      vec3 bloodMoon = albedo * craterRelief * vec3(0.58, 0.15, 0.06) * (0.58 + 0.42 * coreDepth);
      col = mix(col * penumbraShade, bloodMoon, umbraFactor * 0.94);
    }
  }

  if (uNightMode > 0.5) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = vec3(lum * 1.25, lum * 0.12, lum * 0.06);
  }

  gl_FragColor = vec4(col, 1.0);
}
`;
