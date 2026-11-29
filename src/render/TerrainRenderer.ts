import * as THREE from 'three';
import { CHUNK_SIZE, MAP_SIZE, TILE_SIZE } from '../core/constants';
import {
  isZoneHighDensity,
  TileFlag,
  TileType,
  unpackZoneType,
  ZoneType,
  type WorldData,
} from '../data/world';

const CHUNKS_PER_AXIS = MAP_SIZE / CHUNK_SIZE; // 16 for 256x256
const HALF_MAP = (MAP_SIZE * TILE_SIZE) * 0.5;
const MAX_TREES = 8192;

interface TerrainChunk {
  cx: number;
  cy: number;
  dirty: boolean;
  signature: number;
  mesh: THREE.Mesh;
}

const COLOR_SAND = new THREE.Color(0xe9d8a6);
const COLOR_GRASS_A = new THREE.Color(0x6ab04c);
const COLOR_GRASS_B = new THREE.Color(0x5ca342);
const COLOR_GRASS_HIGH = new THREE.Color(0x78b856);
const COLOR_ROCK = new THREE.Color(0x888d94);
const COLOR_CLIFF = new THREE.Color(0x737880);
const COLOR_RIVERBED = new THREE.Color(0x6b705c);

const COLOR_ZONE_RES = new THREE.Color(0x22c55e);
const COLOR_ZONE_COM = new THREE.Color(0x3b82f6);
const COLOR_ZONE_IND = new THREE.Color(0xeab308);

const COLOR_POWER_ON = new THREE.Color(0xfacc15);
const COLOR_POWER_OFF = new THREE.Color(0x1e293b);
const COLOR_WATER_ON = new THREE.Color(0x38bdf8);
const COLOR_WATER_OFF = new THREE.Color(0x332b24);

export type MapOverlayMode = 'none' | 'power' | 'water';

const TREE_GREENS = [
  new THREE.Color(0x3a7d3b),
  new THREE.Color(0x478f42),
  new THREE.Color(0x2e6b32),
  new THREE.Color(0x52994a),
  new THREE.Color(0x65a34e),
];

export class TerrainRenderer {
  public readonly terrainGroup = new THREE.Group();
  private readonly chunks: TerrainChunk[] = [];
  private readonly terrainMaterial: THREE.MeshStandardMaterial;
  private readonly waterMesh: THREE.Mesh;
  private readonly trunkMesh: THREE.InstancedMesh;
  private readonly canopyMesh: THREE.InstancedMesh;
  private readonly broadleafMesh: THREE.InstancedMesh;

  // Scratch objects reused during rebuilds (zero per-frame allocations)
  private readonly dummyObj = new THREE.Object3D();
  private readonly scratchColor = new THREE.Color();
  private overlayMode: MapOverlayMode = 'none';
  private lastWorld: WorldData | null = null;

