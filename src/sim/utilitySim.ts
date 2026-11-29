import {
  isTileBuildable,
  TileFlag,
  TileType,
  UtilityType,
  type WorldData,
} from '../data/world';
import { MAX_ZONE_DEPTH } from './zoneSim';

export const POWER_PLANT_CAPACITY = 120;
export const WATER_PUMP_CAPACITY = 140;
export const SEWAGE_OUTLET_CAPACITY = 140;
export const UTILITY_RADIUS = 45;

export const UTILITY_COSTS: Record<number, number> = {
  [UtilityType.PowerPlant]: 250,
  [UtilityType.WaterPump]: 180,
  [UtilityType.SewageOutlet]: 160,
};

export interface UtilityPlacement {
  tileX: number;
  tileY: number;
  type: UtilityType;
}

export interface UtilityStats {
  powerCapacity: number;
  powerDemand: number;
  waterCapacity: number;
  waterDemand: number;
  sewageCapacity: number;
  sewageDemand: number;
}

/**
 * Checks if a tile is within `radius` tiles of any TileType.Water tile.
 */
export function isNearWater(world: WorldData, x: number, y: number, radius = 2): boolean {
  const minX = Math.max(0, x - radius);
  const maxX = Math.min(world.width - 1, x + radius);
  const minY = Math.max(0, y - radius);
  const maxY = Math.min(world.height - 1, y + radius);

  for (let ny = minY; ny <= maxY; ny++) {
    for (let nx = minX; nx <= maxX; nx++) {
      if (world.tileType[ny * world.width + nx] === TileType.Water) {
        return true;
      }
    }
  }
  return false;
}

export function canPlaceUtility(
  world: WorldData,
  x: number,
  y: number,
  type: UtilityType,
): { ok: boolean; reason?: 'unbuildable' | 'occupied' | 'needs_water' } {
  if (!isTileBuildable(world, x, y)) {
    return { ok: false, reason: 'unbuildable' };
  }
  const idx = y * world.width + x;
  if (world.road[idx] !== 0 || world.buildingId[idx] !== -1 || world.utility[idx] !== UtilityType.None) {
    return { ok: false, reason: 'occupied' };
  }
  if (
    (type === UtilityType.WaterPump || type === UtilityType.SewageOutlet) &&
    !isNearWater(world, x, y, 2)
  ) {
    return { ok: false, reason: 'needs_water' };
  }
  return { ok: true };
}

/**
 * Manages utility buildings (Power Plant, Water Pump, Sewage Outlet) and
 * event-driven road+adjacency flood-fill for power & water grids.
 * Zero Three.js dependencies.
 */
export class UtilitySim {
  public readonly placements: UtilityPlacement[] = [];
  public readonly stats: UtilityStats = {
    powerCapacity: 0,
    powerDemand: 0,
    waterCapacity: 0,
    waterDemand: 0,
    sewageCapacity: 0,
    sewageDemand: 0,
  };

  public clear(world?: WorldData): void {
    this.placements.length = 0;
    this.stats.powerCapacity = 0;
    this.stats.powerDemand = 0;
    this.stats.waterCapacity = 0;
    this.stats.waterDemand = 0;
    this.stats.sewageCapacity = 0;
    this.stats.sewageDemand = 0;
    if (world) {
      world.utility.fill(UtilityType.None);
      world.powerGrid.fill(0);
      world.waterGrid.fill(0);
    }
  }

  public placeUtility(world: WorldData, x: number, y: number, type: UtilityType): boolean {
    if (type === UtilityType.None) return false;
    const check = canPlaceUtility(world, x, y, type);
    if (!check.ok) return false;

    const idx = y * world.width + x;
    world.utility[idx] = type;
    world.zone[idx] = 0;
    world.flags[idx] = (world.flags[idx]! & ~TileFlag.HasTree);
    this.placements.push({ tileX: x, tileY: y, type });
    this.recomputeNetworks(world);
    return true;
  }

  public removeUtility(world: WorldData, x: number, y: number): boolean {
    if (x < 0 || x >= world.width || y < 0 || y >= world.height) return false;
    const idx = y * world.width + x;
    if (world.utility[idx] === UtilityType.None) return false;

    world.utility[idx] = UtilityType.None;
    for (let i = this.placements.length - 1; i >= 0; i--) {
      const p = this.placements[i]!;
      if (p.tileX === x && p.tileY === y) {
        this.placements.splice(i, 1);
        break;
      }
    }
    this.recomputeNetworks(world);
    return true;
  }

