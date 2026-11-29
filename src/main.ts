import type { MainToWorkerMessage, SimSpeed, WorkerToMainMessage } from './data/protocol';
import {
  AUTOSAVE_SLOT,
  deleteCitySlot,
  listSaveSlots,
  loadCitySlot,
  saveCitySlot,
} from './data/saveDb';
import type { WorldData } from './data/world';
import { SceneManager } from './render/SceneManager';
import { BudgetPanel } from './ui/BudgetPanel';
import { BuildingInspector } from './ui/BuildingInspector';
import { RciMeter } from './ui/RciMeter';
import { SaveLoadModal } from './ui/SaveLoadModal';
import { StatsOverlay } from './ui/StatsOverlay';
import { Toolbar } from './ui/Toolbar';
import { TopBar } from './ui/TopBar';

const app = document.getElementById('app');
if (!app) {
  throw new Error('Missing #app container element');
}

const sceneManager = new SceneManager(app);
const rciMeter = new RciMeter(document.body);
const simWorker = new Worker(new URL('./sim/simWorker.ts', import.meta.url), {
  type: 'module',
});

let lastAutosaveDay = 1;
let currentSpeed: SimSpeed = 1;

function sendToWorker(msg: MainToWorkerMessage): void {
  simWorker.postMessage(msg);
}

const budgetPanel = new BudgetPanel(document.body, {
  onTaxChange: (taxR, taxC, taxI) => {
    sendToWorker({ type: 'setTaxRates', taxR, taxC, taxI });
  },
  onTakeLoan: () => sendToWorker({ type: 'takeLoan' }),
  onRepayLoan: () => sendToWorker({ type: 'repayLoan' }),
});

async function refreshSaveSlots(): Promise<void> {
  try {
    const slots = await listSaveSlots();
    saveLoadModal.renderSlots(slots);
  } catch {
    saveLoadModal.setStatus('IndexedDB unavailable.', true);
  }
}

const saveLoadModal = new SaveLoadModal(document.body, {
  onSaveSlot: (slotName) => {
    sendToWorker({ type: 'exportSave', slotName });
  },
  onLoadSlot: async (slotName) => {
    const res = await loadCitySlot(slotName);
    if (!res.ok) {
      saveLoadModal.setStatus(res.error, true);
      topBar.showAlert(res.error);
      return;
    }
    sendToWorker({ type: 'loadSave', saveData: res.data });
    lastAutosaveDay = res.data.economy.day;
    saveLoadModal.setStatus(`Loaded "${slotName}".`);
    saveLoadModal.hide();
  },
  onDeleteSlot: async (slotName) => {
    await deleteCitySlot(slotName);
    await refreshSaveSlots();
  },
  onNewGame: (seed) => {
    lastAutosaveDay = 1;
    sendToWorker({ type: 'regenerate', seed });
  },
  onRefreshSlots: () => {
    void refreshSaveSlots();
  },
});

const topBar = new TopBar(document.body, {
  onToggleBudget: () => {
    saveLoadModal.hide();
    budgetPanel.toggle();
  },
  onToggleSaveLoad: () => {
    budgetPanel.hide();
    saveLoadModal.toggle();
  },
});

const buildingInspector = new BuildingInspector(document.body, (tileX, tileY) => {
  sendToWorker({ type: 'demolishBuilding', tileX, tileY });
});

sceneManager.setActionErrorCallback((message) => {
  topBar.showAlert(message);
});

sceneManager.setInspectBuildingCallback((info) => {
  if (info) buildingInspector.show(info);
  else buildingInspector.hide();
});

const statsOverlay = new StatsOverlay(document.body, {
  onBrushChange: (size) => {
    sceneManager.setBrushSize(size);
  },
  onSpeedChange: (speed) => {
    sendToWorker({ type: 'setSpeed', speed });
  },
  onSeedChange: (seed) => {
    lastAutosaveDay = 1;
    sendToWorker({ type: 'regenerate', seed });
  },
});

