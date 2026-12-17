export const HIPS_VERTEX_SHADER = `
varying vec2 vUv;
varying vec3 vWorldDir;

void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const HIPS_FRAGMENT_SHADER = `
uniform sampler2D uMap;
uniform float uOpacity;
uniform float uDaylightFade;
uniform float uBortleDimming;
uniform float uNightMode;

varying vec2 vUv;
varying vec3 vWorldDir;

void main() {
  if (uOpacity <= 0.01) discard;
  float horizonFade = smoothstep(-0.01, 0.11, vWorldDir.y);
  if (horizonFade <= 0.01) discard;

  vec3 tex = texture2D(uMap, vUv).rgb;
  vec3 lifted = max(tex - vec3(0.035), vec3(0.0)) * 1.18;

  if (uNightMode > 0.5) {
    float lum = dot(lifted, vec3(0.299, 0.587, 0.114));
    lifted = vec3(lum * 1.25, lum * 0.09, lum * 0.05);
  }

  float envFade = horizonFade * (1.0 - uDaylightFade * 0.96) * (1.0 - uBortleDimming * 0.45);
  float lum = max(lifted.r, max(lifted.g, lifted.b));
  float alpha = clamp(smoothstep(0.01, 0.16, lum) * uOpacity * envFade, 0.0, 0.92);
  gl_FragColor = vec4(lifted * envFade * uOpacity, alpha);
}
`;
