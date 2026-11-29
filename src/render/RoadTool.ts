import * as THREE from 'three';
import {
  MAP_SIZE,
  MAX_ROAD_SLOPE,
  TILE_SIZE,
} from '../core/constants';
import { getRoadSpec, RoadType } from '../data/roadTypes';
import { isTileBuildable, type WorldData } from '../data/world';
import type { RoadGraphSnapshot } from '../sim/roadGraph';

const HALF_MAP = (MAP_SIZE * TILE_SIZE) * 0.5;
const NODE_SNAP_RADIUS = 1.25;
const EDGE_PICK_RADIUS = 1.25;
const MAX_PREVIEW_STEPS = 256;

export type ActiveToolMode = 'none' | 'road' | 'bulldoze' | 'upgrade' | 'terrain' | 'zone' | 'utility';
export type RoadDrawMode = 'straight' | 'curve';

export interface RoadPreviewState {
  toolMode: ActiveToolMode;
  drawMode: RoadDrawMode;
  roadType: RoadType;
  stage: 0 | 1 | 2; // 0 = idle, 1 = P0 set, 2 = P1 (control) set in curve mode
  valid: boolean;
  reason: 'ok' | 'water' | 'steep' | 'too_short' | 'no_target' | 'max_tier';
  length: number;
  cost: number;
}

export class RoadTool {
  private readonly scene: THREE.Scene;
  private readonly previewGeo: THREE.BufferGeometry;
  private readonly previewMat: THREE.MeshBasicMaterial;
  private readonly previewMesh: THREE.Mesh;

  private readonly startMarkerGeo: THREE.RingGeometry;
  private readonly startMarkerMat: THREE.MeshBasicMaterial;
  private readonly startMarker: THREE.Mesh;

  private world: WorldData | null = null;
  private graphSnapshot: RoadGraphSnapshot | null = null;

  private toolMode: ActiveToolMode = 'none';
  private drawMode: RoadDrawMode = 'straight';
  private roadType: RoadType = RoadType.Street;

  private stage: 0 | 1 | 2 = 0;
  private p0x = 0;
  private p0y = 0;
  private p1x = 0;
  private p1y = 0;
  private p2x = 0;
  private p2y = 0;
  private hoveredEdgeId = -1;

  private readonly sampledPoints: Array<{ x: number; y: number }> = [];

  private onBuildRoadChain: ((points: Array<{ x: number; y: number }>, roadType: RoadType) => void) | null = null;
  private onRemoveEdge: ((edgeId: number) => void) | null = null;
  private onUpgradeEdge: ((edgeId: number, targetType: RoadType) => void) | null = null;

