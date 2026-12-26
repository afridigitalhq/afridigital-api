import { createAfriCADElevations } from "./AfriCADElevationGeometry.js";
import { transformAfriCADLocalPointToSite } from "../coordinates/AfriCADCoordinateTransform.js";
import { computeAfriCADModelHash, normalizeAfriCADRevision, assertAfriCADModelHash } from "./AfriCADRevisionIntegrity.js";

const fail = code => { throw new Error(code); };
const finite = value => Number.isFinite(value);
const EPS = 1e-6;
// Maximum perpendicular deviation (mm) allowed between an opening endpoint and
// its host wall centreline. Coordinates are rounded to 1e-6 mm and rotated with
// trigonometry, so 1e-3 mm absorbs rotation/rounding error while rejecting any
// meaningful displacement off the wall axis.
const OPENING_WALL_TOLERANCE_MM = 1e-3;
// Tolerances (mm) for matching canonical model entities against 2D geometry
// and for comparing opening segment lengths with declared widths. Coordinates
// are transformed with trigonometry and rounded to 1e-6 mm, so 1e-3 mm absorbs
// rotation/rounding error; scalar dimensions are copied unchanged and tolerate
// only 1e-6 mm.
const GEOMETRY_COORDINATE_TOLERANCE_MM = 1e-3;
const GEOMETRY_SCALAR_TOLERANCE_MM = 1e-6;
// Dimension line offsets (mm) along the endpoint-order-independent sheet
// normal. Distinct offsets keep WALL_CHAIN, OPENING_OFFSET and WALL_LENGTH
// dimension lines from coinciding on the same wall.
const WALL_CHAIN_OFFSET_MM = 350;
const OPENING_OFFSET_MM = 650;
const WALL_LENGTH_OFFSET_MM = 950;
const clean = value => Math.abs(value) < 1e-9 ? 0 : Number(value.toFixed(6));
const point = (x, y) => ({ x: clean(x), y: clean(y) });
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const midpoint = (a, b) => point((a.x + b.x) / 2, (a.y + b.y) / 2);
const samePoint = (a, b, eps) =>
  finite(a?.x) && finite(a?.y) && finite(b?.x) && finite(b?.y) &&
  Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;
// Walls and partitions are undirected: either endpoint order denotes the same
// segment, so reversal never counts as a model/geometry mismatch.
const sameSegment = (a, b, c, d, eps) =>
  (samePoint(a, c, eps) && samePoint(b, d, eps)) ||
  (samePoint(a, d, eps) && samePoint(b, c, eps));
const indexById = (items, code) => {
  const indexed = new Map();
  for (const item of items) {
    if (!item || typeof item.id !== "string" || indexed.has(item.id)) fail(code);
    indexed.set(item.id, item);
  }
  return indexed;
};
const deepFreeze = value => {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    if (!Object.isFrozen(value)) Object.freeze(value);
  }
  return value;
};

function wallSegments(wall, openings, connectedWalls) {
  const a = wall.start;
  const b = wall.end;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (!finite(length) || length <= 0) fail("AFRICAD_DRAWING_WALL_INVALID");
  if (!finite(wall.thickness) || wall.thickness <= 0) fail("AFRICAD_DRAWING_WALL_THICKNESS_INVALID");

  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const half = wall.thickness / 2;
  const connected = endpoint => connectedWalls.some(other =>
    other.id !== wall.id &&
    [other.start, other.end].some(p => distance(p, endpoint) <= 1)
  );
  const intervals = openings
    .filter(opening => opening.wallId === wall.id)
    .map(opening => ({
      start: Math.max(0, Math.min((opening.start.x - a.x) * ux + (opening.start.y - a.y) * uy, (opening.end.x - a.x) * ux + (opening.end.y - a.y) * uy)),
      end: Math.min(length, Math.max((opening.start.x - a.x) * ux + (opening.start.y - a.y) * uy, (opening.end.x - a.x) * ux + (opening.end.y - a.y) * uy))
    }))
    .sort((left, right) => left.start - right.start);

  let cursor = 0;
  const segments = [];
  for (const interval of intervals) {
    if (interval.start < cursor - 1e-7) fail("AFRICAD_DRAWING_OPENINGS_OVERLAP");
    if (interval.start > cursor + 1e-7) segments.push([cursor, interval.start]);
    cursor = Math.max(cursor, interval.end);
  }
  if (cursor < length - 1e-7) segments.push([cursor, length]);

  return segments.map(([from, to], index) => {
    const startExtension = from === 0 && connected(a) ? half : 0;
    const endExtension = to === length && connected(b) ? half : 0;
    const p1 = point(a.x + ux * (from - startExtension), a.y + uy * (from - startExtension));
    const p2 = point(a.x + ux * (to + endExtension), a.y + uy * (to + endExtension));
    return Object.freeze({
      id: `${wall.id}:${index}`,
      wallId: wall.id,
      layer: "A-WALL",
      polygon: Object.freeze([
        point(p1.x + nx * half, p1.y + ny * half),
        point(p2.x + nx * half, p2.y + ny * half),
        point(p2.x - nx * half, p2.y - ny * half),
        point(p1.x - nx * half, p1.y - ny * half)
      ])
    });
  });
}

