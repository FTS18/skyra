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
uniform float uSubHorizonVis;

varying vec2 vUv;
varying vec3 vWorldDir;

void main() {
  if (uOpacity <= 0.01) discard;
  float horizonFade = mix(uSubHorizonVis, 1.0, smoothstep(-0.015, 0.09, vWorldDir.y));
  if (horizonFade <= 0.01) discard;

  vec3 tex = texture2D(uMap, vUv).rgb;
  float rawLum = max(dot(tex, vec3(0.299, 0.587, 0.114)), 1e-4);
  vec3 blackCrushed = max(tex - vec3(0.055), vec3(0.0));
  float contrastScale = pow(clamp(rawLum * 1.15, 0.0, 1.0), 1.24) / rawLum;
  vec3 lifted = blackCrushed * (1.28 * mix(1.0, contrastScale, 0.65));

  if (uNightMode > 0.5) {
    float lum = dot(lifted, vec3(0.299, 0.587, 0.114));
    lifted = vec3(lum * 1.25, lum * 0.09, lum * 0.05);
  }

  float bortleMask = 1.0 - smoothstep(0.28, 0.86, uBortleDimming);
  float envFade = horizonFade * (1.0 - uDaylightFade * 0.96) * bortleMask;
  float peakLum = max(lifted.r, max(lifted.g, lifted.b));
  float alpha = clamp(smoothstep(0.015, 0.20, peakLum) * uOpacity * envFade, 0.0, 0.95);
  gl_FragColor = vec4(lifted * envFade * uOpacity, alpha);
}
`;
