import { MAP_SIZE } from '../core/constants';

export const enum TileType {
  Water = 0,
  Sand = 1,
  Grass = 2,
  Rock = 3,
}

export const enum ZoneType {
  None = 0,
  Residential = 1,
  Commercial = 2,
  Industrial = 3,
}

export const enum TileFlag {
  None = 0,
  Buildable = 1 << 0,
  HasTree = 1 << 1,
}

export interface WorldData {
  readonly width: number;
  readonly height: number;
  seed: number;
  waterLevel: number;
  /** Height per tile (length = width * height) */
  terrainHeight: Float32Array;
  /** TileType per tile */
  tileType: Uint8Array;
  /** ZoneType per tile */
  zone: Uint8Array;
  /** Road flag (0 = no road, 1+ = road) per tile */
  road: Uint8Array;
  /** Bitmask of TileFlag per tile (buildability, tree presence) */
  flags: Uint8Array;
}

export function createWorldData(
  width = MAP_SIZE,
  height = MAP_SIZE,
  seed = 1337,
  waterLevel = 0,
): WorldData {
  const count = width * height;
  return {
    width,
    height,
    seed,
    waterLevel,
    terrainHeight: new Float32Array(count),
    tileType: new Uint8Array(count),
    zone: new Uint8Array(count),
    road: new Uint8Array(count),
    flags: new Uint8Array(count),
  };
}

export function tileIndex(x: number, y: number, width = MAP_SIZE): number {
  return y * width + x;
}

export function isTileBuildable(world: WorldData, x: number, y: number): boolean {
  if (x < 0 || x >= world.width || y < 0 || y >= world.height) return false;
  const idx = y * world.width + x;
  return (world.flags[idx]! & TileFlag.Buildable) !== 0;
}