  constructor(scene: THREE.Scene) {
    this.terrainGroup.name = 'TerrainChunks';
    scene.add(this.terrainGroup);

    this.terrainMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.92,
      metalness: 0.0,
    });

    for (let cy = 0; cy < CHUNKS_PER_AXIS; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_AXIS; cx++) {
        const geometry = new THREE.BufferGeometry();
        const mesh = new THREE.Mesh(geometry, this.terrainMaterial);
        mesh.name = `Chunk_${cx}_${cy}`;
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        this.terrainGroup.add(mesh);
        this.chunks.push({ cx, cy, dirty: true, signature: -1, mesh });
      }
    }

    // Separate flat transparent water plane (1 draw call)
    const waterGeo = new THREE.PlaneGeometry(MAP_SIZE * TILE_SIZE, MAP_SIZE * TILE_SIZE);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x3b9cd9,
      transparent: true,
      opacity: 0.78,
      roughness: 0.22,
      metalness: 0.08,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.name = 'WaterPlane';
    this.waterMesh.receiveShadow = true;
    scene.add(this.waterMesh);

    // Instanced low-poly trees (2 draw calls total: trunks + canopies)
    const trunkGeo = new THREE.CylinderGeometry(0.09, 0.14, 0.65, 5);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x6b4c35,
      flatShading: true,
      roughness: 0.95,
    });
    this.trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, MAX_TREES);
    this.trunkMesh.name = 'TreeTrunks';
    this.trunkMesh.castShadow = true;
    this.trunkMesh.receiveShadow = true;
    this.trunkMesh.count = 0;
    scene.add(this.trunkMesh);

    const canopyGeo = new THREE.ConeGeometry(0.55, 1.45, 6);
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      flatShading: true,
      roughness: 0.88,
    });
    this.canopyMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, MAX_TREES);
    this.canopyMesh.name = 'TreeCanopies';
    this.canopyMesh.castShadow = true;
    this.canopyMesh.receiveShadow = true;
    this.canopyMesh.count = 0;
    scene.add(this.canopyMesh);

    const broadGeo = new THREE.DodecahedronGeometry(0.48, 0);
    this.broadleafMesh = new THREE.InstancedMesh(broadGeo, canopyMat, MAX_TREES);
    this.broadleafMesh.name = 'TreeBroadleaf';
    this.broadleafMesh.castShadow = true;
    this.broadleafMesh.receiveShadow = true;
    this.broadleafMesh.count = 0;
    scene.add(this.broadleafMesh);
  }

  public markAllDirty(): void {
    for (let i = 0; i < this.chunks.length; i++) {
      this.chunks[i]!.dirty = true;
    }
  }

  public setOverlayMode(mode: MapOverlayMode): void {
    if (this.overlayMode === mode) return;
    this.overlayMode = mode;
    if (this.lastWorld) {
      this.rebuildFromWorld(this.lastWorld);
    }
  }

  public rebuildFromWorld(world: WorldData): void {
    this.lastWorld = world;
    this.waterMesh.position.y = world.waterLevel;
    this.markDirtyFromChanges(world);
    this.rebuildDirtyChunks(world);
    this.rebuildTrees(world);
  }

  private markDirtyFromChanges(world: WorldData): void {
    const modeTag = this.overlayMode === 'power' ? 1 : this.overlayMode === 'water' ? 2 : 0;
    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i]!;
      const startX = chunk.cx * CHUNK_SIZE;
      const startY = chunk.cy * CHUNK_SIZE;
      let sig = (world.seed ^ (modeTag * 999983)) | 0;

      // Include 1-tile border in signature so corner height stitching stays exact
      const minX = Math.max(0, startX - 1);
      const maxX = Math.min(world.width - 1, startX + CHUNK_SIZE);
      const minY = Math.max(0, startY - 1);
      const maxY = Math.min(world.height - 1, startY + CHUNK_SIZE);

      for (let ty = minY; ty <= maxY; ty++) {
        const row = ty * world.width;
        for (let tx = minX; tx <= maxX; tx++) {
          const idx = row + tx;
          const hq = Math.round(world.terrainHeight[idx]! * 100);
          const utilBit = this.overlayMode === 'power'
            ? world.powerGrid[idx]!
            : this.overlayMode === 'water'
              ? world.waterGrid[idx]!
              : 0;
          sig = (sig * 31 + hq + world.zone[idx]! * 131 + world.tileType[idx]! * 17 + utilBit * 53) | 0;
        }
      }

      if (sig !== chunk.signature) {
        chunk.signature = sig;
        chunk.dirty = true;
      }
    }
  }

  public rebuildDirtyChunks(world: WorldData): void {
    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i]!;
      if (!chunk.dirty) continue;
      this.buildChunkGeometry(chunk, world);
      chunk.dirty = false;
    }
  }

  private sampleCornerHeight(world: WorldData, vx: number, vy: number): number {
    const { width, height, terrainHeight } = world;
    let sum = 0;
    let count = 0;

    for (let dy = -1; dy <= 0; dy++) {
      for (let dx = -1; dx <= 0; dx++) {
        const tx = vx + dx;
        const ty = vy + dy;
        if (tx >= 0 && tx < width && ty >= 0 && ty < height) {
          sum += terrainHeight[ty * width + tx]!;
          count += 1;
        }
      }
    }

    return count > 0 ? sum / count : 0;
  }

  private buildChunkGeometry(chunk: TerrainChunk, world: WorldData): void {
    const startX = chunk.cx * CHUNK_SIZE;
    const startY = chunk.cy * CHUNK_SIZE;
    const tileCount = CHUNK_SIZE * CHUNK_SIZE;
    const vertexCount = tileCount * 6;

    const positions = new Float32Array(vertexCount * 3);
    const colors = new Float32Array(vertexCount * 3);

    let pIdx = 0;
    let cIdx = 0;

    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      const ty = startY + ly;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const tx = startX + lx;
        const idx = ty * world.width + tx;
        const type = world.tileType[idx]!;
        const tileH = world.terrainHeight[idx]!;

        const h00 = this.sampleCornerHeight(world, tx, ty);
        const h10 = this.sampleCornerHeight(world, tx + 1, ty);
        const h01 = this.sampleCornerHeight(world, tx, ty + 1);
        const h11 = this.sampleCornerHeight(world, tx + 1, ty + 1);

        const x0 = -HALF_MAP + tx * TILE_SIZE;
        const x1 = x0 + TILE_SIZE;
        const z0 = -HALF_MAP + ty * TILE_SIZE;
        const z1 = z0 + TILE_SIZE;

        const maxCorner = Math.max(h00, h10, h01, h11);
        const minCorner = Math.min(h00, h10, h01, h11);
        const slope = maxCorner - minCorner;

        // Pick base vertex color for this tile (including steep cliff rock shading)
        if (type === TileType.Water) {
          this.scratchColor.copy(COLOR_RIVERBED);
          const depthShade = THREE.MathUtils.clamp(1.0 + tileH * 0.12, 0.55, 1.0);
          this.scratchColor.multiplyScalar(depthShade);
        } else if (slope > 0.62) {
          this.scratchColor.copy(COLOR_CLIFF);
        } else if (type === TileType.Sand) {
          this.scratchColor.copy(COLOR_SAND);
        } else if (type === TileType.Rock) {
          this.scratchColor.copy(COLOR_ROCK);
          const shade = THREE.MathUtils.clamp(0.92 + (tileH - 3.7) * 0.04, 0.88, 1.12);
          this.scratchColor.multiplyScalar(shade);
        } else {
          const checker = (tx + ty) & 1;
          this.scratchColor.copy(checker === 0 ? COLOR_GRASS_A : COLOR_GRASS_B);
          if (tileH > 2.4) {
            this.scratchColor.lerp(COLOR_GRASS_HIGH, 0.35);
          }
          const shade = THREE.MathUtils.clamp(0.95 + tileH * 0.02, 0.92, 1.08);
          this.scratchColor.multiplyScalar(shade);
        }

        // Overlay zone or utility color if active
        if (this.overlayMode === 'power' && type !== TileType.Water) {
          this.scratchColor.lerp(
            world.powerGrid[idx] === 1 ? COLOR_POWER_ON : COLOR_POWER_OFF,
            0.72,
          );
        } else if (this.overlayMode === 'water' && type !== TileType.Water) {
          this.scratchColor.lerp(
            world.waterGrid[idx] === 1 ? COLOR_WATER_ON : COLOR_WATER_OFF,
            0.72,
          );
        } else {
          const packedZone = world.zone[idx]!;
          if (packedZone !== 0) {
            const zType = unpackZoneType(packedZone);
            const high = isZoneHighDensity(packedZone);
            const blend = high ? 0.62 : 0.42;
            if (zType === ZoneType.Residential) {
              this.scratchColor.lerp(COLOR_ZONE_RES, blend);
            } else if (zType === ZoneType.Commercial) {
              this.scratchColor.lerp(COLOR_ZONE_COM, blend);
            } else if (zType === ZoneType.Industrial) {
              this.scratchColor.lerp(COLOR_ZONE_IND, blend);
            }
          }
        }

        // Triangle 1: (0,0) -> (0,1) -> (1,0)
        positions[pIdx++] = x0; positions[pIdx++] = h00; positions[pIdx++] = z0;
        positions[pIdx++] = x0; positions[pIdx++] = h01; positions[pIdx++] = z1;
        positions[pIdx++] = x1; positions[pIdx++] = h10; positions[pIdx++] = z0;

        // Triangle 2: (1,0) -> (0,1) -> (1,1)
        positions[pIdx++] = x1; positions[pIdx++] = h10; positions[pIdx++] = z0;
        positions[pIdx++] = x0; positions[pIdx++] = h01; positions[pIdx++] = z1;
        positions[pIdx++] = x1; positions[pIdx++] = h11; positions[pIdx++] = z1;

        for (let v = 0; v < 6; v++) {
          colors[cIdx++] = this.scratchColor.r;
          colors[cIdx++] = this.scratchColor.g;
          colors[cIdx++] = this.scratchColor.b;
        }
      }
    }

    const oldGeo = chunk.mesh.geometry;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    chunk.mesh.geometry = geometry;
    oldGeo.dispose();
  }

  private rebuildTrees(world: WorldData): void {
    const { width, height, flags, terrainHeight } = world;
    let trunkCount = 0;
    let coneCount = 0;
    let broadCount = 0;

    for (let y = 0; y < height && trunkCount < MAX_TREES; y++) {
      for (let x = 0; x < width && trunkCount < MAX_TREES; x++) {
        const idx = y * width + x;
        if ((flags[idx]! & TileFlag.HasTree) === 0) continue;

        const h = terrainHeight[idx]!;
        const hash = ((x * 73856093) ^ (y * 19349663) ^ (world.seed * 83492791)) >>> 0;
        const jx = ((hash & 0xff) / 255 - 0.5) * 0.45;
        const jz = (((hash >>> 8) & 0xff) / 255 - 0.5) * 0.45;
        const scale = 0.72 + (((hash >>> 16) & 0xff) / 255) * 0.55;
        const rotY = (((hash >>> 24) & 0xff) / 255) * Math.PI * 2;

        const wx = -HALF_MAP + (x + 0.5 + jx) * TILE_SIZE;
        const wz = -HALF_MAP + (y + 0.5 + jz) * TILE_SIZE;

        // Trunk
        this.dummyObj.position.set(wx, h + 0.32 * scale, wz);
        this.dummyObj.rotation.set(0, rotY, 0);
        this.dummyObj.scale.set(scale, scale, scale);
        this.dummyObj.updateMatrix();
        this.trunkMesh.setMatrixAt(trunkCount, this.dummyObj.matrix);
        trunkCount++;

        const color = TREE_GREENS[hash % TREE_GREENS.length]!;
        if ((hash & 3) === 0) {
          // Rounded deciduous broadleaf tree
          this.dummyObj.position.set(wx, h + 0.92 * scale, wz);
          this.dummyObj.scale.set(scale * 1.05, scale * 0.95, scale * 1.05);
          this.dummyObj.updateMatrix();
          this.broadleafMesh.setMatrixAt(broadCount, this.dummyObj.matrix);
          this.broadleafMesh.setColorAt(broadCount, color);
          broadCount++;
        } else {
          // Conifer pine tree
          this.dummyObj.position.set(wx, h + 1.18 * scale, wz);
          this.dummyObj.updateMatrix();
          this.canopyMesh.setMatrixAt(coneCount, this.dummyObj.matrix);
          this.canopyMesh.setColorAt(coneCount, color);
          coneCount++;
        }
      }
    }

    this.trunkMesh.count = trunkCount;
    this.canopyMesh.count = coneCount;
    this.broadleafMesh.count = broadCount;
    this.trunkMesh.instanceMatrix.needsUpdate = true;
    this.canopyMesh.instanceMatrix.needsUpdate = true;
    this.broadleafMesh.instanceMatrix.needsUpdate = true;
    if (this.canopyMesh.instanceColor) {
      this.canopyMesh.instanceColor.needsUpdate = true;
    }
    if (this.broadleafMesh.instanceColor) {
      this.broadleafMesh.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.chunks.length; i++) {
      this.chunks[i]!.mesh.geometry.dispose();
    }
    this.terrainMaterial.dispose();
    this.waterMesh.geometry.dispose();
    (this.waterMesh.material as THREE.Material).dispose();
    this.trunkMesh.geometry.dispose();
    (this.trunkMesh.material as THREE.Material).dispose();
    this.canopyMesh.geometry.dispose();
    (this.canopyMesh.material as THREE.Material).dispose();
    this.broadleafMesh.geometry.dispose();
  }
}
