export const DEFAULT_MAX_NODES = 4096;
export const DEFAULT_MAX_EDGES = 8192;
export const MERGE_NODE_RADIUS = 0.65;
export const SNAP_EDGE_RADIUS = 0.55;
const EPSILON = 1e-5;

export interface RoadGraphSnapshot {
  nodeCount: number;
  edgeCount: number;
  nodeX: Float32Array;
  nodeY: Float32Array;
  nodeActive: Uint8Array;
  edgeA: Uint16Array;
  edgeB: Uint16Array;
  edgeType: Uint8Array;
  edgeLength: Float32Array;
  edgeActive: Uint8Array;
}

interface IntersectionHit {
  edgeId: number;
  t: number;
  x: number;
  y: number;
}

/**
 * Struct-of-Arrays (SoA) road graph using typed arrays.
 * Zero Three.js dependencies.
 */
export class RoadGraph {
  public readonly maxNodes: number;
  public readonly maxEdges: number;

  public readonly nodeX: Float32Array;
  public readonly nodeY: Float32Array;
  public readonly nodeActive: Uint8Array;
  public readonly nodeDegree: Uint16Array;

  public readonly edgeA: Uint16Array;
  public readonly edgeB: Uint16Array;
  public readonly edgeType: Uint8Array;
  public readonly edgeLength: Float32Array;
  public readonly edgeActive: Uint8Array;

  public nodeHighWater = 0;
  public edgeHighWater = 0;

  constructor(maxNodes = DEFAULT_MAX_NODES, maxEdges = DEFAULT_MAX_EDGES) {
    this.maxNodes = maxNodes;
    this.maxEdges = maxEdges;

    this.nodeX = new Float32Array(maxNodes);
    this.nodeY = new Float32Array(maxNodes);
    this.nodeActive = new Uint8Array(maxNodes);
    this.nodeDegree = new Uint16Array(maxNodes);

    this.edgeA = new Uint16Array(maxEdges);
    this.edgeB = new Uint16Array(maxEdges);
    this.edgeType = new Uint8Array(maxEdges);
    this.edgeLength = new Float32Array(maxEdges);
    this.edgeActive = new Uint8Array(maxEdges);
  }

  public clear(): void {
    this.nodeActive.fill(0);
    this.nodeDegree.fill(0);
    this.edgeActive.fill(0);
    this.nodeHighWater = 0;
    this.edgeHighWater = 0;
  }

  public getActiveNodeCount(): number {
    let count = 0;
    for (let i = 0; i < this.nodeHighWater; i++) {
      if (this.nodeActive[i] === 1) count++;
    }
    return count;
  }

  public getActiveEdgeCount(): number {
    let count = 0;
    for (let i = 0; i < this.edgeHighWater; i++) {
      if (this.edgeActive[i] === 1) count++;
    }
    return count;
  }

