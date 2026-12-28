import { createAfriCADElevations } from "./AfriCADElevationGeometry.js";
import { createAfriCADSectionGeometry } from "./AfriCADSectionGeometry.js";
import { transformAfriCADLocalPointToSite } from "../coordinates/AfriCADCoordinateTransform.js";
import {
  AFRICAD_NO_3D_STRUCTURAL_GEOMETRY_NOTE,
  AFRICAD_STRUCTURAL_CATEGORY,
  AFRICAD_STRUCTURAL_UNMODELED,
  assertAfriCADModelHash,
  computeAfriCADModelHash,
  normalizeAfriCADRevision
} from "./AfriCADRevisionIntegrity.js";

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
const DIMENSION_UNIT = "mm";
const DIMENSION_CATEGORIES = Object.freeze({
  BUILDING_EDGE: "BUILDING_FOOTPRINT",
  BUILDING_WIDTH: "BUILDING_FOOTPRINT",
  BUILDING_DEPTH: "BUILDING_FOOTPRINT",
  BUILDING_ORIGIN_OFFSET_X: "SITE_SETTING_OUT",
  BUILDING_ORIGIN_OFFSET_Y: "SITE_SETTING_OUT",
  SITE_CLEARANCE: "SITE_SETTING_OUT",
  SITE_WIDTH: "SITE_SETTING_OUT",
  SITE_DEPTH: "SITE_SETTING_OUT",
  WALL_LENGTH: "WALL",
  WALL_THICKNESS: "WALL",
  WALL_HEIGHT: "WALL",
  WALL_POSITION_X: "WALL",
  WALL_POSITION_Y: "WALL",
  WALL_CHAIN: "SETTING_OUT_CHAIN",
  ROOM_EDGE: "ROOM",
  ROOM_WIDTH: "ROOM",
  ROOM_DEPTH: "ROOM",
  ROOM_AREA: "ROOM",
  ROOM_CEILING_HEIGHT: "ROOM",
  OPENING_OFFSET: "OPENING",
  OPENING_END_OFFSET: "OPENING",
  OPENING_WIDTH: "OPENING",
  OPENING_HEIGHT: "OPENING",
  OPENING_SILL_HEIGHT: "OPENING",
  OPENING_HEAD_HEIGHT: "OPENING",
  PARTITION_LENGTH: "PARTITION",
  PARTITION_THICKNESS: "PARTITION",
  PARTITION_HEIGHT: "PARTITION",
  PARTITION_POSITION_X: "PARTITION",
  PARTITION_POSITION_Y: "PARTITION",
  CLEAR_PASSAGE_WIDTH: "PARTITION",
  STOREY_ELEVATION: "STOREY",
  STOREY_HEIGHT: "STOREY",
  STRUCTURAL_FOOTPRINT_WIDTH: AFRICAD_STRUCTURAL_CATEGORY,
  STRUCTURAL_FOOTPRINT_DEPTH: AFRICAD_STRUCTURAL_CATEGORY,
  STRUCTURAL_OVERALL_HEIGHT: AFRICAD_STRUCTURAL_CATEGORY,
  STRUCTURAL_FLOOR_ELEVATION: AFRICAD_STRUCTURAL_CATEGORY,
  STRUCTURAL_FLOOR_TO_FLOOR: AFRICAD_STRUCTURAL_CATEGORY,
  STRUCTURAL_FLOOR_SPAN_X: AFRICAD_STRUCTURAL_CATEGORY,
  STRUCTURAL_FLOOR_SPAN_Y: AFRICAD_STRUCTURAL_CATEGORY,
  STRUCTURAL_WALL_LENGTH: AFRICAD_STRUCTURAL_CATEGORY,
  STRUCTURAL_WALL_THICKNESS: AFRICAD_STRUCTURAL_CATEGORY,
  STRUCTURAL_WALL_HEIGHT: AFRICAD_STRUCTURAL_CATEGORY,
  STRUCTURAL_WALL_PIER_WIDTH: AFRICAD_STRUCTURAL_CATEGORY
});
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

const dimensionLabel = valueMm => `${(valueMm / 1000).toFixed(2)} m`;
const levelLabel = valueMm => `+${(valueMm / 1000).toFixed(2)} m`;
const areaLabel = valueSqMm => `${(valueSqMm / 1_000_000).toFixed(2)} m²`;
const modelRef = parts => `model/${parts.join("/")}`;
const sourceElement = (type, id, extra = {}) => Object.freeze({ type, id, ...extra });

// Every canonical dimension record is self-describing: stable ID, category,
// kind, millimetre value, canonical unit, interior/exterior/level
// classification, source-element reference and revision-bound model identity.
// Plan-linear records retain their witness geometry for DXF/SVG/PDF dimension
// lines; scalar records carry model scalar values plus an annotation anchor.
function canonicalDimension(record, {
  valueMm = record?.lengthMm,
  classification,
  sourceRef,
  sourceElement: element,
  revision,
  modelHash,
  label = record?.label,
  annotationAnchor = null,
  unit = DIMENSION_UNIT
}) {
  if (!record || typeof record.id !== "string" || !record.id ||
      typeof record.kind !== "string" || !record.kind ||
      !finite(valueMm) || valueMm < 0 ||
      typeof label !== "string" || !label ||
      typeof classification !== "string" || !classification ||
      typeof sourceRef !== "string" || !sourceRef ||
      !element || typeof element !== "object" ||
      typeof revision !== "string" || !revision ||
      typeof modelHash !== "string" || !modelHash ||
      typeof unit !== "string" || !unit) {
    fail("AFRICAD_DRAWING_DIMENSION_RECORD_INVALID");
  }
  const canonical = {
    ...record,
    category: DIMENSION_CATEGORIES[record.kind] ?? "UNSPECIFIED",
    kind: record.kind,
    classification,
    valueMm: clean(valueMm),
    unit,
    label,
    sourceRef,
    sourceElement: Object.freeze(element),
    revision,
    modelHash,
    ...(annotationAnchor ? { annotationAnchor: point(annotationAnchor.x, annotationAnchor.y) } : {})
  };
  if (record.lengthMm !== undefined && Math.abs(record.lengthMm - canonical.valueMm) > 1e-6) {
    fail("AFRICAD_DRAWING_DIMENSION_VALUE_MISMATCH");
  }
  return Object.freeze(canonical);
}

