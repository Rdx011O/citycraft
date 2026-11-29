import { MAP_SIZE } from '../core/constants';
import type { MainToWorkerMessage, SimSpeed, WorkerToMainMessage } from '../data/protocol';
import { getRoadSpec } from '../data/roadTypes';
import { SAVE_FORMAT_VERSION, type CitySaveData } from '../data/saveFormat';
import { createWorldData, ZoneType } from '../data/world';
import { BuildingSim } from './buildingSim';
import { EconomySim, TICKS_PER_DAY } from './economySim';
import { RoadGraph } from './roadGraph';
import { applyTerraform, generateTerrain } from './terrainGen';
import { UTILITY_COSTS, UtilitySim } from './utilitySim';
import { applyZoneBrush, recomputeRoadCoverage } from './zoneSim';

const BASE_TICKS_PER_SEC = 5;

const world = createWorldData(MAP_SIZE, MAP_SIZE, 1337);
const roadGraph = new RoadGraph();
const buildingSim = new BuildingSim();
const utilitySim = new UtilitySim();
const economySim = new EconomySim();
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
  const roadDist = new Uint8Array(world.roadDist);
  const flags = new Uint8Array(world.flags);
  const buildingId = new Int16Array(world.buildingId);
  const utility = new Uint8Array(world.utility);
  const powerGrid = new Uint8Array(world.powerGrid);
  const waterGrid = new Uint8Array(world.waterGrid);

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
        roadDist,
        flags,
        buildingId,
        utility,
        powerGrid,
        waterGrid,
        tick,
        speed,
      },
    },
    [
      terrainHeight.buffer,
      tileType.buffer,
      zone.buffer,
      road.buffer,
      roadDist.buffer,
      flags.buffer,
      buildingId.buffer,
      utility.buffer,
      powerGrid.buffer,
      waterGrid.buffer,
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

function sendBuildingSnapshot(): void {
  const snap = buildingSim.toSnapshot();
  post(
    { type: 'buildingSnapshot', payload: snap },
    [
      snap.active.buffer,
      snap.tileX.buffer,
      snap.tileY.buffer,
      snap.zone.buffer,
      snap.level.buffer,
      snap.size.buffer,
      snap.style.buffer,
      snap.colorIdx.buffer,
      snap.rotation.buffer,
      snap.abandoned.buffer,
      snap.powered.buffer,
      snap.watered.buffer,
      snap.spawnTick.buffer,
    ],
  );
}

function sendTick(): void {
  post({
    type: 'tickSnapshot',
    tick,
    speed,
    metrics: { ...buildingSim.metrics },
    utilityStats: { ...utilitySim.stats },
    economy: { ...economySim.state },
  });
}

function stepSimulation(): void {
  tick += 1;
  const buildingsChanged = buildingSim.stepTick(world, tick, utilitySim.stats, economySim.state);

  if (tick % TICKS_PER_DAY === 0) {
    economySim.stepDay(
      buildingSim.metrics.population,
      buildingSim.metrics.commercialJobs,
      buildingSim.metrics.industrialJobs,
      roadGraph,
      utilitySim.stats,
    );
  }

  if (buildingsChanged) {
    sendBuildingSnapshot();
  }
  sendTick();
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

function exportSaveData(slotName: string): CitySaveData {
  return {
    version: SAVE_FORMAT_VERSION,
    name: slotName,
    savedAt: Date.now(),
    width: world.width,
    height: world.height,
    seed: world.seed,
    waterLevel: world.waterLevel,
    tick,
    terrainHeight: new Float32Array(world.terrainHeight),
    tileType: new Uint8Array(world.tileType),
    zone: new Uint8Array(world.zone),
    road: new Uint8Array(world.road),
    roadDist: new Uint8Array(world.roadDist),
    flags: new Uint8Array(world.flags),
    buildingId: new Int16Array(world.buildingId),
    utility: new Uint8Array(world.utility),
    roadGraph: roadGraph.toSnapshot(),
    buildings: buildingSim.toSnapshot(),
    utilities: utilitySim.placements.map((p) => ({ ...p })),
    economy: { ...economySim.state },
    population: buildingSim.metrics.population,
  };
}

function loadSaveData(save: CitySaveData): void {
  tick = save.tick;
  world.seed = save.seed;
  world.waterLevel = save.waterLevel;
  world.terrainHeight.set(save.terrainHeight);
  world.tileType.set(save.tileType);
  world.zone.set(save.zone);
  world.road.set(save.road);
  world.roadDist.set(save.roadDist);
  world.flags.set(save.flags);
  world.buildingId.set(save.buildingId);
  world.utility.set(save.utility);

  // Restore road graph
  roadGraph.clear();
  const rg = save.roadGraph;
  roadGraph.nodeX.set(rg.nodeX);
  roadGraph.nodeY.set(rg.nodeY);
  roadGraph.nodeActive.set(rg.nodeActive);
  roadGraph.nodeHighWater = rg.nodeActive.length;
  roadGraph.edgeA.set(rg.edgeA);
  roadGraph.edgeB.set(rg.edgeB);
  roadGraph.edgeType.set(rg.edgeType);
  roadGraph.edgeLength.set(rg.edgeLength);
  roadGraph.edgeActive.set(rg.edgeActive);
  roadGraph.edgeHighWater = rg.edgeActive.length;
  roadGraph.nodeDegree.fill(0);
  for (let e = 0; e < roadGraph.edgeHighWater; e++) {
    if (roadGraph.edgeActive[e] === 1) {
      const a = roadGraph.edgeA[e]!;
      const b = roadGraph.edgeB[e]!;
      roadGraph.nodeDegree[a] = roadGraph.nodeDegree[a]! + 1;
      roadGraph.nodeDegree[b] = roadGraph.nodeDegree[b]! + 1;
    }
  }

  // Restore buildings
  buildingSim.clear();
  const b = save.buildings;
  buildingSim.highWater = b.highWater;
  buildingSim.activeCount = b.activeCount;
  buildingSim.active.set(b.active);
  buildingSim.tileX.set(b.tileX);
  buildingSim.tileY.set(b.tileY);
  buildingSim.zone.set(b.zone);
  buildingSim.level.set(b.level);
  buildingSim.size.set(b.size);
  buildingSim.style.set(b.style);
  buildingSim.colorIdx.set(b.colorIdx);
  buildingSim.rotation.set(b.rotation);
  buildingSim.abandoned.set(b.abandoned);
  buildingSim.powered.set(b.powered);
  buildingSim.watered.set(b.watered);
  buildingSim.spawnTick.set(b.spawnTick);

  // Restore utilities
  utilitySim.clear();
  for (let i = 0; i < save.utilities.length; i++) {
    utilitySim.placements.push({ ...save.utilities[i]! });
  }

  // Restore economy
  Object.assign(economySim.state, save.economy);

  recomputeRoadCoverage(world, roadGraph);
  utilitySim.recomputeNetworks(world);
  buildingSim.recomputeMetrics(utilitySim.stats, economySim.state);

  sendWorldSnapshot();
  sendRoadGraphSnapshot();
  sendBuildingSnapshot();
  sendTick();
}

self.onmessage = (e: MessageEvent<MainToWorkerMessage>) => {
  const msg = e.data;
  switch (msg.type) {
    case 'init':
    case 'regenerate': {
      tick = 0;
      roadGraph.clear();
      buildingSim.clear(world);
      utilitySim.clear(world);
      economySim.reset();
      generateTerrain(world, msg.seed);
      recomputeRoadCoverage(world, roadGraph);
      utilitySim.recomputeNetworks(world);
      buildingSim.recomputeMetrics(utilitySim.stats, economySim.state);
      sendWorldSnapshot();
      sendRoadGraphSnapshot();
      sendBuildingSnapshot();
      sendTick();
      if (msg.type === 'init') rescheduleTimer();
      break;
    }
    case 'setSpeed': {
      speed = msg.speed;
      rescheduleTimer();
      sendTick();
      break;
    }
    case 'buildRoad': {
      const len = Math.hypot(msg.x2 - msg.x1, msg.y2 - msg.y1);
      const cost = Math.round(len * getRoadSpec(msg.roadType).costPerTile);
      if (!economySim.canAfford(cost)) {
        post({ type: 'actionRejected', reason: economySim.state.bankrupt ? 'Bankrupt! Cannot build.' : 'Insufficient funds.' });
        break;
      }
      const created = roadGraph.addRoadSegment(msg.x1, msg.y1, msg.x2, msg.y2, msg.roadType);
      if (created.length > 0) {
        economySim.spend(cost);
        recomputeRoadCoverage(world, roadGraph);
        utilitySim.recomputeNetworks(world);
        sendWorldSnapshot();
        sendRoadGraphSnapshot();
        sendTick();
      }
      break;
    }
    case 'buildRoadChain': {
      let totalLen = 0;
      for (let i = 0; i < msg.points.length - 1; i++) {
        const a = msg.points[i]!;
        const b = msg.points[i + 1]!;
        totalLen += Math.hypot(b.x - a.x, b.y - a.y);
      }
      const cost = Math.round(totalLen * getRoadSpec(msg.roadType).costPerTile);
      if (!economySim.canAfford(cost)) {
        post({ type: 'actionRejected', reason: economySim.state.bankrupt ? 'Bankrupt! Cannot build.' : 'Insufficient funds.' });
        break;
      }
      let anyCreated = false;
      for (let i = 0; i < msg.points.length - 1; i++) {
        const a = msg.points[i]!;
        const b = msg.points[i + 1]!;
        const created = roadGraph.addRoadSegment(a.x, a.y, b.x, b.y, msg.roadType);
        if (created.length > 0) anyCreated = true;
      }
      if (anyCreated) {
        economySim.spend(cost);
        recomputeRoadCoverage(world, roadGraph);
        utilitySim.recomputeNetworks(world);
        sendWorldSnapshot();
        sendRoadGraphSnapshot();
        sendTick();
      }
      break;
    }
    case 'removeRoadEdge': {
      if (roadGraph.removeEdge(msg.edgeId)) {
        recomputeRoadCoverage(world, roadGraph);
        utilitySim.recomputeNetworks(world);
        sendWorldSnapshot();
        sendRoadGraphSnapshot();
      }
      break;
    }
    case 'upgradeRoadEdge': {
      if (!economySim.canAfford(50)) {
        post({ type: 'actionRejected', reason: economySim.state.bankrupt ? 'Bankrupt! Cannot upgrade.' : 'Insufficient funds.' });
        break;
      }
      if (roadGraph.setEdgeType(msg.edgeId, msg.roadType)) {
        economySim.spend(50);
        sendRoadGraphSnapshot();
        sendTick();
      }
      break;
    }
    case 'terraform': {
      if (economySim.state.bankrupt) {
        post({ type: 'actionRejected', reason: 'Bankrupt! Cannot terraform.' });
        break;
      }
      if (applyTerraform(world, msg.tileX, msg.tileY, msg.brushSize, msg.mode, msg.meters)) {
        economySim.spend(15);
        recomputeRoadCoverage(world, roadGraph);
        utilitySim.recomputeNetworks(world);
        sendWorldSnapshot();
        sendTick();
      }
      break;
    }
    case 'paintZone': {
      const changed = applyZoneBrush(
        world,
        msg.tileX,
        msg.tileY,
        msg.brushSize,
        msg.zoneType,
        msg.highDensity,
      );
      if (changed.length > 0) {
        let buildingsChanged = false;
        if (msg.zoneType === ZoneType.None) {
          buildingsChanged = buildingSim.removeInTileIndices(world, changed);
        }
        utilitySim.recomputeNetworks(world);
        sendWorldSnapshot();
        if (buildingsChanged) {
          sendBuildingSnapshot();
        }
      }
      break;
    }
    case 'demolishBuilding': {
      if (buildingSim.removeAtTile(world, msg.tileX, msg.tileY)) {
        buildingSim.recomputeMetrics(utilitySim.stats, economySim.state);
        utilitySim.recomputeNetworks(world);
        sendWorldSnapshot();
        sendBuildingSnapshot();
        sendTick();
      }
      break;
    }
    case 'placeUtility': {
      const cost = UTILITY_COSTS[msg.utilityType] ?? 0;
      if (!economySim.canAfford(cost)) {
        post({ type: 'actionRejected', reason: economySim.state.bankrupt ? 'Bankrupt! Cannot build.' : 'Insufficient funds.' });
        break;
      }
      if (utilitySim.placeUtility(world, msg.tileX, msg.tileY, msg.utilityType)) {
        economySim.spend(cost);
        buildingSim.recomputeMetrics(utilitySim.stats, economySim.state);
        sendWorldSnapshot();
        sendTick();
      }
      break;
    }
    case 'removeUtility': {
      if (utilitySim.removeUtility(world, msg.tileX, msg.tileY)) {
        buildingSim.recomputeMetrics(utilitySim.stats, economySim.state);
        sendWorldSnapshot();
        sendTick();
      }
      break;
    }
    case 'setTaxRates': {
      economySim.setTaxRates(msg.taxR, msg.taxC, msg.taxI);
      buildingSim.recomputeMetrics(utilitySim.stats, economySim.state);
      sendTick();
      break;
    }
    case 'takeLoan': {
      if (economySim.takeLoan()) {
        sendTick();
      }
      break;
    }
    case 'repayLoan': {
      if (economySim.repayLoan()) {
        sendTick();
      }
      break;
    }
    case 'exportSave': {
      const saveData = exportSaveData(msg.slotName);
      post({ type: 'saveExported', slotName: msg.slotName, saveData });
      break;
    }
    case 'loadSave': {
      loadSaveData(msg.saveData);
      break;
    }
  }
};
