import {
  isTileBuildable,
  packZone,
  TileFlag,
  ZoneType,
  type WorldData,
} from '../data/world';
import type { RoadGraph } from './roadGraph';

export const MAX_ZONE_DEPTH = 4;

/**
 * Recomputes world.road (0/1) and world.roadDist (0..MAX_ZONE_DEPTH, or 255)
 * from the current RoadGraph using a fast bounded BFS.
 * Zero Three.js dependencies.
 */
export function recomputeRoadCoverage(world: WorldData, graph: RoadGraph): void {
  const { width, height, road, roadDist } = world;
  road.fill(0);
  roadDist.fill(255);

  const queueX = new Int16Array(width * height);
  const queueY = new Int16Array(width * height);
  let head = 0;
  let tail = 0;

  for (let e = 0; e < graph.edgeHighWater; e++) {
    if (graph.edgeActive[e] === 0) continue;
    const a = graph.edgeA[e]!;
    const b = graph.edgeB[e]!;
    const ax = graph.nodeX[a]!;
    const ay = graph.nodeY[a]!;
    const bx = graph.nodeX[b]!;
    const by = graph.nodeY[b]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(len * 2.5));

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const tx = Math.max(0, Math.min(width - 1, Math.floor(ax + dx * t)));
      const ty = Math.max(0, Math.min(height - 1, Math.floor(ay + dy * t)));
      const idx = ty * width + tx;
      if (road[idx] === 0) {
        road[idx] = 1;
        roadDist[idx] = 0;
        // Clear any zone on road tiles
        world.zone[idx] = 0;
        queueX[tail] = tx;
        queueY[tail] = ty;
        tail++;
      }
    }
  }

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;

  while (head < tail) {
    const cx = queueX[head]!;
    const cy = queueY[head]!;
    head++;
    const nextDist = roadDist[cy * width + cx]! + 1;
    if (nextDist > MAX_ZONE_DEPTH) continue;

    for (let d = 0; d < 4; d++) {
      const nx = cx + dirs[d]![0];
      const ny = cy + dirs[d]![1];
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const nIdx = ny * width + nx;
      if (roadDist[nIdx]! <= nextDist) continue;
      if (!isTileBuildable(world, nx, ny)) continue;
      roadDist[nIdx] = nextDist;
      queueX[tail] = nx;
      queueY[tail] = ny;
      tail++;
    }
  }
}

/**
 * Paints or erases zones in a brushSize x brushSize square around (tileX, tileY).
 * Painting only affects buildable non-road tiles within MAX_ZONE_DEPTH of a road.
 * Returns the list of modified tile indices.
 */
export function applyZoneBrush(
  world: WorldData,
  tileX: number,
  tileY: number,
  brushSize: number,
  zoneType: ZoneType,
  highDensity: boolean,
): number[] {
  const size = Math.max(1, Math.min(5, Math.round(brushSize)));
  const halfOffset = Math.floor((size - 1) * 0.5);
  const minX = Math.max(0, Math.min(world.width - size, tileX - halfOffset));
  const minY = Math.max(0, Math.min(world.height - size, tileY - halfOffset));

  const packed = packZone(zoneType, highDensity);
  const changed: number[] = [];

  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const tx = minX + dx;
      const ty = minY + dy;
      const idx = ty * world.width + tx;

      if (zoneType === ZoneType.None) {
        if (world.zone[idx] !== 0) {
          world.zone[idx] = 0;
          changed.push(idx);
        }
        continue;
      }

      if (!isTileBuildable(world, tx, ty)) continue;
      if (world.road[idx] !== 0) continue;
      if (world.roadDist[idx]! < 1 || world.roadDist[idx]! > MAX_ZONE_DEPTH) continue;

      if (world.zone[idx] !== packed) {
        world.zone[idx] = packed;
        // Clear trees on newly zoned tiles
        world.flags[idx] = (world.flags[idx]! & ~TileFlag.HasTree);
        changed.push(idx);
      }
    }
  }

  return changed;
}
