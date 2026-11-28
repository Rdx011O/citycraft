import { describe, expect, it } from 'vitest';
import { createRng } from './noise';
import { RoadGraph } from './roadGraph';

describe('RoadGraph', () => {
  it('adds segments and merges close endpoints', () => {
    const graph = new RoadGraph();
    const e1 = graph.addRoadSegment(10, 10, 20, 10, 1);
    expect(e1.length).toBe(1);
    expect(graph.getActiveNodeCount()).toBe(2);
    expect(graph.getActiveEdgeCount()).toBe(1);

    // Start close to (20, 10) within MERGE_NODE_RADIUS -> should reuse node
    const e2 = graph.addRoadSegment(20.2, 10.1, 20, 25, 1);
    expect(e2.length).toBe(1);
    expect(graph.getActiveNodeCount()).toBe(3);
    expect(graph.getActiveEdgeCount()).toBe(2);
    expect(graph.validate().ok).toBe(true);
  });

  it('splits an existing edge explicitly and on T-junction', () => {
    const graph = new RoadGraph();
    const [e0] = graph.addRoadSegment(0, 10, 20, 10, 1);
    expect(e0).toBeDefined();

    // T-junction ending on the middle of (0,10)-(20,10)
    const created = graph.addRoadSegment(10, 0, 10, 10.2, 1);
    expect(created.length).toBe(1);
    expect(graph.getActiveNodeCount()).toBe(4);
    expect(graph.getActiveEdgeCount()).toBe(3);
    expect(graph.validate().ok).toBe(true);

    // Explicit splitEdge on the new vertical edge
    const splitNode = graph.splitEdge(created[0]!, 10, 5);
    expect(splitNode).toBeGreaterThanOrEqual(0);
    expect(graph.getActiveNodeCount()).toBe(5);
    expect(graph.getActiveEdgeCount()).toBe(4);
    expect(graph.validate().ok).toBe(true);
  });

  it('splits both edges when two segments intersect', () => {
    const graph = new RoadGraph();
    graph.addRoadSegment(0, 10, 20, 10, 1);
    const cross = graph.addRoadSegment(10, 0, 10, 20, 1);

    expect(cross.length).toBe(2);
    expect(graph.getActiveNodeCount()).toBe(5);
    expect(graph.getActiveEdgeCount()).toBe(4);

    const centerNode = graph.findNearestNode(10, 10, 0.2);
    expect(centerNode).toBeGreaterThanOrEqual(0);
    expect(graph.nodeDegree[centerNode]).toBe(4);
    expect(graph.validate().ok).toBe(true);
  });

  it('removes edges and frees isolated nodes', () => {
    const graph = new RoadGraph();
    const [e1] = graph.addRoadSegment(0, 0, 10, 0, 1);
    const [e2] = graph.addRoadSegment(10, 0, 20, 0, 1);

    expect(graph.getActiveNodeCount()).toBe(3);
    expect(graph.removeEdge(e1!)).toBe(true);
    expect(graph.getActiveEdgeCount()).toBe(1);
    expect(graph.getActiveNodeCount()).toBe(2);
    expect(graph.validate().ok).toBe(true);

    expect(graph.removeEdge(e2!)).toBe(true);
    expect(graph.getActiveEdgeCount()).toBe(0);
    expect(graph.getActiveNodeCount()).toBe(0);
    expect(graph.validate().ok).toBe(true);
  });

  it('finds nearest edge and updates road type', () => {
    const graph = new RoadGraph();
    const [e1] = graph.addRoadSegment(0, 10, 20, 10, 1);
    expect(e1).toBeDefined();

    const found = graph.findNearestEdge(10, 10.4, 1.0);
    expect(found).toBe(e1);
    expect(graph.findNearestEdge(10, 15, 1.0)).toBe(-1);

    expect(graph.setEdgeType(e1!, 2)).toBe(true);
    expect(graph.edgeType[e1!]).toBe(2);
    expect(graph.setEdgeType(e1!, 2)).toBe(false);
    expect(graph.validate().ok).toBe(true);
  });

  it('stays valid after random add/remove sequences', () => {
    const graph = new RoadGraph();
    const rng = createRng(4242);

    for (let step = 0; step < 150; step++) {
      if (graph.getActiveEdgeCount() > 0 && rng() < 0.35) {
        // Remove a random active edge
        const activeIds: number[] = [];
        for (let i = 0; i < graph.edgeHighWater; i++) {
          if (graph.edgeActive[i] === 1) activeIds.push(i);
        }
        const pick = activeIds[Math.floor(rng() * activeIds.length)]!;
        graph.removeEdge(pick);
      } else {
        const x1 = Math.floor(rng() * 30) + 0.5;
        const y1 = Math.floor(rng() * 30) + 0.5;
        const x2 = Math.floor(rng() * 30) + 0.5;
        const y2 = Math.floor(rng() * 30) + 0.5;
        graph.addRoadSegment(x1, y1, x2, y2, 1);
      }

      const check = graph.validate();
      expect(check.ok, check.error).toBe(true);
    }
  });
});