function partitionEntity(partition) {
  const dx = partition.end.x - partition.start.x;
  const dy = partition.end.y - partition.start.y;
  const length = Math.hypot(dx, dy);
  if (!finite(length) || length <= 0 || !finite(partition.thickness) || partition.thickness <= 0 || !finite(partition.height) || partition.height <= 0) {
    fail("AFRICAD_DRAWING_PARTITION_INVALID");
  }
  if (!["HALF_WALL_DEMARCATION", "DECORATIVE_PARTITION"].includes(partition.type)) {
    fail("AFRICAD_DRAWING_PARTITION_TYPE_INVALID");
  }
  const nx = -dy / length * partition.thickness / 2;
  const ny = dx / length * partition.thickness / 2;
  const a = partition.start;
  const b = partition.end;
  const center = midpoint(a, b);
  return Object.freeze({
    id: partition.id,
    layer: "A-PARTITION",
    type: partition.type,
    height: partition.height,
    thickness: partition.thickness,
    roomA: partition.roomA,
    roomB: partition.roomB,
    start: structuredClone(a),
    end: structuredClone(b),
    lengthMm: clean(length),
    polygon: Object.freeze([
      point(a.x + nx, a.y + ny),
      point(b.x + nx, b.y + ny),
      point(b.x - nx, b.y - ny),
      point(a.x - nx, a.y - ny)
    ]),
    heightLabel: Object.freeze({
      position: point(center.x - dy / length * 180, center.y + dx / length * 180),
      text: `H=${clean(partition.height / 1000)} m`
    })
  });
}

