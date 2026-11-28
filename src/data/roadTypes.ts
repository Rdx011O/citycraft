export const enum RoadType {
  Street = 1,
  Avenue = 2,
  Highway = 3,
}

export interface RoadTypeSpec {
  id: RoadType;
  name: string;
  width: number;
  costPerTile: number;
  speed: number;
}

export const ROAD_TYPES: Record<RoadType, RoadTypeSpec> = {
  [RoadType.Street]: {
    id: RoadType.Street,
    name: 'Street',
    width: 0.85,
    costPerTile: 10,
    speed: 30,
  },
  [RoadType.Avenue]: {
    id: RoadType.Avenue,
    name: 'Avenue',
    width: 1.45,
    costPerTile: 22,
    speed: 50,
  },
  [RoadType.Highway]: {
    id: RoadType.Highway,
    name: 'Highway',
    width: 1.95,
    costPerTile: 40,
    speed: 80,
  },
};

export function getRoadSpec(type: number): RoadTypeSpec {
  if (type === RoadType.Avenue) return ROAD_TYPES[RoadType.Avenue];
  if (type === RoadType.Highway) return ROAD_TYPES[RoadType.Highway];
  return ROAD_TYPES[RoadType.Street];
}