function scalarDimension({
  id, kind, valueMm, label = dimensionLabel(valueMm), classification,
  sourceRef, sourceElement: element, revision, modelHash, annotationAnchor
}) {
  return canonicalDimension({
    id, kind, label, scalar: true
  }, {
    valueMm, label, classification, sourceRef, sourceElement: element,
    revision, modelHash, annotationAnchor
  });
}

// Multi-storey models may legitimately reuse wall/opening IDs on different
// levels; disambiguate colliding dimension IDs with the storey scope so every
// canonical record has a stable, document-unique ID.
function scopeDimensionIds(records, scope, usedIds) {
  return records.map(record => {
    let candidate = record.id;
    if (usedIds.has(candidate)) candidate = `${scope}:${candidate}`;
    if (usedIds.has(candidate)) fail("AFRICAD_DRAWING_DIMENSION_ID_DUPLICATE");
    usedIds.add(candidate);
    return candidate === record.id ? record : Object.freeze({ ...record, id: candidate });
  });
}

function canonicalBuildingDimensions(records, revision, modelHash) {
  return records.map(record => {
    if (record.kind === "BUILDING_EDGE") {
      const edge = Number(record.id.slice("building-edge-".length));
      return canonicalDimension(record, {
        classification: "EXTERNAL",
        sourceRef: "model/building/footprint",
        sourceElement: sourceElement("building", "building", { part: "footprint", edge }),
        revision, modelHash
      });
    }
    if (record.kind === "SITE_CLEARANCE") {
      return canonicalDimension(record, {
        classification: "EXTERNAL",
        sourceRef: "model/site",
        sourceElement: sourceElement("site", "site", { side: record.side }),
        revision, modelHash
      });
    }
    fail("AFRICAD_DRAWING_DIMENSION_KIND_INVALID");
  });
}

function canonicalStoreyDimensions(records, storeyId, entities, revision, modelHash) {
  const { wallsById, openingsById, roomsById, partitionsById } = entities;
  return records.map(record => {
    const { kind, entityId } = record;
    if (kind.startsWith("WALL_")) {
      const wall = wallsById.get(entityId);
      if (!wall) fail("AFRICAD_DRAWING_DIMENSION_SOURCE_INVALID");
      return canonicalDimension(record, {
        classification: wall.classification,
        sourceRef: modelRef(["storeys", storeyId, "walls", wall.id]),
        sourceElement: sourceElement("wall", wall.id, {
          storeyId, classification: wall.classification
        }),
        revision, modelHash
      });
    }
    if (kind.startsWith("OPENING_")) {
      const opening = openingsById.get(entityId);
      if (!opening) fail("AFRICAD_DRAWING_DIMENSION_SOURCE_INVALID");
      const wall = wallsById.get(opening.wallId);
      if (!wall) fail("AFRICAD_DRAWING_DIMENSION_SOURCE_INVALID");
      return canonicalDimension(record, {
        classification: wall.classification,
        sourceRef: modelRef(["storeys", storeyId, "openings", opening.id]),
        sourceElement: sourceElement(opening.type, opening.id, {
          storeyId, wallId: opening.wallId
        }),
        revision, modelHash
      });
    }
    if (kind.startsWith("ROOM_")) {
      const room = roomsById.get(entityId);
      if (!room) fail("AFRICAD_DRAWING_DIMENSION_SOURCE_INVALID");
      return canonicalDimension(record, {
        classification: "INTERNAL",
        sourceRef: modelRef(["storeys", storeyId, "rooms", room.id]),
        sourceElement: sourceElement("room", room.id, { storeyId }),
        revision, modelHash
      });
    }
    if (kind.startsWith("PARTITION_")) {
      const partition = partitionsById.get(entityId);
      if (!partition) fail("AFRICAD_DRAWING_DIMENSION_SOURCE_INVALID");
      return canonicalDimension(record, {
        classification: "INTERNAL",
        sourceRef: modelRef(["storeys", storeyId, "partitions", partition.id]),
        sourceElement: sourceElement("partition", partition.id, {
          storeyId, partitionType: partition.type
        }),
        revision, modelHash
      });
    }
    fail("AFRICAD_DRAWING_DIMENSION_KIND_INVALID");
  });
}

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

