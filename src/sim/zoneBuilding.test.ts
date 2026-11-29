import { describe, expect, it } from 'vitest';
import { createWorldData, TileFlag, TileType, unpackZoneType, ZoneType } from '../data/world';
import { ABANDON_DEMOLISH_TICKS, BuildingSim } from './buildingSim';
import { RoadGraph } from './roadGraph';
import { applyZoneBrush, recomputeRoadCoverage } from './zoneSim';

function makeFlatWorld(size = 32) {
  const world = createWorldData(size, size, 1, 0);
  world.terrainHeight.fill(1.5);
  world.tileType.fill(TileType.Grass);
  world.flags.fill(TileFlag.Buildable);
  return world;
}

describe('zoneSim & BuildingSim', () => {
  it('paints zones only within 4 tiles of a road and supports erase', () => {
    const world = makeFlatWorld(32);
    const graph = new RoadGraph();
    graph.addRoadSegment(5.5, 10.5, 25.5, 10.5, 1);
    recomputeRoadCoverage(world, graph);

    const paintedNear = applyZoneBrush(world, 10, 12, 1, ZoneType.Residential, false);
    expect(paintedNear.length).toBe(1);
    expect(unpackZoneType(world.zone[12 * 32 + 10]!)).toBe(ZoneType.Residential);

    const paintedFar = applyZoneBrush(world, 10, 20, 1, ZoneType.Residential, false);
    expect(paintedFar.length).toBe(0);

    const erased = applyZoneBrush(world, 10, 12, 1, ZoneType.None, false);
    expect(erased.length).toBe(1);
    expect(world.zone[12 * 32 + 10]).toBe(0);
  });

  it('spawns buildings on empty zoned lots and rebalances RCI demand', () => {
    const world = makeFlatWorld(32);
    const graph = new RoadGraph();
    graph.addRoadSegment(4.5, 10.5, 26.5, 10.5, 1);
    recomputeRoadCoverage(world, graph);

    // Paint residential only -> population grows, jobs = 0 -> C & I demand rise, R drops
    applyZoneBrush(world, 12, 12, 5, ZoneType.Residential, false);
    const sim = new BuildingSim();

    for (let t = 1; t <= 20; t++) {
      sim.stepTick(world, t);
    }
    expect(sim.activeCount).toBeGreaterThan(0);
    expect(sim.metrics.population).toBeGreaterThan(0);
    expect(sim.metrics.demandC).toBeGreaterThan(0.2);
    expect(sim.metrics.demandI).toBeGreaterThan(0.2);

    // Erase all zones and clear
    const erased = applyZoneBrush(world, 12, 12, 5, ZoneType.None, false);
    sim.removeInTileIndices(world, erased);
    expect(sim.activeCount).toBe(0);
  });

  it('abandons and demolishes buildings when road access is removed', () => {
    const world = makeFlatWorld(32);
    const graph = new RoadGraph();
    const [roadId] = graph.addRoadSegment(4.5, 10.5, 26.5, 10.5, 1);
    recomputeRoadCoverage(world, graph);

    applyZoneBrush(world, 12, 12, 5, ZoneType.Residential, false);
    const sim = new BuildingSim();
    for (let t = 1; t <= 12; t++) {
      sim.stepTick(world, t);
    }
    const beforeCount = sim.activeCount;
    expect(beforeCount).toBeGreaterThan(0);

    // Bulldoze the road -> buildings lose road access and become abandoned
    graph.removeEdge(roadId!);
    recomputeRoadCoverage(world, graph);
    sim.stepTick(world, 13);

    let abandonedCount = 0;
    for (let i = 0; i < sim.highWater; i++) {
      if (sim.active[i] === 1 && sim.abandoned[i] === 1) abandonedCount++;
    }
    expect(abandonedCount).toBe(beforeCount);

    // Advance past ABANDON_DEMOLISH_TICKS -> buildings are demolished and lots freed
    for (let t = 14; t <= 14 + ABANDON_DEMOLISH_TICKS; t++) {
      sim.stepTick(world, t);
    }
    expect(sim.activeCount).toBe(0);
  });

  it('lowers residential land value near industrial pollution', () => {
    const world = makeFlatWorld(32);
    const graph = new RoadGraph();
    graph.addRoadSegment(4.5, 10.5, 26.5, 10.5, 1);
    recomputeRoadCoverage(world, graph);

    const sim = new BuildingSim();
    const cleanLv = sim.computeLandValue(world, 10, 11, ZoneType.Residential);

    // Place an active industrial building at (11, 11)
    sim.active[0] = 1;
    sim.tileX[0] = 11;
    sim.tileY[0] = 11;
    sim.zone[0] = ZoneType.Industrial;
    sim.level[0] = 2;
    sim.size[0] = 1;
    sim.highWater = 1;
    sim.activeCount = 1;
    world.buildingId[11 * 32 + 11] = 0;

    const pollutedLv = sim.computeLandValue(world, 10, 11, ZoneType.Residential);
    expect(pollutedLv).toBeLessThan(cleanLv);
  });
});