const toolbar = new Toolbar(document.body, {
  onToolModeChange: (mode) => {
    sceneManager.setToolMode(mode);
  },
  onDrawModeChange: (mode) => {
    sceneManager.setDrawMode(mode);
  },
  onRoadTypeChange: (type) => {
    sceneManager.setRoadType(type);
  },
  onTerraformModeChange: (mode) => {
    sceneManager.setTerraformMode(mode);
  },
  onTerraformMetersChange: (meters) => {
    sceneManager.setTerraformMeters(meters);
  },
  onZoneTypeChange: (zoneType) => {
    sceneManager.setZoneType(zoneType);
  },
  onZoneDensityChange: (highDensity) => {
    sceneManager.setZoneDensity(highDensity);
  },
  onUtilityTypeChange: (utilityType) => {
    sceneManager.setUtilityType(utilityType);
  },
  onOverlayChange: (overlay) => {
    sceneManager.setOverlayMode(overlay);
  },
});

sceneManager.setUtilityCallbacks({
  onPlaceUtility: (tileX, tileY, utilityType) => {
    sendToWorker({ type: 'placeUtility', tileX, tileY, utilityType });
  },
  onRemoveUtility: (tileX, tileY) => {
    sendToWorker({ type: 'removeUtility', tileX, tileY });
  },
  onUtilityPreview: (valid, canPlace, reason) => {
    toolbar.updateUtilityPreview(valid, canPlace, reason);
  },
});

sceneManager.setTerraformCallback((tileX, tileY, brushSize, mode, meters) => {
  sendToWorker({ type: 'terraform', tileX, tileY, brushSize, mode, meters });
});

sceneManager.setTerrainPreviewCallback((valid, elev, brushSize) => {
  toolbar.updateTerrainPreview(valid, elev, brushSize);
});

sceneManager.setPaintZoneCallback((tileX, tileY, brushSize, zoneType, highDensity) => {
  sendToWorker({ type: 'paintZone', tileX, tileY, brushSize, zoneType, highDensity });
});

sceneManager.setZonePreviewCallback((valid, zoneable, brushSize) => {
  toolbar.updateZonePreview(valid, zoneable, brushSize);
});

sceneManager.setRoadToolCallbacks({
  onBuildRoadChain: (points, roadType) => {
    sendToWorker({ type: 'buildRoadChain', points, roadType });
  },
  onRemoveEdge: (edgeId) => {
    sendToWorker({ type: 'removeRoadEdge', edgeId });
  },
  onUpgradeEdge: (edgeId, roadType) => {
    sendToWorker({ type: 'upgradeRoadEdge', edgeId, roadType });
  },
});

