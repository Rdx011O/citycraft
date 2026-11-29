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

export const enum UtilityType {
  None = 0,
  PowerPlant = 1,
  WaterPump = 2,
  SewageOutlet = 3,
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
  /** Packed zone per tile: bits 0..1 = ZoneType, bit 2 = high density (0x04) */
  zone: Uint8Array;
  /** Road flag (0 = no road, 1 = road tile) per tile */
  road: Uint8Array;
  /** Distance in tiles to nearest road (0 = road, 1..4 = zoneable, 255 = too far) */
  roadDist: Uint8Array;
  /** Bitmask of TileFlag per tile (buildability, tree presence) */
  flags: Uint8Array;
  /** Building slot index per tile (-1 = none) */
  buildingId: Int16Array;
  /** Utility building type on tile (UtilityType) */
  utility: Uint8Array;
  /** Power grid reachability (0 = unreached, 1 = powered network) */
  powerGrid: Uint8Array;
  /** Water/sewage grid reachability (0 = unreached, 1 = watered network) */
  waterGrid: Uint8Array;
}

export function createWorldData(
  width = MAP_SIZE,
  height = MAP_SIZE,
  seed = 1337,
  waterLevel = 0,
): WorldData {
  const count = width * height;
  const roadDist = new Uint8Array(count);
  roadDist.fill(255);
  const buildingId = new Int16Array(count);
  buildingId.fill(-1);

  return {
    width,
    height,
    seed,
    waterLevel,
    terrainHeight: new Float32Array(count),
    tileType: new Uint8Array(count),
    zone: new Uint8Array(count),
    road: new Uint8Array(count),
    roadDist,
    flags: new Uint8Array(count),
    buildingId,
    utility: new Uint8Array(count),
    powerGrid: new Uint8Array(count),
    waterGrid: new Uint8Array(count),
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

export function packZone(type: ZoneType, highDensity: boolean): number {
  if (type === ZoneType.None) return 0;
  return (type & 0x03) | (highDensity ? 0x04 : 0);
}

export function unpackZoneType(packed: number): ZoneType {
  return (packed & 0x03) as ZoneType;
}

export function isZoneHighDensity(packed: number): boolean {
  return (packed & 0x04) !== 0;
}
