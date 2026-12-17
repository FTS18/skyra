export const SATELLITE_VERTEX_SHADER = `
attribute vec3 aOffset;
attribute float aCategory;

uniform float uFovDeg;
uniform float uDaylightFade;

varying float vCategory;
varying float vAlpha;

void main() {
  vec4 worldPos = vec4(aOffset, 1.0);
  float altitude = normalize(worldPos.xyz).y;
  float horizonFade = smoothstep(-0.015, 0.08, altitude);

  float scaleDeg = clamp(uFovDeg * 0.012, 0.25, 1.45);
  float sizeBoost = aCategory < 0.5 ? 1.55 : (aCategory < 1.5 ? 1.05 : 0.72);
  vec3 billboardRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 billboardUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);

  vec3 finalPos = aOffset
    + billboardRight * (position.x * scaleDeg * sizeBoost)
    + billboardUp * (position.y * scaleDeg * sizeBoost);

  gl_Position = projectionMatrix * viewMatrix * vec4(finalPos, 1.0);

  float dayDim = aCategory < 0.5 ? (1.0 - uDaylightFade * 0.4) : (1.0 - uDaylightFade * 0.88);
  vAlpha = horizonFade * dayDim;
  vCategory = aCategory;
}
`;

export const SATELLITE_FRAGMENT_SHADER = `
uniform float uNightMode;

varying float vCategory;
varying float vAlpha;

void main() {
  if (vAlpha <= 0.02) discard;

  vec3 col = vCategory < 0.5
    ? vec3(0.38, 0.94, 0.72)
    : (vCategory < 1.5 ? vec3(0.49, 0.83, 0.99) : vec3(0.82, 0.87, 0.96));

  if (uNightMode > 0.5) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = vec3(lum * 1.15, lum * 0.12, lum * 0.08);
  }

  gl_FragColor = vec4(col, vAlpha * 0.92);
}
`;
