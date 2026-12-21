const ROOM_TYPES = Object.freeze([
  "masterBedroom", "bedroom", "livingRoom", "diningRoom",
  "kitchen", "bathroom", "guestWc", "circulation", "veranda"
]);

const fail = code => { throw new Error(code); };
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function createAfriCADDesignValidator({ roomMinimums = {} } = {}) {
  if (!isObject(roomMinimums)) fail("AFRICAD_VALIDATOR_ROOM_STANDARDS_INVALID");

  for (const [type, minimum] of Object.entries(roomMinimums)) {
    if (!ROOM_TYPES.includes(type) || !isObject(minimum)) {
      fail("AFRICAD_VALIDATOR_ROOM_STANDARDS_INVALID");
    }
    for (const key of ["minWidth", "minDepth", "minArea"]) {
      if (minimum[key] !== undefined && (!Number.isFinite(minimum[key]) || minimum[key] <= 0)) {
        fail("AFRICAD_VALIDATOR_ROOM_STANDARDS_INVALID");
      }
    }
  }

  function validate(specification, candidate) {
    if (!isObject(specification) || !isObject(specification.building) || !isObject(specification.rooms)) {
      fail("AFRICAD_VALIDATOR_SPECIFICATION_INVALID");
    }

    const errors = [];
    const warnings = [];
    const addError = (code, roomId = null, details = {}) => {
      errors.push({ code, roomId, ...details });
    };

    if (!isObject(candidate) || !Array.isArray(candidate.rooms)) {
      addError("AFRICAD_VALIDATOR_CANDIDATE_ROOMS_REQUIRED");
      return { valid: false, errors, warnings, metrics: null };
    }

    const width = candidate.building?.width ?? specification.building.width;
    const depth = candidate.building?.depth ?? specification.building.depth;

    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(depth) || depth <= 0) {
      addError("AFRICAD_VALIDATOR_BUILDING_DIMENSIONS_INVALID");
      return { valid: false, errors, warnings, metrics: null };
    }

    const counts = Object.fromEntries(ROOM_TYPES.map(type => [type, 0]));
    const normalizedRooms = [];
    const ids = new Set();
    let totalArea = 0;

    for (const room of candidate.rooms) {
      if (!isObject(room)) {
        addError("AFRICAD_VALIDATOR_ROOM_INVALID");
        continue;
      }

      const id = typeof room.id === "string" ? room.id : null;
      const type = room.type;

      if (!id || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(id)) {
        addError("AFRICAD_VALIDATOR_ROOM_ID_INVALID", id);
        continue;
      }

      if (ids.has(id)) {
        addError("AFRICAD_VALIDATOR_ROOM_ID_DUPLICATE", id);
        continue;
      }
      ids.add(id);

      if (!ROOM_TYPES.includes(type)) {
        addError("AFRICAD_VALIDATOR_ROOM_TYPE_UNSUPPORTED", id, { type });
        continue;
      }

      counts[type] += 1;

      const { x, y, width: roomWidth, depth: roomDepth } = room;
      if (![x, y, roomWidth, roomDepth].every(Number.isFinite) ||
          x < 0 || y < 0 || roomWidth <= 0 || roomDepth <= 0) {
        addError("AFRICAD_VALIDATOR_ROOM_DIMENSIONS_INVALID", id);
        continue;
      }

      const right = x + roomWidth;
      const bottom = y + roomDepth;

      if (right > width || bottom > depth) {
        addError("AFRICAD_VALIDATOR_ROOM_OUTSIDE_BUILDING", id, {
          right, bottom, buildingWidth: width, buildingDepth: depth
        });
      }

      const minimum = roomMinimums[type];
      if (minimum) {
        if (minimum.minWidth !== undefined && roomWidth < minimum.minWidth) {
          addError("AFRICAD_VALIDATOR_ROOM_WIDTH_BELOW_MINIMUM", id, { actual: roomWidth, minimum: minimum.minWidth });
        }
        if (minimum.minDepth !== undefined && roomDepth < minimum.minDepth) {
          addError("AFRICAD_VALIDATOR_ROOM_DEPTH_BELOW_MINIMUM", id, { actual: roomDepth, minimum: minimum.minDepth });
        }
        if (minimum.minArea !== undefined && roomWidth * roomDepth < minimum.minArea) {
          addError("AFRICAD_VALIDATOR_ROOM_AREA_BELOW_MINIMUM", id, {
            actual: roomWidth * roomDepth, minimum: minimum.minArea
          });
        }
      }

      totalArea += roomWidth * roomDepth;
      normalizedRooms.push({ id, type, x, y, width: roomWidth, depth: roomDepth });
    }

    for (const type of ROOM_TYPES) {
      const required = specification.rooms[type] ?? 0;
      if (!Number.isInteger(required) || required < 0) {
        addError("AFRICAD_VALIDATOR_SPECIFICATION_ROOM_COUNT_INVALID", null, { type });
      } else if (counts[type] !== required) {
        addError("AFRICAD_VALIDATOR_ROOM_COUNT_MISMATCH", null, {
          type, required, actual: counts[type]
        });
      }
    }

    for (let i = 0; i < normalizedRooms.length; i += 1) {
      for (let j = i + 1; j < normalizedRooms.length; j += 1) {
        const a = normalizedRooms[i];
        const b = normalizedRooms[j];
        const overlapWidth = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapDepth = Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y);

        if (overlapWidth > 0 && overlapDepth > 0) {
          addError("AFRICAD_VALIDATOR_ROOMS_OVERLAP", b.id, {
            otherRoomId: a.id,
            overlapArea: overlapWidth * overlapDepth
          });
        }
      }
    }

    const buildingArea = width * depth;
    if (totalArea > buildingArea) {
      addError("AFRICAD_VALIDATOR_ROOM_AREA_EXCEEDS_BUILDING_AREA");
    }

    warnings.push("AFRICAD_VALIDATOR_WALL_DOOR_WINDOW_AND_CIRCULATION_CHECKS_PENDING");

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      metrics: {
        roomCount: normalizedRooms.length,
        totalRoomArea: totalArea,
        buildingArea,
        unallocatedArea: buildingArea - totalArea,
        roomCoverageRatio: totalArea / buildingArea,
        roomCounts: counts
      }
    };
  }

  return Object.freeze({ validate });
}

export default createAfriCADDesignValidator;