function openingEntity(opening, wall) {
  if (!wall) fail("AFRICAD_DRAWING_OPENING_WALL_INVALID");
  // Clone caller-owned points before storing/freeze so deep-freezing the drawing
  // document never freezes the geometry passed in by the caller.
  const start = structuredClone(opening.start);
  const end = structuredClone(opening.end);
  const a = start;
  const b = end;
  if (!finite(a?.x) || !finite(a?.y) || !finite(b?.x) || !finite(b?.y)) {
    fail("AFRICAD_DRAWING_OPENING_INVALID");
  }
  const length = distance(a, b);
  if (!finite(length) || length <= 0) fail("AFRICAD_DRAWING_OPENING_INVALID");
  if (!["door", "window"].includes(opening.type)) fail("AFRICAD_DRAWING_OPENING_TYPE_INVALID");

  const wa = wall.start;
  const wb = wall.end;
  const wallLength = Math.hypot(wb.x - wa.x, wb.y - wa.y);
  if (!finite(wallLength) || wallLength <= 0) fail("AFRICAD_DRAWING_WALL_INVALID");
  const wallNx = -(wb.y - wa.y) / wallLength;
  const wallNy = (wb.x - wa.x) / wallLength;
  const offAxis = p => Math.abs((p.x - wa.x) * wallNx + (p.y - wa.y) * wallNy);
  if (offAxis(a) > OPENING_WALL_TOLERANCE_MM || offAxis(b) > OPENING_WALL_TOLERANCE_MM) {
    fail("AFRICAD_DRAWING_OPENING_WALL_COLLINEARITY_INVALID");
  }

  const nx = -(b.y - a.y) / length;
  const ny = (b.x - a.x) / length;
  if (opening.type === "door") {
    // The hinged leaf spans the opening width, so its endpoint and the closed
    // jamb both sit on the swing arc of radius `radius` about the hinge.
    // Use the exact opening endpoint distance consistently for leaf length,
    // swing radius, and arc endpoint so fractional widths stay precise.
    // Keep leafEnd unrounded so its distance from hinge stays exactly `radius`.
    const radius = length;
    const raw = value => Object.is(value, -0) ? 0 : value;
    const leafEnd = { x: raw(a.x + nx * radius), y: raw(a.y + ny * radius) };
    return Object.freeze({
      id: opening.id, layer: "A-DOOR", type: "door",
      wallId: opening.wallId, start, end,
      width: opening.width, height: opening.height,
      sillHeight: opening.sillHeight,
      leaf: Object.freeze({ start, end: leafEnd }),
      swing: Object.freeze({ center: start, radius, start: leafEnd, end })
    });
  }
  const gap = 90;
  return Object.freeze({
    id: opening.id, layer: "A-WINDOW", type: "window",
    wallId: opening.wallId, start, end,
    width: opening.width, height: opening.height,
    sillHeight: opening.sillHeight,
    symbol: Object.freeze([
      Object.freeze({ start: point(a.x + nx * gap, a.y + ny * gap), end: point(b.x + nx * gap, b.y + ny * gap) }),
      Object.freeze({ start: point(a.x - nx * gap, a.y - ny * gap), end: point(b.x - nx * gap, b.y - ny * gap) })
    ])
  });
}


function linearDimension({ id, kind, entityId, start, end, offset = 250, center = null, normal = null, allowZero = false }) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthMm = Math.hypot(dx, dy);
  if (!finite(lengthMm) || lengthMm < 0 || lengthMm <= EPS && !allowZero) {
    fail("AFRICAD_DRAWING_DIMENSION_INVALID");
  }
  let nx;
  let ny;
  if (normal) {
    nx = normal.x;
    ny = normal.y;
  } else if (lengthMm <= EPS) {
    nx = 0;
    ny = 1;
  } else {
    nx = -dy / lengthMm;
    ny = dx / lengthMm;
  }
  const middle = midpoint(start, end);
  if (!normal && center && nx * (middle.x - center.x) + ny * (middle.y - center.y) < 0) {
    nx = -nx;
    ny = -ny;
  }
  const shift = value => point(value.x + nx * offset, value.y + ny * offset);
  return {
    id, kind, entityId,
    witnessStart: structuredClone(start),
    witnessEnd: structuredClone(end),
    start: shift(start),
    end: shift(end),
    labelAnchor: shift(middle),
    lengthMm: lengthMm <= EPS ? 0 : clean(lengthMm),
    label: `${(lengthMm <= EPS ? 0 : lengthMm / 1000).toFixed(2)} m`
  };
}

function wallFrame(wall) {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy);
  if (!finite(length) || length <= 0 || !finite(wall.thickness) || wall.thickness <= 0) {
    fail("AFRICAD_DRAWING_WALL_INVALID");
  }
  return { ux: dx / length, uy: dy / length, nx: -dy / length, ny: dx / length, length };
}

function outwardWallNormal(wall, center) {
  const { ux, uy, nx, ny, length } = wallFrame(wall);
  const candidate = { x: nx, y: ny };
  // Fixed world-axis tie-break for walls through the building centre; it does
  // not depend on endpoint order, so reversing a wall keeps the same normal.
  const preferred = value => value.x > EPS ||
    (Math.abs(value.x) <= EPS && value.y >= 0);
  if (!center) return preferred(candidate) ? candidate : { x: -nx, y: -ny };
  const middle = point(wall.start.x + ux * length / 2, wall.start.y + uy * length / 2);
  const away = nx * (middle.x - center.x) + ny * (middle.y - center.y);
  if (Math.abs(away) <= EPS) return preferred(candidate) ? candidate : { x: -nx, y: -ny };
  return away > 0 ? candidate : { x: -nx, y: -ny };
}

