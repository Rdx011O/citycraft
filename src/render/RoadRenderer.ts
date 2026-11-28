import * as THREE from 'three';
import { CHUNK_SIZE, MAP_SIZE, TILE_SIZE } from '../core/constants';
import { getRoadSpec, RoadType } from '../data/roadTypes';
import type { WorldData } from '../data/world';
import type { RoadGraphSnapshot } from '../sim/roadGraph';

const CHUNKS_PER_AXIS = MAP_SIZE / CHUNK_SIZE;
const TOTAL_CHUNKS = CHUNKS_PER_AXIS * CHUNKS_PER_AXIS;
const HALF_MAP = (MAP_SIZE * TILE_SIZE) * 0.5;
const SAMPLE_STEP = 0.5;

interface RoadChunk {
  cx: number;
  cy: number;
  dirty: boolean;
  signature: number;
  mesh: THREE.Mesh;
}

function createRoadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Asphalt base
    ctx.fillStyle = '#3b424c';
    ctx.fillRect(0, 0, 64, 128);

    // Subtle curbs on left and right edges
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 0, 6, 128);
    ctx.fillRect(58, 0, 6, 128);

    // Subtle edge lines
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(7, 0, 2, 128);
    ctx.fillRect(55, 0, 2, 128);

    // Dashed center line
    ctx.fillStyle = '#fde047';
    ctx.fillRect(30, 12, 4, 44);
    ctx.fillRect(30, 76, 4, 44);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class RoadRenderer {
  private readonly group = new THREE.Group();
  private readonly chunks: RoadChunk[] = [];
  private readonly roadTexture: THREE.CanvasTexture;
  private readonly material: THREE.MeshStandardMaterial;

  private world: WorldData | null = null;
  private snapshot: RoadGraphSnapshot | null = null;

  // Per-chunk edge & node lists reused during rebuilds
  private readonly chunkEdges: number[][] = Array.from({ length: TOTAL_CHUNKS }, () => []);
  private readonly chunkNodes: number[][] = Array.from({ length: TOTAL_CHUNKS }, () => []);

  constructor(scene: THREE.Scene) {
    this.group.name = 'RoadChunks';
    scene.add(this.group);

    this.roadTexture = createRoadTexture();
    this.material = new THREE.MeshStandardMaterial({
      map: this.roadTexture,
      vertexColors: true,
      flatShading: true,
      roughness: 0.88,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    for (let cy = 0; cy < CHUNKS_PER_AXIS; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_AXIS; cx++) {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
        mesh.name = `RoadChunk_${cx}_${cy}`;
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.visible = false;
        this.group.add(mesh);
        this.chunks.push({ cx, cy, dirty: false, signature: 0, mesh });
      }
    }
  }

  public setWorld(world: WorldData): void {
    this.world = world;
    for (let i = 0; i < this.chunks.length; i++) {
      this.chunks[i]!.dirty = true;
    }
    if (this.snapshot) {
      this.rebuildDirtyChunks();
    }
  }

  public setRoadGraphSnapshot(snapshot: RoadGraphSnapshot): void {
    this.snapshot = snapshot;
    this.assignEntitiesToChunks(snapshot);
    this.rebuildDirtyChunks();
  }

  private assignEntitiesToChunks(snapshot: RoadGraphSnapshot): void {
    for (let i = 0; i < TOTAL_CHUNKS; i++) {
      this.chunkEdges[i]!.length = 0;
      this.chunkNodes[i]!.length = 0;
    }

    const { nodeActive, nodeX, nodeY, edgeActive, edgeA, edgeB } = snapshot;

    // Assign active nodes to their owning chunk
    for (let n = 0; n < nodeActive.length; n++) {
      if (nodeActive[n] === 0) continue;
      const cx = THREE.MathUtils.clamp(Math.floor(nodeX[n]! / CHUNK_SIZE), 0, CHUNKS_PER_AXIS - 1);
      const cy = THREE.MathUtils.clamp(Math.floor(nodeY[n]! / CHUNK_SIZE), 0, CHUNKS_PER_AXIS - 1);
      this.chunkNodes[cy * CHUNKS_PER_AXIS + cx]!.push(n);
    }

    // Assign active edges to every chunk their bounding box overlaps
    for (let e = 0; e < edgeActive.length; e++) {
      if (edgeActive[e] === 0) continue;
      const a = edgeA[e]!;
      const b = edgeB[e]!;
      const minX = Math.min(nodeX[a]!, nodeX[b]!);
      const maxX = Math.max(nodeX[a]!, nodeX[b]!);
      const minY = Math.min(nodeY[a]!, nodeY[b]!);
      const maxY = Math.max(nodeY[a]!, nodeY[b]!);

      const cMinX = THREE.MathUtils.clamp(Math.floor((minX - 1) / CHUNK_SIZE), 0, CHUNKS_PER_AXIS - 1);
      const cMaxX = THREE.MathUtils.clamp(Math.floor((maxX + 1) / CHUNK_SIZE), 0, CHUNKS_PER_AXIS - 1);
      const cMinY = THREE.MathUtils.clamp(Math.floor((minY - 1) / CHUNK_SIZE), 0, CHUNKS_PER_AXIS - 1);
      const cMaxY = THREE.MathUtils.clamp(Math.floor((maxY + 1) / CHUNK_SIZE), 0, CHUNKS_PER_AXIS - 1);

      for (let cy = cMinY; cy <= cMaxY; cy++) {
        for (let cx = cMinX; cx <= cMaxX; cx++) {
          this.chunkEdges[cy * CHUNKS_PER_AXIS + cx]!.push(e);
        }
      }
    }

    // Compute lightweight signature per chunk to mark only changed chunks dirty
    for (let i = 0; i < TOTAL_CHUNKS; i++) {
      const edges = this.chunkEdges[i]!;
      const nodes = this.chunkNodes[i]!;
      let sig = (edges.length * 73856093) ^ (nodes.length * 19349663);
      for (let k = 0; k < edges.length; k++) {
        const eid = edges[k]!;
        sig = (sig * 31 + eid + snapshot.edgeType[eid]! * 97) | 0;
      }
      for (let k = 0; k < nodes.length; k++) {
        sig = (sig * 31 + nodes[k]!) | 0;
      }

      const chunk = this.chunks[i]!;
      if (sig !== chunk.signature) {
        chunk.signature = sig;
        chunk.dirty = true;
      }
    }
  }

  private sampleTerrainHeight(x: number, y: number): number {
    if (!this.world) return 0;
    const { width, height, terrainHeight, waterLevel } = this.world;
    const fx = THREE.MathUtils.clamp(x - 0.5, 0, width - 1);
    const fy = THREE.MathUtils.clamp(y - 0.5, 0, height - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(x0 + 1, width - 1);
    const y1 = Math.min(y0 + 1, height - 1);
    const tx = fx - x0;
    const ty = fy - y0;

    const h00 = terrainHeight[y0 * width + x0]!;
    const h10 = terrainHeight[y0 * width + x1]!;
    const h01 = terrainHeight[y1 * width + x0]!;
    const h11 = terrainHeight[y1 * width + x1]!;

    const hx0 = h00 + (h10 - h00) * tx;
    const hx1 = h01 + (h11 - h01) * tx;
    return Math.max(hx0 + (hx1 - hx0) * ty, waterLevel);
  }

  private rebuildDirtyChunks(): void {
    if (!this.snapshot) return;

    for (let i = 0; i < TOTAL_CHUNKS; i++) {
      const chunk = this.chunks[i]!;
      if (!chunk.dirty) continue;
      chunk.dirty = false;
      this.buildChunk(chunk, this.chunkEdges[i]!, this.chunkNodes[i]!, this.snapshot);
    }
  }

  private buildChunk(
    chunk: RoadChunk,
    edges: number[],
    nodes: number[],
    snapshot: RoadGraphSnapshot,
  ): void {
    if (edges.length === 0 && nodes.length === 0) {
      chunk.mesh.visible = false;
      return;
    }

    const pos: number[] = [];
    const uvs: number[] = [];
    const col: number[] = [];

    const { nodeX, nodeY, edgeA, edgeB, edgeType, edgeActive } = snapshot;

    // 1. Build road strips for edges whose midpoint or span falls in this chunk.
    // To avoid duplicating an edge across multiple chunks, each edge is owned by
    // the chunk containing its midpoint.
    for (let i = 0; i < edges.length; i++) {
      const eid = edges[i]!;
      const a = edgeA[eid]!;
      const b = edgeB[eid]!;
      const ax = nodeX[a]!;
      const ay = nodeY[a]!;
      const bx = nodeX[b]!;
      const by = nodeY[b]!;

      const midCx = THREE.MathUtils.clamp(Math.floor(((ax + bx) * 0.5) / CHUNK_SIZE), 0, CHUNKS_PER_AXIS - 1);
      const midCy = THREE.MathUtils.clamp(Math.floor(((ay + by) * 0.5) / CHUNK_SIZE), 0, CHUNKS_PER_AXIS - 1);
      if (midCx !== chunk.cx || midCy !== chunk.cy) continue;

      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (len < 1e-4) continue;

      const spec = getRoadSpec(edgeType[eid]!);
      const halfW = spec.width * 0.5;
      const nx = (-dy / len) * halfW;
      const ny = (dx / len) * halfW;

      // Tint slightly by road type
      let r = 1.0;
      let g = 1.0;
      let bl = 1.0;
      if (spec.id === RoadType.Avenue) {
        r = 0.92; g = 0.95; bl = 1.0;
      } else if (spec.id === RoadType.Highway) {
        r = 0.82; g = 0.84; bl = 0.88;
      }

      const steps = Math.max(1, Math.ceil(len / SAMPLE_STEP));
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const p0x = ax + dx * t0;
        const p0y = ay + dy * t0;
        const p1x = ax + dx * t1;
        const p1y = ay + dy * t1;

        const h0 = this.sampleTerrainHeight(p0x, p0y) + 0.08;
        const h1 = this.sampleTerrainHeight(p1x, p1y) + 0.08;

        const v0 = t0 * len * 0.5;
        const v1 = t1 * len * 0.5;

        const x0L = -HALF_MAP + (p0x - nx) * TILE_SIZE;
        const z0L = -HALF_MAP + (p0y - ny) * TILE_SIZE;
        const x0R = -HALF_MAP + (p0x + nx) * TILE_SIZE;
        const z0R = -HALF_MAP + (p0y + ny) * TILE_SIZE;

        const x1L = -HALF_MAP + (p1x - nx) * TILE_SIZE;
        const z1L = -HALF_MAP + (p1y - ny) * TILE_SIZE;
        const x1R = -HALF_MAP + (p1x + nx) * TILE_SIZE;
        const z1R = -HALF_MAP + (p1y + ny) * TILE_SIZE;

        // Triangle 1 (CCW upward +Y normal)
        pos.push(x0L, h0, z0L, x0R, h0, z0R, x1L, h1, z1L);
        uvs.push(0, v0, 1, v0, 0, v1);
        // Triangle 2 (CCW upward +Y normal)
        pos.push(x0R, h0, z0R, x1R, h1, z1R, x1L, h1, z1L);
        uvs.push(1, v0, 1, v1, 0, v1);

        for (let k = 0; k < 6; k++) {
          col.push(r, g, bl);
        }
      }
    }

    // 2. Build intersection patches at nodes owned by this chunk
    const PATCH_SIDES = 10;
    for (let i = 0; i < nodes.length; i++) {
      const nid = nodes[i]!;
      let maxHalfW = 0;
      for (let e = 0; e < edgeActive.length; e++) {
        if (edgeActive[e] === 0) continue;
        if (edgeA[e] === nid || edgeB[e] === nid) {
          const w = getRoadSpec(edgeType[e]!).width * 0.5;
          if (w > maxHalfW) maxHalfW = w;
        }
      }
      if (maxHalfW <= 0) continue;

      const nx = nodeX[nid]!;
      const ny = nodeY[nid]!;
      const cx = -HALF_MAP + nx * TILE_SIZE;
      const cz = -HALF_MAP + ny * TILE_SIZE;
      const cy = this.sampleTerrainHeight(nx, ny) + 0.068;
      const radius = maxHalfW * 0.96;

      for (let s = 0; s < PATCH_SIDES; s++) {
        const a0 = (s / PATCH_SIDES) * Math.PI * 2;
        const a1 = ((s + 1) / PATCH_SIDES) * Math.PI * 2;

        pos.push(
          cx, cy, cz,
          cx + Math.cos(a1) * radius, cy, cz + Math.sin(a1) * radius,
          cx + Math.cos(a0) * radius, cy, cz + Math.sin(a0) * radius,
        );
        // Sample solid asphalt region of texture (u=0.25, v=0.05)
        uvs.push(0.25, 0.05, 0.25, 0.05, 0.25, 0.05);
        for (let k = 0; k < 3; k++) {
          col.push(0.95, 0.95, 0.95);
        }
      }
    }

    if (pos.length === 0) {
      chunk.mesh.visible = false;
      return;
    }

    const oldGeo = chunk.mesh.geometry;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    chunk.mesh.geometry = geometry;
    chunk.mesh.visible = true;
    oldGeo.dispose();
  }

  public dispose(): void {
    for (let i = 0; i < this.chunks.length; i++) {
      this.chunks[i]!.mesh.geometry.dispose();
    }
    this.roadTexture.dispose();
    this.material.dispose();
  }
}