function buildingScalarDimensions({ model, geometry, revision, modelHash }) {
  const footprint = geometry.building.footprint;
  if (!Array.isArray(footprint) || footprint.length < 3) fail("AFRICAD_DRAWING_FOOTPRINT_INVALID");
  const originRef = modelRef(["building", "origin"]);
  const originElement = sourceElement("building", "building", { part: "origin" });
  return [
    scalarDimension({
      id: "building-width", kind: "BUILDING_WIDTH",
      valueMm: model.building.width, classification: "EXTERNAL",
      sourceRef: "model/building", sourceElement: sourceElement("building", "building"),
      revision, modelHash, annotationAnchor: midpoint(footprint[0], footprint[1])
    }),
    scalarDimension({
      id: "building-depth", kind: "BUILDING_DEPTH",
      valueMm: model.building.depth, classification: "EXTERNAL",
      sourceRef: "model/building", sourceElement: sourceElement("building", "building"),
      revision, modelHash, annotationAnchor: midpoint(footprint[1], footprint[2])
    }),
    scalarDimension({
      id: "building-origin-offset-x", kind: "BUILDING_ORIGIN_OFFSET_X",
      valueMm: model.building.origin.x, label: `X ${(model.building.origin.x / 1000).toFixed(2)} m`,
      classification: "EXTERNAL", sourceRef: originRef, sourceElement: originElement,
      revision, modelHash, annotationAnchor: footprint[0]
    }),
    scalarDimension({
      id: "building-origin-offset-y", kind: "BUILDING_ORIGIN_OFFSET_Y",
      valueMm: model.building.origin.y, label: `Y ${(model.building.origin.y / 1000).toFixed(2)} m`,
      classification: "EXTERNAL", sourceRef: originRef, sourceElement: originElement,
      revision, modelHash, annotationAnchor: footprint[0]
    }),
    scalarDimension({
      id: "site-width", kind: "SITE_WIDTH", valueMm: model.site.width,
      classification: "EXTERNAL", sourceRef: "model/site",
      sourceElement: sourceElement("site", "site"), revision, modelHash,
      annotationAnchor: { x: model.site.width / 2, y: 0 }
    }),
    scalarDimension({
      id: "site-depth", kind: "SITE_DEPTH", valueMm: model.site.depth,
      classification: "EXTERNAL", sourceRef: "model/site",
      sourceElement: sourceElement("site", "site"), revision, modelHash,
      annotationAnchor: { x: 0, y: model.site.depth / 2 }
    })
  ];
}

