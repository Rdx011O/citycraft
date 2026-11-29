import * as THREE from 'three';
import { MAP_SIZE, TILE_SIZE } from '../core/constants';
import { UtilityType, type WorldData } from '../data/world';

const HALF_MAP = (MAP_SIZE * TILE_SIZE) * 0.5;
const MAX_UTILITY_INSTANCES = 512;

interface GeoPart {
  kind: 'box' | 'cyl';
  w: number;
  h: number;
  d: number;
  x: number;
  y: number;
  z: number;
  color: number;
}

function mergeParts(parts: GeoPart[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();

  for (let p = 0; p < parts.length; p++) {
    const part = parts[p]!;
    const raw = part.kind === 'cyl'
      ? new THREE.CylinderGeometry(part.w * 0.48, part.w * 0.54, part.h, 8).toNonIndexed()
      : new THREE.BoxGeometry(part.w, part.h, part.d).toNonIndexed();

    raw.translate(part.x, part.y, part.z);
    c.setHex(part.color);

    const pAttr = raw.getAttribute('position') as THREE.BufferAttribute;
    const nAttr = raw.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < pAttr.count; i++) {
      pos.push(pAttr.getX(i), pAttr.getY(i), pAttr.getZ(i));
      norm.push(nAttr.getX(i), nAttr.getY(i), nAttr.getZ(i));
      col.push(c.r, c.g, c.b);
    }
    raw.dispose();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return geo;
}

export class UtilityRenderer {
  private readonly material: THREE.MeshStandardMaterial;
  private readonly plantMesh: THREE.InstancedMesh;
  private readonly pumpMesh: THREE.InstancedMesh;
  private readonly sewageMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.85,
      metalness: 0.08,
    });

    const plantGeo = mergeParts([
      { kind: 'box', w: 0.94, h: 0.06, d: 0.94, x: 0, y: 0.03, z: 0, color: 0x334155 },
      { kind: 'box', w: 0.56, h: 0.55, d: 0.72, x: -0.14, y: 0.33, z: 0, color: 0x64748b },
      { kind: 'cyl', w: 0.34, h: 1.05, d: 0.34, x: 0.24, y: 0.56, z: -0.18, color: 0xe2e8f0 },
      { kind: 'cyl', w: 0.16, h: 1.35, d: 0.16, x: 0.24, y: 0.7, z: 0.2, color: 0xfacc15 },
    ]);
    this.plantMesh = new THREE.InstancedMesh(plantGeo, this.material, MAX_UTILITY_INSTANCES);
    this.plantMesh.name = 'UtilityPowerPlants';
    this.plantMesh.castShadow = true;
    this.plantMesh.receiveShadow = true;
    this.plantMesh.count = 0;
    this.plantMesh.frustumCulled = false;
    scene.add(this.plantMesh);

    const pumpGeo = mergeParts([
      { kind: 'box', w: 0.9, h: 0.06, d: 0.9, x: 0, y: 0.03, z: 0, color: 0x475569 },
      { kind: 'box', w: 0.44, h: 0.42, d: 0.44, x: -0.16, y: 0.27, z: 0, color: 0xe0f2fe },
      { kind: 'cyl', w: 0.4, h: 0.72, d: 0.4, x: 0.2, y: 0.42, z: 0, color: 0x0284c7 },
      { kind: 'box', w: 0.72, h: 0.12, d: 0.14, x: 0, y: 0.18, z: 0.28, color: 0x38bdf8 },
    ]);
    this.pumpMesh = new THREE.InstancedMesh(pumpGeo, this.material, MAX_UTILITY_INSTANCES);
    this.pumpMesh.name = 'UtilityWaterPumps';
    this.pumpMesh.castShadow = true;
    this.pumpMesh.receiveShadow = true;
    this.pumpMesh.count = 0;
    this.pumpMesh.frustumCulled = false;
    scene.add(this.pumpMesh);

    const sewageGeo = mergeParts([
      { kind: 'box', w: 0.9, h: 0.06, d: 0.9, x: 0, y: 0.03, z: 0, color: 0x334155 },
      { kind: 'cyl', w: 0.58, h: 0.34, d: 0.58, x: -0.1, y: 0.23, z: 0, color: 0x0f766e },
      { kind: 'box', w: 0.3, h: 0.45, d: 0.3, x: 0.25, y: 0.28, z: -0.18, color: 0x94a3b8 },
      { kind: 'box', w: 0.6, h: 0.14, d: 0.16, x: 0.1, y: 0.14, z: 0.26, color: 0x475569 },
    ]);
    this.sewageMesh = new THREE.InstancedMesh(sewageGeo, this.material, MAX_UTILITY_INSTANCES);
    this.sewageMesh.name = 'UtilitySewageOutlets';
    this.sewageMesh.castShadow = true;
    this.sewageMesh.receiveShadow = true;
    this.sewageMesh.count = 0;
    this.sewageMesh.frustumCulled = false;
    scene.add(this.sewageMesh);
  }

  public rebuildFromWorld(world: WorldData): void {
    let plantCount = 0;
    let pumpCount = 0;
    let sewageCount = 0;

    const { width, height, utility, terrainHeight, waterLevel } = world;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const u = utility[idx]!;
        if (u === UtilityType.None) continue;

        const wx = -HALF_MAP + (x + 0.5) * TILE_SIZE;
        const wz = -HALF_MAP + (y + 0.5) * TILE_SIZE;
        const wy = Math.max(terrainHeight[idx]!, waterLevel);

        this.dummy.position.set(wx, wy, wz);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();

        if (u === UtilityType.PowerPlant && plantCount < MAX_UTILITY_INSTANCES) {
          this.plantMesh.setMatrixAt(plantCount++, this.dummy.matrix);
        } else if (u === UtilityType.WaterPump && pumpCount < MAX_UTILITY_INSTANCES) {
          this.pumpMesh.setMatrixAt(pumpCount++, this.dummy.matrix);
        } else if (u === UtilityType.SewageOutlet && sewageCount < MAX_UTILITY_INSTANCES) {
          this.sewageMesh.setMatrixAt(sewageCount++, this.dummy.matrix);
        }
      }
    }

    this.plantMesh.count = plantCount;
    this.pumpMesh.count = pumpCount;
    this.sewageMesh.count = sewageCount;
    this.plantMesh.visible = plantCount > 0;
    this.pumpMesh.visible = pumpCount > 0;
    this.sewageMesh.visible = sewageCount > 0;
    this.plantMesh.instanceMatrix.needsUpdate = true;
    this.pumpMesh.instanceMatrix.needsUpdate = true;
    this.sewageMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.plantMesh.geometry.dispose();
    this.pumpMesh.geometry.dispose();
    this.sewageMesh.geometry.dispose();
    this.material.dispose();
  }
}
