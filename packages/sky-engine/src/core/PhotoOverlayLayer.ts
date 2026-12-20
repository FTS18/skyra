import {
  buildSphericalPhotoMeshGrid,
  imagePixelToCameraUnitRay,
  type AutoMaskTileGrid,
  type CameraProjectionModel
} from "@skyra/astro-core";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  NormalBlending,
  RGBAFormat,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  UnsignedByteType,
  Vector3
} from "three";

export type PhotoOverlayBlendMode = "natural" | "screen";

export interface PhotoOverlayRenderOptions {
  readonly opacity: number;
  readonly edgeFeather: number;
  readonly horizonFadeEnabled: boolean;
  readonly horizonFadeAltDeg: number;
  readonly bottomMaskPct: number;
  readonly skyglowSuppression: number;
  readonly blendMode: PhotoOverlayBlendMode;
  readonly autoMaskGrid?: AutoMaskTileGrid | null;
}

export const DEFAULT_PHOTO_OVERLAY_OPTIONS: PhotoOverlayRenderOptions = {
  opacity: 0.6,
  edgeFeather: 0.14,
  horizonFadeEnabled: true,
  horizonFadeAltDeg: 0,
  bottomMaskPct: 0,
  skyglowSuppression: 0.35,
  blendMode: "natural"
};

const OVERLAY_SPHERE_RADIUS = 97.6;

const VERTEX_SHADER = `
varying vec2 vUv;
varying vec3 vLocalDir;

void main() {
  vUv = uv;
  vLocalDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT_SHADER = `
uniform sampler2D uMap;
uniform sampler2D uAutoMaskMap;
uniform float uUseAutoMask;
uniform float uOpacity;
uniform float uEdgeFeather;
uniform float uHorizonFadeEnabled;
uniform float uHorizonFadeAltDeg;
uniform float uBottomMask;
uniform float uSkyglowSuppression;
uniform float uAdditiveMode;
uniform vec3 uZenithEq;

varying vec2 vUv;
varying vec3 vLocalDir;

