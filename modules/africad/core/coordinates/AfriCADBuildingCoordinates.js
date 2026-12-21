const SIDES = Object.freeze(["north", "south", "east", "west"]);

/**
 * AfriCAD local building coordinate convention:
 * North: y = 0
 * South: y = building.depth
 * East:  x = building.width
 * West:  x = 0
 *
 * Coordinates are local to the building. Apply the building origin
 * and orientation transform to obtain site coordinates.
 */
export function getAfriCADBuildingBoundarySegment(building, side) {
  if (
    !building ||
    !Number.isFinite(building.width) ||
    building.width <= 0 ||
    !Number.isFinite(building.depth) ||
    building.depth <= 0
  ) {
    throw new Error("AFRICAD_BUILDING_COORDINATES_DIMENSIONS_INVALID");
  }

  if (!SIDES.includes(side)) {
    throw new Error("AFRICAD_BUILDING_COORDINATES_SIDE_INVALID");
  }

  const segments = {
    north: {
      start: { x: 0, y: 0 },
      end: { x: building.width, y: 0 }
    },
    south: {
      start: { x: 0, y: building.depth },
      end: { x: building.width, y: building.depth }
    },
    east: {
      start: { x: building.width, y: 0 },
      end: { x: building.width, y: building.depth }
    },
    west: {
      start: { x: 0, y: 0 },
      end: { x: 0, y: building.depth }
    }
  };

  const segment = segments[side];
  return {
    side,
    start: { ...segment.start },
    end: { ...segment.end }
  };
}