sceneManager.setRoadPreviewCallback((preview) => {
  toolbar.updatePreview(preview);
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
      roadDist: p.roadDist,
      flags: p.flags,
      buildingId: p.buildingId,
      utility: p.utility,
      powerGrid: p.powerGrid,
      waterGrid: p.waterGrid,
    };
    sceneManager.applyWorldSnapshot(world);
    statsOverlay.setTick(p.tick);
    statsOverlay.setSpeed(p.speed);
    statsOverlay.setSeed(p.seed);
  } else if (msg.type === 'tickSnapshot') {
    currentSpeed = msg.speed;
    sceneManager.setSimClock(msg.tick, msg.speed);
    statsOverlay.setTick(msg.tick);
    statsOverlay.setSpeed(msg.speed);
    rciMeter.update(msg.metrics, msg.utilityStats);
    topBar.update(msg.economy, msg.metrics.population, sceneManager.getDayPhaseLabel());
    budgetPanel.update(msg.economy);

    // Autosave every 15 in-game days
    if (msg.economy.day - lastAutosaveDay >= 15) {
      lastAutosaveDay = msg.economy.day;
      sendToWorker({ type: 'exportSave', slotName: AUTOSAVE_SLOT });
    }
  } else if (msg.type === 'roadGraphSnapshot') {
    sceneManager.applyRoadGraphSnapshot(msg.payload);
    statsOverlay.setRoadCounts(msg.payload.nodeCount, msg.payload.edgeCount);
  } else if (msg.type === 'buildingSnapshot') {
    sceneManager.applyBuildingSnapshot(msg.payload);
    statsOverlay.setBuildingCount(msg.payload.activeCount);
  } else if (msg.type === 'saveExported') {
    void saveCitySlot(msg.slotName, msg.saveData).then(() => {
      if (msg.slotName !== AUTOSAVE_SLOT) {
        saveLoadModal.setStatus(`Saved "${msg.slotName}".`);
        void refreshSaveSlots();
      }
    });
  } else if (msg.type === 'actionRejected') {
    topBar.showAlert(msg.reason);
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
    const nextSpeed: SimSpeed = currentSpeed === 0 ? 1 : 0;
    sendToWorker({ type: 'setSpeed', speed: nextSpeed });
    statsOverlay.setSpeed(nextSpeed);
  } else if (e.code === 'Escape') {
    if (toolbar.getToolMode() !== 'none') {
      toolbar.setToolMode('none');
      sceneManager.setToolMode('none');
    }
    budgetPanel.hide();
    saveLoadModal.hide();
    buildingInspector.hide();
  } else if (e.code === 'KeyR') {
    const next = toolbar.getToolMode() === 'road' ? 'none' : 'road';
    toolbar.setToolMode(next);
    sceneManager.setToolMode(next);
  } else if (e.code === 'KeyZ') {
    const next = toolbar.getToolMode() === 'zone' ? 'none' : 'zone';
    toolbar.setToolMode(next);
    sceneManager.setToolMode(next);
  } else if (e.code === 'KeyU') {
    const next = toolbar.getToolMode() === 'utility' ? 'none' : 'utility';
    toolbar.setToolMode(next);
    sceneManager.setToolMode(next);
  } else if (e.code === 'KeyG') {
    const next = toolbar.getToolMode() === 'upgrade' ? 'none' : 'upgrade';
    toolbar.setToolMode(next);
    sceneManager.setToolMode(next);
  } else if (e.code === 'KeyB') {
    const next = toolbar.getToolMode() === 'bulldoze' ? 'none' : 'bulldoze';
    toolbar.setToolMode(next);
    sceneManager.setToolMode(next);
  } else if (e.code === 'KeyT') {
    const next = toolbar.getToolMode() === 'terrain' ? 'none' : 'terrain';
    toolbar.setToolMode(next);
    sceneManager.setToolMode(next);
  } else if (e.code === 'KeyM') {
    toolbar.setOverlayMode('none');
    sceneManager.setOverlayMode('none');
  } else if (e.code === 'KeyP') {
    toolbar.setOverlayMode('power');
    sceneManager.setOverlayMode('power');
  } else if (e.code === 'KeyV') {
    toolbar.setOverlayMode('water');
    sceneManager.setOverlayMode('water');
  }
});

// Trigger autosave before page unload
window.addEventListener('beforeunload', () => {
  sendToWorker({ type: 'exportSave', slotName: AUTOSAVE_SLOT });
});

sceneManager.setStatsCallback((stats) => {
  statsOverlay.update(stats);
});

async function bootstrap(): Promise<void> {
  try {
    const auto = await loadCitySlot(AUTOSAVE_SLOT);
    if (auto.ok) {
      sendToWorker({ type: 'init', seed: auto.data.seed });
      sendToWorker({ type: 'loadSave', saveData: auto.data });
      lastAutosaveDay = auto.data.economy.day;
      sceneManager.start();
      return;
    }
  } catch {
    // Fallback to fresh city if IndexedDB unavailable
  }
  sendToWorker({ type: 'init', seed: 1337 });
  sceneManager.start();
}

void bootstrap();