void main() {
  vec4 tex = texture2D(uMap, vUv);
  vec3 rgb = tex.rgb;

  float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float edgeMask = uEdgeFeather > 0.002 ? smoothstep(0.0, uEdgeFeather, edgeDist) : 1.0;

  float bottomFeather = max(0.04, uEdgeFeather * 0.75);
  float photoHorMask = uBottomMask > 0.002
    ? smoothstep(max(0.0, uBottomMask - bottomFeather * 0.35), min(1.0, uBottomMask + bottomFeather * 0.65), vUv.y)
    : 1.0;
  float autoGridMask = uUseAutoMask > 0.5 ? texture2D(uAutoMaskMap, vUv).r : 1.0;

  float sinElev = clamp(dot(normalize(vLocalDir), normalize(uZenithEq)), -1.0, 1.0);
  float elevDeg = degrees(asin(sinElev));
  float horMask = uHorizonFadeEnabled > 0.5
    ? smoothstep(uHorizonFadeAltDeg - 2.0, uHorizonFadeAltDeg + 5.5, elevDeg)
    : 1.0;

  float minChan = min(rgb.r, min(rgb.g, rgb.b));
  float warmness = clamp((rgb.r - rgb.b) * 1.65, 0.0, 1.0);
  float lowBand = 1.0 - smoothstep(0.0, 26.0, max(0.0, elevDeg - uHorizonFadeAltDeg));
  float uvLowBand = 1.0 - smoothstep(uBottomMask, min(1.0, uBottomMask + 0.38), vUv.y);
  float glowZone = max(lowBand, uvLowBand);

  // Attenuate lifted fog pedestals and low warm urban sodium glow while keeping point stars bright.
  float hazePedestal = minChan * (0.52 * uSkyglowSuppression) * (0.45 + 0.55 * glowZone);
  vec3 cleaned = max(vec3(0.0), rgb - vec3(hazePedestal));
  float starProtect = smoothstep(0.45, 0.88, max(rgb.r, max(rgb.g, rgb.b)));
  float orangeCut = warmness * glowZone * (0.62 * uSkyglowSuppression) * (1.0 - starProtect * 0.8);
  cleaned *= (1.0 - orangeCut);

  float maxCleaned = max(cleaned.r, max(cleaned.g, cleaned.b));
  float skyCutAlpha = mix(
    1.0,
    smoothstep(0.012, 0.22, maxCleaned + (1.0 - warmness * glowZone) * 0.06),
    uSkyglowSuppression * 0.8
  );

  float finalAlpha = clamp(uOpacity * edgeMask * photoHorMask * autoGridMask * horMask * skyCutAlpha, 0.0, 1.0);
  if (finalAlpha < 0.004) discard;

  if (uAdditiveMode > 0.5) {
    float lift = mix(1.0, 1.25, uSkyglowSuppression * 0.4);
    gl_FragColor = vec4(cleaned * finalAlpha * lift, 1.0);
  } else {
    gl_FragColor = vec4(cleaned, finalAlpha);
  }
  #include <colorspace_fragment>
}
`;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function normalizeOptions(
  input: Partial<PhotoOverlayRenderOptions> | number
): PhotoOverlayRenderOptions {
  if (typeof input === "number") {
    return { ...DEFAULT_PHOTO_OVERLAY_OPTIONS, opacity: clamp01(input) };
  }
  return {
    opacity: clamp01(input.opacity ?? DEFAULT_PHOTO_OVERLAY_OPTIONS.opacity),
    edgeFeather: Math.max(0, Math.min(0.32, input.edgeFeather ?? DEFAULT_PHOTO_OVERLAY_OPTIONS.edgeFeather)),
    horizonFadeEnabled: input.horizonFadeEnabled ?? DEFAULT_PHOTO_OVERLAY_OPTIONS.horizonFadeEnabled,
    horizonFadeAltDeg: Math.max(-15, Math.min(35, input.horizonFadeAltDeg ?? DEFAULT_PHOTO_OVERLAY_OPTIONS.horizonFadeAltDeg)),
    bottomMaskPct: Math.max(0, Math.min(55, input.bottomMaskPct ?? DEFAULT_PHOTO_OVERLAY_OPTIONS.bottomMaskPct)),
    skyglowSuppression: clamp01(input.skyglowSuppression ?? DEFAULT_PHOTO_OVERLAY_OPTIONS.skyglowSuppression),
    blendMode: input.blendMode ?? DEFAULT_PHOTO_OVERLAY_OPTIONS.blendMode,
    autoMaskGrid: input.autoMaskGrid ?? null
  };
}

function buildAutoMaskTexture(grid: AutoMaskTileGrid | null | undefined): DataTexture {
  if (!grid || grid.maskedFraction <= 0) {
    const empty = new Uint8Array([255, 255, 255, 255]);
    const tex = new DataTexture(empty, 1, 1, RGBAFormat, UnsignedByteType);
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.wrapS = ClampToEdgeWrapping;
    tex.wrapT = ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }
  const pixels = new Uint8Array(grid.cols * grid.rows * 4);
  for (let r = 0; r < grid.rows; r += 1) {
    // Flip row vertically to match Three.js UV origin (y=0 bottom) against image row 0 (top).
    const dstRow = grid.rows - 1 - r;
    for (let c = 0; c < grid.cols; c += 1) {
      const masked = (grid.maskedTiles[r * grid.cols + c] ?? 0) !== 0;
      const val = masked ? 0 : 255;
      const off = (dstRow * grid.cols + c) * 4;
      pixels[off] = val;
      pixels[off + 1] = val;
      pixels[off + 2] = val;
      pixels[off + 3] = 255;
    }
  }
  const tex = new DataTexture(pixels, grid.cols, grid.rows, RGBAFormat, UnsignedByteType);
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function buildSphericalFootprintPositions(
  model: CameraProjectionModel,
  radius: number,
  steps = 16
): Float32Array {
  const cx = model.crpixX ?? model.width * 0.5;
  const cy = model.crpixY ?? model.height * 0.5;
  const perimeter: [number, number][] = [];
  for (let i = 0; i < steps; i += 1) perimeter.push([(i / steps) * model.width, 0]);
  for (let i = 0; i < steps; i += 1) perimeter.push([model.width, (i / steps) * model.height]);
  for (let i = 0; i < steps; i += 1) perimeter.push([(1 - i / steps) * model.width, model.height]);
  for (let i = 0; i < steps; i += 1) perimeter.push([0, (1 - i / steps) * model.height]);

  const positions = new Float32Array(perimeter.length * 3);
  for (let i = 0; i < perimeter.length; i += 1) {
    const pair = perimeter[i];
    if (!pair) continue;
    const cam = imagePixelToCameraUnitRay(
      pair[0],
      pair[1],
      cx,
      cy,
      model.focalLengthPx,
      model.radialK1,
      model.parity,
      model.projectionKind ?? "tan-sip",
      model.sip
    );
    const wx = model.rightEq.x * cam.x + model.downEq.x * cam.y + model.centerEq.x * cam.z;
    const wy = model.rightEq.y * cam.x + model.downEq.y * cam.y + model.centerEq.y * cam.z;
    const wz = model.rightEq.z * cam.x + model.downEq.z * cam.y + model.centerEq.z * cam.z;
    const len = Math.hypot(wx, wy, wz) || 1;
    positions[i * 3] = (wx / len) * radius;
    positions[i * 3 + 1] = (wy / len) * radius;
    positions[i * 3 + 2] = (wz / len) * radius;
  }
  return positions;
}

/**
 * Renders a plate-solved astronomical photograph wrapped onto the 3D celestial sphere inside SkyraEngine.skyGroup,
 * with edge feathering, real-elevation horizon masking, and urban skyglow attenuation.
 */
export class PhotoOverlayLayer {
  public readonly group = new Group();
  private mesh: Mesh<BufferGeometry, ShaderMaterial> | null = null;
  private texture: Texture | null = null;
  private autoMaskTexture: DataTexture | null = null;
  private appliedAutoMaskRef: AutoMaskTileGrid | null = null;
  private footprintLine: LineLoop<BufferGeometry, LineBasicMaterial> | null = null;
  private options: PhotoOverlayRenderOptions = DEFAULT_PHOTO_OVERLAY_OPTIONS;
  private readonly zenithUniform = new Vector3(0, 1, 0);

  public constructor() {
    this.group.renderOrder = 3;
  }

  public setOverlay(
    image: CanvasImageSource | null,
    model: CameraProjectionModel | null,
    options: Partial<PhotoOverlayRenderOptions> | number = DEFAULT_PHOTO_OVERLAY_OPTIONS
  ): void {
    this.clear();
    if (!image || !model) return;

    this.options = normalizeOptions(options);
    const { positions, uvs, indices } = buildSphericalPhotoMeshGrid(model, OVERLAY_SPHERE_RADIUS, 24, 18);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
    geometry.setIndex(new BufferAttribute(indices, 1));

    const texture = new Texture(image);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    this.texture = texture;

    const autoMaskTexture = buildAutoMaskTexture(this.options.autoMaskGrid);
    this.autoMaskTexture = autoMaskTexture;
    this.appliedAutoMaskRef = this.options.autoMaskGrid ?? null;

    const material = new ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        uMap: { value: texture },
        uAutoMaskMap: { value: autoMaskTexture },
        uUseAutoMask: { value: this.options.autoMaskGrid && this.options.autoMaskGrid.maskedFraction > 0 ? 1 : 0 },
        uOpacity: { value: this.options.opacity },
        uEdgeFeather: { value: this.options.edgeFeather },
        uHorizonFadeEnabled: { value: this.options.horizonFadeEnabled ? 1 : 0 },
        uHorizonFadeAltDeg: { value: this.options.horizonFadeAltDeg },
        uBottomMask: { value: this.options.bottomMaskPct / 100 },
        uSkyglowSuppression: { value: this.options.skyglowSuppression },
        uAdditiveMode: { value: this.options.blendMode === "screen" ? 1 : 0 },
        uZenithEq: { value: this.zenithUniform }
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: DoubleSide,
      blending: this.options.blendMode === "screen" ? AdditiveBlending : NormalBlending
    });

    this.mesh = new Mesh(geometry, material);
    this.mesh.visible = this.options.opacity > 0.01;
    this.group.add(this.mesh);
  }

  public setOptions(patch: Partial<PhotoOverlayRenderOptions>): void {
    this.options = normalizeOptions({ ...this.options, ...patch });
    if (!this.mesh) return;
    const { uniforms } = this.mesh.material;
    if (uniforms.uOpacity) uniforms.uOpacity.value = this.options.opacity;
    if (uniforms.uEdgeFeather) uniforms.uEdgeFeather.value = this.options.edgeFeather;
    if (uniforms.uHorizonFadeEnabled) {
      uniforms.uHorizonFadeEnabled.value = this.options.horizonFadeEnabled ? 1 : 0;
    }
    if (uniforms.uHorizonFadeAltDeg) {
      uniforms.uHorizonFadeAltDeg.value = this.options.horizonFadeAltDeg;
    }
    if (uniforms.uBottomMask) {
      uniforms.uBottomMask.value = this.options.bottomMaskPct / 100;
    }
    if (uniforms.uSkyglowSuppression) {
      uniforms.uSkyglowSuppression.value = this.options.skyglowSuppression;
    }
    if (uniforms.uAdditiveMode) {
      uniforms.uAdditiveMode.value = this.options.blendMode === "screen" ? 1 : 0;
    }
    const nextMask = this.options.autoMaskGrid ?? null;
    if (nextMask !== this.appliedAutoMaskRef) {
      this.autoMaskTexture?.dispose();
      this.autoMaskTexture = buildAutoMaskTexture(nextMask);
      this.appliedAutoMaskRef = nextMask;
      if (uniforms.uAutoMaskMap) uniforms.uAutoMaskMap.value = this.autoMaskTexture;
    }
    if (uniforms.uUseAutoMask) {
      uniforms.uUseAutoMask.value = nextMask && nextMask.maskedFraction > 0 ? 1 : 0;
    }
    const desiredBlend = this.options.blendMode === "screen" ? AdditiveBlending : NormalBlending;
    if (this.mesh.material.blending !== desiredBlend) {
      this.mesh.material.blending = desiredBlend;
      this.mesh.material.needsUpdate = true;
    }
    this.mesh.visible = this.options.opacity > 0.01;
  }

  public setOpacity(opacity: number): void {
    this.setOptions({ opacity });
  }

  public setZenithEquatorial(zenithEq: Vector3): void {
    this.zenithUniform.copy(zenithEq).normalize();
  }

  public clear(): void {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh.material.dispose();
      this.mesh = null;
    }
    if (this.texture) {
      this.texture.dispose();
      this.texture = null;
    }
    if (this.autoMaskTexture) {
      this.autoMaskTexture.dispose();
      this.autoMaskTexture = null;
      this.appliedAutoMaskRef = null;
    }
  }

  public setFootprint(model: CameraProjectionModel | null): void {
    if (this.footprintLine) {
      this.group.remove(this.footprintLine);
      this.footprintLine.geometry.dispose();
      this.footprintLine.material.dispose();
      this.footprintLine = null;
    }
    if (!model) return;
    const positions = buildSphericalFootprintPositions(model, OVERLAY_SPHERE_RADIUS + 0.15, 16);
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(positions, 3));
    const mat = new LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.82,
      depthWrite: false
    });
    this.footprintLine = new LineLoop(geo, mat);
    this.footprintLine.renderOrder = 4;
    this.group.add(this.footprintLine);
  }

  public dispose(): void {
    this.clear();
    this.setFootprint(null);
  }
}
