import {
  isTileBuildable,
  isZoneHighDensity,
  TileFlag,
  TileType,
  unpackZoneType,
  ZoneType,
  type WorldData,
} from '../data/world';
import { createRng } from './noise';
import type { UtilityStats } from './utilitySim';
import { MAX_ZONE_DEPTH } from './zoneSim';

export const MAX_BUILDINGS = 8192;
const SPAWNS_PER_TICK = 6;
const PROBES_PER_TICK = 160;
const SPAWN_DEMAND_THRESHOLD = 0.08;
const UPGRADE_DEMAND_THRESHOLD = 0.18;
export const ABANDON_DEMOLISH_TICKS = 25; // ~5s at 1x

export interface CityMetrics {
  population: number;
  households: number;
  workforce: number;
  jobs: number;
  employed: number;
  unemploymentPct: number;
  commercialJobs: number;
  industrialJobs: number;
  goodsProduced: number;
  goodsDemanded: number;
  demandR: number; // [-1, 1]
  demandC: number; // [-1, 1]
  demandI: number; // [-1, 1]
}

export interface BuildingSnapshot {
  highWater: number;
  activeCount: number;
  active: Uint8Array;
  tileX: Uint16Array;
  tileY: Uint16Array;
  zone: Uint8Array;
  level: Uint8Array;
  size: Uint8Array;
  style: Uint8Array;
  colorIdx: Uint8Array;
  rotation: Uint8Array;
  abandoned: Uint8Array;
  powered: Uint8Array;
  watered: Uint8Array;
  spawnTick: Uint32Array;
}

const POP_BY_LEVEL = [0, 6, 18, 42];
const COM_JOBS_BY_LEVEL = [0, 4, 14, 32];
const IND_JOBS_BY_LEVEL = [0, 6, 16, 36];
const POWER_BY_LEVEL = [0, 2, 5, 11];
const WATER_BY_LEVEL = [0, 2, 4, 9];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Struct-of-Arrays building store, CS2-inspired RCI/goods/employment model,
 * pollution & land-value evaluator, and lifecycle sim.
 * Zero Three.js dependencies.
 */
export class BuildingSim {
  public readonly maxBuildings: number;
  public readonly active: Uint8Array;
  public readonly tileX: Uint16Array;
  public readonly tileY: Uint16Array;
  public readonly zone: Uint8Array;
  public readonly level: Uint8Array;
  public readonly size: Uint8Array;
  public readonly style: Uint8Array;
  public readonly colorIdx: Uint8Array;
  public readonly rotation: Uint8Array;
  public readonly abandoned: Uint8Array;
  public readonly powered: Uint8Array;
  public readonly watered: Uint8Array;
  public readonly happiness: Uint8Array;
  public readonly abandonedTicks: Uint16Array;
  public readonly spawnTick: Uint32Array;

  public highWater = 0;
  public activeCount = 0;
  public readonly metrics: CityMetrics = {
    population: 0,
    households: 0,
    workforce: 0,
    jobs: 0,
    employed: 0,
    unemploymentPct: 0,
    commercialJobs: 0,
    industrialJobs: 0,
    goodsProduced: 0,
    goodsDemanded: 0,
    demandR: 0.75,
    demandC: 0.35,
    demandI: 0.65,
  };

  private rng = createRng(9001);

  constructor(maxBuildings = MAX_BUILDINGS) {
    this.maxBuildings = maxBuildings;
    this.active = new Uint8Array(maxBuildings);
    this.tileX = new Uint16Array(maxBuildings);
    this.tileY = new Uint16Array(maxBuildings);
    this.zone = new Uint8Array(maxBuildings);
    this.level = new Uint8Array(maxBuildings);
    this.size = new Uint8Array(maxBuildings);
    this.style = new Uint8Array(maxBuildings);
    this.colorIdx = new Uint8Array(maxBuildings);
    this.rotation = new Uint8Array(maxBuildings);
    this.abandoned = new Uint8Array(maxBuildings);
    this.powered = new Uint8Array(maxBuildings);
    this.watered = new Uint8Array(maxBuildings);
    this.happiness = new Uint8Array(maxBuildings);
    this.abandonedTicks = new Uint16Array(maxBuildings);
    this.spawnTick = new Uint32Array(maxBuildings);
  }

