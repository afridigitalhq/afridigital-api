const fail = code => { throw new Error(code); };
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const positive = (value, code) => {
  if (!Number.isFinite(value) || value <= 0) fail(code);
  return value;
};
const nonNegative = (value, code) => {
  if (!Number.isFinite(value) || value < 0) fail(code);
  return value;
};
const identifier = (value, code) => {
  if (typeof value !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value)) fail(code);
  return value;
};
const unique = (items, code) => {
  const ids = items.map(item => item.id);
  if (new Set(ids).size !== ids.length) fail(code);
};
const within = (value, limit, code) => {
  if (value < 0 || value > limit) fail(code);
};
const buildingFootprintFitsSite = (building, site) => {
  const radians = (((building.orientation % 360) + 360) % 360) * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const corners = [[0, 0], [building.width, 0], [building.width, building.depth], [0, building.depth]];
  return corners.every(([x, y]) => {
    const rotatedX = building.origin.x + x * cos - y * sin;
    const rotatedY = building.origin.y + x * sin + y * cos;
    return rotatedX >= -1e-8 && rotatedY >= -1e-8 && rotatedX <= site.width + 1e-8 && rotatedY <= site.depth + 1e-8;
  });
};
const wallLength = wall => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
const WALL_CLASSIFICATIONS = ["EXTERNAL", "INTERNAL"];
const onBoundaryLine = (a, b, axis, value, otherLimit) => {
  const other = axis === "x" ? "y" : "x";
  const eps = 1e-7;
  return Math.abs(a[axis] - value) <= eps &&
    Math.abs(b[axis] - value) <= eps &&
    Math.min(a[other], b[other]) >= -eps &&
    Math.max(a[other], b[other]) <= otherLimit + eps;
};
const inferWallClassification = (start, end, building) => {
  const perimeter = [
    ["y", 0, building.width],
    ["y", building.depth, building.width],
    ["x", 0, building.depth],
    ["x", building.width, building.depth]
  ];
  return perimeter.some(([axis, value, limit]) => onBoundaryLine(start, end, axis, value, limit))
    ? "EXTERNAL" : "INTERNAL";
};
const normalizeWallClassification = (value, start, end, building) => {
  if (value == null) return inferWallClassification(start, end, building);
  if (typeof value !== "string") fail("AFRICAD_WALL_CLASSIFICATION_INVALID");
  const classification = value.trim().toUpperCase();
  if (!WALL_CLASSIFICATIONS.includes(classification)) fail("AFRICAD_WALL_CLASSIFICATION_INVALID");
  return classification;
};

