import * as THREE from 'three';
import { CHUNK_SIZE, MAP_SIZE, TILE_SIZE } from '../core/constants';
import { TileFlag, TileType, type WorldData } from '../data/world';

const CHUNKS_PER_AXIS = MAP_SIZE / CHUNK_SIZE; // 16 for 256x256
const HALF_MAP = (MAP_SIZE * TILE_SIZE) * 0.5;
const MAX_TREES = 8192;

interface TerrainChunk {
  cx: number;
  cy: number;
  dirty: boolean;
  mesh: THREE.Mesh;
}

const COLOR_SAND = new THREE.Color(0xe6d39c);
const COLOR_GRASS_A = new THREE.Color(0x6db356);
const COLOR_GRASS_B = new THREE.Color(0x5da349);
const COLOR_ROCK = new THREE.Color(0x8a8f94);
const COLOR_RIVERBED = new THREE.Color(0x8e8468);

const TREE_GREENS = [
  new THREE.Color(0x3a7d3b),
  new THREE.Color(0x478f42),
  new THREE.Color(0x2e6b32),
  new THREE.Color(0x52994a),
];

export class TerrainRenderer {
  public readonly terrainGroup = new THREE.Group();
  private readonly chunks: TerrainChunk[] = [];
  private readonly terrainMaterial: THREE.MeshStandardMaterial;
  private readonly waterMesh: THREE.Mesh;
  private readonly trunkMesh: THREE.InstancedMesh;
  private readonly canopyMesh: THREE.InstancedMesh;

  // Scratch objects reused during rebuilds (zero per-frame allocations)
  private readonly dummyObj = new THREE.Object3D();
  private readonly scratchColor = new THREE.Color();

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
        this.chunks.push({ cx, cy, dirty: true, mesh });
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
  }

  public markAllDirty(): void {
    for (let i = 0; i < this.chunks.length; i++) {
      this.chunks[i]!.dirty = true;
    }
  }

  public rebuildFromWorld(world: WorldData): void {
    this.waterMesh.position.y = world.waterLevel;
    this.markAllDirty();
    this.rebuildDirtyChunks(world);
    this.rebuildTrees(world);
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

        // Pick base vertex color for this tile
        if (type === TileType.Water) {
          this.scratchColor.copy(COLOR_RIVERBED);
        } else if (type === TileType.Sand) {
          this.scratchColor.copy(COLOR_SAND);
        } else if (type === TileType.Rock) {
          this.scratchColor.copy(COLOR_ROCK);
          const shade = THREE.MathUtils.clamp(0.92 + (tileH - 3.7) * 0.04, 0.88, 1.12);
          this.scratchColor.multiplyScalar(shade);
        } else {
          const checker = (tx + ty) & 1;
          this.scratchColor.copy(checker === 0 ? COLOR_GRASS_A : COLOR_GRASS_B);
          const shade = THREE.MathUtils.clamp(0.94 + tileH * 0.025, 0.9, 1.08);
          this.scratchColor.multiplyScalar(shade);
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
    let count = 0;

    for (let y = 0; y < height && count < MAX_TREES; y++) {
      for (let x = 0; x < width && count < MAX_TREES; x++) {
        const idx = y * width + x;
        if ((flags[idx]! & TileFlag.HasTree) === 0) continue;

        const h = terrainHeight[idx]!;
        // Deterministic jitter per tile so trees don't look grid-locked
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
        this.trunkMesh.setMatrixAt(count, this.dummyObj.matrix);

        // Canopy
        this.dummyObj.position.set(wx, h + 1.18 * scale, wz);
        this.dummyObj.updateMatrix();
        this.canopyMesh.setMatrixAt(count, this.dummyObj.matrix);
        this.canopyMesh.setColorAt(count, TREE_GREENS[hash % TREE_GREENS.length]!);

        count += 1;
      }
    }

    this.trunkMesh.count = count;
    this.canopyMesh.count = count;
    this.trunkMesh.instanceMatrix.needsUpdate = true;
    this.canopyMesh.instanceMatrix.needsUpdate = true;
    if (this.canopyMesh.instanceColor) {
      this.canopyMesh.instanceColor.needsUpdate = true;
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
  }
}
