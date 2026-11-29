import { describe, expect, it } from 'vitest';
import { createWorldData, TileFlag, TileType, UtilityType, ZoneType } from '../data/world';
import { BuildingSim } from './buildingSim';
import { RoadGraph } from './roadGraph';
import { canPlaceUtility, UtilitySim } from './utilitySim';
import { applyZoneBrush, recomputeRoadCoverage } from './zoneSim';

function makeWorldWithWater(size = 32) {
  const world = createWorldData(size, size, 1, 0);
  world.terrainHeight.fill(1.5);
  world.tileType.fill(TileType.Grass);
  world.flags.fill(TileFlag.Buildable);

  // Strip of water at x = 2..3
  for (let y = 0; y < size; y++) {
    for (let x = 2; x <= 3; x++) {
      const idx = y * size + x;
      world.terrainHeight[idx] = -1.0;
      world.tileType[idx] = TileType.Water;
      world.flags[idx] = TileFlag.None;
    }
  }
  return world;
}

describe('UtilitySim (Power & Water)', () => {
  it('spreads power along roads and cuts power when road is removed', () => {
    const world = makeWorldWithWater(32);
    const graph = new RoadGraph();
    const [e1] = graph.addRoadSegment(5.5, 10.5, 15.5, 10.5, 1);
    const [e2] = graph.addRoadSegment(15.5, 10.5, 25.5, 10.5, 1);
    expect(e1).toBeDefined();
    expect(e2).toBeDefined();
    recomputeRoadCoverage(world, graph);

    const util = new UtilitySim();
    expect(util.placeUtility(world, 5, 9, UtilityType.PowerPlant)).toBe(true);
    expect(util.stats.powerCapacity).toBeGreaterThan(0);

    // Tile near far end of road (24, 11) should be powered
    expect(world.powerGrid[11 * 32 + 24]).toBe(1);

    // Cut the connecting road segment e2 -> far end loses power
    graph.removeEdge(e2!);
    recomputeRoadCoverage(world, graph);
    util.recomputeNetworks(world);
    expect(world.powerGrid[11 * 32 + 24]).toBe(0);
    // Near segment e1 remains powered
    expect(world.powerGrid[11 * 32 + 8]).toBe(1);
  });

  it('requires water pump and sewage outlet near water, and abandons unwatered buildings', () => {
    const world = makeWorldWithWater(32);
    const graph = new RoadGraph();
    graph.addRoadSegment(5.5, 10.5, 22.5, 10.5, 1);
    recomputeRoadCoverage(world, graph);

    const util = new UtilitySim();
    // Water pump far from water should fail
    expect(canPlaceUtility(world, 20, 9, UtilityType.WaterPump).ok).toBe(false);
    // Water pump & sewage near water (x=4 is adjacent to x=3 water) should succeed
    expect(util.placeUtility(world, 4, 9, UtilityType.PowerPlant)).toBe(true);
    expect(util.placeUtility(world, 4, 10, UtilityType.WaterPump)).toBe(true);
    expect(util.placeUtility(world, 4, 11, UtilityType.SewageOutlet)).toBe(true);

    expect(world.waterGrid[11 * 32 + 12]).toBe(1);

    // Paint zone and spawn buildings
    applyZoneBrush(world, 12, 11, 3, ZoneType.Residential, false);
    const sim = new BuildingSim();
    for (let t = 1; t <= 10; t++) {
      sim.stepTick(world, t, util.stats);
    }
    expect(sim.activeCount).toBeGreaterThan(0);

    // Remove water pump -> buildings lose water, lose happiness, and become abandoned
    util.removeUtility(world, 4, 10);
    for (let t = 11; t <= 22; t++) {
      sim.stepTick(world, t, util.stats);
    }
    let anyAbandoned = false;
    for (let i = 0; i < sim.highWater; i++) {
      if (sim.active[i] === 1 && sim.abandoned[i] === 1) anyAbandoned = true;
    }
    expect(anyAbandoned).toBe(true);
  });
});
