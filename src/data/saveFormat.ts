import type { BuildingSnapshot } from '../sim/buildingSim';
import type { EconomyState } from '../sim/economySim';
import type { RoadGraphSnapshot } from '../sim/roadGraph';
import type { UtilityPlacement } from '../sim/utilitySim';

export const SAVE_FORMAT_VERSION = 1;

export interface SaveSlotSummary {
  name: string;
  version: number;
  savedAt: number;
  seed: number;
  day: number;
  population: number;
  money: number;
}

export interface CitySaveData {
  version: number;
  name: string;
  savedAt: number;
  width: number;
  height: number;
  seed: number;
  waterLevel: number;
  tick: number;
  terrainHeight: Float32Array;
  tileType: Uint8Array;
  zone: Uint8Array;
  road: Uint8Array;
  roadDist: Uint8Array;
  flags: Uint8Array;
  buildingId: Int16Array;
  utility: Uint8Array;
  roadGraph: RoadGraphSnapshot;
  buildings: BuildingSnapshot;
  utilities: UtilityPlacement[];
  economy: EconomyState;
  population: number;
}

export function validateSaveData(raw: unknown): { ok: true; data: CitySaveData } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Save data is empty or corrupted.' };
  }
  const obj = raw as Partial<CitySaveData>;
  if (typeof obj.version !== 'number') {
    return { ok: false, error: 'Missing save format version.' };
  }
  if (obj.version !== SAVE_FORMAT_VERSION) {
    return {
      ok: false,
      error: `Incompatible save version v${obj.version} (expected v${SAVE_FORMAT_VERSION}).`,
    };
  }
  if (
    typeof obj.width !== 'number' ||
    typeof obj.height !== 'number' ||
    !(obj.terrainHeight instanceof Float32Array) ||
    !(obj.tileType instanceof Uint8Array) ||
    !obj.roadGraph ||
    !obj.buildings ||
    !obj.economy
  ) {
    return { ok: false, error: 'Save file is missing required city data.' };
  }
  return { ok: true, data: obj as CitySaveData };
}