  public findNearestNode(x: number, y: number, maxRadius: number): number {
    let bestId = -1;
    let bestDistSq = maxRadius * maxRadius;

    for (let i = 0; i < this.nodeHighWater; i++) {
      if (this.nodeActive[i] === 0) continue;
      const dx = this.nodeX[i]! - x;
      const dy = this.nodeY[i]! - y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestDistSq) {
        bestDistSq = d2;
        bestId = i;
      }
    }
    return bestId;
  }

  private allocNode(x: number, y: number): number {
    for (let i = 0; i < this.nodeHighWater; i++) {
      if (this.nodeActive[i] === 0) {
        this.nodeActive[i] = 1;
        this.nodeX[i] = x;
        this.nodeY[i] = y;
        this.nodeDegree[i] = 0;
        return i;
      }
    }
    if (this.nodeHighWater >= this.maxNodes) {
      throw new Error('RoadGraph node capacity exceeded');
    }
    const id = this.nodeHighWater++;
    this.nodeActive[id] = 1;
    this.nodeX[id] = x;
    this.nodeY[id] = y;
    this.nodeDegree[id] = 0;
    return id;
  }

  public getOrCreateNode(x: number, y: number, mergeRadius = MERGE_NODE_RADIUS): number {
    const existing = this.findNearestNode(x, y, mergeRadius);
    if (existing !== -1) return existing;
    return this.allocNode(x, y);
  }

  private findEdgeBetween(a: number, b: number): number {
    for (let i = 0; i < this.edgeHighWater; i++) {
      if (this.edgeActive[i] === 0) continue;
      const ea = this.edgeA[i]!;
      const eb = this.edgeB[i]!;
      if ((ea === a && eb === b) || (ea === b && eb === a)) {
        return i;
      }
    }
    return -1;
  }

  private insertEdgeDirect(a: number, b: number, roadType: number): number {
    if (a === b) return -1;
    const dup = this.findEdgeBetween(a, b);
    if (dup !== -1) return dup;

    let slot = -1;
    for (let i = 0; i < this.edgeHighWater; i++) {
      if (this.edgeActive[i] === 0) {
        slot = i;
        break;
      }
    }
    if (slot === -1) {
      if (this.edgeHighWater >= this.maxEdges) {
        throw new Error('RoadGraph edge capacity exceeded');
      }
      slot = this.edgeHighWater++;
    }

    const dx = this.nodeX[b]! - this.nodeX[a]!;
    const dy = this.nodeY[b]! - this.nodeY[a]!;
    const len = Math.hypot(dx, dy);

    this.edgeActive[slot] = 1;
    this.edgeA[slot] = a;
    this.edgeB[slot] = b;
    this.edgeType[slot] = roadType;
    this.edgeLength[slot] = len;

    this.nodeDegree[a] = (this.nodeDegree[a]! + 1);
    this.nodeDegree[b] = (this.nodeDegree[b]! + 1);
    return slot;
  }

  public removeEdge(edgeId: number): boolean {
    if (edgeId < 0 || edgeId >= this.edgeHighWater || this.edgeActive[edgeId] === 0) {
      return false;
    }
    const a = this.edgeA[edgeId]!;
    const b = this.edgeB[edgeId]!;
    this.edgeActive[edgeId] = 0;

    if (this.nodeDegree[a]! > 0) this.nodeDegree[a] = this.nodeDegree[a]! - 1;
    if (this.nodeDegree[b]! > 0) this.nodeDegree[b] = this.nodeDegree[b]! - 1;

    if (this.nodeDegree[a] === 0) this.nodeActive[a] = 0;
    if (this.nodeDegree[b] === 0) this.nodeActive[b] = 0;
    return true;
  }

  public setEdgeType(edgeId: number, roadType: number): boolean {
    if (edgeId < 0 || edgeId >= this.edgeHighWater || this.edgeActive[edgeId] === 0) {
      return false;
    }
    if (this.edgeType[edgeId] === roadType) return false;
    this.edgeType[edgeId] = roadType;
    return true;
  }

  public findNearestEdge(x: number, y: number, maxRadius: number): number {
    let bestEdge = -1;
    let bestDistSq = maxRadius * maxRadius;

    for (let i = 0; i < this.edgeHighWater; i++) {
      if (this.edgeActive[i] === 0) continue;
      const a = this.edgeA[i]!;
      const b = this.edgeB[i]!;
      const ax = this.nodeX[a]!;
      const ay = this.nodeY[a]!;
      const bx = this.nodeX[b]!;
      const by = this.nodeY[b]!;
      const abx = bx - ax;
      const aby = by - ay;
      const abLenSq = abx * abx + aby * aby;
      if (abLenSq < EPSILON) continue;

      const t = Math.max(0, Math.min(1, ((x - ax) * abx + (y - ay) * aby) / abLenSq));
      const px = ax + t * abx;
      const py = ay + t * aby;
      const d2 = (x - px) * (x - px) + (y - py) * (y - py);
      if (d2 <= bestDistSq) {
        bestDistSq = d2;
        bestEdge = i;
      }
    }
    return bestEdge;
  }

  /**
   * Splits an existing active edge at (x, y), returning the split node ID.
   */
  public splitEdge(edgeId: number, x: number, y: number): number {
    if (edgeId < 0 || edgeId >= this.edgeHighWater || this.edgeActive[edgeId] === 0) {
      return -1;
    }
    const a = this.edgeA[edgeId]!;
    const b = this.edgeB[edgeId]!;
    const roadType = this.edgeType[edgeId]!;

    const splitNode = this.getOrCreateNode(x, y, MERGE_NODE_RADIUS);
    if (splitNode === a || splitNode === b) {
      return splitNode;
    }

    this.edgeActive[edgeId] = 0;
    if (this.nodeDegree[a]! > 0) this.nodeDegree[a] = this.nodeDegree[a]! - 1;
    if (this.nodeDegree[b]! > 0) this.nodeDegree[b] = this.nodeDegree[b]! - 1;

    this.insertEdgeDirect(a, splitNode, roadType);
    this.insertEdgeDirect(splitNode, b, roadType);
    return splitNode;
  }

  /**
   * Finds the closest point on any active edge within maxRadius, if not
   * already within MERGE_NODE_RADIUS of an existing node.
   */
  private resolveEndpoint(x: number, y: number): number {
    const nearNode = this.findNearestNode(x, y, MERGE_NODE_RADIUS);
    if (nearNode !== -1) return nearNode;

    let bestEdge = -1;
    let bestDistSq = SNAP_EDGE_RADIUS * SNAP_EDGE_RADIUS;
    let bestPx = x;
    let bestPy = y;

    for (let i = 0; i < this.edgeHighWater; i++) {
      if (this.edgeActive[i] === 0) continue;
      const a = this.edgeA[i]!;
      const b = this.edgeB[i]!;
      const ax = this.nodeX[a]!;
      const ay = this.nodeY[a]!;
      const bx = this.nodeX[b]!;
      const by = this.nodeY[b]!;
      const abx = bx - ax;
      const aby = by - ay;
      const abLenSq = abx * abx + aby * aby;
      if (abLenSq < EPSILON) continue;

      const t = Math.max(0, Math.min(1, ((x - ax) * abx + (y - ay) * aby) / abLenSq));
      const px = ax + t * abx;
      const py = ay + t * aby;
      const d2 = (x - px) * (x - px) + (y - py) * (y - py);
      if (d2 <= bestDistSq) {
        bestDistSq = d2;
        bestEdge = i;
        bestPx = px;
        bestPy = py;
      }
    }

    if (bestEdge !== -1) {
      return this.splitEdge(bestEdge, bestPx, bestPy);
    }

    return this.allocNode(x, y);
  }

  /**
   * Adds a road segment between (x1, y1) and (x2, y2), automatically snapping
   * endpoints, splitting crossed edges, and creating intersection nodes.
   */
  public addRoadSegment(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    roadType = 1,
  ): number[] {
    if (Math.hypot(x2 - x1, y2 - y1) < MERGE_NODE_RADIUS) {
      return [];
    }

    const startNode = this.resolveEndpoint(x1, y1);
    const endNode = this.resolveEndpoint(x2, y2);
    if (startNode === endNode) {
      // Clean up newly created isolated node if both endpoints snapped to same node
      if (this.nodeDegree[startNode] === 0) {
        this.nodeActive[startNode] = 0;
      }
      return [];
    }

    const sx = this.nodeX[startNode]!;
    const sy = this.nodeY[startNode]!;
    const ex = this.nodeX[endNode]!;
    const ey = this.nodeY[endNode]!;
    const dx = ex - sx;
    const dy = ey - sy;

    // Find all proper intersections with existing active edges
    const hits: IntersectionHit[] = [];
    for (let i = 0; i < this.edgeHighWater; i++) {
      if (this.edgeActive[i] === 0) continue;
      const a = this.edgeA[i]!;
      const b = this.edgeB[i]!;
      if (a === startNode || b === startNode || a === endNode || b === endNode) {
        continue;
      }

      const ax = this.nodeX[a]!;
      const ay = this.nodeY[a]!;
      const bx = this.nodeX[b]!;
      const by = this.nodeY[b]!;
      const rx = bx - ax;
      const ry = by - ay;

      const denom = dx * ry - dy * rx;
      if (Math.abs(denom) < EPSILON) continue; // Parallel/collinear

      const qpx = ax - sx;
      const qpy = ay - sy;
      const t = (qpx * ry - qpy * rx) / denom;
      const u = (qpx * dy - qpy * dx) / denom;

      if (t > 0.001 && t < 0.999 && u >= -0.001 && u <= 1.001) {
        hits.push({
          edgeId: i,
          t,
          x: sx + t * dx,
          y: sy + t * dy,
        });
      }
    }

    hits.sort((p, q) => p.t - q.t);

    const chainNodes: number[] = [startNode];
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i]!;
      // Edge may have been split if multiple segments were close; verify still active
      const splitId = this.edgeActive[hit.edgeId] === 1
        ? this.splitEdge(hit.edgeId, hit.x, hit.y)
        : this.getOrCreateNode(hit.x, hit.y, MERGE_NODE_RADIUS);
      if (splitId !== -1 && chainNodes[chainNodes.length - 1] !== splitId) {
        chainNodes.push(splitId);
      }
    }
    if (chainNodes[chainNodes.length - 1] !== endNode) {
      chainNodes.push(endNode);
    }

    const createdEdges: number[] = [];
    for (let i = 0; i < chainNodes.length - 1; i++) {
      const u = chainNodes[i]!;
      const v = chainNodes[i + 1]!;
      const eid = this.insertEdgeDirect(u, v, roadType);
      if (eid !== -1) {
        createdEdges.push(eid);
      }
    }

    // Ensure no orphaned start/end nodes remain if no edges were added
    if (this.nodeDegree[startNode] === 0) this.nodeActive[startNode] = 0;
    if (this.nodeDegree[endNode] === 0) this.nodeActive[endNode] = 0;

    return createdEdges;
  }

  /**
   * Merges any active nodes closer than `radius`, redirecting their edges.
   */
  public mergeCloseNodes(radius = MERGE_NODE_RADIUS): number {
    let mergedCount = 0;
    const rSq = radius * radius;

    for (let i = 0; i < this.nodeHighWater; i++) {
      if (this.nodeActive[i] === 0) continue;
      for (let j = i + 1; j < this.nodeHighWater; j++) {
        if (this.nodeActive[j] === 0) continue;
        const dx = this.nodeX[j]! - this.nodeX[i]!;
        const dy = this.nodeY[j]! - this.nodeY[i]!;
        if (dx * dx + dy * dy > rSq) continue;

        // Redirect all edges incident to j -> i
        for (let e = 0; e < this.edgeHighWater; e++) {
          if (this.edgeActive[e] === 0) continue;
          const ea = this.edgeA[e]!;
          const eb = this.edgeB[e]!;
          if (ea !== j && eb !== j) continue;

          const other = ea === j ? eb : ea;
          const rt = this.edgeType[e]!;
          this.removeEdge(e);
          if (other !== i) {
            this.insertEdgeDirect(i, other, rt);
          }
        }
        this.nodeActive[j] = 0;
        this.nodeDegree[j] = 0;
        mergedCount++;
      }
    }
    return mergedCount;
  }

  /**
   * Validates internal graph consistency (for tests & assertions).
   */
  public validate(): { ok: boolean; error?: string } {
    const expectedDegree = new Uint16Array(this.nodeHighWater);

    for (let e = 0; e < this.edgeHighWater; e++) {
      if (this.edgeActive[e] === 0) continue;
      const a = this.edgeA[e]!;
      const b = this.edgeB[e]!;
      if (a === b) {
        return { ok: false, error: `Self-loop on edge ${e} (node ${a})` };
      }
      if (this.nodeActive[a] !== 1 || this.nodeActive[b] !== 1) {
        return { ok: false, error: `Edge ${e} references inactive node (${a}, ${b})` };
      }
      const expectedLen = Math.hypot(this.nodeX[b]! - this.nodeX[a]!, this.nodeY[b]! - this.nodeY[a]!);
      if (Math.abs(this.edgeLength[e]! - expectedLen) > 1e-2) {
        return { ok: false, error: `Edge ${e} length mismatch` };
      }
      expectedDegree[a] = expectedDegree[a]! + 1;
      expectedDegree[b] = expectedDegree[b]! + 1;
    }

    for (let n = 0; n < this.nodeHighWater; n++) {
      if (this.nodeActive[n] === 1) {
        if (this.nodeDegree[n] !== expectedDegree[n]) {
          return {
            ok: false,
            error: `Node ${n} degree mismatch: stored=${this.nodeDegree[n]}, expected=${expectedDegree[n]}`,
          };
        }
      } else if (expectedDegree[n]! > 0) {
        return { ok: false, error: `Inactive node ${n} still has incident edges` };
      }
    }

    return { ok: true };
  }

  public toSnapshot(): RoadGraphSnapshot {
    const nLen = this.nodeHighWater;
    const eLen = this.edgeHighWater;
    return {
      nodeCount: this.getActiveNodeCount(),
      edgeCount: this.getActiveEdgeCount(),
      nodeX: this.nodeX.slice(0, nLen),
      nodeY: this.nodeY.slice(0, nLen),
      nodeActive: this.nodeActive.slice(0, nLen),
      edgeA: this.edgeA.slice(0, eLen),
      edgeB: this.edgeB.slice(0, eLen),
      edgeType: this.edgeType.slice(0, eLen),
      edgeLength: this.edgeLength.slice(0, eLen),
      edgeActive: this.edgeActive.slice(0, eLen),
    };
  }
}