function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  if (length2 <= 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
  return distance(p, point(a.x + t * dx, a.y + t * dy));
}

function inferWallClassification(wall, footprint) {
  if (!Array.isArray(footprint) || footprint.length < 3) return "INTERNAL";
  const points = footprint.length > 3 && distance(footprint[0], footprint[footprint.length - 1]) <= EPS
    ? footprint.slice(0, -1) : footprint;
  const onEdge = points.some((a, index) => {
    const b = points[(index + 1) % points.length];
    return distanceToSegment(wall.start, a, b) <= 1e-3 &&
      distanceToSegment(wall.end, a, b) <= 1e-3;
  });
  return onEdge ? "EXTERNAL" : "INTERNAL";
}

function settingOutDimensions(wall, openings, classification, center) {
  const { ux, uy, nx, ny, length } = wallFrame(wall);
  const a = wall.start;
  const at = u => point(a.x + ux * u, a.y + uy * u);
  const sheetNormal = outwardWallNormal(wall, center);
  const thicknessNormal = { x: -ux, y: -uy };
  const intervals = openings
    .filter(opening => opening.wallId === wall.id)
    .map(opening => {
      const p1 = (opening.start.x - a.x) * ux + (opening.start.y - a.y) * uy;
      const p2 = (opening.end.x - a.x) * ux + (opening.end.y - a.y) * uy;
      const from = Math.max(0, Math.min(p1, p2));
      const to = Math.min(length, Math.max(p1, p2));
      if (Math.min(p1, p2) < -EPS || Math.max(p1, p2) > length + EPS || to - from <= EPS) {
        fail("AFRICAD_DRAWING_OPENING_INVALID");
      }
      return { opening, from, to };
    })
    .sort((left, right) => left.from - right.from);

  const records = [];
  // Chains are stored as coordinate witness segments (matching the WALL_CHAIN
  // dimensions) so room-edge deduplication compares like with like.
  const chains = [];
  let cursor = 0;
  for (const { opening, from, to } of intervals) {
    if (from < cursor - EPS) fail("AFRICAD_DRAWING_OPENINGS_OVERLAP");
    if (from > cursor + EPS) chains.push({ start: at(cursor), end: at(from) });
    cursor = Math.max(cursor, to);
    records.push({
      ...linearDimension({
        id: `opening-offset-${opening.id}`,
        kind: "OPENING_OFFSET",
        entityId: opening.id,
        start: a,
        end: at(from),
        offset: OPENING_OFFSET_MM,
        normal: sheetNormal,
        allowZero: true
      }),
      classification
    });
  }
  if (cursor < length - EPS) chains.push({ start: at(cursor), end: at(length) });
  if (intervals.length) {
    chains.forEach((segment, index) => {
      records.push({
        ...linearDimension({
          id: `wall-chain-${wall.id}-${index + 1}`,
          kind: "WALL_CHAIN",
          entityId: wall.id,
          start: segment.start,
          end: segment.end,
          offset: WALL_CHAIN_OFFSET_MM,
          normal: sheetNormal
        }),
        classification
      });
    });
  }
  const half = wall.thickness / 2;
  records.push({
    ...linearDimension({
      id: `wall-thickness-${wall.id}`,
      kind: "WALL_THICKNESS",
      entityId: wall.id,
      start: point(a.x - nx * half, a.y - ny * half),
      end: point(a.x + nx * half, a.y + ny * half),
      offset: 180,
      normal: thicknessNormal
    }),
    classification
  });
  return { records, chains };
}

function sameWitnessSegment(a, b, c, d, eps = 1e-4) {
  return (distance(a, c) <= eps && distance(b, d) <= eps) ||
    (distance(a, d) <= eps && distance(b, c) <= eps);
}

