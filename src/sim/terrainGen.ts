import { TileFlag, TileType, ZoneType, type WorldData } from '../data/world';
import { createRng, SeededNoise2D } from './noise';

export const DEFAULT_WATER_LEVEL = 0.0;
export type TerraformMode = 'raise' | 'dig' | 'flatten';

/**
 * Classifies a tile's type and buildability from its height.
 */
function classifyTile(
  world: WorldData,
  idx: number,
  h: number,
  keepTree: boolean,
): void {
  if (h <= world.waterLevel) {
    world.tileType[idx] = TileType.Water;
    world.flags[idx] = TileFlag.None;
  } else if (h <= world.waterLevel + 0.55) {
    world.tileType[idx] = TileType.Sand;
    world.flags[idx] = TileFlag.Buildable;
  } else if (h <= 3.7) {
    world.tileType[idx] = TileType.Grass;
    world.flags[idx] = keepTree ? TileFlag.Buildable | TileFlag.HasTree : TileFlag.Buildable;
  } else {
    world.tileType[idx] = TileType.Rock;
    world.flags[idx] = TileFlag.Buildable;
  }
}

/**
 * Modifies terrain height in a brushSize x brushSize square around (tileX, tileY).
 */
export function applyTerraform(
  world: WorldData,
  tileX: number,
  tileY: number,
  brushSize: number,
  mode: TerraformMode,
  meters: number,
): boolean {
  const size = Math.max(1, Math.min(5, Math.round(brushSize)));
  const halfOffset = Math.floor((size - 1) * 0.5);
  const minX = Math.max(0, Math.min(world.width - size, tileX - halfOffset));
  const minY = Math.max(0, Math.min(world.height - size, tileY - halfOffset));
  const amount = Math.max(0.1, Math.min(25, Math.abs(meters)));
  const targetLevel = Math.max(-8, Math.min(25, meters));

  let changed = false;
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const tx = minX + dx;
      const ty = minY + dy;
      const idx = ty * world.width + tx;
      const prev = world.terrainHeight[idx]!;
      let next = prev;

      if (mode === 'raise') {
        next = Math.min(25, prev + amount);
      } else if (mode === 'dig') {
        next = Math.max(-8, prev - amount);
      } else {
        next = targetLevel;
      }

      if (Math.abs(next - prev) > 1e-4) {
        world.terrainHeight[idx] = next;
        classifyTile(world, idx, next, false);
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * Populates the WorldData typed arrays with seeded hills, a meandering river,
 * a lake basin, tile types, buildability flags, and tree placements.
 */
export function generateTerrain(world: WorldData, seed: number): void {
  const { width, height, terrainHeight, tileType, zone, road, flags } = world;
  world.seed = seed;
  world.waterLevel = DEFAULT_WATER_LEVEL;

  const hillNoise = new SeededNoise2D(seed);
  const riverNoise = new SeededNoise2D(seed + 1013);
  const forestNoise = new SeededNoise2D(seed + 2027);
  const rng = createRng(seed + 3049);

  const scaleFactor = width / 128;

  // Pick a deterministic lake center in one quadrant
  const lakeCenterX = width * (0.28 + rng() * 0.44);
  const lakeCenterY = height * (0.28 + rng() * 0.44);
  const lakeRadius = (11 + rng() * 7) * scaleFactor;

  // River meanders from top/left edge across the map
  const riverBaseX = width * (0.3 + rng() * 0.4);
  const riverAngle = (rng() - 0.5) * 0.7;
  const cosA = Math.cos(riverAngle);
  const sinA = Math.sin(riverAngle);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;

      // Gentle rolling hills + valley/ridge contrast
      const baseHills = hillNoise.fbm(x * 0.016, y * 0.016, 4, 2.0, 0.52);
      const ridge = Math.abs(hillNoise.fbm(x * 0.01 + 31.7, y * 0.01 + 17.3, 3));
      const detail = hillNoise.sample(x * 0.045, y * 0.045) * 0.35;
      let h = 1.75 + baseHills * 4.1 + ridge * 2.4 + detail;

      // Carve meandering river channel
      const rx = (x - riverBaseX) * cosA - (y - height * 0.5) * sinA;
      const ry = (x - riverBaseX) * sinA + (y - height * 0.5) * cosA;
      const meander = riverNoise.fbm(ry * 0.015, 4.2, 3) * (16.0 * scaleFactor);
      const distToRiver = Math.abs(rx - meander);
      const riverWidth = (4.2 + riverNoise.sample(ry * 0.03, 1.1) * 1.4) * scaleFactor;
      if (distToRiver < riverWidth * 2.4) {
        const t = Math.max(0, 1 - distToRiver / (riverWidth * 2.4));
        const smooth = t * t * (3 - 2 * t);
        h -= smooth * 4.2;
      }

      // Carve lake basin
      const ldx = x - lakeCenterX;
      const ldy = y - lakeCenterY;
      const lakeWarp = riverNoise.sample(x * 0.05, y * 0.05) * 3.2;
      const distToLake = Math.hypot(ldx, ldy) + lakeWarp;
      if (distToLake < lakeRadius * 1.6) {
        const t = Math.max(0, 1 - distToLake / (lakeRadius * 1.6));
        const smooth = t * t * (3 - 2 * t);
        h -= smooth * 3.8;
      }

      terrainHeight[idx] = h;
      zone[idx] = ZoneType.None;
      road[idx] = 0;

      if (h <= DEFAULT_WATER_LEVEL) {
        tileType[idx] = TileType.Water;
        flags[idx] = TileFlag.None; // Water is unbuildable
      } else if (h <= DEFAULT_WATER_LEVEL + 0.55) {
        tileType[idx] = TileType.Sand;
        flags[idx] = TileFlag.Buildable;
      } else if (h <= 3.7) {
        tileType[idx] = TileType.Grass;
        // Scatter trees in natural forest groves on grass tiles
        const grove = forestNoise.fbm(x * 0.06, y * 0.06, 3);
        const hasTree = grove > 0.04 && rng() < 0.34;
        flags[idx] = hasTree ? TileFlag.Buildable | TileFlag.HasTree : TileFlag.Buildable;
      } else {
        tileType[idx] = TileType.Rock;
        flags[idx] = TileFlag.Buildable;
      }
    }
  }
}
