import { getAfriCADBuildingBoundarySegment } from "./AfriCADBuildingCoordinates.js";

export function createAfriCADEntranceGeometry(building, entrance) {
  if (!entrance || typeof entrance !== "object" || Array.isArray(entrance)) {
    throw new Error("AFRICAD_ENTRANCE_GEOMETRY_SPECIFICATION_INVALID");
  }

  const { side, offsetMm, widthMm } = entrance;
  const boundary = getAfriCADBuildingBoundarySegment(building, side);

  if (!Number.isFinite(offsetMm) || offsetMm < 0) {
    throw new Error("AFRICAD_ENTRANCE_GEOMETRY_OFFSET_INVALID");
  }

  if (!Number.isFinite(widthMm) || widthMm <= 0) {
    throw new Error("AFRICAD_ENTRANCE_GEOMETRY_WIDTH_INVALID");
  }

  const horizontal = side === "north" || side === "south";
  const boundaryLength = horizontal ? building.width : building.depth;

  if (offsetMm + widthMm > boundaryLength) {
    throw new Error("AFRICAD_ENTRANCE_GEOMETRY_OUTSIDE_BOUNDARY");
  }

  const start = horizontal
    ? { x: offsetMm, y: boundary.start.y }
    : { x: boundary.start.x, y: offsetMm };

  const end = horizontal
    ? { x: offsetMm + widthMm, y: boundary.start.y }
    : { x: boundary.start.x, y: offsetMm + widthMm };

  return {
    side,
    start,
    end,
    widthMm
  };
}
