export const MILKY_WAY_VERTEX_SHADER = `
varying vec3 vEqDir;
varying vec3 vWorldDir;

void main() {
  vEqDir = normalize(position);
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const MILKY_WAY_FRAGMENT_SHADER = `
uniform float uVisibility;
uniform float uNightMode;
uniform float uHorizonClip;

varying vec3 vEqDir;
varying vec3 vWorldDir;

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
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

float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 6; i++) {
    v += a * noise3(p);
    p *= 2.08;
    a *= 0.5;
  }
  return v;
}

void main() {
  if (uVisibility <= 0.01) discard;
  float horizonFade = uHorizonClip > 0.5 ? smoothstep(-0.02, 0.16, vWorldDir.y) : 1.0;
  if (horizonFade <= 0.01) discard;

  vec3 eq = normalize(vEqDir);
  vec3 galacticPole = normalize(vec3(-0.8676, 0.4559, 0.1980));
  vec3 galacticCenter = normalize(vec3(-0.0548, -0.4849, 0.8728));

  float b = dot(eq, galacticPole);
  float band = exp(-b * b * 36.0);
  float coreDot = max(dot(eq, galacticCenter), 0.0);
  float coreBulge = pow(coreDot, 5.5) * 1.1;

  float macroCloud = fbm(eq * 4.5);
  float fineGrain = noise3(eq * 44.0) * 0.22 + noise3(eq * 92.0) * 0.12;
  float riftMask = smoothstep(0.42, 0.64, fbm(eq * 11.5 + vec3(2.4, 1.1, 0.7)));
  float greatRift = riftMask * exp(-b * b * 170.0);

  float cloudIntensity = band * (0.48 + macroCloud * 0.92 + fineGrain) + coreBulge * 1.05;
  float intensity = cloudIntensity * (1.0 - greatRift * 0.80);

  vec3 outerArm = vec3(0.24, 0.35, 0.64);
  vec3 warmCore = vec3(0.72, 0.52, 0.34);
  vec3 col = mix(outerArm, warmCore, clamp(coreBulge * 0.85, 0.0, 1.0));
  col *= 0.92 + fineGrain * 0.45;

  if (uNightMode > 0.5) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = vec3(lum * 1.35, lum * 0.08, lum * 0.05);
  }

  float alpha = clamp(intensity * uVisibility * horizonFade * 0.78, 0.0, 0.85);
  gl_FragColor = vec4(col, alpha);
}
`;
