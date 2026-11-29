import * as THREE from 'three';
import { MAP_SIZE, TILE_SIZE } from '../core/constants';
import { ZoneType, type WorldData } from '../data/world';
import type { BuildingSnapshot } from '../sim/buildingSim';

const HALF_MAP = (MAP_SIZE * TILE_SIZE) * 0.5;
const MAX_PER_VARIANT = 1024;
const VARIANT_COUNT = 18; // 3 zones x 3 levels x 2 architectural styles
const SPAWN_ANIM_DURATION = 0.45;

interface GeoPart {
  kind: 'box' | 'roof4' | 'cyl';
  w: number;
  h: number;
  d: number;
  x: number;
  y: number;
  z: number;
  color: number;
}

interface AnimEntry {
  variant: number;
  instanceIdx: number;
  wx: number;
  wy: number;
  wz: number;
  rotY: number;
  lotScale: number;
  elapsed: number;
}

const PALETTES: Record<number, THREE.Color[]> = {
  [ZoneType.Residential]: [
    new THREE.Color(0xf8fafc),
    new THREE.Color(0xfef3c7),
    new THREE.Color(0xffe4e6),
    new THREE.Color(0xdcfce7),
  ],
  [ZoneType.Commercial]: [
    new THREE.Color(0xe0f2fe),
    new THREE.Color(0xdbeafe),
    new THREE.Color(0xf1f5f9),
    new THREE.Color(0xe0e7ff),
  ],
  [ZoneType.Industrial]: [
    new THREE.Color(0xfef9c3),
    new THREE.Color(0xfde68a),
    new THREE.Color(0xe2e8f0),
    new THREE.Color(0xfed7aa),
  ],
};

