import { describe, expect, it } from 'vitest';
import { SAVE_FORMAT_VERSION, validateSaveData } from '../data/saveFormat';
import { createWorldData } from '../data/world';
import { BuildingSim } from './buildingSim';
import { EconomySim, formatGameDate } from './economySim';
import { RoadGraph } from './roadGraph';
import type { UtilityStats } from './utilitySim';

describe('EconomySim & SaveFormat', () => {
  it('computes daily profit/loss, loans, and bankruptcy', () => {
    const econ = new EconomySim();
    const graph = new RoadGraph();
    graph.addRoadSegment(5.5, 10.5, 25.5, 10.5, 1);

    const utilStats: UtilityStats = {
      powerCapacity: 120,
      powerDemand: 20,
      waterCapacity: 140,
      waterDemand: 20,
      sewageCapacity: 140,
      sewageDemand: 20,
    };

    // High population + jobs -> daily profit
    econ.stepDay(200, 60, 60, graph, utilStats);
    expect(econ.state.day).toBe(2);
    expect(econ.state.lastNet).toBeGreaterThan(0);

    // Zero population/jobs -> upkeep causes daily loss
    econ.stepDay(0, 0, 0, graph, utilStats);
    expect(econ.state.lastNet).toBeLessThan(0);

    // Take and repay loan
    const beforeLoan = econ.state.money;
    expect(econ.takeLoan()).toBe(true);
    expect(econ.state.loan).toBe(5000);
    expect(econ.state.money).toBe(beforeLoan + 5000);
    expect(econ.repayLoan()).toBe(true);
    expect(econ.state.loan).toBe(0);

    // Bankruptcy blocks spending
    econ.reset(-100);
    expect(econ.state.bankrupt).toBe(true);
    expect(econ.canAfford(10)).toBe(false);
    expect(econ.spend(10)).toBe(false);
  });

  it('changes RCI demand when tax rates change', () => {
    const sim = new BuildingSim();
    const utilStats: UtilityStats = {
      powerCapacity: 120,
      powerDemand: 0,
      waterCapacity: 140,
      waterDemand: 0,
      sewageCapacity: 140,
      sewageDemand: 0,
    };

    sim.recomputeMetrics(utilStats, { taxR: 2, taxC: 2, taxI: 2 });
    const lowTaxR = sim.metrics.demandR;

    sim.recomputeMetrics(utilStats, { taxR: 22, taxC: 22, taxI: 22 });
    const highTaxR = sim.metrics.demandR;

    expect(lowTaxR).toBeGreaterThan(highTaxR);
    expect(formatGameDate(1)).toBe('Y1 M1 D1');
    expect(formatGameDate(31)).toBe('Y1 M2 D1');
  });

  it('validates save version and rejects old saves gracefully', () => {
    const world = createWorldData(16, 16, 42);
    const graph = new RoadGraph();
    const sim = new BuildingSim();
    const econ = new EconomySim();

    const validSave = {
      version: SAVE_FORMAT_VERSION,
      name: 'test',
      savedAt: Date.now(),
      width: 16,
      height: 16,
      seed: 42,
      waterLevel: 0,
      tick: 10,
      terrainHeight: world.terrainHeight,
      tileType: world.tileType,
      zone: world.zone,
      road: world.road,
      roadDist: world.roadDist,
      flags: world.flags,
      buildingId: world.buildingId,
      utility: world.utility,
      roadGraph: graph.toSnapshot(),
      buildings: sim.toSnapshot(),
      utilities: [],
      economy: econ.state,
      population: 0,
    };

    expect(validateSaveData(validSave).ok).toBe(true);
    const oldSave = { ...validSave, version: 0 };
    const res = validateSaveData(oldSave);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('Incompatible save version');
    }
  });
});