function polygonAreaMm2(polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) return NaN;
  const points = polygon.length > 3 && distance(polygon[0], polygon[polygon.length - 1]) <= 1e-7
    ? polygon.slice(0, -1) : polygon;
  if (points.length < 3) return NaN;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (!finite(a?.x) || !finite(a?.y) || !finite(b?.x) || !finite(b?.y)) return NaN;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function storeyScalarDimensions({ source, storey, walls, openings, rooms, partitions, revision, modelHash }) {
  const storeyRef = modelRef(["storeys", storey.id]);
  const storeyElement = sourceElement("storey", storey.id);
  const datumAnchor = walls[0]?.start ?? { x: 0, y: 0 };
  const wallById = new Map(walls.map(wall => [wall.id, wall]));
  const sourceRoomsById = new Map((source.rooms ?? []).map(room => [room.id, room]));
  const records = [
    scalarDimension({
      id: `storey-elevation-${storey.id}`, kind: "STOREY_ELEVATION",
      valueMm: storey.elevation, label: levelLabel(storey.elevation),
      classification: "LEVEL", sourceRef: storeyRef, sourceElement: storeyElement,
      revision, modelHash, annotationAnchor: datumAnchor
    }),
    scalarDimension({
      id: `storey-height-${storey.id}`, kind: "STOREY_HEIGHT",
      valueMm: storey.height, classification: "LEVEL",
      sourceRef: storeyRef, sourceElement: storeyElement,
      revision, modelHash, annotationAnchor: datumAnchor
    })
  ];

  for (const wall of walls) {
    const ref = modelRef(["storeys", storey.id, "walls", wall.id]);
    const element = sourceElement("wall", wall.id, {
      storeyId: storey.id, classification: wall.classification
    });
    records.push(
      scalarDimension({
        id: `wall-height-${wall.id}`, kind: "WALL_HEIGHT", valueMm: wall.height,
        classification: wall.classification, sourceRef: ref, sourceElement: element,
        revision, modelHash, annotationAnchor: midpoint(wall.start, wall.end)
      }),
      scalarDimension({
        id: `wall-position-x-${wall.id}`, kind: "WALL_POSITION_X",
        valueMm: wall.start.x, label: `X ${(wall.start.x / 1000).toFixed(2)} m`,
        classification: wall.classification, sourceRef: ref, sourceElement: element,
        revision, modelHash, annotationAnchor: wall.start
      }),
      scalarDimension({
        id: `wall-position-y-${wall.id}`, kind: "WALL_POSITION_Y",
        valueMm: wall.start.y, label: `Y ${(wall.start.y / 1000).toFixed(2)} m`,
        classification: wall.classification, sourceRef: ref, sourceElement: element,
        revision, modelHash, annotationAnchor: wall.start
      })
    );
  }

  for (const opening of openings) {
    const wall = wallById.get(opening.wallId);
    if (!wall) fail("AFRICAD_DRAWING_OPENING_WALL_INVALID");
    const ref = modelRef(["storeys", storey.id, "openings", opening.id]);
    const element = sourceElement(opening.type, opening.id, {
      storeyId: storey.id, wallId: opening.wallId
    });
    const classification = wall.classification;
    const center = midpoint(opening.start, opening.end);
    records.push(
      scalarDimension({
        id: `opening-end-offset-${opening.id}`, kind: "OPENING_END_OFFSET",
        valueMm: distance(wall.start, opening.end), classification,
        sourceRef: ref, sourceElement: element, revision, modelHash,
        annotationAnchor: center
      }),
      scalarDimension({
        id: `opening-height-${opening.id}`, kind: "OPENING_HEIGHT",
        valueMm: opening.height, classification,
        sourceRef: ref, sourceElement: element, revision, modelHash,
        annotationAnchor: center
      }),
      scalarDimension({
        id: `opening-sill-height-${opening.id}`, kind: "OPENING_SILL_HEIGHT",
        valueMm: opening.sillHeight, classification,
        sourceRef: ref, sourceElement: element, revision, modelHash,
        annotationAnchor: opening.start
      }),
      scalarDimension({
        id: `opening-head-height-${opening.id}`, kind: "OPENING_HEAD_HEIGHT",
        valueMm: clean(opening.sillHeight + opening.height), classification,
        sourceRef: ref, sourceElement: element, revision, modelHash,
        annotationAnchor: opening.end
      })
    );
  }

  for (const room of rooms) {
    const ref = modelRef(["storeys", storey.id, "rooms", room.id]);
    const element = sourceElement("room", room.id, { storeyId: storey.id });
    const anchor = room.label?.position ?? room.polygon[0];
    if (room.polygon.length < 3) fail("AFRICAD_DRAWING_ROOM_POLYGON_INVALID");
    const corners = room.polygon.length > 3 &&
      distance(room.polygon[0], room.polygon[room.polygon.length - 1]) <= 1e-7
      ? room.polygon.slice(0, -1) : room.polygon;
    const areaMm2 = polygonAreaMm2(corners);
    if (finite(areaMm2) && areaMm2 > 0) {
      records.push(canonicalDimension({
        id: `room-area-${room.id}`,
        kind: "ROOM_AREA",
        label: areaLabel(areaMm2),
        scalar: true
      }, {
        valueMm: clean(areaMm2),
        label: areaLabel(areaMm2),
        classification: "INTERNAL",
        sourceRef: ref,
        sourceElement: element,
        revision,
        modelHash,
        annotationAnchor: anchor,
        unit: "mm2"
      }));
    }
    if (corners.length === 4) {
      records.push(
        scalarDimension({
          id: `room-width-${room.id}`, kind: "ROOM_WIDTH",
          valueMm: distance(corners[0], corners[1]),
          classification: "INTERNAL", sourceRef: ref, sourceElement: element,
          revision, modelHash, annotationAnchor: anchor
        }),
        scalarDimension({
          id: `room-depth-${room.id}`, kind: "ROOM_DEPTH",
          valueMm: distance(corners[1], corners[2]),
          classification: "INTERNAL", sourceRef: ref, sourceElement: element,
          revision, modelHash, annotationAnchor: anchor
        })
      );
    }
    const ceilingHeightMm = sourceRoomsById.get(room.id)?.ceilingHeightMm;
    if (ceilingHeightMm !== undefined) {
      records.push(scalarDimension({
        id: `room-ceiling-height-${room.id}`, kind: "ROOM_CEILING_HEIGHT",
        valueMm: ceilingHeightMm, classification: "INTERNAL",
        sourceRef: ref, sourceElement: element, revision, modelHash,
        annotationAnchor: anchor
      }));
    }
  }

  for (const partition of partitions) {
    const ref = modelRef(["storeys", storey.id, "partitions", partition.id]);
    const element = sourceElement("partition", partition.id, {
      storeyId: storey.id, partitionType: partition.type
    });
    records.push(
      scalarDimension({
        id: `partition-height-${partition.id}`, kind: "PARTITION_HEIGHT",
        valueMm: partition.height, label: partition.heightLabel.text,
        classification: "INTERNAL", sourceRef: ref, sourceElement: element,
        revision, modelHash, annotationAnchor: partition.heightLabel.position
      }),
      scalarDimension({
        id: `partition-position-x-${partition.id}`, kind: "PARTITION_POSITION_X",
        valueMm: partition.start.x, label: `X ${(partition.start.x / 1000).toFixed(2)} m`,
        classification: "INTERNAL", sourceRef: ref, sourceElement: element,
        revision, modelHash, annotationAnchor: partition.start
      }),
      scalarDimension({
        id: `partition-position-y-${partition.id}`, kind: "PARTITION_POSITION_Y",
        valueMm: partition.start.y, label: `Y ${(partition.start.y / 1000).toFixed(2)} m`,
        classification: "INTERNAL", sourceRef: ref, sourceElement: element,
        revision, modelHash, annotationAnchor: partition.start
      })
    );
  }

  // Clear passage is a modelled storey-level arrangement attribute (used with
  // living/dining partitions). Emit it only when explicitly modelled; never infer.
  if (finite(source.clearPassageWidthMm) && source.clearPassageWidthMm > 0 && partitions.length > 0) {
    const first = partitions[0];
    const ref = modelRef(["storeys", storey.id]);
    const element = sourceElement("storey", storey.id, {
      livingDiningArrangement: source.livingDiningArrangement ?? null
    });
    records.push(scalarDimension({
      id: `clear-passage-width-${storey.id}`,
      kind: "CLEAR_PASSAGE_WIDTH",
      valueMm: source.clearPassageWidthMm,
      classification: "INTERNAL",
      sourceRef: ref,
      sourceElement: element,
      revision,
      modelHash,
      annotationAnchor: first.heightLabel?.position ?? midpoint(first.start, first.end)
    }));
  }
  return records;
}