const normalizeLivingDining = (storey, rooms, building, storeyHeight) => {
  const arrangement = storey.livingDiningArrangement ?? "OPEN_PLAN";
  if (!["OPEN_PLAN", "HALF_WALL_DEMARCATION", "DECORATIVE_PARTITION"].includes(arrangement)) {
    fail("AFRICAD_LIVING_DINING_ARRANGEMENT_INVALID");
  }
  const clearPassageWidthMm = positive(
    storey.clearPassageWidthMm ?? 1200,
    "AFRICAD_LIVING_DINING_PASSAGE_WIDTH_INVALID"
  );
  const input = storey.partitions ?? [];
  if (!Array.isArray(input)) fail("AFRICAD_PARTITION_COLLECTION_INVALID");
  if (arrangement === "OPEN_PLAN" && input.length) {
    fail("AFRICAD_OPEN_PLAN_PARTITIONS_NOT_ALLOWED");
  }
  if (arrangement !== "OPEN_PLAN" && !input.length) {
    fail("AFRICAD_LIVING_DINING_PARTITION_REQUIRED");
  }

  const roomById = new Map(rooms.map(room => [room.id, room]));
  const normalized = input.map(partition => {
    if (!object(partition) || !object(partition.start) || !object(partition.end)) {
      fail("AFRICAD_PARTITION_INVALID");
    }
    const type = partition.type;
    if (type !== arrangement || type === "OPEN_PLAN") {
      fail("AFRICAD_PARTITION_TYPE_MISMATCH");
    }
    const roomA = identifier(partition.roomA, "AFRICAD_PARTITION_ROOM_REFERENCE_INVALID");
    const roomB = identifier(partition.roomB, "AFRICAD_PARTITION_ROOM_REFERENCE_INVALID");
    const a = roomById.get(roomA);
    const b = roomById.get(roomB);
    if (!a || !b) fail("AFRICAD_PARTITION_ROOM_NOT_FOUND");
    if (a.id === b.id || ![a.type, b.type].includes("livingRoom") ||
        ![a.type, b.type].includes("diningRoom")) {
      fail("AFRICAD_PARTITION_REQUIRES_LIVING_DINING_ROOMS");
    }
    const start = {
      x: nonNegative(partition.start.x, "AFRICAD_PARTITION_COORDINATE_INVALID"),
      y: nonNegative(partition.start.y, "AFRICAD_PARTITION_COORDINATE_INVALID")
    };
    const end = {
      x: nonNegative(partition.end.x, "AFRICAD_PARTITION_COORDINATE_INVALID"),
      y: nonNegative(partition.end.y, "AFRICAD_PARTITION_COORDINATE_INVALID")
    };
    const thickness = positive(partition.thickness, "AFRICAD_PARTITION_THICKNESS_INVALID");
    const partitionHeight = positive(partition.height, "AFRICAD_PARTITION_HEIGHT_INVALID");
    if (partitionHeight > storeyHeight ||
        (type === "HALF_WALL_DEMARCATION" && partitionHeight >= storeyHeight)) {
      fail("AFRICAD_PARTITION_HEIGHT_INVALID");
    }
    if (Math.hypot(end.x - start.x, end.y - start.y) <= 1e-8) {
      fail("AFRICAD_PARTITION_ZERO_LENGTH");
    }
    for (const point of [start, end]) {
      within(point.x, building.width, "AFRICAD_PARTITION_OUTSIDE_BUILDING");
      within(point.y, building.depth, "AFRICAD_PARTITION_OUTSIDE_BUILDING");
    }
    if (partition.material != null &&
        (typeof partition.material !== "string" || !partition.material.trim())) {
      fail("AFRICAD_PARTITION_MATERIAL_INVALID");
    }
    return {
      id: identifier(partition.id, "AFRICAD_PARTITION_ID_INVALID"),
      type, roomA, roomB, start, end, thickness, height: partitionHeight,
      ...(partition.material == null ? {} : { material: partition.material.trim() })
    };
  });
  unique(normalized, "AFRICAD_PARTITION_ID_DUPLICATE");

  if (arrangement === "OPEN_PLAN") return { arrangement, clearPassageWidthMm, partitions: normalized };

  const a = roomById.get(normalized[0].roomA);
  const b = roomById.get(normalized[0].roomB);
  const eps = 1e-7;
  let axis, boundary, lo, hi;
  if (Math.abs((a.x + a.width) - b.x) <= eps || Math.abs((b.x + b.width) - a.x) <= eps) {
    axis = "y";
    boundary = Math.abs((a.x + a.width) - b.x) <= eps ? b.x : a.x;
    lo = Math.max(a.y, b.y);
    hi = Math.min(a.y + a.depth, b.y + b.depth);
  } else if (Math.abs((a.y + a.depth) - b.y) <= eps || Math.abs((b.y + b.depth) - a.y) <= eps) {
    axis = "x";
    boundary = Math.abs((a.y + a.depth) - b.y) <= eps ? b.y : a.y;
    lo = Math.max(a.x, b.x);
    hi = Math.min(a.x + a.width, b.x + b.width);
  } else {
    fail("AFRICAD_PARTITION_ROOMS_NOT_ADJACENT");
  }
  if (hi - lo <= eps) fail("AFRICAD_PARTITION_ROOMS_NOT_ADJACENT");

  const intervals = normalized.map(partition => {
    if (partition.roomA !== a.id || partition.roomB !== b.id) {
      fail("AFRICAD_PARTITION_ROOM_PAIR_MISMATCH");
    }
    const p1 = partition.start;
    const p2 = partition.end;
    if (Math.abs(p1[axis === "x" ? "y" : "x"] - boundary) > eps ||
        Math.abs(p2[axis === "x" ? "y" : "x"] - boundary) > eps) {
      fail("AFRICAD_PARTITION_NOT_ON_SHARED_BOUNDARY");
    }
    const from = Math.min(p1[axis], p2[axis]);
    const to = Math.max(p1[axis], p2[axis]);
    if (from < lo - eps || to > hi + eps) {
      fail("AFRICAD_PARTITION_OUTSIDE_SHARED_BOUNDARY");
    }
    return [from, to];
  }).sort((x, y) => x[0] - y[0]);

  let cursor = lo;
  let largestGap = 0;
  for (const [from, to] of intervals) {
    largestGap = Math.max(largestGap, from - cursor);
    cursor = Math.max(cursor, to);
  }
  largestGap = Math.max(largestGap, hi - cursor);
  if (largestGap + eps < clearPassageWidthMm) {
    fail("AFRICAD_LIVING_DINING_CLEAR_PASSAGE_INSUFFICIENT");
  }
  return { arrangement, clearPassageWidthMm, partitions: normalized };
};

