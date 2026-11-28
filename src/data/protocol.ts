export type SimSpeed = 0 | 1 | 2 | 3;

export type MainToWorkerMessage =
  | { type: 'init'; seed: number }
  | { type: 'setSpeed'; speed: SimSpeed }
  | { type: 'regenerate'; seed: number };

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
  | { type: 'tickSnapshot'; tick: number; speed: SimSpeed };