// Structural records are derived strictly from existing geometry: 3D wall
// solids, floor/ceiling surfaces and building footprint when 3D geometry is
// supplied, otherwise from the validated 2D geometry and storey attributes.
// Missing structural elements are reported in provenance, never fabricated.
function validateStructuralGeometry3D({ model, geometry, geometry3D, storeys = geometry.storeys }) {
  const footprint3D = geometry3D?.building?.footprint;
  const footprint2D = geometry.building.footprint;
  if (!Array.isArray(footprint3D) || footprint3D.length !== footprint2D.length ||
      footprint3D.length < 3 || !Array.isArray(geometry3D.storeys) ||
      !finite(geometry3D.topElevation)) {
    fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
  }
  for (let i = 0; i < footprint3D.length; i++) {
    const p = footprint3D[i];
    const q = footprint2D[i];
    if (!finite(p?.x) || !finite(p?.y) || !finite(p?.z) ||
        Math.abs(p.x - q.x) > GEOMETRY_COORDINATE_TOLERANCE_MM ||
        Math.abs(p.y - q.y) > GEOMETRY_COORDINATE_TOLERANCE_MM ||
        Math.abs(p.z) > GEOMETRY_SCALAR_TOLERANCE_MM) {
      fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
    }
  }
  const expectedTop = Math.max(...model.storeys.map(storey => storey.elevation + storey.height));
  if (Math.abs(geometry3D.topElevation - expectedTop) > GEOMETRY_SCALAR_TOLERANCE_MM) {
    fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
  }

  for (let index = 0; index < geometry3D.storeys.length; index++) {
    const g3 = geometry3D.storeys[index];
    const storey = storeys[index];
    const source = model.storeys[index];
    if (!Array.isArray(g3?.floor) || !Array.isArray(g3?.ceiling) ||
        g3.floor.length !== footprint3D.length || g3.ceiling.length !== footprint3D.length ||
        !Array.isArray(g3.walls) || g3.walls.length !== storey.walls.length) {
      fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
    }
    const floorZ = g3.floor[0].z;
    const ceilingZ = g3.ceiling[0].z;
    if (Math.abs(floorZ - source.elevation) > GEOMETRY_SCALAR_TOLERANCE_MM ||
        Math.abs(ceilingZ - (source.elevation + source.height)) > GEOMETRY_SCALAR_TOLERANCE_MM) {
      fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
    }
    for (let i = 0; i < footprint3D.length; i++) {
      for (const surface of [g3.floor, g3.ceiling]) {
        const p = surface[i];
        if (!finite(p?.x) || !finite(p?.y) || !finite(p?.z) ||
            Math.abs(p.x - footprint3D[i].x) > GEOMETRY_COORDINATE_TOLERANCE_MM ||
            Math.abs(p.y - footprint3D[i].y) > GEOMETRY_COORDINATE_TOLERANCE_MM) {
          fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
        }
      }
      if (Math.abs(g3.floor[i].z - floorZ) > GEOMETRY_SCALAR_TOLERANCE_MM ||
          Math.abs(g3.ceiling[i].z - ceilingZ) > GEOMETRY_SCALAR_TOLERANCE_MM) {
        fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
      }
    }
    const wallsById = indexById(g3.walls, "AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
    for (const wall of storey.walls) {
      const g3Wall = wallsById.get(wall.id);
      if (!g3Wall || !finite(g3Wall.thickness) || !finite(g3Wall.height) ||
          Math.abs(g3Wall.thickness - wall.thickness) > GEOMETRY_SCALAR_TOLERANCE_MM ||
          Math.abs(g3Wall.height - wall.height) > GEOMETRY_SCALAR_TOLERANCE_MM ||
          !Array.isArray(g3Wall.solids) || g3Wall.solids.length === 0) {
        fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
      }
      const wallLength = distance(wall.start, wall.end);
      const sourceOpenings = (source.openings ?? [])
        .filter(opening => opening.wallId === wall.id)
        .map(opening => ({
          from: opening.offset,
          to: opening.offset + opening.width,
          bottom: opening.sillHeight,
          top: opening.sillHeight + opening.height
        }))
        .sort((a, b) => a.from - b.from);
      const cuts = [...new Set([0, wallLength, ...sourceOpenings.flatMap(o => [o.from, o.to])])].sort((a, b) => a - b);
      const intervals = [];
      for (let i = 0; i < cuts.length - 1; i++) {
        if (cuts[i + 1] - cuts[i] > EPS) intervals.push([cuts[i], cuts[i + 1]]);
      }
      const bandsByInterval = intervals.map(() => []);
      // Each horizontal slice of a wall is either a full-height pier or a
      // span occupied by one or more openings. The solid bands in that slice
      // must tile the wall height outside the merged opening bands, exactly as
      // the 3D geometry engine models wall material around voids.
      const expectedBandsByInterval = intervals.map(([from, to]) => {
        const center = (from + to) / 2;
        const holes = sourceOpenings
          .filter(opening => center > opening.from + EPS && center < opening.to - EPS)
          .map(opening => ({ bottom: opening.bottom, top: opening.top }))
          .sort((a, b) => a.bottom - b.bottom);
        const mergedHoles = [];
        for (const hole of holes) {
          const last = mergedHoles[mergedHoles.length - 1];
          if (last && hole.bottom <= last.top + GEOMETRY_SCALAR_TOLERANCE_MM) {
            last.top = Math.max(last.top, hole.top);
          } else {
            mergedHoles.push({ ...hole });
          }
        }
        const expected = [];
        let cursor = 0;
        for (const hole of mergedHoles) {
          if (hole.bottom > cursor + EPS) expected.push([cursor, hole.bottom]);
          cursor = Math.max(cursor, hole.top);
        }
        if (cursor < wall.height - EPS) expected.push([cursor, wall.height]);
        return expected;
      });
      for (const solid of g3Wall.solids) {
        if (solid?.wallId !== wall.id ||
            !finite(solid.from) || !finite(solid.to) ||
            !finite(solid.bottom) || !finite(solid.top) ||
            solid.from < -EPS || solid.to <= solid.from + EPS ||
            solid.to > wallLength + GEOMETRY_COORDINATE_TOLERANCE_MM ||
            solid.bottom < -EPS || solid.top <= solid.bottom + EPS ||
            solid.top > wall.height + GEOMETRY_SCALAR_TOLERANCE_MM) {
          fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
        }
        const intervalIndex = intervals.findIndex(([from, to]) =>
          Math.abs(solid.from - from) <= GEOMETRY_COORDINATE_TOLERANCE_MM &&
          Math.abs(solid.to - to) <= GEOMETRY_COORDINATE_TOLERANCE_MM
        );
        if (intervalIndex < 0) fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
        const allowed = new Set([0, wall.height]);
        const center = (solid.from + solid.to) / 2;
        for (const opening of sourceOpenings) {
          if (center > opening.from + EPS && center < opening.to - EPS) {
            allowed.add(opening.bottom);
            allowed.add(opening.top);
          }
        }
        const allowedBand = value => [...allowed].some(bound =>
          Math.abs(value - bound) <= GEOMETRY_SCALAR_TOLERANCE_MM
        );
        if (!allowedBand(solid.bottom) || !allowedBand(solid.top)) {
          fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
        }
        bandsByInterval[intervalIndex].push(solid);
      }
      // Solid bands must tile the wall material in every interval exactly, so
      // no pier width or opening band can be fabricated by adding, dropping or
      // shifting solids.
      for (let i = 0; i < bandsByInterval.length; i++) {
        const bands = bandsByInterval[i].sort((a, b) => a.bottom - b.bottom);
        const expected = expectedBandsByInterval[i];
        if (bands.length !== expected.length) {
          fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
        }
        for (let j = 0; j < expected.length; j++) {
          if (Math.abs(bands[j].bottom - expected[j][0]) > GEOMETRY_SCALAR_TOLERANCE_MM ||
              Math.abs(bands[j].top - expected[j][1]) > GEOMETRY_SCALAR_TOLERANCE_MM) {
            fail("AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
          }
        }
      }
    }
  }
}

function structuralDimensions({ model, geometry, geometry3D, storeys, revision, modelHash }) {
  const geometrySource = geometry3D === null ? "geometry2d" : "geometry3d";
  const ref = parts => modelRef([geometrySource, ...parts]);
  const records = [];
  const add = ({ id, kind, valueMm, label = dimensionLabel(valueMm), classification, sourceRef, sourceElement: element, annotationAnchor }) => {
    if (!finite(valueMm) || valueMm <= EPS) fail("AFRICAD_DRAWING_STRUCTURAL_VALUE_INVALID");
    records.push(scalarDimension({
      id, kind, valueMm, label, classification, sourceRef,
      sourceElement: element, revision, modelHash, annotationAnchor
    }));
  };

  const footprint = geometry3D === null ? geometry.building.footprint : geometry3D.building.footprint;
  const footprintWidth = distance(footprint[0], footprint[1]);
  const footprintDepth = distance(footprint[1], footprint[2]);
  if (Math.abs(footprintWidth - model.building.width) > GEOMETRY_COORDINATE_TOLERANCE_MM ||
      Math.abs(footprintDepth - model.building.depth) > GEOMETRY_COORDINATE_TOLERANCE_MM) {
    fail("AFRICAD_DRAWING_STRUCTURAL_VALUE_INVALID");
  }
  const footprintRef = ref(["building", "footprint"]);
  const footprintElement = sourceElement("building", "building", { part: "footprint" });
  add({
    id: "structural-footprint-width", kind: "STRUCTURAL_FOOTPRINT_WIDTH",
    valueMm: footprintWidth, label: `X ${dimensionLabel(footprintWidth)}`,
    classification: "EXTERNAL", sourceRef: footprintRef, sourceElement: footprintElement,
    annotationAnchor: midpoint(footprint[0], footprint[1])
  });
  add({
    id: "structural-footprint-depth", kind: "STRUCTURAL_FOOTPRINT_DEPTH",
    valueMm: footprintDepth, label: `Y ${dimensionLabel(footprintDepth)}`,
    classification: "EXTERNAL", sourceRef: footprintRef, sourceElement: footprintElement,
    annotationAnchor: midpoint(footprint[1], footprint[2])
  });
  const overallHeight = geometry3D === null
    ? Math.max(...model.storeys.map(storey => storey.elevation + storey.height))
    : geometry3D.topElevation;
  add({
    id: "structural-overall-height", kind: "STRUCTURAL_OVERALL_HEIGHT",
    valueMm: overallHeight, classification: "LEVEL",
    sourceRef: geometry3D === null ? ref(["storeys"]) : ref(["topElevation"]),
    sourceElement: sourceElement("building", "building", { part: "height" }),
    annotationAnchor: footprint[0]
  });

  for (const [index, storey] of storeys.entries()) {
    const source = model.storeys[index];
    const g3 = geometry3D === null ? null : geometry3D.storeys[index];
    const floorZ = g3 === null ? source.elevation : clean(g3.floor[0].z);
    const ceilingZ = g3 === null ? clean(source.elevation + source.height) : clean(g3.ceiling[0].z);
    const floorToFloor = clean(ceilingZ - floorZ);
    if (Math.abs(floorToFloor - source.height) > GEOMETRY_SCALAR_TOLERANCE_MM ||
        floorToFloor <= EPS) {
      fail("AFRICAD_DRAWING_STRUCTURAL_VALUE_INVALID");
    }
    const floorSurface = g3 === null ? geometry.building.footprint : g3.floor;
    const storeyElement = sourceElement("storey", storey.id, { storeyId: storey.id });
    const floorElement = sourceElement("floor", storey.id, { storeyId: storey.id });
    const anchor = point(floorSurface[0].x, floorSurface[0].y);
    const floorRef = g3 === null ? ref(["storeys", storey.id, "elevation"]) : ref(["storeys", storey.id, "floor"]);
    const ceilingRef = g3 === null ? ref(["storeys", storey.id, "height"]) : ref(["storeys", storey.id, "ceiling"]);

    records.push(scalarDimension({
      id: `structural-floor-elevation-${storey.id}`, kind: "STRUCTURAL_FLOOR_ELEVATION",
      valueMm: floorZ, label: levelLabel(floorZ), classification: "LEVEL",
      sourceRef: floorRef, sourceElement: storeyElement, revision, modelHash, annotationAnchor: anchor
    }));
    add({
      id: `structural-floor-to-floor-${storey.id}`, kind: "STRUCTURAL_FLOOR_TO_FLOOR",
      valueMm: floorToFloor, classification: "LEVEL",
      sourceRef: ceilingRef, sourceElement: storeyElement, revision, modelHash, annotationAnchor: anchor
    });
    const spanX = distance(floorSurface[0], floorSurface[1]);
    const spanY = distance(floorSurface[1], floorSurface[2]);
    const spanRef = g3 === null ? ref(["building", "footprint"]) : ref(["storeys", storey.id, "floor"]);
    add({
      id: `structural-floor-span-x-${storey.id}`, kind: "STRUCTURAL_FLOOR_SPAN_X",
      valueMm: spanX, label: `X ${dimensionLabel(spanX)}`, classification: "EXTERNAL",
      sourceRef: spanRef, sourceElement: floorElement, revision, modelHash,
      annotationAnchor: midpoint(floorSurface[0], floorSurface[1])
    });
    add({
      id: `structural-floor-span-y-${storey.id}`, kind: "STRUCTURAL_FLOOR_SPAN_Y",
      valueMm: spanY, label: `Y ${dimensionLabel(spanY)}`, classification: "EXTERNAL",
      sourceRef: spanRef, sourceElement: floorElement, revision, modelHash,
      annotationAnchor: midpoint(floorSurface[1], floorSurface[2])
    });

    const g3Walls = g3 === null ? null : indexById(g3.walls, "AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID");
    for (const wall of storey.walls) {
      const g3Wall = g3Walls === null ? null : g3Walls.get(wall.id);
      const wallLength = distance(wall.start, wall.end);
      const wallThickness = g3Wall === null ? wall.thickness : g3Wall.thickness;
      const wallHeight = g3Wall === null
        ? wall.height
        : clean(Math.max(...g3Wall.solids.map(solid => solid.top)) - Math.min(...g3Wall.solids.map(solid => solid.bottom)));
      if (Math.abs(wallHeight - wall.height) > GEOMETRY_SCALAR_TOLERANCE_MM) {
        fail("AFRICAD_DRAWING_STRUCTURAL_VALUE_INVALID");
      }
      const wallRef = g3Wall === null
        ? ref(["storeys", storey.id, "walls", wall.id])
        : ref(["storeys", storey.id, "walls", wall.id, "solids"]);
      const wallElement = sourceElement("wall", wall.id, {
        storeyId: storey.id, classification: wall.classification
      });
      const wallAnchor = midpoint(wall.start, wall.end);
      add({
        id: `structural-wall-length-${storey.id}-${wall.id}`, kind: "STRUCTURAL_WALL_LENGTH",
        valueMm: wallLength, classification: wall.classification,
        sourceRef: wallRef, sourceElement: wallElement, revision, modelHash, annotationAnchor: wallAnchor
      });
      add({
        id: `structural-wall-thickness-${storey.id}-${wall.id}`, kind: "STRUCTURAL_WALL_THICKNESS",
        valueMm: wallThickness, classification: wall.classification,
        sourceRef: wallRef, sourceElement: wallElement, revision, modelHash, annotationAnchor: wallAnchor
      });
      add({
        id: `structural-wall-height-${storey.id}-${wall.id}`, kind: "STRUCTURAL_WALL_HEIGHT",
        valueMm: wallHeight, classification: wall.classification,
        sourceRef: wallRef, sourceElement: wallElement, revision, modelHash, annotationAnchor: wallAnchor
      });
      if (g3Wall === null || g3Wall.solids.length <= 1) continue;
      const { ux, uy } = wallFrame(wall);
      g3Wall.solids.forEach((solid, solidIndex) => {
        // Full-height solid slices between openings are the modelled wall piers.
        if (Math.abs(solid.bottom) > EPS || Math.abs(solid.top - wallHeight) > GEOMETRY_SCALAR_TOLERANCE_MM) return;
        const pierWidth = clean(solid.to - solid.from);
        if (pierWidth <= EPS) return;
        const center = (solid.from + solid.to) / 2;
        add({
          id: `structural-wall-pier-width-${storey.id}-${wall.id}-${solidIndex}`,
          kind: "STRUCTURAL_WALL_PIER_WIDTH",
          valueMm: pierWidth, classification: wall.classification,
          sourceRef: ref(["storeys", storey.id, "walls", wall.id, "solids", String(solidIndex)]),
          sourceElement: sourceElement("wallPier", `${wall.id}:${solidIndex}`, {
            storeyId: storey.id, wallId: wall.id, classification: wall.classification
          }),
          revision, modelHash,
          annotationAnchor: point(wall.start.x + ux * center, wall.start.y + uy * center)
        });
      });
    }
  }
  return records;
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

  const storeyGroups = [];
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
    const entities = {
      wallsById: new Map(walls.map(wall => [wall.id, wall])),
      openingsById: new Map(openings.map(opening => [opening.id, opening])),
      roomsById: new Map(rooms.map(room => [room.id, room])),
      partitionsById: new Map(partitions.map(partition => [partition.id, partition]))
    };
    const canonicalDimensions = canonicalStoreyDimensions(
      dimensions, storey.id, entities, normalizedRevision, normalizedModelHash
    );
    const scalar = storeyScalarDimensions({
      source, storey, walls, openings, rooms, partitions,
      revision: normalizedRevision, modelHash: normalizedModelHash
    });
    storeyGroups.push({ id: storey.id, canonicalDimensions, scalar });
    return Object.freeze({
      id: storey.id, name: storey.name,
      elevation: storey.elevation, height: storey.height,
      rooms: Object.freeze(rooms),
      walls: Object.freeze(walls),
      wallPolygons: Object.freeze(wallPolygons),
      openings: Object.freeze(openings),
      partitions: Object.freeze(partitions),
      dimensions: Object.freeze(canonicalDimensions),
      livingDiningArrangement: storey.livingDiningArrangement,
      clearPassageWidthMm: storey.clearPassageWidthMm
    });
  });

  // Elevation validation owns 3D wall/opening/roof consistency errors; run it
  // before deriving structural dimensions from the same 3D solids.
  const elevations = createAfriCADElevations({
    model, geometry, geometry3D,
    revision: normalizedRevision, modelHash: normalizedModelHash
  });

  const sections = createAfriCADSectionGeometry({
    model, geometry, geometry3D,
    revision: normalizedRevision, modelHash: normalizedModelHash
  });
  if (geometry3D !== null) {
    validateStructuralGeometry3D({ model, geometry, geometry3D });
  }

  const buildingDimensions = canonicalBuildingDimensions([
    ...footprintDimensions(geometry.building.footprint),
    ...siteClearanceDimensions(geometry.building.footprint, geometry.site)
  ], normalizedRevision, normalizedModelHash);
  const usedDimensionIds = new Set();
  const buildingRecords = scopeDimensionIds([
    ...buildingScalarDimensions({ model, geometry, revision: normalizedRevision, modelHash: normalizedModelHash }),
    ...buildingDimensions
  ], "building", usedDimensionIds);
  const scopedByStorey = new Map();
  const storeyRecords = storeyGroups.map(group => {
    const records = scopeDimensionIds(
      [...group.canonicalDimensions, ...group.scalar], group.id, usedDimensionIds
    );
    scopedByStorey.set(group.id, records.filter(record => !record.scalar));
    return records;
  });
  const structuralRecords = scopeDimensionIds(
    structuralDimensions({
      model, geometry, geometry3D, storeys,
      revision: normalizedRevision, modelHash: normalizedModelHash
    }),
    "structural", usedDimensionIds
  );
  const dimensionRecords = [...buildingRecords, ...storeyRecords.flat(), ...structuralRecords];
  const structuralUnmodeled = [
    ...AFRICAD_STRUCTURAL_UNMODELED,
    ...(geometry3D === null ? [AFRICAD_NO_3D_STRUCTURAL_GEOMETRY_NOTE] : [])
  ];
  const scopedStoreys = storeys.map(storey => Object.freeze({
    ...storey,
    dimensions: Object.freeze(scopedByStorey.get(storey.id))
  }));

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
      dimensions: Object.freeze(buildingDimensions),
      entrance: structuredClone(geometry.building.entrance),
      orientation: geometry.building.orientation,
      bounds: structuredClone(geometry.building.bounds)
    }),
    geometry3D: geometry3D === null ? null : structuredClone(geometry3D),
    roof: geometry3D?.roof ? structuredClone(geometry3D.roof) : null,
    topElevation: geometry3D?.topElevation ?? null,
    elevations,
    sections,
    bounds: structuredClone(geometry.drawingBounds),
    layers: Object.freeze([
      "A-SITE", "A-FOOTPRINT", "A-WALL", "A-PARTITION",
      "A-ROOM", "A-DOOR", "A-WINDOW", "A-DIMS", "A-ANNOTATION"
    ]),
    dimensionRecords: Object.freeze(dimensionRecords),
    dimensionProvenance: Object.freeze({
      revision: normalizedRevision,
      modelHash: normalizedModelHash,
      units: DIMENSION_UNIT,
      recordCount: dimensionRecords.length,
      categories: Object.freeze([...new Set(dimensionRecords.map(record => record.category))]),
      kinds: Object.freeze([...new Set(dimensionRecords.map(record => record.kind))]),
      unmodeled: Object.freeze([
        "Clear internal room dimensions between finished wall faces are not modelled; room dimensions describe canonical room polygons.",
        "Opening sill/head heights, wall heights, partition heights and storey levels reflect modelled scalar attributes (opening head height is the modelled sill plus opening height), not inferred from 2D plan geometry.",
        "Foundation, substructure, structural framing, finishes, roof overhangs and MEP dimensions are absent unless explicitly modelled.",
        ...structuralUnmodeled
      ]),
      structural: Object.freeze({
        geometrySource: geometry3D === null ? "geometry2d" : "geometry3d",
        recordCount: structuralRecords.length,
        categories: Object.freeze([...new Set(structuralRecords.map(record => record.category))]),
        kinds: Object.freeze([...new Set(structuralRecords.map(record => record.kind))]),
        unmodeled: Object.freeze(structuralUnmodeled)
      })
    }),
    storeys: Object.freeze(scopedStoreys)
  };
  return deepFreeze(document);
}

export default createAfriCADDrawingDocument;