const normalizeBuildingEntrance = (entrance, building) => {
  if (entrance == null) return null;
  if (!object(entrance) || !object(entrance.start) || !object(entrance.end)) {
    fail("AFRICAD_BUILDING_ENTRANCE_INVALID");
  }

  const { side } = entrance;
  if (!["north", "south", "east", "west"].includes(side)) {
    fail("AFRICAD_BUILDING_ENTRANCE_SIDE_INVALID");
  }

  const start = {
    x: nonNegative(entrance.start.x, "AFRICAD_BUILDING_ENTRANCE_COORDINATE_INVALID"),
    y: nonNegative(entrance.start.y, "AFRICAD_BUILDING_ENTRANCE_COORDINATE_INVALID")
  };
  const end = {
    x: nonNegative(entrance.end.x, "AFRICAD_BUILDING_ENTRANCE_COORDINATE_INVALID"),
    y: nonNegative(entrance.end.y, "AFRICAD_BUILDING_ENTRANCE_COORDINATE_INVALID")
  };
  const widthMm = positive(entrance.widthMm, "AFRICAD_BUILDING_ENTRANCE_WIDTH_INVALID");
  const epsilon = 1e-8;

  const onBoundary =
    side === "north" ? start.y === 0 && end.y === 0 :
    side === "south" ? start.y === building.depth && end.y === building.depth :
    side === "east" ? start.x === building.width && end.x === building.width :
    start.x === 0 && end.x === 0;

  if (!onBoundary) fail("AFRICAD_BUILDING_ENTRANCE_NOT_ON_BOUNDARY");

  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const ordered =
    side === "north" || side === "south"
      ? end.x > start.x
      : end.y > start.y;

  if (!ordered || Math.abs(length - widthMm) > epsilon) {
    fail("AFRICAD_BUILDING_ENTRANCE_GEOMETRY_INVALID");
  }

  const limit = side === "north" || side === "south" ? building.width : building.depth;
  if (start.x > building.width || end.x > building.width ||
      start.y > building.depth || end.y > building.depth ||
      length > limit) {
    fail("AFRICAD_BUILDING_ENTRANCE_OUTSIDE_BOUNDARY");
  }

  return { side, start, end, widthMm };
};

