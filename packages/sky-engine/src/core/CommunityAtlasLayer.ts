import { reconstructCameraProjectionModel } from "@skyra/astro-core";
import { BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineLoop } from "three";
import { buildSphericalFootprintPositions } from "./PhotoOverlayLayer.ts";

export interface AtlasPlateFootprint {
  readonly id: string;
  readonly raDeg: number;
  readonly decDeg: number;
  readonly fovWDeg: number;
  readonly fovHDeg: number;
  readonly rollDeg: number;
  readonly parity: 1 | -1;
}

const ATLAS_SPHERE_RADIUS = 97.72;

export class CommunityAtlasLayer {
  public readonly group = new Group();
  private readonly lines: LineLoop<BufferGeometry, LineBasicMaterial>[] = [];

  public setFootprints(
    plates: readonly AtlasPlateFootprint[],
    highlightedId: string | null = null
  ): void {
    this.clear();
    for (const plate of plates.slice(0, 24)) {
      const fovW = Math.max(0.15, plate.fovWDeg);
      const fovH = Math.max(0.15, plate.fovHDeg);
      const height = 720;
      const width = Math.max(120, Math.round((fovW / fovH) * height));
      const model = reconstructCameraProjectionModel({
        centerRaHours: plate.raDeg / 15,
        centerDecDeg: plate.decDeg,
        fovHeightDeg: fovH,
        rollDeg: plate.rollDeg,
        parity: plate.parity,
        width,
        height
      });
      const positions = buildSphericalFootprintPositions(model, ATLAS_SPHERE_RADIUS, 10);
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(positions, 3));
      const isHighlighted = highlightedId === plate.id;
      const mat = new LineBasicMaterial({
        color: isHighlighted ? 0xfbbf24 : 0x34d399,
        transparent: true,
        opacity: isHighlighted ? 0.95 : 0.62,
        depthWrite: false
      });
      const loop = new LineLoop(geo, mat);
      loop.renderOrder = isHighlighted ? 5 : 4;
      this.group.add(loop);
      this.lines.push(loop);
    }
  }

  public clear(): void {
    for (const loop of this.lines) {
      this.group.remove(loop);
      loop.geometry.dispose();
      loop.material.dispose();
    }
    this.lines.length = 0;
  }

  public dispose(): void {
    this.clear();
  }
}