  public clear(world?: WorldData): void {
    this.active.fill(0);
    this.abandoned.fill(0);
    this.powered.fill(1);
    this.watered.fill(1);
    this.happiness.fill(100);
    this.abandonedTicks.fill(0);
    this.highWater = 0;
    this.activeCount = 0;
    if (world) {
      world.buildingId.fill(-1);
    }
    this.recomputeMetrics();
  }

  private allocSlot(): number {
    for (let i = 0; i < this.highWater; i++) {
      if (this.active[i] === 0) return i;
    }
    if (this.highWater >= this.maxBuildings) return -1;
    return this.highWater++;
  }

  private removeSlot(world: WorldData, bid: number): boolean {
    if (bid < 0 || bid >= this.highWater || this.active[bid] === 0) return false;
    const bx = this.tileX[bid]!;
    const by = this.tileY[bid]!;
    const bSize = this.size[bid]!;

    for (let dy = 0; dy < bSize; dy++) {
      for (let dx = 0; dx < bSize; dx++) {
        const tx = bx + dx;
        const ty = by + dy;
        if (tx < world.width && ty < world.height) {
          const idx = ty * world.width + tx;
          if (world.buildingId[idx] === bid) {
            world.buildingId[idx] = -1;
          }
        }
      }
    }

    this.active[bid] = 0;
    this.abandoned[bid] = 0;
    this.abandonedTicks[bid] = 0;
    if (this.activeCount > 0) this.activeCount--;
    return true;
  }

  public removeAtTile(world: WorldData, x: number, y: number): boolean {
    if (x < 0 || x >= world.width || y < 0 || y >= world.height) return false;
    const bid = world.buildingId[y * world.width + x]!;
    if (bid < 0) return false;
    return this.removeSlot(world, bid);
  }