function deduplicateRoomEdges(roomEdges, walls, chains) {
  const covered = [...walls, ...chains];
  const kept = [];
  for (const edge of roomEdges) {
    if (kept.some(other => sameWitnessSegment(
      edge.witnessStart, edge.witnessEnd, other.witnessStart, other.witnessEnd
    ))) continue;
    // Only fully coincident witness segments are dropped; partial overlaps with
    // a wall or wall chain keep the room edge so uncovered spans remain dimensioned.
    if (covered.some(({ start, end }) => sameWitnessSegment(
      edge.witnessStart, edge.witnessEnd, start, end
    ))) continue;
    kept.push(edge);
  }
  return kept;
}

function polygonDimensions(polygon, prefix, kind, entityId, offset = 250) {
  if (!Array.isArray(polygon) || polygon.length < 3) return [];
  const points = polygon.length > 3 &&
    distance(polygon[0], polygon[polygon.length - 1]) <= 1e-7
    ? polygon.slice(0, -1) : polygon;
  const center = points.reduce((sum, value) => ({
    x: sum.x + value.x / points.length,
    y: sum.y + value.y / points.length
  }), { x: 0, y: 0 });
  return points.map((a, index) => linearDimension({
    id: `${prefix}-${index + 1}`,
    kind,
    entityId,
    start: a,
    end: points[(index + 1) % points.length],
    offset,
    center
  }));
}

function footprintDimensions(footprint, offset = 500) {
  if (!Array.isArray(footprint) || footprint.length < 3) fail("AFRICAD_DRAWING_FOOTPRINT_INVALID");
  return polygonDimensions(footprint, "building-edge", "BUILDING_EDGE", "building", offset);
}

function siteClearanceDimensions(footprint, site, offset = 350) {
  if (!Array.isArray(footprint) || footprint.length < 3 ||
      !finite(site?.width) || !finite(site?.depth) ||
      site.width <= 0 || site.depth <= 0 ||
      !finite(offset) || offset < 0 ||
      footprint.some(p => !finite(p?.x) || !finite(p?.y) ||
        p.x < -1e-6 || p.x > site.width + 1e-6 ||
        p.y < -1e-6 || p.y > site.depth + 1e-6)) {
    fail("AFRICAD_DRAWING_SITE_CLEARANCE_INPUT_INVALID");
  }

  const extrema = {
    west: footprint.reduce((a, b) => b.x < a.x ? b : a),
    east: footprint.reduce((a, b) => b.x > a.x ? b : a),
    north: footprint.reduce((a, b) => b.y < a.y ? b : a),
    south: footprint.reduce((a, b) => b.y > a.y ? b : a)
  };

  const definitions = [
    { side: "west", start: p => ({ x: 0, y: p.y }), end: p => p, normal: { x: 0, y: 1 } },
    { side: "east", start: p => p, end: p => ({ x: site.width, y: p.y }), normal: { x: 0, y: 1 } },
    { side: "north", start: p => ({ x: p.x, y: 0 }), end: p => p, normal: { x: 1, y: 0 } },
    { side: "south", start: p => p, end: p => ({ x: p.x, y: site.depth }), normal: { x: 1, y: 0 } }
  ];

  return definitions.map(({ side, start, end, normal }) => {
    const extremum = extrema[side];
    const witnessStart = start(extremum);
    const witnessEnd = end(extremum);
    const lengthMm = Math.hypot(
      witnessEnd.x - witnessStart.x,
      witnessEnd.y - witnessStart.y
    );
    if (!finite(lengthMm)) {
      fail("AFRICAD_DRAWING_SITE_CLEARANCE_INVALID");
    }

    const shift = p => point(
      p.x + normal.x * offset,
      p.y + normal.y * offset
    );
    const middle = midpoint(witnessStart, witnessEnd);

    return {
      id: `site-clearance-${side}`,
      kind: "SITE_CLEARANCE",
      entityId: "building",
      side,
      witnessStart: structuredClone(witnessStart),
      witnessEnd: structuredClone(witnessEnd),
      start: shift(witnessStart),
      end: shift(witnessEnd),
      labelAnchor: shift(middle),
      lengthMm: clean(lengthMm),
      label: `${(lengthMm / 1000).toFixed(2)} m`
    };
  });
}

