export const MOON_VERTEX_SHADER = `
varying vec3 vNormalWorld;
varying vec3 vLocalPos;

void main() {
  vLocalPos = normalize(position);
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const MOON_FRAGMENT_SHADER = `
uniform vec3 uSunDir;
uniform float uNightMode;

varying vec3 vNormalWorld;
varying vec3 vLocalPos;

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

float lunarFbm(vec3 p) {
  float sum = 0.0;
  float amp = 0.52;
  for (int i = 0; i < 4; i++) {
    sum += amp * noise3(p);
    p *= 2.15;
    amp *= 0.5;
  }
  return sum;
}

void main() {
  float maria = lunarFbm(vLocalPos * 2.6);
  float highlands = noise3(vLocalPos * 12.0) * 0.55 + noise3(vLocalPos * 34.0) * 0.45;
  float craters = smoothstep(0.58, 0.86, noise3(vLocalPos * 56.0));

  vec3 mareColor = vec3(0.38, 0.40, 0.45);
  vec3 highlandColor = vec3(0.88, 0.89, 0.91);
  vec3 albedo = mix(mareColor, highlandColor, smoothstep(0.36, 0.68, maria));
  albedo *= 0.84 + 0.18 * highlands + craters * 0.10;

  vec3 normal = normalize(vNormalWorld);
  vec3 sunDir = normalize(uSunDir);
  float ndotl = dot(normal, sunDir);
  float terminator = smoothstep(-0.04, 0.12, ndotl) * pow(max(ndotl, 0.0), 0.64);
  float craterRelief = 1.0 + (highlands - 0.5) * 0.22 * (1.0 - smoothstep(0.05, 0.55, abs(ndotl)));
  float earthshine = 0.045;

  vec3 col = albedo * craterRelief * (terminator * 1.15 + earthshine);

  if (uNightMode > 0.5) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = vec3(lum * 1.25, lum * 0.12, lum * 0.06);
  }

  gl_FragColor = vec4(col, 1.0);
}
`;