export function createAfriCADBuildingModel(input = {}) {
  if (!object(input) || !object(input.site) || !object(input.building)) fail("AFRICAD_MODEL_INPUT_INVALID");

  const site = {
    width: positive(input.site.width, "AFRICAD_SITE_WIDTH_INVALID"),
    depth: positive(input.site.depth, "AFRICAD_SITE_DEPTH_INVALID")
  };

  const building = {
    width: positive(input.building.width, "AFRICAD_BUILDING_WIDTH_INVALID"),
    depth: positive(input.building.depth, "AFRICAD_BUILDING_DEPTH_INVALID"),
    origin: {
      x: nonNegative(input.building.origin?.x ?? 0, "AFRICAD_BUILDING_ORIGIN_INVALID"),
      y: nonNegative(input.building.origin?.y ?? 0, "AFRICAD_BUILDING_ORIGIN_INVALID")
    },
    orientation: input.building.orientation ?? 0
  };

  if (!Number.isFinite(building.orientation)) fail("AFRICAD_BUILDING_ORIENTATION_INVALID");
  if (!buildingFootprintFitsSite(building, site)) fail("AFRICAD_BUILDING_OUTSIDE_SITE");
  building.entrance = normalizeBuildingEntrance(input.building.entrance, building);

  if (!Array.isArray(input.storeys) || input.storeys.length === 0) fail("AFRICAD_STOREYS_REQUIRED");

  const storeys = input.storeys.map(storey => {
    if (!object(storey)) fail("AFRICAD_STOREY_INVALID");
    const id = identifier(storey.id, "AFRICAD_STOREY_ID_INVALID");
    const height = positive(storey.height, "AFRICAD_STOREY_HEIGHT_INVALID");
    const elevation = nonNegative(storey.elevation ?? 0, "AFRICAD_STOREY_ELEVATION_INVALID");
    const rooms = storey.rooms ?? [];
    const walls = storey.walls ?? [];
    const openings = storey.openings ?? [];

    if (!Array.isArray(rooms) || !Array.isArray(walls) || !Array.isArray(openings)) fail("AFRICAD_STOREY_COLLECTION_INVALID");

    const normalizedRooms = rooms.map(room => {
      if (!object(room)) fail("AFRICAD_ROOM_INVALID");
      const normalized = {
        id: identifier(room.id, "AFRICAD_ROOM_ID_INVALID"),
        name: String(room.name || "").trim(),
        ...(room.type == null ? {} : { type: String(room.type) }),
        ...(room.role == null ? {} : { role: (() => { if (typeof room.role !== "string" || !room.role.trim()) fail("AFRICAD_ROOM_ROLE_INVALID"); return room.role.trim(); })() }),
        x: nonNegative(room.x, "AFRICAD_ROOM_POSITION_INVALID"),
        y: nonNegative(room.y, "AFRICAD_ROOM_POSITION_INVALID"),
        width: positive(room.width, "AFRICAD_ROOM_WIDTH_INVALID"),
        depth: positive(room.depth, "AFRICAD_ROOM_DEPTH_INVALID"),
        ...(room.occupancyUse == null ? {} : { occupancyUse: (() => { if (typeof room.occupancyUse !== "string" || !room.occupancyUse.trim()) fail("AFRICAD_ROOM_OCCUPANCY_USE_INVALID"); return room.occupancyUse.trim(); })() }),
        ...(room.ceilingHeightMm == null ? {} : { ceilingHeightMm: positive(room.ceilingHeightMm, "AFRICAD_ROOM_CEILING_HEIGHT_INVALID") })
      };
      if (!normalized.name) fail("AFRICAD_ROOM_NAME_REQUIRED");
      within(normalized.x + normalized.width, building.width, "AFRICAD_ROOM_OUTSIDE_BUILDING");
      within(normalized.y + normalized.depth, building.depth, "AFRICAD_ROOM_OUTSIDE_BUILDING");
      return normalized;
    });
    unique(normalizedRooms, "AFRICAD_ROOM_ID_DUPLICATE");

    const normalizedWalls = walls.map(wall => {
      if (!object(wall) || !object(wall.start) || !object(wall.end)) fail("AFRICAD_WALL_INVALID");
      const start = {
        x: nonNegative(wall.start.x, "AFRICAD_WALL_COORDINATE_INVALID"),
        y: nonNegative(wall.start.y, "AFRICAD_WALL_COORDINATE_INVALID")
      };
      const end = {
        x: nonNegative(wall.end.x, "AFRICAD_WALL_COORDINATE_INVALID"),
        y: nonNegative(wall.end.y, "AFRICAD_WALL_COORDINATE_INVALID")
      };
      const normalized = {
        id: identifier(wall.id, "AFRICAD_WALL_ID_INVALID"),
        start,
        end,
        thickness: positive(wall.thickness, "AFRICAD_WALL_THICKNESS_INVALID"),
        height: positive(wall.height ?? height, "AFRICAD_WALL_HEIGHT_INVALID"),
        classification: normalizeWallClassification(wall.classification, start, end, building)
      };
      if (wallLength(normalized) === 0) fail("AFRICAD_WALL_ZERO_LENGTH");
      within(normalized.start.x, building.width, "AFRICAD_WALL_OUTSIDE_BUILDING");
      within(normalized.end.x, building.width, "AFRICAD_WALL_OUTSIDE_BUILDING");
      within(normalized.start.y, building.depth, "AFRICAD_WALL_OUTSIDE_BUILDING");
      within(normalized.end.y, building.depth, "AFRICAD_WALL_OUTSIDE_BUILDING");
      if (normalized.height > height) fail("AFRICAD_WALL_EXCEEDS_STOREY_HEIGHT");
      return normalized;
    });
    unique(normalizedWalls, "AFRICAD_WALL_ID_DUPLICATE");

    const wallById = new Map(normalizedWalls.map(wall => [wall.id, wall]));
    const normalizedOpenings = openings.map(opening => {
      if (!object(opening)) fail("AFRICAD_OPENING_INVALID");
      const type = String(opening.type || "").toLowerCase();
      if (!["door", "window"].includes(type)) fail("AFRICAD_OPENING_TYPE_INVALID");
      const wallId = identifier(opening.wallId, "AFRICAD_OPENING_WALL_REQUIRED");
      const wall = wallById.get(wallId);
      if (!wall) fail("AFRICAD_OPENING_WALL_NOT_FOUND");
      const offset = nonNegative(opening.offset, "AFRICAD_OPENING_OFFSET_INVALID");
      const width = positive(opening.width, "AFRICAD_OPENING_WIDTH_INVALID");
      const openingHeight = positive(opening.height, "AFRICAD_OPENING_HEIGHT_INVALID");
      const sillHeight = nonNegative(opening.sillHeight ?? 0, "AFRICAD_OPENING_SILL_INVALID");
      if (offset + width > wallLength(wall)) fail("AFRICAD_OPENING_EXCEEDS_WALL");
      if (sillHeight + openingHeight > wall.height) fail("AFRICAD_OPENING_EXCEEDS_WALL_HEIGHT");
      if (type === "door" && sillHeight !== 0) fail("AFRICAD_DOOR_SILL_MUST_BE_ZERO");
      return {
        id: identifier(opening.id, "AFRICAD_OPENING_ID_INVALID"),
        type,
        wallId,
        offset,
        width,
        height: openingHeight,
        sillHeight,
        ...(opening.clearWidthMm == null ? {} : { clearWidthMm: positive(opening.clearWidthMm, "AFRICAD_OPENING_CLEAR_WIDTH_INVALID") }),
        ...(opening.clearHeightMm == null ? {} : { clearHeightMm: positive(opening.clearHeightMm, "AFRICAD_OPENING_CLEAR_HEIGHT_INVALID") }),
        ...(opening.glazedAreaMm2 == null ? {} : { glazedAreaMm2: positive(opening.glazedAreaMm2, "AFRICAD_OPENING_GLAZED_AREA_INVALID") }),
        ...(opening.openableAreaMm2 == null ? {} : { openableAreaMm2: positive(opening.openableAreaMm2, "AFRICAD_OPENING_OPENABLE_AREA_INVALID") }),
        ...(opening.netClearWidthMm == null ? {} : { netClearWidthMm: positive(opening.netClearWidthMm, "AFRICAD_OPENING_NET_CLEAR_WIDTH_INVALID") }),
        ...(opening.netClearHeightMm == null ? {} : { netClearHeightMm: positive(opening.netClearHeightMm, "AFRICAD_OPENING_NET_CLEAR_HEIGHT_INVALID") }),
        ...(opening.opensTo == null ? {} : { opensTo: (() => { if (!["street", "public_alley", "yard", "court", "interior", "other"].includes(opening.opensTo)) fail("AFRICAD_OPENING_EXPOSURE_INVALID"); return opening.opensTo; })() }),
        ...(opening.openableFromInside == null ? {} : { openableFromInside: (() => { if (typeof opening.openableFromInside !== "boolean") fail("AFRICAD_OPENING_OPERABILITY_INVALID"); return opening.openableFromInside; })() }),
        ...(opening.requiresToolToOpen == null ? {} : { requiresToolToOpen: (() => { if (typeof opening.requiresToolToOpen !== "boolean") fail("AFRICAD_OPENING_TOOL_REQUIREMENT_INVALID"); return opening.requiresToolToOpen; })() }),
        ...(opening.servesRoomIds == null ? {} : { servesRoomIds: (() => { if (!Array.isArray(opening.servesRoomIds) || opening.servesRoomIds.some(id => typeof id !== "string" || !id.trim()) || new Set(opening.servesRoomIds).size !== opening.servesRoomIds.length) fail("AFRICAD_OPENING_ROOM_REFERENCES_INVALID"); return [...opening.servesRoomIds]; })() })
      };
    });
    unique(normalizedOpenings, "AFRICAD_OPENING_ID_DUPLICATE");
    const livingDining = normalizeLivingDining(storey, normalizedRooms, building, height);
    const roomIds = new Set(normalizedRooms.map(room => room.id));
    for (const opening of normalizedOpenings) {
      if (opening.servesRoomIds?.some(roomId => !roomIds.has(roomId))) fail("AFRICAD_OPENING_ROOM_NOT_FOUND");
      if (opening.type === "door" && (opening.glazedAreaMm2 != null || opening.openableAreaMm2 != null || opening.opensTo != null)) fail("AFRICAD_DOOR_WINDOW_METADATA_INVALID");
      if (opening.type === "window" && (opening.clearWidthMm != null || opening.clearHeightMm != null)) fail("AFRICAD_WINDOW_DOOR_CLEAR_DIMENSIONS_INVALID");
    }

    return {
      id,
      name: String(storey.name || id),
      elevation,
      height,
      rooms: normalizedRooms,
      walls: normalizedWalls,
      openings: normalizedOpenings,
      livingDiningArrangement: livingDining.arrangement,
      clearPassageWidthMm: livingDining.clearPassageWidthMm,
      partitions: livingDining.partitions
    };
  });

  unique(storeys, "AFRICAD_STOREY_ID_DUPLICATE");

  const sectionsInput = input.sections ?? [];
  if (!Array.isArray(sectionsInput)) fail("AFRICAD_SECTION_DEFINITIONS_INVALID");
  const sectionStoreyIds = new Set(storeys.map(s => s.id));
  const seenSectionIds = new Set();
  const sections = sectionsInput.map(section => {
    if (!object(section)) fail("AFRICAD_SECTION_INVALID");
    const id = identifier(section.id, "AFRICAD_SECTION_ID_INVALID");
    if (seenSectionIds.has(id)) fail("AFRICAD_SECTION_ID_DUPLICATE");
    seenSectionIds.add(id);
    const name = String(section.name || id).trim();
    if (!name) fail("AFRICAD_SECTION_NAME_INVALID");
    const storeyId = identifier(section.storeyId, "AFRICAD_SECTION_STOREY_INVALID");
    if (!sectionStoreyIds.has(storeyId)) fail("AFRICAD_SECTION_STOREY_NOT_FOUND");
    if (!object(section.cut) || !object(section.cut.start) || !object(section.cut.end)) fail("AFRICAD_SECTION_CUT_INVALID");
    const start = { x: nonNegative(section.cut.start.x, "AFRICAD_SECTION_CUT_INVALID"), y: nonNegative(section.cut.start.y, "AFRICAD_SECTION_CUT_INVALID") };
    const end = { x: nonNegative(section.cut.end.x, "AFRICAD_SECTION_CUT_INVALID"), y: nonNegative(section.cut.end.y, "AFRICAD_SECTION_CUT_INVALID") };
    if (Math.hypot(end.x - start.x, end.y - start.y) <= 1e-8) fail("AFRICAD_SECTION_CUT_ZERO_LENGTH");
    const direction = section.viewDirection ?? section.direction;
    if (typeof direction !== "string" || !["LEFT", "RIGHT"].includes(direction.trim().toUpperCase())) fail("AFRICAD_SECTION_DIRECTION_INVALID");
    const viewDirection = direction.trim().toUpperCase();
    let provenance;
    if (section.provenance != null) {
      if (!object(section.provenance) || typeof section.provenance.source !== "string" || !section.provenance.source.trim()) fail("AFRICAD_SECTION_PROVENANCE_INVALID");
      provenance = { source: section.provenance.source.trim() };
      if (section.provenance.note != null) {
        if (typeof section.provenance.note !== "string" || !section.provenance.note.trim()) fail("AFRICAD_SECTION_PROVENANCE_INVALID");
        provenance.note = section.provenance.note.trim();
      }
    }
    return { id, name, storeyId, cut: { start, end }, viewDirection, units: "mm", ...(provenance ? { provenance } : {}) };
  });

  const roofInput = input.roof ?? { type: "flat" };
  if (!object(roofInput)) fail("AFRICAD_ROOF_INVALID");
  const roofType = String(roofInput.type || "flat").toLowerCase();
  if (!["flat", "gable", "hip", "mono-pitch", "other"].includes(roofType)) fail("AFRICAD_ROOF_TYPE_INVALID");

  const jurisdictionInput = input.project?.jurisdiction ?? { country: "NG" };
  if (!object(jurisdictionInput)) fail("AFRICAD_PROJECT_JURISDICTION_INVALID");
  const jurisdiction = {
    country: String(jurisdictionInput.country ?? "NG").trim().toUpperCase(),
    state: jurisdictionInput.state == null || !String(jurisdictionInput.state).trim() ? null : String(jurisdictionInput.state).trim(),
    localAuthority: jurisdictionInput.localAuthority == null || !String(jurisdictionInput.localAuthority).trim() ? null : String(jurisdictionInput.localAuthority).trim(),
    estate: jurisdictionInput.estate == null || !String(jurisdictionInput.estate).trim() ? null : String(jurisdictionInput.estate).trim()
  };
  if (!jurisdiction.country) fail("AFRICAD_PROJECT_JURISDICTION_COUNTRY_REQUIRED");

  return {
    schemaVersion: 1,
    units: "mm",
    project: {
      id: String(input.project?.id || "africad-project"),
      name: String(input.project?.name || "Untitled Building"),
    ...(input.project?.clientName == null ? {} : { clientName: String(input.project.clientName).trim() }),
      jurisdiction
    },
    site,
    building,
    storeys,
    roof: {
      type: roofType,
      pitch: roofInput.pitch == null ? null : positive(roofInput.pitch, "AFRICAD_ROOF_PITCH_INVALID")
    },
    sections
  };
}

export default { create: createAfriCADBuildingModel };