function mergeParts(parts: GeoPart[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();

  for (let p = 0; p < parts.length; p++) {
    const part = parts[p]!;
    let raw: THREE.BufferGeometry;
    if (part.kind === 'roof4') {
      const cone = new THREE.ConeGeometry(part.w * 0.72, part.h, 4);
      cone.rotateY(Math.PI * 0.25);
      cone.scale(1, 1, part.d / Math.max(part.w, 0.01));
      raw = cone.toNonIndexed();
      cone.dispose();
    } else if (part.kind === 'cyl') {
      const cyl = new THREE.CylinderGeometry(part.w * 0.5, part.w * 0.5, part.h, 7);
      raw = cyl.toNonIndexed();
      cyl.dispose();
    } else {
      const box = new THREE.BoxGeometry(part.w, part.h, part.d);
      raw = box.toNonIndexed();
      box.dispose();
    }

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

function createVariantGeometry(variant: number): THREE.BufferGeometry {
  // variant = (zone - 1) * 6 + (level - 1) * 2 + style
  switch (variant) {
    // --- RESIDENTIAL ---
    case 0: // Res L1 Style A: Cottage with pitched roof + chimney + yard pad
      return mergeParts([
        { kind: 'box', w: 0.88, h: 0.04, d: 0.88, x: 0, y: 0.02, z: 0, color: 0x94a3b8 },
        { kind: 'box', w: 0.58, h: 0.44, d: 0.54, x: 0, y: 0.24, z: 0, color: 0xf8fafc },
        { kind: 'roof4', w: 0.68, h: 0.34, d: 0.64, x: 0, y: 0.63, z: 0, color: 0xc2410c },
        { kind: 'box', w: 0.1, h: 0.22, d: 0.1, x: 0.14, y: 0.68, z: -0.1, color: 0x78716c },
      ]);
    case 1: // Res L1 Style B: L-shaped suburban home + porch
      return mergeParts([
        { kind: 'box', w: 0.88, h: 0.04, d: 0.88, x: 0, y: 0.02, z: 0, color: 0x94a3b8 },
        { kind: 'box', w: 0.64, h: 0.42, d: 0.42, x: 0, y: 0.23, z: -0.1, color: 0xfef3c7 },
        { kind: 'box', w: 0.34, h: 0.34, d: 0.3, x: -0.15, y: 0.19, z: 0.2, color: 0xfde68a },
        { kind: 'roof4', w: 0.72, h: 0.3, d: 0.5, x: 0, y: 0.59, z: -0.1, color: 0x334155 },
      ]);
    case 2: // Res L2 Style A: Two-story townhouse + balcony
      return mergeParts([
        { kind: 'box', w: 0.9, h: 0.04, d: 0.9, x: 0, y: 0.02, z: 0, color: 0x94a3b8 },
        { kind: 'box', w: 0.68, h: 0.95, d: 0.64, x: 0, y: 0.5, z: 0, color: 0xf1f5f9 },
        { kind: 'box', w: 0.72, h: 0.1, d: 0.68, x: 0, y: 0.52, z: 0, color: 0x64748b },
        { kind: 'roof4', w: 0.76, h: 0.36, d: 0.72, x: 0, y: 1.15, z: 0, color: 0x9f1239 },
      ]);
    case 3: // Res L2 Style B: Duplex with twin roofs
      return mergeParts([
        { kind: 'box', w: 0.9, h: 0.04, d: 0.9, x: 0, y: 0.02, z: 0, color: 0x94a3b8 },
        { kind: 'box', w: 0.74, h: 0.88, d: 0.6, x: 0, y: 0.46, z: 0, color: 0xe2e8f0 },
        { kind: 'roof4', w: 0.42, h: 0.3, d: 0.66, x: -0.18, y: 1.05, z: 0, color: 0x1d4ed8 },
        { kind: 'roof4', w: 0.42, h: 0.3, d: 0.66, x: 0.18, y: 1.05, z: 0, color: 0x1d4ed8 },
      ]);
    case 4: // Res L3 Style A: Modern apartment block + penthouse
      return mergeParts([
        { kind: 'box', w: 0.92, h: 0.05, d: 0.92, x: 0, y: 0.025, z: 0, color: 0x64748b },
        { kind: 'box', w: 0.74, h: 1.85, d: 0.74, x: 0, y: 0.95, z: 0, color: 0xe2e8f0 },
        { kind: 'box', w: 0.78, h: 0.14, d: 0.78, x: 0, y: 0.75, z: 0, color: 0x475569 },
        { kind: 'box', w: 0.78, h: 0.14, d: 0.78, x: 0, y: 1.35, z: 0, color: 0x475569 },
        { kind: 'box', w: 0.46, h: 0.38, d: 0.46, x: 0, y: 2.06, z: 0, color: 0xcbd5e1 },
      ]);
    case 5: // Res L3 Style B: Twin-wing residential high-rise
      return mergeParts([
        { kind: 'box', w: 0.92, h: 0.05, d: 0.92, x: 0, y: 0.025, z: 0, color: 0x64748b },
        { kind: 'box', w: 0.38, h: 2.1, d: 0.72, x: -0.18, y: 1.07, z: 0, color: 0xf8fafc },
        { kind: 'box', w: 0.38, h: 1.65, d: 0.72, x: 0.18, y: 0.85, z: 0, color: 0xe2e8f0 },
        { kind: 'box', w: 0.76, h: 0.12, d: 0.74, x: 0, y: 0.5, z: 0, color: 0x94a3b8 },
      ]);

    // --- COMMERCIAL ---
    case 6: // Com L1 Style A: Corner cafe/shop with awning
      return mergeParts([
        { kind: 'box', w: 0.92, h: 0.05, d: 0.92, x: 0, y: 0.025, z: 0, color: 0x64748b },
        { kind: 'box', w: 0.76, h: 0.62, d: 0.72, x: 0, y: 0.33, z: 0, color: 0xe0f2fe },
        { kind: 'box', w: 0.8, h: 0.12, d: 0.24, x: 0, y: 0.36, z: 0.34, color: 0x2563eb },
        { kind: 'box', w: 0.78, h: 0.1, d: 0.74, x: 0, y: 0.69, z: 0, color: 0x334155 },
      ]);
    case 7: // Com L1 Style B: Boutique retail strip
      return mergeParts([
        { kind: 'box', w: 0.92, h: 0.05, d: 0.92, x: 0, y: 0.025, z: 0, color: 0x64748b },
        { kind: 'box', w: 0.8, h: 0.56, d: 0.66, x: 0, y: 0.3, z: -0.04, color: 0xdbeafe },
        { kind: 'box', w: 0.82, h: 0.16, d: 0.16, x: 0, y: 0.56, z: 0.28, color: 0x0284c7 },
        { kind: 'box', w: 0.24, h: 0.16, d: 0.24, x: 0.18, y: 0.66, z: -0.1, color: 0x475569 },
      ]);
    case 8: // Com L2 Style A: Mid-rise glass office
      return mergeParts([
        { kind: 'box', w: 0.92, h: 0.05, d: 0.92, x: 0, y: 0.025, z: 0, color: 0x475569 },
        { kind: 'box', w: 0.78, h: 1.45, d: 0.78, x: 0, y: 0.75, z: 0, color: 0x7dd3fc },
        { kind: 'box', w: 0.82, h: 0.12, d: 0.82, x: 0, y: 0.5, z: 0, color: 0x1e293b },
        { kind: 'box', w: 0.82, h: 0.12, d: 0.82, x: 0, y: 1.05, z: 0, color: 0x1e293b },
        { kind: 'box', w: 0.54, h: 0.35, d: 0.54, x: 0, y: 1.65, z: 0, color: 0xbae6fd },
      ]);
    case 9: // Com L2 Style B: Stepped commercial plaza
      return mergeParts([
        { kind: 'box', w: 0.92, h: 0.05, d: 0.92, x: 0, y: 0.025, z: 0, color: 0x475569 },
        { kind: 'box', w: 0.82, h: 0.7, d: 0.82, x: 0, y: 0.37, z: 0, color: 0x93c5fd },
        { kind: 'box', w: 0.6, h: 0.95, d: 0.6, x: 0, y: 1.2, z: 0, color: 0x3b82f6 },
        { kind: 'box', w: 0.22, h: 0.2, d: 0.22, x: 0.1, y: 1.77, z: -0.1, color: 0x1e293b },
      ]);
    case 10: // Com L3 Style A: Glass skyscraper with spire
      return mergeParts([
        { kind: 'box', w: 0.94, h: 0.06, d: 0.94, x: 0, y: 0.03, z: 0, color: 0x334155 },
        { kind: 'box', w: 0.82, h: 2.3, d: 0.82, x: 0, y: 1.18, z: 0, color: 0x60a5fa },
        { kind: 'box', w: 0.64, h: 0.95, d: 0.64, x: 0, y: 2.8, z: 0, color: 0x93c5fd },
        { kind: 'box', w: 0.42, h: 0.55, d: 0.42, x: 0, y: 3.55, z: 0, color: 0xbfdbfe },
        { kind: 'cyl', w: 0.1, h: 0.65, d: 0.1, x: 0, y: 4.15, z: 0, color: 0x1e3a8a },
      ]);
    case 11: // Com L3 Style B: Cylindrical-crown financial tower
      return mergeParts([
        { kind: 'box', w: 0.94, h: 0.06, d: 0.94, x: 0, y: 0.03, z: 0, color: 0x334155 },
        { kind: 'box', w: 0.8, h: 2.6, d: 0.8, x: 0, y: 1.33, z: 0, color: 0x38bdf8 },
        { kind: 'box', w: 0.84, h: 0.12, d: 0.84, x: 0, y: 1.0, z: 0, color: 0x0f172a },
        { kind: 'box', w: 0.84, h: 0.12, d: 0.84, x: 0, y: 1.9, z: 0, color: 0x0f172a },
        { kind: 'cyl', w: 0.58, h: 0.65, d: 0.58, x: 0, y: 2.95, z: 0, color: 0xe0f2fe },
      ]);

    // --- INDUSTRIAL ---
    case 12: // Ind L1 Style A: Small workshop + vent
      return mergeParts([
        { kind: 'box', w: 0.92, h: 0.05, d: 0.92, x: 0, y: 0.025, z: 0, color: 0x475569 },
        { kind: 'box', w: 0.8, h: 0.56, d: 0.72, x: 0, y: 0.3, z: 0, color: 0xe2e8f0 },
        { kind: 'box', w: 0.82, h: 0.14, d: 0.34, x: 0, y: 0.65, z: -0.15, color: 0x64748b },
        { kind: 'cyl', w: 0.14, h: 0.42, d: 0.14, x: 0.24, y: 0.79, z: 0.2, color: 0x334155 },
      ]);
    case 13: // Ind L1 Style B: Warehouse + loading dock
      return mergeParts([
        { kind: 'box', w: 0.92, h: 0.05, d: 0.92, x: 0, y: 0.025, z: 0, color: 0x475569 },
        { kind: 'box', w: 0.82, h: 0.5, d: 0.78, x: 0, y: 0.27, z: 0, color: 0xcbd5e1 },
        { kind: 'box', w: 0.3, h: 0.28, d: 0.16, x: -0.2, y: 0.18, z: 0.38, color: 0xd97706 },
        { kind: 'box', w: 0.3, h: 0.28, d: 0.16, x: 0.2, y: 0.18, z: 0.38, color: 0xd97706 },
      ]);
    case 14: // Ind L2 Style A: Factory hall + smokestack
      return mergeParts([
        { kind: 'box', w: 0.94, h: 0.05, d: 0.94, x: 0, y: 0.025, z: 0, color: 0x334155 },
        { kind: 'box', w: 0.84, h: 0.82, d: 0.78, x: 0, y: 0.43, z: 0, color: 0xcbd5e1 },
        { kind: 'box', w: 0.38, h: 0.24, d: 0.72, x: -0.18, y: 0.96, z: 0, color: 0x475569 },
        { kind: 'cyl', w: 0.16, h: 0.85, d: 0.16, x: 0.24, y: 1.25, z: -0.2, color: 0x1e293b },
      ]);
    case 15: // Ind L2 Style B: Refinery with twin silos
      return mergeParts([
        { kind: 'box', w: 0.94, h: 0.05, d: 0.94, x: 0, y: 0.025, z: 0, color: 0x334155 },
        { kind: 'box', w: 0.46, h: 0.75, d: 0.76, x: -0.2, y: 0.4, z: 0, color: 0x94a3b8 },
        { kind: 'cyl', w: 0.32, h: 1.05, d: 0.32, x: 0.2, y: 0.55, z: -0.18, color: 0xe2e8f0 },
        { kind: 'cyl', w: 0.32, h: 1.05, d: 0.32, x: 0.2, y: 0.55, z: 0.18, color: 0xe2e8f0 },
      ]);
    case 16: // Ind L3 Style A: Heavy manufacturing complex
      return mergeParts([
        { kind: 'box', w: 0.96, h: 0.06, d: 0.96, x: 0, y: 0.03, z: 0, color: 0x1e293b },
        { kind: 'box', w: 0.86, h: 1.15, d: 0.86, x: 0, y: 0.6, z: 0, color: 0x94a3b8 },
        { kind: 'box', w: 0.46, h: 0.45, d: 0.46, x: -0.18, y: 1.4, z: 0.15, color: 0x64748b },
        { kind: 'cyl', w: 0.16, h: 1.15, d: 0.16, x: 0.24, y: 1.72, z: -0.22, color: 0x0f172a },
        { kind: 'cyl', w: 0.16, h: 0.95, d: 0.16, x: 0.24, y: 1.62, z: 0.08, color: 0x334155 },
      ]);
    default: // Ind L3 Style B: Logistics & power-plant hub
      return mergeParts([
        { kind: 'box', w: 0.96, h: 0.06, d: 0.96, x: 0, y: 0.03, z: 0, color: 0x1e293b },
        { kind: 'box', w: 0.84, h: 0.95, d: 0.84, x: 0, y: 0.5, z: 0, color: 0x64748b },
        { kind: 'cyl', w: 0.38, h: 1.35, d: 0.38, x: -0.2, y: 1.15, z: -0.2, color: 0xcbd5e1 },
        { kind: 'cyl', w: 0.38, h: 1.35, d: 0.38, x: 0.2, y: 1.15, z: 0.2, color: 0xcbd5e1 },
      ]);
  }
}

export class BuildingRenderer {
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly warningMesh: THREE.InstancedMesh;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly warningMaterial: THREE.MeshBasicMaterial;
  private readonly dummy = new THREE.Object3D();
  private readonly scratchColor = new THREE.Color();
  private readonly knownSpawnTicks = new Map<number, number>();
  private readonly animating: AnimEntry[] = [];

  private world: WorldData | null = null;
  private lastSnapshot: BuildingSnapshot | null = null;

  constructor(scene: THREE.Scene) {
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.82,
      metalness: 0.05,
    });

    for (let v = 0; v < VARIANT_COUNT; v++) {
      const geo = createVariantGeometry(v);
      const mesh = new THREE.InstancedMesh(geo, this.material, MAX_PER_VARIANT);
      mesh.name = `Buildings_V${v}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.count = 0;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.meshes.push(mesh);
    }

    const warnGeo = new THREE.OctahedronGeometry(0.24, 0);
    this.warningMaterial = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    this.warningMesh = new THREE.InstancedMesh(warnGeo, this.warningMaterial, MAX_PER_VARIANT);
    this.warningMesh.name = 'AbandonedWarnings';
    this.warningMesh.count = 0;
    this.warningMesh.frustumCulled = false;
    scene.add(this.warningMesh);
  }

  public setWorld(world: WorldData): void {
    this.world = world;
    if (this.lastSnapshot) {
      this.applySnapshot(this.lastSnapshot);
    }
  }

  public applySnapshot(snapshot: BuildingSnapshot): void {
    this.lastSnapshot = snapshot;

    const counts = new Int32Array(VARIANT_COUNT);
    const nextKnown = new Map<number, number>();
    this.animating.length = 0;
    let warnCount = 0;

    for (let i = 0; i < snapshot.highWater; i++) {
      if (snapshot.active[i] === 0) continue;

      const zType = snapshot.zone[i]!;
      const lvl = Math.max(1, Math.min(3, snapshot.level[i]!));
      const style = snapshot.style[i]! & 1;
      const variant = (zType - 1) * 6 + (lvl - 1) * 2 + style;
      if (variant < 0 || variant >= VARIANT_COUNT) continue;

      const instIdx = counts[variant]!;
      if (instIdx >= MAX_PER_VARIANT) continue;
      counts[variant] = instIdx + 1;

      const tx = snapshot.tileX[i]!;
      const ty = snapshot.tileY[i]!;
      const lotSize = snapshot.size[i]!;
      const rotY = snapshot.rotation[i]! * (Math.PI * 0.5);
      const isAbandoned = snapshot.abandoned[i] === 1;
      const isUnpowered = snapshot.powered[i] === 0;
      const isUnwatered = snapshot.watered[i] === 0;
      const spawnTick = snapshot.spawnTick[i]!;

      const wx = -HALF_MAP + (tx + lotSize * 0.5) * TILE_SIZE;
      const wz = -HALF_MAP + (ty + lotSize * 0.5) * TILE_SIZE;
      const wy = this.sampleLotHeight(tx, ty, lotSize);

      const prevSpawnTick = this.knownSpawnTicks.get(i);
      const isNewOrUpgraded = prevSpawnTick === undefined || prevSpawnTick !== spawnTick;
      nextKnown.set(i, spawnTick);

      const scaleXZ = lotSize;
      const scaleY = lotSize === 2 ? 1.28 : 1.0;

      if (isNewOrUpgraded) {
        this.dummy.position.set(wx, wy, wz);
        this.dummy.rotation.set(0, rotY, 0);
        this.dummy.scale.set(scaleXZ * 0.05, scaleY * 0.05, scaleXZ * 0.05);
        this.dummy.updateMatrix();
        this.meshes[variant]!.setMatrixAt(instIdx, this.dummy.matrix);
        this.animating.push({
          variant,
          instanceIdx: instIdx,
          wx,
          wy,
          wz,
          rotY,
          lotScale: lotSize,
          elapsed: 0,
        });
      } else {
        this.dummy.position.set(wx, wy, wz);
        this.dummy.rotation.set(0, rotY, 0);
        this.dummy.scale.set(scaleXZ, scaleY, scaleXZ);
        this.dummy.updateMatrix();
        this.meshes[variant]!.setMatrixAt(instIdx, this.dummy.matrix);
      }

      const palette = PALETTES[zType] ?? PALETTES[ZoneType.Residential]!;
      const baseColor = palette[snapshot.colorIdx[i]! % palette.length]!;
      this.scratchColor.copy(baseColor);
      if (isAbandoned || isUnpowered) {
        this.scratchColor.multiplyScalar(0.32);
      }
      if ((isAbandoned || isUnpowered || isUnwatered) && warnCount < MAX_PER_VARIANT) {
        this.dummy.position.set(wx, wy + (lvl * 0.95 + 1.1) * scaleY, wz);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1.35, 1);
        this.dummy.updateMatrix();
        this.warningMesh.setMatrixAt(warnCount, this.dummy.matrix);
        warnCount++;
      }
      this.meshes[variant]!.setColorAt(instIdx, this.scratchColor);
    }

    this.knownSpawnTicks.clear();
    for (const [id, st] of nextKnown) {
      this.knownSpawnTicks.set(id, st);
    }

    this.warningMesh.count = warnCount;
    this.warningMesh.visible = warnCount > 0;
    this.warningMesh.instanceMatrix.needsUpdate = true;

    for (let v = 0; v < VARIANT_COUNT; v++) {
      const mesh = this.meshes[v]!;
      mesh.count = counts[v]!;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private sampleLotHeight(tx: number, ty: number, lotSize: number): number {
    if (!this.world) return 0;
    let sum = 0;
    let count = 0;
    for (let dy = 0; dy < lotSize; dy++) {
      for (let dx = 0; dx < lotSize; dx++) {
        const x = Math.min(this.world.width - 1, tx + dx);
        const y = Math.min(this.world.height - 1, ty + dy);
        sum += this.world.terrainHeight[y * this.world.width + x]!;
        count++;
      }
    }
    return count > 0 ? Math.max(sum / count, this.world.waterLevel) : 0;
  }

  public update(dt: number): void {
    if (this.animating.length === 0) return;

    const dirtyVariants = new Uint8Array(VARIANT_COUNT);
    for (let i = this.animating.length - 1; i >= 0; i--) {
      const entry = this.animating[i]!;
      entry.elapsed += dt;
      const t = Math.min(1, entry.elapsed / SPAWN_ANIM_DURATION);
      const ease = 1 - (1 - t) * (1 - t) * (1 - t);
      const sXZ = entry.lotScale * (0.05 + 0.95 * ease);
      const sY = (entry.lotScale === 2 ? 1.28 : 1.0) * (0.05 + 0.95 * ease);

      this.dummy.position.set(entry.wx, entry.wy, entry.wz);
      this.dummy.rotation.set(0, entry.rotY, 0);
      this.dummy.scale.set(sXZ, sY, sXZ);
      this.dummy.updateMatrix();

      this.meshes[entry.variant]!.setMatrixAt(entry.instanceIdx, this.dummy.matrix);
      dirtyVariants[entry.variant] = 1;

      if (t >= 1) {
        this.animating.splice(i, 1);
      }
    }

    for (let v = 0; v < VARIANT_COUNT; v++) {
      if (dirtyVariants[v] === 1) {
        this.meshes[v]!.instanceMatrix.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    for (let v = 0; v < this.meshes.length; v++) {
      this.meshes[v]!.geometry.dispose();
    }
    this.warningMesh.geometry.dispose();
    this.warningMaterial.dispose();
    this.material.dispose();
  }
}
