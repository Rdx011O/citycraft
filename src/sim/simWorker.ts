import { MAP_SIZE } from '../core/constants';
import type { MainToWorkerMessage, SimSpeed, WorkerToMainMessage } from '../data/protocol';
import { createWorldData } from '../data/world';
import { RoadGraph } from './roadGraph';
import { applyTerraform, generateTerrain } from './terrainGen';

const BASE_TICKS_PER_SEC = 5;

const world = createWorldData(MAP_SIZE, MAP_SIZE, 1337);
const roadGraph = new RoadGraph();
let tick = 0;
let speed: SimSpeed = 1;
let timerId: ReturnType<typeof setInterval> | null = null;

function post(msg: WorkerToMainMessage, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    self.postMessage(msg, { transfer });
  } else {
    self.postMessage(msg);
  }
}

function sendWorldSnapshot(): void {
  const terrainHeight = new Float32Array(world.terrainHeight);
  const tileType = new Uint8Array(world.tileType);
  const zone = new Uint8Array(world.zone);
  const road = new Uint8Array(world.road);
  const flags = new Uint8Array(world.flags);

  post(
    {
      type: 'worldSnapshot',
      payload: {
        width: world.width,
        height: world.height,
        seed: world.seed,
        waterLevel: world.waterLevel,
        terrainHeight,
        tileType,
        zone,
        road,
        flags,
        tick,
        speed,
      },
    },
    [
      terrainHeight.buffer,
      tileType.buffer,
      zone.buffer,
      road.buffer,
      flags.buffer,
    ],
  );
}

function sendRoadGraphSnapshot(): void {
  const snap = roadGraph.toSnapshot();
  post(
    { type: 'roadGraphSnapshot', payload: snap },
    [
      snap.nodeX.buffer,
      snap.nodeY.buffer,
      snap.nodeActive.buffer,
      snap.edgeA.buffer,
      snap.edgeB.buffer,
      snap.edgeType.buffer,
      snap.edgeLength.buffer,
      snap.edgeActive.buffer,
    ],
  );
}

function stepSimulation(): void {
  tick += 1;
  post({ type: 'tickSnapshot', tick, speed });
}

function rescheduleTimer(): void {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
  if (speed === 0) return;

  const intervalMs = 1000 / (BASE_TICKS_PER_SEC * speed);
  timerId = setInterval(stepSimulation, intervalMs);
}

self.onmessage = (e: MessageEvent<MainToWorkerMessage>) => {
  const msg = e.data;
  switch (msg.type) {
    case 'init': {
      tick = 0;
      roadGraph.clear();
      generateTerrain(world, msg.seed);
      sendWorldSnapshot();
      sendRoadGraphSnapshot();
      rescheduleTimer();
      break;
    }
    case 'regenerate': {
      tick = 0;
      roadGraph.clear();
      generateTerrain(world, msg.seed);
      sendWorldSnapshot();
      sendRoadGraphSnapshot();
      break;
    }
    case 'setSpeed': {
      speed = msg.speed;
      rescheduleTimer();
      post({ type: 'tickSnapshot', tick, speed });
      break;
    }
    case 'buildRoad': {
      const created = roadGraph.addRoadSegment(msg.x1, msg.y1, msg.x2, msg.y2, msg.roadType);
      if (created.length > 0) {
        sendRoadGraphSnapshot();
      }
      break;
    }
    case 'buildRoadChain': {
      let anyCreated = false;
      for (let i = 0; i < msg.points.length - 1; i++) {
        const a = msg.points[i]!;
        const b = msg.points[i + 1]!;
        const created = roadGraph.addRoadSegment(a.x, a.y, b.x, b.y, msg.roadType);
        if (created.length > 0) anyCreated = true;
      }
      if (anyCreated) {
        sendRoadGraphSnapshot();
      }
      break;
    }
    case 'removeRoadEdge': {
      if (roadGraph.removeEdge(msg.edgeId)) {
        sendRoadGraphSnapshot();
      }
      break;
    }
    case 'upgradeRoadEdge': {
      if (roadGraph.setEdgeType(msg.edgeId, msg.roadType)) {
        sendRoadGraphSnapshot();
      }
      break;
    }
    case 'terraform': {
      if (applyTerraform(world, msg.tileX, msg.tileY, msg.brushSize, msg.mode, msg.meters)) {
        sendWorldSnapshot();
      }
      break;
    }
  }
};