  public readonly state: RoadPreviewState = {
    toolMode: 'none',
    drawMode: 'straight',
    roadType: RoadType.Street,
    stage: 0,
    valid: false,
    reason: 'too_short',
    length: 0,
    cost: 0,
  };

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.previewGeo = new THREE.BufferGeometry();
    const maxVerts = MAX_PREVIEW_STEPS * 6;
    this.previewGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(maxVerts * 3), 3),
    );
    this.previewGeo.setDrawRange(0, 0);

    this.previewMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.previewMesh = new THREE.Mesh(this.previewGeo, this.previewMat);
    this.previewMesh.name = 'RoadPreviewRibbon';
    this.previewMesh.visible = false;
    this.previewMesh.renderOrder = 4;
    this.previewMesh.frustumCulled = false;
    this.scene.add(this.previewMesh);

    this.startMarkerGeo = new THREE.RingGeometry(0.28, 0.45, 16);
    this.startMarkerGeo.rotateX(-Math.PI / 2);
    this.startMarkerMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.startMarker = new THREE.Mesh(this.startMarkerGeo, this.startMarkerMat);
    this.startMarker.name = 'RoadStartMarker';
    this.startMarker.visible = false;
    this.startMarker.renderOrder = 5;
    this.scene.add(this.startMarker);
  }

  public setCallbacks(callbacks: {
    onBuildRoadChain?: (points: Array<{ x: number; y: number }>, roadType: RoadType) => void;
    onRemoveEdge?: (edgeId: number) => void;
    onUpgradeEdge?: (edgeId: number, targetType: RoadType) => void;
  }): void {
    this.onBuildRoadChain = callbacks.onBuildRoadChain ?? null;
    this.onRemoveEdge = callbacks.onRemoveEdge ?? null;
    this.onUpgradeEdge = callbacks.onUpgradeEdge ?? null;
  }

  public setWorld(world: WorldData): void {
    this.world = world;
  }

  public setRoadGraphSnapshot(snapshot: RoadGraphSnapshot): void {
    this.graphSnapshot = snapshot;
  }

  public setToolMode(mode: ActiveToolMode): void {
    this.toolMode = mode;
    this.state.toolMode = mode;
    this.cancelStage();
  }

  public setDrawMode(mode: RoadDrawMode): void {
    this.drawMode = mode;
    this.state.drawMode = mode;
    this.cancelStage();
  }

  public setRoadType(type: RoadType): void {
    this.roadType = type;
    this.state.roadType = type;
  }

  public getToolMode(): ActiveToolMode {
    return this.toolMode;
  }

  public isActive(): boolean {
    return (
      this.toolMode !== 'none' &&
      this.toolMode !== 'terrain' &&
      this.toolMode !== 'zone' &&
      this.toolMode !== 'utility'
    );
  }

  public cancelStage(): void {
    this.stage = 0;
    this.hoveredEdgeId = -1;
    this.state.stage = 0;
    this.state.length = 0;
    this.state.cost = 0;
    this.previewMesh.visible = false;
    this.startMarker.visible = false;
  }

  private sampleHeight(x: number, y: number): number {
    if (!this.world) return 0;
    const tx = THREE.MathUtils.clamp(Math.floor(x), 0, this.world.width - 1);
    const ty = THREE.MathUtils.clamp(Math.floor(y), 0, this.world.height - 1);
    return Math.max(this.world.terrainHeight[ty * this.world.width + tx]!, this.world.waterLevel);
  }

  private snapPoint(rawX: number, rawY: number): [number, number] {
    if (this.graphSnapshot) {
      const { nodeX, nodeY, nodeActive } = this.graphSnapshot;
      let bestIdx = -1;
      let bestD2 = NODE_SNAP_RADIUS * NODE_SNAP_RADIUS;
      for (let i = 0; i < nodeActive.length; i++) {
        if (nodeActive[i] === 0) continue;
        const dx = nodeX[i]! - rawX;
        const dy = nodeY[i]! - rawY;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestD2) {
          bestD2 = d2;
          bestIdx = i;
        }
      }
      if (bestIdx !== -1) {
        return [nodeX[bestIdx]!, nodeY[bestIdx]!];
      }
    }

    const gx = THREE.MathUtils.clamp(Math.floor(rawX) + 0.5, 0.5, MAP_SIZE - 0.5);
    const gy = THREE.MathUtils.clamp(Math.floor(rawY) + 0.5, 0.5, MAP_SIZE - 0.5);
    return [gx, gy];
  }

  private findNearestEdge(rawX: number, rawY: number): number {
    if (!this.graphSnapshot) return -1;
    const { edgeActive, edgeA, edgeB, nodeX, nodeY } = this.graphSnapshot;
    let bestEdge = -1;
    let bestD2 = EDGE_PICK_RADIUS * EDGE_PICK_RADIUS;

    for (let i = 0; i < edgeActive.length; i++) {
      if (edgeActive[i] === 0) continue;
      const a = edgeA[i]!;
      const b = edgeB[i]!;
      const ax = nodeX[a]!;
      const ay = nodeY[a]!;
      const bx = nodeX[b]!;
      const by = nodeY[b]!;
      const abx = bx - ax;
      const aby = by - ay;
      const abLenSq = abx * abx + aby * aby;
      if (abLenSq < 1e-6) continue;

      const t = Math.max(0, Math.min(1, ((rawX - ax) * abx + (rawY - ay) * aby) / abLenSq));
      const px = ax + t * abx;
      const py = ay + t * aby;
      const d2 = (rawX - px) * (rawX - px) + (rawY - py) * (rawY - py);
      if (d2 <= bestD2) {
        bestD2 = d2;
        bestEdge = i;
      }
    }
    return bestEdge;
  }

  public updateCursor(valid: boolean, hitWorldX: number, hitWorldZ: number): void {
    if (this.toolMode === 'none' || !valid) {
      this.previewMesh.visible = false;
      this.hoveredEdgeId = -1;
      if (this.stage === 0) {
        this.startMarker.visible = false;
      }
      return;
    }

    const rawX = (hitWorldX + HALF_MAP) / TILE_SIZE;
    const rawY = (hitWorldZ + HALF_MAP) / TILE_SIZE;

    if (this.toolMode === 'bulldoze' || this.toolMode === 'upgrade') {
      this.startMarker.visible = false;
      this.updateEdgeHover(rawX, rawY);
      return;
    }

    const [sx, sy] = this.snapPoint(rawX, rawY);
    if (this.stage === 0) {
      const h = this.sampleHeight(sx, sy);
      this.startMarker.position.set(-HALF_MAP + sx * TILE_SIZE, h + 0.18, -HALF_MAP + sy * TILE_SIZE);
      this.startMarker.visible = true;
      this.previewMesh.visible = false;
      return;
    }

    if (this.drawMode === 'straight') {
      this.p2x = sx;
      this.p2y = sy;
      this.buildStraightPoints();
    } else if (this.stage === 1) {
      // Preview straight line from P0 to candidate control point P1
      this.p1x = sx;
      this.p1y = sy;
      this.p2x = sx;
      this.p2y = sy;
      this.buildStraightPoints();
    } else {
      // Stage 2: quadratic Bezier from P0 -> P1 -> P2
      this.p2x = sx;
      this.p2y = sy;
      this.buildBezierPoints();
    }

    this.validateAndRenderChain();
  }

  public handleClick(valid: boolean, hitWorldX: number, hitWorldZ: number): void {
    if (this.toolMode === 'none' || !valid) return;

    const rawX = (hitWorldX + HALF_MAP) / TILE_SIZE;
    const rawY = (hitWorldZ + HALF_MAP) / TILE_SIZE;

    if (this.toolMode === 'bulldoze') {
      this.updateEdgeHover(rawX, rawY);
      if (this.hoveredEdgeId !== -1) {
        this.onRemoveEdge?.(this.hoveredEdgeId);
        this.hoveredEdgeId = -1;
      }
      return;
    }

    if (this.toolMode === 'upgrade') {
      this.updateEdgeHover(rawX, rawY);
      if (this.hoveredEdgeId !== -1 && this.state.valid) {
        this.onUpgradeEdge?.(this.hoveredEdgeId, RoadType.Avenue);
        this.hoveredEdgeId = -1;
      }
      return;
    }

    const [sx, sy] = this.snapPoint(rawX, rawY);

    if (this.stage === 0) {
      this.stage = 1;
      this.state.stage = 1;
      this.p0x = sx;
      this.p0y = sy;
      this.p1x = sx;
      this.p1y = sy;
      this.p2x = sx;
      this.p2y = sy;
      const h = this.sampleHeight(sx, sy);
      this.startMarker.position.set(-HALF_MAP + sx * TILE_SIZE, h + 0.18, -HALF_MAP + sy * TILE_SIZE);
      this.startMarker.visible = true;
      return;
    }

    if (this.drawMode === 'curve' && this.stage === 1) {
      if (Math.hypot(sx - this.p0x, sy - this.p0y) < 0.7) return;
      this.stage = 2;
      this.state.stage = 2;
      this.p1x = sx;
      this.p1y = sy;
      this.p2x = sx;
      this.p2y = sy;
      return;
    }

    // Finalize straight (stage 1) or curve (stage 2)
    this.p2x = sx;
    this.p2y = sy;
    if (this.drawMode === 'straight') {
      this.buildStraightPoints();
    } else {
      this.buildBezierPoints();
    }
    this.validateAndRenderChain();

    if (this.state.valid && this.sampledPoints.length >= 2) {
      this.onBuildRoadChain?.(
        this.sampledPoints.map((p) => ({ x: p.x, y: p.y })),
        this.roadType,
      );
      this.cancelStage();
    }
  }

  private updateEdgeHover(rawX: number, rawY: number): void {
    const eid = this.findNearestEdge(rawX, rawY);
    this.hoveredEdgeId = eid;

    if (eid === -1 || !this.graphSnapshot) {
      this.state.valid = false;
      this.state.reason = 'no_target';
      this.state.length = 0;
      this.state.cost = 0;
      this.previewMesh.visible = false;
      return;
    }

    const a = this.graphSnapshot.edgeA[eid]!;
    const b = this.graphSnapshot.edgeB[eid]!;
    const ax = this.graphSnapshot.nodeX[a]!;
    const ay = this.graphSnapshot.nodeY[a]!;
    const bx = this.graphSnapshot.nodeX[b]!;
    const by = this.graphSnapshot.nodeY[b]!;
    const edgeType = this.graphSnapshot.edgeType[eid]!;
    const len = this.graphSnapshot.edgeLength[eid]!;

    this.state.length = len;

    if (this.toolMode === 'bulldoze') {
      this.state.valid = true;
      this.state.reason = 'ok';
      this.state.cost = 0;
      this.previewMat.color.setHex(0xef4444);
      this.sampledPoints.length = 2;
      this.sampledPoints[0] = { x: ax, y: ay };
      this.sampledPoints[1] = { x: bx, y: by };
      this.renderChainRibbon(getRoadSpec(edgeType).width * 0.55);
      return;
    }

    // Upgrade mode: Street -> Avenue
    const canUpgrade = edgeType === RoadType.Street;
    this.state.valid = canUpgrade;
    this.state.reason = canUpgrade ? 'ok' : 'max_tier';
    this.state.cost = canUpgrade
      ? Math.round(len * (getRoadSpec(RoadType.Avenue).costPerTile - getRoadSpec(RoadType.Street).costPerTile))
      : 0;
    this.previewMat.color.setHex(canUpgrade ? 0x38bdf8 : 0x94a3b8);
    this.sampledPoints.length = 2;
    this.sampledPoints[0] = { x: ax, y: ay };
    this.sampledPoints[1] = { x: bx, y: by };
    this.renderChainRibbon(getRoadSpec(RoadType.Avenue).width * 0.52);
  }

  private buildStraightPoints(): void {
    this.sampledPoints.length = 2;
    this.sampledPoints[0] = { x: this.p0x, y: this.p0y };
    this.sampledPoints[1] = { x: this.p2x, y: this.p2y };
  }

  private buildBezierPoints(): void {
    const chord = Math.hypot(this.p1x - this.p0x, this.p1y - this.p0y) +
      Math.hypot(this.p2x - this.p1x, this.p2y - this.p1y);
    const segments = THREE.MathUtils.clamp(Math.ceil(chord / 2.2), 4, 24);
    this.sampledPoints.length = 0;

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const mt = 1 - t;
      const x = mt * mt * this.p0x + 2 * mt * t * this.p1x + t * t * this.p2x;
      const y = mt * mt * this.p0y + 2 * mt * t * this.p1y + t * t * this.p2y;
      this.sampledPoints.push({ x, y });
    }
  }

  private validateAndRenderChain(): void {
    let totalDist = 0;
    for (let i = 0; i < this.sampledPoints.length - 1; i++) {
      const a = this.sampledPoints[i]!;
      const b = this.sampledPoints[i + 1]!;
      totalDist += Math.hypot(b.x - a.x, b.y - a.y);
    }

    const spec = getRoadSpec(this.roadType);
    this.state.length = totalDist;
    this.state.cost = Math.round(totalDist * spec.costPerTile);

    if (totalDist < 0.7) {
      this.state.valid = false;
      this.state.reason = 'too_short';
      this.previewMesh.visible = false;
      return;
    }

    let valid = true;
    let reason: RoadPreviewState['reason'] = 'ok';

    if (this.world) {
      outer: for (let i = 0; i < this.sampledPoints.length - 1; i++) {
        const a = this.sampledPoints[i]!;
        const b = this.sampledPoints[i + 1]!;
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (segLen < 1e-4) continue;
        const steps = Math.max(2, Math.ceil(segLen * 2));
        const stepLen = segLen / steps;
        let prevH = this.sampleHeight(a.x, a.y);

        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const px = a.x + (b.x - a.x) * t;
          const py = a.y + (b.y - a.y) * t;
          if (!isTileBuildable(this.world, Math.floor(px), Math.floor(py))) {
            valid = false;
            reason = 'water';
            break outer;
          }
          const h = this.sampleHeight(px, py);
          if (s > 0 && Math.abs(h - prevH) / stepLen > MAX_ROAD_SLOPE) {
            valid = false;
            reason = 'steep';
            break outer;
          }
          prevH = h;
        }
      }
    }

    this.state.valid = valid;
    this.state.reason = reason;
    this.previewMat.color.setHex(valid ? 0x22c55e : 0xef4444);
    this.renderChainRibbon(spec.width * 0.5);
  }

  private renderChainRibbon(halfWidth: number): void {
    const posAttr = this.previewGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    let quadCount = 0;
    let ptr = 0;

    for (let i = 0; i < this.sampledPoints.length - 1; i++) {
      const a = this.sampledPoints[i]!;
      const b = this.sampledPoints[i + 1]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-4) continue;

      const steps = Math.min(32, Math.max(1, Math.ceil(dist * 2)));
      const nx = (-dy / dist) * halfWidth;
      const ny = (dx / dist) * halfWidth;

      for (let s = 0; s < steps; s++) {
        if (quadCount >= MAX_PREVIEW_STEPS) break;
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const ax = a.x + dx * t0;
        const ay = a.y + dy * t0;
        const bx = a.x + dx * t1;
        const by = a.y + dy * t1;

        const ha = this.sampleHeight(ax, ay) + 0.16;
        const hb = this.sampleHeight(bx, by) + 0.16;

        const axL = -HALF_MAP + (ax - nx) * TILE_SIZE;
        const azL = -HALF_MAP + (ay - ny) * TILE_SIZE;
        const axR = -HALF_MAP + (ax + nx) * TILE_SIZE;
        const azR = -HALF_MAP + (ay + ny) * TILE_SIZE;

        const bxL = -HALF_MAP + (bx - nx) * TILE_SIZE;
        const bzL = -HALF_MAP + (by - ny) * TILE_SIZE;
        const bxR = -HALF_MAP + (bx + nx) * TILE_SIZE;
        const bzR = -HALF_MAP + (by + ny) * TILE_SIZE;

        arr[ptr++] = axL; arr[ptr++] = ha; arr[ptr++] = azL;
        arr[ptr++] = bxL; arr[ptr++] = hb; arr[ptr++] = bzL;
        arr[ptr++] = axR; arr[ptr++] = ha; arr[ptr++] = azR;

        arr[ptr++] = axR; arr[ptr++] = ha; arr[ptr++] = azR;
        arr[ptr++] = bxL; arr[ptr++] = hb; arr[ptr++] = bzL;
        arr[ptr++] = bxR; arr[ptr++] = hb; arr[ptr++] = bzR;

        quadCount++;
      }
    }

    posAttr.needsUpdate = true;
    this.previewGeo.setDrawRange(0, quadCount * 6);
    this.previewMesh.visible = quadCount > 0;
  }

  public dispose(): void {
    this.previewGeo.dispose();
    this.previewMat.dispose();
    this.startMarkerGeo.dispose();
    this.startMarkerMat.dispose();
  }
}