  public removeInTileIndices(world: WorldData, indices: number[]): boolean {
    let anyRemoved = false;
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i]!;
      const x = idx % world.width;
      const y = Math.floor(idx / world.width);
      if (this.removeAtTile(world, x, y)) {
        anyRemoved = true;
      }
    }
    if (anyRemoved) {
      this.recomputeMetrics();
    }
    return anyRemoved;
  }

  public recomputeMetrics(
    utilityStats?: UtilityStats,
    taxRates?: { taxR: number; taxC: number; taxI: number },
  ): void {
    let pop = 0;
    let comJobs = 0;
    let indJobs = 0;
    let pwrDemand = 0;
    let wtrDemand = 0;

    for (let i = 0; i < this.highWater; i++) {
      if (this.active[i] === 0 || this.abandoned[i] === 1) continue;
      const lvl = clamp(this.level[i]!, 1, 3);
      const mult = this.size[i] === 2 ? 2 : 1;
      const z = this.zone[i]!;

      pwrDemand += POWER_BY_LEVEL[lvl]! * mult;
      wtrDemand += WATER_BY_LEVEL[lvl]! * mult;

      if (this.powered[i] === 0) continue;

      if (z === ZoneType.Residential) {
        pop += POP_BY_LEVEL[lvl]! * mult;
      } else if (z === ZoneType.Commercial) {
        comJobs += COM_JOBS_BY_LEVEL[lvl]! * mult;
      } else if (z === ZoneType.Industrial) {
        indJobs += IND_JOBS_BY_LEVEL[lvl]! * mult;
      }
    }

    if (utilityStats) {
      utilityStats.powerDemand = pwrDemand;
      utilityStats.waterDemand = wtrDemand;
      utilityStats.sewageDemand = wtrDemand;
    }

    const households = Math.ceil(pop / 2.4);
    const workforce = Math.floor(pop * 0.62);
    const jobs = comJobs + indJobs;
    const employed = Math.min(workforce, jobs);
    const unemploymentPct = workforce > 0
      ? Math.round(((workforce - employed) / workforce) * 100)
      : 0;

    // Industrial production vs commercial + household goods consumption
    const goodsProduced = Math.round(indJobs * 1.45);
    const goodsDemanded = Math.round(pop * 0.36 + comJobs * 0.55);

    this.metrics.population = pop;
    this.metrics.households = households;
    this.metrics.workforce = workforce;
    this.metrics.jobs = jobs;
    this.metrics.employed = employed;
    this.metrics.unemploymentPct = unemploymentPct;
    this.metrics.commercialJobs = comJobs;
    this.metrics.industrialJobs = indJobs;
    this.metrics.goodsProduced = goodsProduced;
    this.metrics.goodsDemanded = goodsDemanded;

    const taxModR = taxRates ? (9 - taxRates.taxR) * 0.045 : 0;
    const taxModC = taxRates ? (9 - taxRates.taxC) * 0.045 : 0;
    const taxModI = taxRates ? (9 - taxRates.taxI) * 0.045 : 0;

    if (pop === 0 && jobs === 0) {
      this.metrics.demandR = clamp(0.75 + taxModR, -1, 1);
      this.metrics.demandC = clamp(0.35 + taxModC, -1, 1);
      this.metrics.demandI = clamp(0.65 + taxModI, -1, 1);
      return;
    }

    // CS2-inspired R/C/I balance + tax rate modifiers:
    const jobVacancies = jobs - workforce * 0.92;
    const dR = (jobVacancies / Math.max(18, jobs + workforce)) * 2.2 + 0.14 + taxModR;

    const targetCom = pop * 0.28;
    const goodsFactor = goodsProduced + 14 >= comJobs ? 1.0 : 0.45;
    const dC = ((targetCom - comJobs) / Math.max(14, targetCom + 10)) * 1.75 * goodsFactor + taxModC;

    const goodsGap = goodsDemanded - goodsProduced;
    const workerSurplus = Math.max(0, workforce - jobs) * 0.55;
    const dI = ((goodsGap + workerSurplus) / Math.max(16, goodsDemanded + indJobs + 10)) * 1.85 + taxModI;

    this.metrics.demandR = clamp(dR, -1, 1);
    this.metrics.demandC = clamp(dC, -1, 1);
    this.metrics.demandI = clamp(dI, -1, 1);
  }

  private getDemandForZone(zoneType: ZoneType): number {
    if (zoneType === ZoneType.Residential) return this.metrics.demandR;
    if (zoneType === ZoneType.Commercial) return this.metrics.demandC;
    if (zoneType === ZoneType.Industrial) return this.metrics.demandI;
    return -1;
  }

  private hasRoadAccess(world: WorldData, x: number, y: number, lotSize: number): boolean {
    for (let dy = 0; dy < lotSize; dy++) {
      for (let dx = 0; dx < lotSize; dx++) {
        const tx = x + dx;
        const ty = y + dy;
        if (tx >= world.width || ty >= world.height) continue;
        const dist = world.roadDist[ty * world.width + tx]!;
        if (dist >= 1 && dist <= MAX_ZONE_DEPTH) {
          return true;
        }
      }
    }
    return false;
  }

  private hasGridCoverage(grid: Uint8Array, world: WorldData, x: number, y: number, lotSize: number): boolean {
    for (let dy = 0; dy < lotSize; dy++) {
      for (let dx = 0; dx < lotSize; dx++) {
        const tx = x + dx;
        const ty = y + dy;
        if (tx >= world.width || ty >= world.height) continue;
        if (grid[ty * world.width + tx] === 1) return true;
      }
    }
    return false;
  }

  /**
   * Computes local industrial pollution in [0, 1] within a 5-tile radius.
   */
  public computePollution(world: WorldData, x: number, y: number): number {
    let pol = 0;
    const minX = Math.max(0, x - 5);
    const maxX = Math.min(world.width - 1, x + 5);
    const minY = Math.max(0, y - 5);
    const maxY = Math.min(world.height - 1, y + 5);

    for (let ny = minY; ny <= maxY; ny++) {
      for (let nx = minX; nx <= maxX; nx++) {
        const bid = world.buildingId[ny * world.width + nx]!;
        if (bid >= 0 && this.active[bid] === 1 && this.zone[bid] === ZoneType.Industrial) {
          const d = Math.hypot(nx - x, ny - y);
          if (d <= 5.5) {
            pol += (1 - d / 6) * 0.25;
          }
        }
      }
    }
    return clamp(pol, 0, 1);
  }

  /**
   * Computes land value in [0, 1] from water proximity, road proximity,
   * neighbor development, and industrial pollution penalty for Residential.
   */
  public computeLandValue(world: WorldData, x: number, y: number, zoneType = ZoneType.Residential): number {
    let score = 0.25;
    const idx = y * world.width + x;
    const roadDist = world.roadDist[idx]!;
    if (roadDist === 1) score += 0.22;
    else if (roadDist === 2) score += 0.14;

    let waterBonus = 0;
    let neighborCount = 0;
    let resNeighbors = 0;
    const minX = Math.max(0, x - 4);
    const maxX = Math.min(world.width - 1, x + 4);
    const minY = Math.max(0, y - 4);
    const maxY = Math.min(world.height - 1, y + 4);

    for (let ny = minY; ny <= maxY; ny++) {
      for (let nx = minX; nx <= maxX; nx++) {
        const nIdx = ny * world.width + nx;
        if (world.tileType[nIdx] === TileType.Water) {
          waterBonus = 0.28;
        }
        const bid = world.buildingId[nIdx]!;
        if (bid >= 0 && this.active[bid] === 1) {
          neighborCount++;
          if (this.zone[bid] === ZoneType.Residential) resNeighbors++;
        }
      }
    }

    score += waterBonus + Math.min(0.24, neighborCount * 0.025);
    if (zoneType === ZoneType.Residential) {
      score -= this.computePollution(world, x, y) * 0.48;
    } else if (zoneType === ZoneType.Commercial) {
      score += Math.min(0.16, resNeighbors * 0.02);
    }

    return clamp(score, 0, 1);
  }

  private canPlaceLot(
    world: WorldData,
    x: number,
    y: number,
    lotSize: number,
    expectedPackedZone: number,
  ): boolean {
    if (x < 0 || y < 0 || x + lotSize > world.width || y + lotSize > world.height) {
      return false;
    }
    for (let dy = 0; dy < lotSize; dy++) {
      for (let dx = 0; dx < lotSize; dx++) {
        const tx = x + dx;
        const ty = y + dy;
        const idx = ty * world.width + tx;
        if (!isTileBuildable(world, tx, ty)) return false;
        if (world.road[idx] !== 0) return false;
        if (world.buildingId[idx] !== -1) return false;
        if (world.zone[idx] !== expectedPackedZone) return false;
      }
    }
    return this.hasRoadAccess(world, x, y, lotSize);
  }

  public stepTick(
    world: WorldData,
    tick: number,
    utilityStats?: UtilityStats,
    taxRates?: { taxR: number; taxC: number; taxI: number },
  ): boolean {
    this.recomputeMetrics(utilityStats, taxRates);
    let changed = false;
    let usedPower = 0;
    let usedWater = 0;

    for (let i = 0; i < this.highWater; i++) {
      if (this.active[i] === 0) continue;
      const bx = this.tileX[i]!;
      const by = this.tileY[i]!;
      const bSize = this.size[i]!;
      const lvl = clamp(this.level[i]!, 1, 3);
      const mult = bSize === 2 ? 2 : 1;
      const bPower = POWER_BY_LEVEL[lvl]! * mult;
      const bWater = WATER_BY_LEVEL[lvl]! * mult;

      const roadOk = this.hasRoadAccess(world, bx, by, bSize);
      const gridPower = this.hasGridCoverage(world.powerGrid, world, bx, by, bSize);
      const gridWater = this.hasGridCoverage(world.waterGrid, world, bx, by, bSize);

      const powerOk = !utilityStats || (gridPower && usedPower + bPower <= utilityStats.powerCapacity);
      const waterOk =
        !utilityStats ||
        (gridWater &&
          usedWater + bWater <= utilityStats.waterCapacity &&
          usedWater + bWater <= utilityStats.sewageCapacity);

      if (powerOk) usedPower += bPower;
      if (waterOk) usedWater += bWater;

      const prevPwr = this.powered[i]!;
      const prevWtr = this.watered[i]!;
      this.powered[i] = powerOk ? 1 : 0;
      this.watered[i] = waterOk ? 1 : 0;
      if (prevPwr !== this.powered[i] || prevWtr !== this.watered[i]) {
        changed = true;
      }

      if (!powerOk || !waterOk) {
        this.happiness[i] = Math.max(0, this.happiness[i]! - 12);
      } else {
        this.happiness[i] = Math.min(100, this.happiness[i]! + 8);
      }

      const shouldAbandon = !roadOk || this.happiness[i]! === 0;
      if (shouldAbandon) {
        if (this.abandoned[i] === 0) {
          this.abandoned[i] = 1;
          this.abandonedTicks[i] = 1;
          changed = true;
        } else {
          this.abandonedTicks[i] = this.abandonedTicks[i]! + 1;
          if (this.abandonedTicks[i]! >= ABANDON_DEMOLISH_TICKS) {
            this.removeSlot(world, i);
            changed = true;
          }
        }
        continue;
      }

      if (this.abandoned[i] === 1) {
        this.abandoned[i] = 0;
        this.abandonedTicks[i] = 0;
        changed = true;
      }

      if (lvl < 3 && powerOk && waterOk && this.rng() < 0.045) {
        const zType = this.zone[i]! as ZoneType;
        const demand = this.getDemandForZone(zType);
        const landVal = this.computeLandValue(world, bx, by, zType);
        const reqLandVal = lvl === 1 ? 0.34 : 0.58;
        if (demand >= UPGRADE_DEMAND_THRESHOLD && landVal >= reqLandVal) {
          this.level[i] = lvl + 1;
          this.spawnTick[i] = tick;
          changed = true;
        }
      }
    }

    if (this.activeCount < this.maxBuildings) {
      const totalTiles = world.width * world.height;
      let spawned = 0;

      for (let probe = 0; probe < PROBES_PER_TICK && spawned < SPAWNS_PER_TICK; probe++) {
        const idx = Math.floor(this.rng() * totalTiles);
        const packed = world.zone[idx]!;
        if (packed === 0 || world.buildingId[idx] !== -1) continue;

        const zoneType = unpackZoneType(packed);
        if (zoneType === ZoneType.None) continue;
        if (this.getDemandForZone(zoneType) < SPAWN_DEMAND_THRESHOLD) continue;

        const x = idx % world.width;
        const y = Math.floor(idx / world.width);
        const high = isZoneHighDensity(packed);

        let lotSize = 1;
        if (high && this.rng() < 0.5 && this.canPlaceLot(world, x, y, 2, packed)) {
          lotSize = 2;
        } else if (!this.canPlaceLot(world, x, y, 1, packed)) {
          continue;
        }

        const slot = this.allocSlot();
        if (slot === -1) break;

        this.active[slot] = 1;
        this.tileX[slot] = x;
        this.tileY[slot] = y;
        this.zone[slot] = zoneType;
        this.level[slot] = high ? 2 : 1;
        this.size[slot] = lotSize;
        this.style[slot] = this.rng() < 0.5 ? 0 : 1;
        this.colorIdx[slot] = Math.floor(this.rng() * 4);
        this.rotation[slot] = Math.floor(this.rng() * 4);
        this.abandoned[slot] = 0;
        this.powered[slot] = (!utilityStats || this.hasGridCoverage(world.powerGrid, world, x, y, lotSize)) ? 1 : 0;
        this.watered[slot] = (!utilityStats || this.hasGridCoverage(world.waterGrid, world, x, y, lotSize)) ? 1 : 0;
        this.happiness[slot] = 80;
        this.abandonedTicks[slot] = 0;
        this.spawnTick[slot] = tick;
        this.activeCount++;

        for (let dy = 0; dy < lotSize; dy++) {
          for (let dx = 0; dx < lotSize; dx++) {
            const tidx = (y + dy) * world.width + (x + dx);
            world.buildingId[tidx] = slot;
            world.flags[tidx] = (world.flags[tidx]! & ~TileFlag.HasTree);
          }
        }

        spawned++;
        changed = true;
      }
    }

    if (changed) {
      this.recomputeMetrics(utilityStats, taxRates);
    }
    return changed;
  }

  public toSnapshot(): BuildingSnapshot {
    const len = this.highWater;
    return {
      highWater: len,
      activeCount: this.activeCount,
      active: this.active.slice(0, len),
      tileX: this.tileX.slice(0, len),
      tileY: this.tileY.slice(0, len),
      zone: this.zone.slice(0, len),
      level: this.level.slice(0, len),
      size: this.size.slice(0, len),
      style: this.style.slice(0, len),
      colorIdx: this.colorIdx.slice(0, len),
      rotation: this.rotation.slice(0, len),
      abandoned: this.abandoned.slice(0, len),
      powered: this.powered.slice(0, len),
      watered: this.watered.slice(0, len),
      spawnTick: this.spawnTick.slice(0, len),
    };
  }
}
