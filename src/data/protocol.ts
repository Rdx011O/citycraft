import type { UtilityType, ZoneType } from '../data/world';
import type { BuildingSnapshot, CityMetrics } from '../sim/buildingSim';
import type { EconomyState } from '../sim/economySim';
import type { RoadGraphSnapshot } from '../sim/roadGraph';
import type { TerraformMode } from '../sim/terrainGen';
import type { UtilityStats } from '../sim/utilitySim';
import type { CitySaveData } from './saveFormat';

export type SimSpeed = 0 | 1 | 2 | 3;

export type MainToWorkerMessage =
  | { type: 'init'; seed: number }
  | { type: 'setSpeed'; speed: SimSpeed }
  | { type: 'regenerate'; seed: number }
  | { type: 'buildRoad'; x1: number; y1: number; x2: number; y2: number; roadType: number }
  | { type: 'buildRoadChain'; points: Array<{ x: number; y: number }>; roadType: number }
  | { type: 'removeRoadEdge'; edgeId: number }
  | { type: 'upgradeRoadEdge'; edgeId: number; roadType: number }
  | {
      type: 'terraform';
      tileX: number;
      tileY: number;
      brushSize: number;
      mode: TerraformMode;
      meters: number;
    }
  | {
      type: 'paintZone';
      tileX: number;
      tileY: number;
      brushSize: number;
      zoneType: ZoneType;
      highDensity: boolean;
    }
  | { type: 'demolishBuilding'; tileX: number; tileY: number }
  | { type: 'placeUtility'; tileX: number; tileY: number; utilityType: UtilityType }
  | { type: 'removeUtility'; tileX: number; tileY: number }
  | { type: 'setTaxRates'; taxR: number; taxC: number; taxI: number }
  | { type: 'takeLoan' }
  | { type: 'repayLoan' }
  | { type: 'exportSave'; slotName: string }
  | { type: 'loadSave'; saveData: CitySaveData };

export interface WorldSnapshotPayload {
  width: number;
  height: number;
  seed: number;
  waterLevel: number;
  terrainHeight: Float32Array;
  tileType: Uint8Array;
  zone: Uint8Array;
  road: Uint8Array;
  roadDist: Uint8Array;
  flags: Uint8Array;
  buildingId: Int16Array;
  utility: Uint8Array;
  powerGrid: Uint8Array;
  waterGrid: Uint8Array;
  tick: number;
  speed: SimSpeed;
}

export type WorkerToMainMessage =
  | { type: 'worldSnapshot'; payload: WorldSnapshotPayload }
  | {
      type: 'tickSnapshot';
      tick: number;
      speed: SimSpeed;
      metrics: CityMetrics;
      utilityStats: UtilityStats;
      economy: EconomyState;
    }
  | { type: 'roadGraphSnapshot'; payload: RoadGraphSnapshot }
  | { type: 'buildingSnapshot'; payload: BuildingSnapshot }
  | { type: 'saveExported'; slotName: string; saveData: CitySaveData }
  | { type: 'actionRejected'; reason: string };
