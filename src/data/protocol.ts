import type { RoadGraphSnapshot } from '../sim/roadGraph';
import type { TerraformMode } from '../sim/terrainGen';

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
    };

export interface WorldSnapshotPayload {
  width: number;
  height: number;
  seed: number;
  waterLevel: number;
  terrainHeight: Float32Array;
  tileType: Uint8Array;
  zone: Uint8Array;
  road: Uint8Array;
  flags: Uint8Array;
  tick: number;
  speed: SimSpeed;
}

export type WorkerToMainMessage =
  | { type: 'worldSnapshot'; payload: WorldSnapshotPayload }
  | { type: 'tickSnapshot'; tick: number; speed: SimSpeed }
  | { type: 'roadGraphSnapshot'; payload: RoadGraphSnapshot };
