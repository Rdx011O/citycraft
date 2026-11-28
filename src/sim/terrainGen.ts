import { TileFlag, TileType, ZoneType, type WorldData } from '../data/world';
import { createRng, SeededNoise2D } from './noise';

export const DEFAULT_WATER_LEVEL = 0.0;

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

  // Pick a deterministic lake center in one quadrant
  const lakeCenterX = width * (0.28 + rng() * 0.44);
  const lakeCenterY = height * (0.28 + rng() * 0.44);
  const lakeRadius = 11 + rng() * 7;

  // River meanders from top/left edge across the map
  const riverBaseX = width * (0.3 + rng() * 0.4);
  const riverAngle = (rng() - 0.5) * 0.7;
  const cosA = Math.cos(riverAngle);
  const sinA = Math.sin(riverAngle);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;

      // Gentle rolling hills + subtle detail
      const baseHills = hillNoise.fbm(x * 0.022, y * 0.022, 4, 2.0, 0.5);
      const ridge = Math.abs(hillNoise.fbm(x * 0.014 + 31.7, y * 0.014 + 17.3, 3));
      let h = 1.65 + baseHills * 3.8 + ridge * 2.1;

      // Carve meandering river channel
      const rx = (x - riverBaseX) * cosA - (y - height * 0.5) * sinA;
      const ry = (x - riverBaseX) * sinA + (y - height * 0.5) * cosA;
      const meander = riverNoise.fbm(ry * 0.02, 4.2, 3) * 16.0;
      const distToRiver = Math.abs(rx - meander);
      const riverWidth = 4.2 + riverNoise.sample(ry * 0.04, 1.1) * 1.4;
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
