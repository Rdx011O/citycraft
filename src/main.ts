import type { MainToWorkerMessage, WorkerToMainMessage } from './data/protocol';
import type { WorldData } from './data/world';
import { SceneManager } from './render/SceneManager';
import { StatsOverlay } from './ui/StatsOverlay';

const app = document.getElementById('app');
if (!app) {
  throw new Error('Missing #app container element');
}

const sceneManager = new SceneManager(app);
const simWorker = new Worker(new URL('./sim/simWorker.ts', import.meta.url), {
  type: 'module',
});

function sendToWorker(msg: MainToWorkerMessage): void {
  simWorker.postMessage(msg);
}

const statsOverlay = new StatsOverlay(document.body, {
  onBrushChange: (size) => {
    sceneManager.setBrushSize(size);
  },
  onSpeedChange: (speed) => {
    sendToWorker({ type: 'setSpeed', speed });
  },
  onSeedChange: (seed) => {
    sendToWorker({ type: 'regenerate', seed });
  },
});

simWorker.onmessage = (e: MessageEvent<WorkerToMainMessage>) => {
  const msg = e.data;
  if (msg.type === 'worldSnapshot') {
    const p = msg.payload;
    const world: WorldData = {
      width: p.width,
      height: p.height,
      seed: p.seed,
      waterLevel: p.waterLevel,
      terrainHeight: p.terrainHeight,
      tileType: p.tileType,
      zone: p.zone,
      road: p.road,
      flags: p.flags,
    };
    sceneManager.applyWorldSnapshot(world);
    statsOverlay.setTick(p.tick);
    statsOverlay.setSpeed(p.speed);
    statsOverlay.setSeed(p.seed);
  } else if (msg.type === 'tickSnapshot') {
    statsOverlay.setTick(msg.tick);
    statsOverlay.setSpeed(msg.speed);
  }
};

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
    return;
  }
  if (e.code >= 'Digit1' && e.code <= 'Digit5') {
    const size = Number(e.code.slice(5));
    sceneManager.setBrushSize(size);
    statsOverlay.setActiveBrush(size);
  } else if (e.code === 'Space') {
    e.preventDefault();
  }
});

sceneManager.setStatsCallback((stats) => {
  statsOverlay.update(stats);
});

sendToWorker({ type: 'init', seed: 1337 });
sceneManager.start();