function validateStoreyWalls(source, storey, building, cos, sin) {
  if (!Array.isArray(source.walls) || !Array.isArray(storey.walls)) {
    fail("AFRICAD_DRAWING_WALL_COLLECTION_INVALID");
  }
  const declared = indexById(source.walls, "AFRICAD_DRAWING_WALL_ID_INVALID");
  const built = indexById(storey.walls, "AFRICAD_DRAWING_WALL_ID_INVALID");
  for (const id of declared.keys()) {
    if (!built.has(id)) fail("AFRICAD_DRAWING_WALL_MISSING");
  }
  for (const id of built.keys()) {
    if (!declared.has(id)) fail("AFRICAD_DRAWING_WALL_EXTRA");
  }
  for (const [id, modelWall] of declared) {
    const geometryWall = built.get(id);
    const declaredHeight = modelWall.height ?? source.height;
    if (!finite(declaredHeight) || !finite(modelWall.thickness) ||
        !finite(modelWall.start?.x) || !finite(modelWall.start?.y) ||
        !finite(modelWall.end?.x) || !finite(modelWall.end?.y) ||
        !finite(geometryWall.height) || !finite(geometryWall.thickness) ||
        Math.abs(geometryWall.thickness - modelWall.thickness) > GEOMETRY_SCALAR_TOLERANCE_MM ||
        Math.abs(geometryWall.height - declaredHeight) > GEOMETRY_SCALAR_TOLERANCE_MM ||
        !sameSegment(
          transformAfriCADLocalPointToSite(modelWall.start, building, cos, sin),
          transformAfriCADLocalPointToSite(modelWall.end, building, cos, sin),
          geometryWall.start, geometryWall.end, GEOMETRY_COORDINATE_TOLERANCE_MM
        )) {
      fail("AFRICAD_DRAWING_WALL_MISMATCH");
    }
  }
}

function validateStoreyPartitions(source, storey, building, cos, sin) {
  const declaredList = source.partitions ?? [];
  const builtList = storey.partitions ?? [];
  if (!Array.isArray(declaredList) || !Array.isArray(builtList)) {
    fail("AFRICAD_DRAWING_PARTITION_COLLECTION_INVALID");
  }
  const declared = indexById(declaredList, "AFRICAD_DRAWING_PARTITION_ID_INVALID");
  const built = indexById(builtList, "AFRICAD_DRAWING_PARTITION_ID_INVALID");
  for (const id of declared.keys()) {
    if (!built.has(id)) fail("AFRICAD_DRAWING_PARTITION_MISSING");
  }
  for (const id of built.keys()) {
    if (!declared.has(id)) fail("AFRICAD_DRAWING_PARTITION_EXTRA");
  }
  for (const [id, modelPartition] of declared) {
    const geometryPartition = built.get(id);
    if (!finite(modelPartition.thickness) || !finite(modelPartition.height) ||
        !finite(modelPartition.start?.x) || !finite(modelPartition.start?.y) ||
        !finite(modelPartition.end?.x) || !finite(modelPartition.end?.y) ||
        !finite(geometryPartition.thickness) || !finite(geometryPartition.height) ||
        geometryPartition.type !== modelPartition.type ||
        geometryPartition.roomA !== modelPartition.roomA ||
        geometryPartition.roomB !== modelPartition.roomB ||
        (geometryPartition.material ?? null) !== (modelPartition.material ?? null) ||
        Math.abs(geometryPartition.thickness - modelPartition.thickness) > GEOMETRY_SCALAR_TOLERANCE_MM ||
        Math.abs(geometryPartition.height - modelPartition.height) > GEOMETRY_SCALAR_TOLERANCE_MM ||
        !sameSegment(
          transformAfriCADLocalPointToSite(modelPartition.start, building, cos, sin),
          transformAfriCADLocalPointToSite(modelPartition.end, building, cos, sin),
          geometryPartition.start, geometryPartition.end, GEOMETRY_COORDINATE_TOLERANCE_MM
        )) {
      fail("AFRICAD_DRAWING_PARTITION_MISMATCH");
    }
  }
}