  /**
   * Recomputes powerGrid and waterGrid via bounded BFS over roads,
   * adjacent buildings, and zoned lots. Only called when network changes.
   */
  public recomputeNetworks(world: WorldData): void {
    let powerCap = 0;
    let waterCap = 0;
    let sewageCap = 0;

    const powerSources: Array<{ x: number; y: number }> = [];
    const waterSources: Array<{ x: number; y: number }> = [];

    for (let i = 0; i < this.placements.length; i++) {
      const p = this.placements[i]!;
      if (p.type === UtilityType.PowerPlant) {
        powerCap += POWER_PLANT_CAPACITY;
        powerSources.push({ x: p.tileX, y: p.tileY });
      } else if (p.type === UtilityType.WaterPump) {
        waterCap += WATER_PUMP_CAPACITY;
        waterSources.push({ x: p.tileX, y: p.tileY });
      } else if (p.type === UtilityType.SewageOutlet) {
        sewageCap += SEWAGE_OUTLET_CAPACITY;
      }
    }

    this.stats.powerCapacity = powerCap;
    this.stats.waterCapacity = waterCap;
    this.stats.sewageCapacity = sewageCap;

    this.floodFill(world, powerSources, world.powerGrid);
    if (sewageCap > 0 && waterCap > 0) {
      this.floodFill(world, waterSources, world.waterGrid);
    } else {
      world.waterGrid.fill(0);
    }
  }

  private floodFill(
    world: WorldData,
    sources: Array<{ x: number; y: number }>,
    outGrid: Uint8Array,
  ): void {
    outGrid.fill(0);
    if (sources.length === 0) return;

    const { width, height } = world;
    const dist = new Uint8Array(width * height);
    dist.fill(255);

    const qx = new Int16Array(width * height);
    const qy = new Int16Array(width * height);
    let head = 0;
    let tail = 0;

    // Seed BFS from each source and any road/building within 2 tiles of the source
    for (let s = 0; s < sources.length; s++) {
      const src = sources[s]!;
      const minX = Math.max(0, src.x - 2);
      const maxX = Math.min(width - 1, src.x + 2);
      const minY = Math.max(0, src.y - 2);
      const maxY = Math.min(height - 1, src.y + 2);

      for (let ny = minY; ny <= maxY; ny++) {
        for (let nx = minX; nx <= maxX; nx++) {
          const nIdx = ny * width + nx;
          if (nx === src.x && ny === src.y) {
            if (dist[nIdx] === 255) {
              dist[nIdx] = 0;
              outGrid[nIdx] = 1;
              qx[tail] = nx;
              qy[tail] = ny;
              tail++;
            }
          } else if (
            world.road[nIdx] !== 0 ||
            world.buildingId[nIdx]! >= 0 ||
            world.zone[nIdx] !== 0
          ) {
            if (dist[nIdx] === 255) {
              dist[nIdx] = 1;
              outGrid[nIdx] = 1;
              qx[tail] = nx;
              qy[tail] = ny;
              tail++;
            }
          }
        }
      }
    }

    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const;

    // 1. Spread along roads and adjacent buildings up to UTILITY_RADIUS
    while (head < tail) {
      const cx = qx[head]!;
      const cy = qy[head]!;
      head++;
      const d = dist[cy * width + cx]!;
      if (d >= UTILITY_RADIUS) continue;

      const cIdx = cy * width + cx;
      const canConduct =
        d <= 1 ||
        world.road[cIdx] !== 0 ||
        world.buildingId[cIdx]! >= 0 ||
        world.utility[cIdx] !== UtilityType.None;
      if (!canConduct) continue;

      for (let k = 0; k < 4; k++) {
        const nx = cx + dirs[k]![0];
        const ny = cy + dirs[k]![1];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (dist[nIdx]! <= d + 1) continue;

        const conductive =
          world.road[nIdx] !== 0 ||
          world.buildingId[nIdx]! >= 0 ||
          world.utility[nIdx] !== UtilityType.None;
        if (!conductive) continue;

        dist[nIdx] = d + 1;
        outGrid[nIdx] = 1;
        qx[tail] = nx;
        qy[tail] = ny;
        tail++;
      }
    }

    // 2. Spread from powered/watered roads to nearby zoned/building tiles (up to MAX_ZONE_DEPTH)
    const zoneQx = new Int16Array(width * height);
    const zoneQy = new Int16Array(width * height);
    const zoneStep = new Uint8Array(width * height);
    let zHead = 0;
    let zTail = 0;

    for (let i = 0; i < width * height; i++) {
      if (outGrid[i] === 1 && (world.road[i] !== 0 || world.buildingId[i]! >= 0)) {
        zoneQx[zTail] = i % width;
        zoneQy[zTail] = Math.floor(i / width);
        zoneStep[i] = 0;
        zTail++;
      }
    }

    while (zHead < zTail) {
      const cx = zoneQx[zHead]!;
      const cy = zoneQy[zHead]!;
      zHead++;
      const step = zoneStep[cy * width + cx]!;
      if (step >= MAX_ZONE_DEPTH) continue;

      for (let k = 0; k < 4; k++) {
        const nx = cx + dirs[k]![0];
        const ny = cy + dirs[k]![1];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (outGrid[nIdx] === 1) continue;
        if (!isTileBuildable(world, nx, ny)) continue;

        outGrid[nIdx] = 1;
        zoneStep[nIdx] = step + 1;
        zoneQx[zTail] = nx;
        zoneQy[zTail] = ny;
        zTail++;
      }
    }
  }
}
