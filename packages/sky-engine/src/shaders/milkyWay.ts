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
uniform sampler2D uMilkyWayMap;
uniform float uHasMap;
uniform float uVisibility;
uniform float uNightMode;
uniform float uSubHorizonVis;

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
  for (int i = 0; i < 4; i++) {
    v += a * noise3(p);
    p *= 2.08;
    a *= 0.5;
  }
  return v;
}

void main() {
  if (uVisibility <= 0.01) discard;
  float horizonFade = mix(uSubHorizonVis, 1.0, smoothstep(-0.02, 0.14, vWorldDir.y));
  if (horizonFade <= 0.01) discard;

  vec3 eq = normalize(vEqDir);
  vec3 col = vec3(0.0);
  float alpha = 0.0;

  if (uHasMap > 0.5) {
    float raRad = atan(-eq.z, eq.x);
    float decRad = asin(clamp(eq.y, -1.0, 1.0));
    vec2 texUv = vec2(
      fract(0.25 - raRad / 6.28318530718),
      clamp(0.5 + decRad / 3.14159265359, 0.002, 0.998)
    );
    vec3 texSample = texture2D(uMilkyWayMap, texUv).rgb;
    float lum = dot(texSample, vec3(0.299, 0.587, 0.114));
    col = pow(texSample, vec3(0.92)) * vec3(0.94, 0.96, 1.06);
    alpha = clamp(smoothstep(0.012, 0.55, lum) * uVisibility * horizonFade * 0.88, 0.0, 0.9);
  } else {
    vec3 galacticPole = normalize(vec3(-0.8676, 0.4559, 0.1980));
    vec3 galacticCenter = normalize(vec3(-0.0548, -0.4849, 0.8728));
    float b = dot(eq, galacticPole);
    float band = exp(-b * b * 24.0);
    float coreBulge = pow(max(dot(eq, galacticCenter), 0.0), 5.2) * 1.1;
    float cloud = fbm(eq * 5.0);
    float intensity = band * (0.4 + cloud * 0.8) + coreBulge;
    col = mix(vec3(0.22, 0.34, 0.64), vec3(0.76, 0.56, 0.36), clamp(coreBulge, 0.0, 1.0));
    alpha = clamp(intensity * uVisibility * horizonFade * 0.72, 0.0, 0.82);
  }

  if (uNightMode > 0.5) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = vec3(lum * 1.35, lum * 0.08, lum * 0.05);
  }

  if (alpha <= 0.005) discard;
  gl_FragColor = vec4(col, alpha);
}
`;
