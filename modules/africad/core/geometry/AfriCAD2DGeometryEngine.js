import { transformAfriCADLocalPointToSite } from "../coordinates/AfriCADCoordinateTransform.js";

const fail = (code) => {
  throw new Error(code);
};

const finite = (value) => Number.isFinite(value);

const clean = (value) => Math.abs(value) < 1e-9 ? 0 : value;

const point = (x, y) => ({ x: clean(x), y: clean(y) });

const transformPoint = (value, building, cos, sin) => {
  const transformed = transformAfriCADLocalPointToSite(value, building, cos, sin);
  return point(transformed.x, transformed.y);
};

const rectangle = (x, y, width, depth, building, cos, sin) => [
  transformPoint({ x, y }, building, cos, sin),
  transformPoint({ x: x + width, y }, building, cos, sin),
  transformPoint({ x: x + width, y: y + depth }, building, cos, sin),
  transformPoint({ x, y: y + depth }, building, cos, sin)
];

const boundsOf = (polygons) => {
  const points = polygons.flat();
  if (!points.length) return null;
  return {
    minX: clean(Math.min(...points.map(p => p.x))),
    minY: clean(Math.min(...points.map(p => p.y))),
    maxX: clean(Math.max(...points.map(p => p.x))),
    maxY: clean(Math.max(...points.map(p => p.y)))
  };
};

const insideSite = (polygon, site) => polygon.every(p =>
  p.x >= -1e-8 &&
  p.y >= -1e-8 &&
  p.x <= site.width + 1e-8 &&
  p.y <= site.depth + 1e-8
);

export function createAfriCAD2DGeometryEngine() {
  return {
    generate(model = {}) {
      if (
        !model || typeof model !== "object" ||
        !model.site || !model.building ||
        !Array.isArray(model.storeys) ||
        !finite(model.site.width) || !finite(model.site.depth) ||
        !finite(model.building.width) || !finite(model.building.depth) ||
        !model.building.origin ||
        !finite(model.building.origin.x) ||
        !finite(model.building.origin.y)
      ) fail("AFRICAD_GEOMETRY_MODEL_INVALID");

      const building = model.building;
      const site = model.site;
      const angle = ((Number(building.orientation || 0) % 360) + 360) % 360;
      const radians = angle * Math.PI / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);

      const footprint = rectangle(
        0, 0, building.width, building.depth, building, cos, sin
      );

      if (!insideSite(footprint, site)) {
        fail("AFRICAD_ROTATED_BUILDING_OUTSIDE_SITE");
      }

      const storeys = model.storeys.map(storey => {
        if (
          !storey || !Array.isArray(storey.rooms) ||
          !Array.isArray(storey.walls) ||
          !Array.isArray(storey.openings)
        ) fail("AFRICAD_GEOMETRY_STOREY_INVALID");

        const wallsById = new Map(storey.walls.map(wall => [wall.id, wall]));

        const rooms = storey.rooms.map(room => ({
          id: room.id,
          name: room.name,
          polygon: rectangle(
            room.x, room.y, room.width, room.depth,
            building, cos, sin
          )
        }));

        const walls = storey.walls.map(wall => ({
          id: wall.id,
          start: transformPoint(wall.start, building, cos, sin),
          end: transformPoint(wall.end, building, cos, sin),
          thickness: wall.thickness,
          height: wall.height
        }));

        const partitions = (storey.partitions ?? []).map(partition => ({
          id: partition.id, type: partition.type,
          roomA: partition.roomA, roomB: partition.roomB,
          start: transformPoint(partition.start, building, cos, sin),
          end: transformPoint(partition.end, building, cos, sin),
          thickness: partition.thickness, height: partition.height,
          ...(partition.material == null ? {} : { material: partition.material })
        }));
        const openings = storey.openings.map(opening => {
          const wall = wallsById.get(opening.wallId);
          if (!wall) fail("AFRICAD_GEOMETRY_OPENING_WALL_INVALID");

          const dx = wall.end.x - wall.start.x;
          const dy = wall.end.y - wall.start.y;
          const length = Math.hypot(dx, dy);

          if (
            !finite(length) || length <= 0 ||
            !finite(opening.offset) || !finite(opening.width) ||
            opening.offset < 0 || opening.width <= 0 ||
            opening.offset + opening.width > length + 1e-8
          ) fail("AFRICAD_GEOMETRY_OPENING_INVALID");

          const ux = dx / length;
          const uy = dy / length;

          return {
            id: opening.id,
            type: opening.type,
            wallId: opening.wallId,
            start: transformPoint({
              x: wall.start.x + ux * opening.offset,
              y: wall.start.y + uy * opening.offset
            }, building, cos, sin),
            end: transformPoint({
              x: wall.start.x + ux * (opening.offset + opening.width),
              y: wall.start.y + uy * (opening.offset + opening.width)
            }, building, cos, sin),
            width: opening.width,
            height: opening.height,
            sillHeight: opening.sillHeight
          };
        });

        return {
          id: storey.id,
          name: storey.name,
          elevation: storey.elevation,
          height: storey.height,
          rooms,
          walls,
          openings,
          livingDiningArrangement: storey.livingDiningArrangement ?? "OPEN_PLAN",
          clearPassageWidthMm: storey.clearPassageWidthMm ?? 1200,
          partitions
        };
      });

      const roomPolygons = storeys.flatMap(s =>
        s.rooms.map(room => room.polygon)
      );

      const buildingBounds = boundsOf([footprint]);
      const drawingBounds = boundsOf([
        footprint,
        ...roomPolygons
      ]);

      return {
        schemaVersion: 1,
        units: "mm",
        projectId: model.project?.id ?? null,
        site: {
          width: site.width,
          depth: site.depth,
          bounds: {
            minX: 0,
            minY: 0,
            maxX: site.width,
            maxY: site.depth
          }
        },
        building: {
          footprint,
          entrance: building.entrance == null ? null : {
            side: building.entrance.side,
            start: transformPoint(building.entrance.start, building, cos, sin),
            end: transformPoint(building.entrance.end, building, cos, sin),
            widthMm: building.entrance.widthMm
          },
          orientation: angle,
          bounds: buildingBounds
        },
        storeys,
        drawingBounds
      };
    }
  };
}

export default createAfriCAD2DGeometryEngine;