function validateOpeningWidths(openings) {
  for (const opening of openings) {
    if (!finite(opening.width) || opening.width <= 0) {
      fail("AFRICAD_DRAWING_OPENING_WIDTH_INVALID");
    }
    if (Math.abs(distance(opening.start, opening.end) - opening.width) > GEOMETRY_COORDINATE_TOLERANCE_MM) {
      fail("AFRICAD_DRAWING_OPENING_WIDTH_MISMATCH");
    }
  }
}

export function createAfriCADDrawingDocument({ model, geometry, geometry3D = null, revision = model?.revision ?? "1", modelHash = null } = {}) {
  if (!model?.building || !model?.site || !Array.isArray(model.storeys) || !geometry?.building?.footprint || !Array.isArray(geometry.storeys)) {
    fail("AFRICAD_DRAWING_DOCUMENT_INPUT_INVALID");
  }
  if (geometry.storeys.length !== model.storeys.length) fail("AFRICAD_DRAWING_STOREY_MISMATCH");
  if (geometry3D !== null && (
    !geometry3D || typeof geometry3D !== "object" ||
    !Array.isArray(geometry3D.storeys) ||
    geometry3D.storeys.length !== model.storeys.length ||
    geometry3D.storeys.some((storey, index) => storey?.id !== model.storeys[index]?.id) ||
    !geometry3D.roof || !Array.isArray(geometry3D.roof.faces)
  )) fail("AFRICAD_DRAWING_3D_GEOMETRY_INVALID");
  const normalizedRevision = normalizeAfriCADRevision(revision, { code: "AFRICAD_DRAWING_REVISION_INVALID" });
  const canonicalHash = computeAfriCADModelHash(model, normalizedRevision, {
    revisionCode: "AFRICAD_DRAWING_REVISION_INVALID",
    modelCode: "AFRICAD_DRAWING_DOCUMENT_INPUT_INVALID"
  });
  const normalizedModelHash = assertAfriCADModelHash(modelHash, { code: "AFRICAD_DRAWING_MODEL_HASH_INVALID" });
  if (normalizedModelHash !== canonicalHash) fail("AFRICAD_DRAWING_MODEL_HASH_INVALID");

  const footprint = geometry.building.footprint;
  const buildingCenter = Array.isArray(footprint) && footprint.length >= 3
    ? footprint.reduce((sum, value) => ({
      x: sum.x + value.x / footprint.length,
      y: sum.y + value.y / footprint.length
    }), { x: 0, y: 0 })
    : null;
  const angle = ((Number(model.building.orientation || 0) % 360) + 360) % 360;
  const radians = angle * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);

  const storeys = geometry.storeys.map((storey, index) => {
    const source = model.storeys[index];
    if (storey.id !== source.id) fail("AFRICAD_DRAWING_STOREY_MISMATCH");
    validateStoreyWalls(source, storey, model.building, cos, sin);
    validateStoreyPartitions(source, storey, model.building, cos, sin);
    const sourceWallsById = new Map(source.walls.map(wall => [wall.id, wall]));
    const walls = storey.walls.map(wall => {
      const declared = sourceWallsById.get(wall.id)?.classification;
      const classification = declared === "EXTERNAL" || declared === "INTERNAL"
        ? declared : inferWallClassification(wall, footprint);
      return Object.freeze({
        id: wall.id, start: structuredClone(wall.start), end: structuredClone(wall.end),
        thickness: wall.thickness, height: wall.height, classification,
        layer: "A-WALL"
      });
    });
    const openings = storey.openings.map(opening => openingEntity(
      opening, walls.find(wall => wall.id === opening.wallId)
    ));
    const wallPolygons = walls.flatMap(wall => wallSegments(wall, storey.openings, walls));
    const rooms = storey.rooms.map(room => Object.freeze({
      id: room.id, name: room.name, layer: "A-ROOM", polygon: structuredClone(room.polygon),
      label: {
        position: room.polygon.reduce((sum, value) => ({
          x: sum.x + value.x / room.polygon.length,
          y: sum.y + value.y / room.polygon.length
        }), { x: 0, y: 0 })
      }
    }));
    const partitions = (storey.partitions ?? []).map(partitionEntity);
    const settingOut = walls.map(wall =>
      settingOutDimensions(wall, storey.openings, wall.classification, buildingCenter)
    );
    validateOpeningWidths(storey.openings);
    const roomEdges = deduplicateRoomEdges(
      rooms.flatMap(room => polygonDimensions(
        room.polygon, `room-edge-${room.id}`, "ROOM_EDGE", room.id
      )),
      walls,
      settingOut.flatMap(item => item.chains)
    );
    const dimensions = [
      ...walls.map(wall => linearDimension({
        id: `wall-length-${wall.id}`, kind: "WALL_LENGTH", entityId: wall.id,
        start: wall.start, end: wall.end,
        offset: WALL_LENGTH_OFFSET_MM,
        normal: outwardWallNormal(wall, buildingCenter)
      })),
      ...roomEdges,
      ...openings.map(opening => linearDimension({
        id: `opening-width-${opening.id}`, kind: "OPENING_WIDTH", entityId: opening.id,
        start: opening.start, end: opening.end
      })),
      ...partitions.map(partition => linearDimension({
        id: `partition-length-${partition.id}`, kind: "PARTITION_LENGTH", entityId: partition.id,
        start: partition.start, end: partition.end
      })),
      ...partitions.map(partition => {
        const dx = partition.end.x - partition.start.x;
        const dy = partition.end.y - partition.start.y;
        const length = Math.hypot(dx, dy);
        const ux = dx / length;
        const uy = dy / length;
        const pnx = -dy / length;
        const pny = dx / length;
        const half = partition.thickness / 2;
        const a = partition.start;
        return linearDimension({
          id: `partition-thickness-${partition.id}`,
          kind: "PARTITION_THICKNESS",
          entityId: partition.id,
          start: point(a.x - pnx * half, a.y - pny * half),
          end: point(a.x + pnx * half, a.y + pny * half),
          offset: 180,
          normal: { x: -ux, y: -uy }
        });
      }),
      ...settingOut.flatMap(item => item.records)
    ];
    return Object.freeze({
      id: storey.id, name: storey.name,
      elevation: storey.elevation, height: storey.height,
      rooms: Object.freeze(rooms),
      walls: Object.freeze(walls),
      wallPolygons: Object.freeze(wallPolygons),
      openings: Object.freeze(openings),
      partitions: Object.freeze(partitions),
      dimensions: Object.freeze(dimensions),
      livingDiningArrangement: storey.livingDiningArrangement,
      clearPassageWidthMm: storey.clearPassageWidthMm
    });
  });

  const document = {
    schema: "AfriCADDrawingDocument",
    schemaVersion: 1,
    units: "mm",
    projectId: model.project?.id ?? null,
    projectName: model.project?.name ?? "AfriCAD architectural drawing",
    revision: normalizedRevision,
    modelHash: normalizedModelHash,
    site: structuredClone(geometry.site),
    building: Object.freeze({
      footprint: structuredClone(geometry.building.footprint),
      dimensions: Object.freeze([
        ...footprintDimensions(geometry.building.footprint),
        ...siteClearanceDimensions(geometry.building.footprint, geometry.site)
      ]),
      entrance: structuredClone(geometry.building.entrance),
      orientation: geometry.building.orientation,
      bounds: structuredClone(geometry.building.bounds)
    }),
    geometry3D: geometry3D === null ? null : structuredClone(geometry3D),
    roof: geometry3D?.roof ? structuredClone(geometry3D.roof) : null,
    topElevation: geometry3D?.topElevation ?? null,
    elevations: createAfriCADElevations({
      model, geometry, geometry3D,
      revision: normalizedRevision, modelHash: normalizedModelHash
    }),
    bounds: structuredClone(geometry.drawingBounds),
    layers: Object.freeze([
      "A-SITE", "A-FOOTPRINT", "A-WALL", "A-PARTITION",
      "A-ROOM", "A-DOOR", "A-WINDOW", "A-DIMS", "A-ANNOTATION"
    ]),
    storeys: Object.freeze(storeys)
  };
  return deepFreeze(document);
}

export default createAfriCADDrawingDocument;
