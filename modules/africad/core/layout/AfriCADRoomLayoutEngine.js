import { createAfriCADDesignValidator } from "../validation/AfriCADDesignValidator.js";

const fail = code => { throw new Error(code); };

const ROOM_DIMENSIONS = Object.freeze({
  masterBedroom: { width: 4200, depth: 4200 },
  bedroom: { width: 3600, depth: 3600 },
  livingRoom: { width: 5400, depth: 4800 },
  diningRoom: { width: 3600, depth: 3000 },
  kitchen: { width: 3600, depth: 3000 },
  bathroom: { width: 2000, depth: 2200 },
  guestWc: { width: 1500, depth: 1800 },
  circulation: { width: 1200, depth: 3000 },
  veranda: { width: 5400, depth: 2000 }
});

const ROOM_NAMES = Object.freeze({
  masterBedroom: "Master Bedroom",
  bedroom: "Bedroom",
  livingRoom: "Living Room",
  diningRoom: "Dining Room",
  kitchen: "Kitchen",
  bathroom: "Bathroom",
  guestWc: "Guest WC",
  circulation: "Hallway / Circulation",
  veranda: "Veranda"
});

const TYPES = Object.keys(ROOM_DIMENSIONS);
const STEP = 250;

function randomUnit(seed, index) {
  let value = (seed + Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  value ^= value >>> 16;
  return (value >>> 0) / 4294967296;
}

function positions(limit, size) {
  const maximum = limit - size;
  if (maximum < 0) return [];

  const result = [];
  for (let value = 0; value <= maximum; value += STEP) {
    result.push(value);
  }
  if (result[result.length - 1] !== maximum) result.push(maximum);
  return result;
}

function overlaps(a, b) {
  return a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.depth &&
    a.y + a.depth > b.y;
}

function targetFor(type, strategy, seed, index) {
  const variationX = (randomUnit(seed, index * 2) - 0.5) * 0.24;
  const variationY = (randomUnit(seed, index * 2 + 1) - 0.5) * 0.24;

  const targets = {
    balanced: {
      masterBedroom: [0.25, 0.25],
      bedroom: [0.25, 0.75],
      livingRoom: [0.55, 0.35],
      diningRoom: [0.65, 0.65],
      kitchen: [0.85, 0.65],
      bathroom: [0.48, 0.78],
      veranda: [0.55, 0.05]
    },
    "open-plan": {
      masterBedroom: [0.15, 0.25],
      bedroom: [0.15, 0.75],
      livingRoom: [0.55, 0.35],
      diningRoom: [0.65, 0.55],
      kitchen: [0.85, 0.55],
      bathroom: [0.38, 0.8],
      veranda: [0.55, 0.05]
    },
    privacy: {
      masterBedroom: [0.2, 0.2],
      bedroom: [0.2, 0.8],
      livingRoom: [0.75, 0.35],
      diningRoom: [0.7, 0.6],
      kitchen: [0.9, 0.7],
      bathroom: [0.4, 0.8],
      veranda: [0.75, 0.05]
    },
    compact: {
      masterBedroom: [0.3, 0.3],
      bedroom: [0.3, 0.7],
      livingRoom: [0.65, 0.35],
      diningRoom: [0.65, 0.65],
      kitchen: [0.85, 0.65],
      bathroom: [0.45, 0.8],
      veranda: [0.55, 0.05]
    },
    ventilation: {
      masterBedroom: [0.2, 0.25],
      bedroom: [0.2, 0.75],
      livingRoom: [0.65, 0.3],
      diningRoom: [0.65, 0.65],
      kitchen: [0.9, 0.65],
      bathroom: [0.45, 0.8],
      veranda: [0.55, 0.05]
    }
  };

  const target = targets[strategy]?.[type] ?? [0.5, 0.5];
  return [
    Math.max(0.05, Math.min(0.95, target[0] + variationX)),
    Math.max(0.05, Math.min(0.95, target[1] + variationY))
  ];
}

function scorePosition(position, dimensions, building, target, tieBreaker) {
  const centerX = (position.x + dimensions.width / 2) / building.width;
  const centerY = (position.y + dimensions.depth / 2) / building.depth;
  return Math.hypot(centerX - target[0], centerY - target[1]) +
    tieBreaker * 0.0001;
}

export function createAfriCADRoomLayoutEngine({
  validator = createAfriCADDesignValidator()
} = {}) {
  if (!validator || typeof validator.validate !== "function") {
    fail("AFRICAD_LAYOUT_VALIDATOR_INVALID");
  }

  function generate(specification, options = {}) {
    if (!specification || typeof specification !== "object" ||
        !specification.building || !specification.rooms ||
        !specification.preferences) {
      fail("AFRICAD_LAYOUT_SPECIFICATION_INVALID");
    }

    const building = specification.building;
    const width = building.width;
    const depth = building.depth;
    const seed = options.seed ?? specification.preferences.seed;
    const strategy = specification.preferences.strategy;

    if (!Number.isFinite(width) || width <= 0 ||
        !Number.isFinite(depth) || depth <= 0) {
      fail("AFRICAD_LAYOUT_BUILDING_DIMENSIONS_INVALID");
    }

    if (!Number.isSafeInteger(seed) || seed < 0) {
      fail("AFRICAD_LAYOUT_SEED_INVALID");
    }

    if (!["balanced", "open-plan", "privacy", "compact", "ventilation"].includes(strategy)) {
      fail("AFRICAD_LAYOUT_STRATEGY_INVALID");
    }

    const requested = [];
    for (const type of TYPES) {
      const count = specification.rooms[type] ?? 0;
      if (!Number.isInteger(count) || count < 0 || count > 20) {
        fail("AFRICAD_LAYOUT_ROOM_COUNT_INVALID");
      }
      for (let index = 0; index < count; index += 1) {
        requested.push({
          type,
          index,
          ...(specification.roomRoles?.[type]?.[index] == null ? {} : { role: specification.roomRoles[type][index] }),
          id: `${type}-${index + 1}`,
          name: type === "bedroom"
            ? `${ROOM_NAMES[type]} ${index + 2}`
            : type === "bathroom"
              ? `${ROOM_NAMES[type]} ${index + 1}`
              : ROOM_NAMES[type],
          ...ROOM_DIMENSIONS[type]
        });
      }
    }

    const hasMasterEnsuite = requested.some(room => room.role === "masterEnsuite");

    const ordered = [...requested].sort((a, b) => {
      const priority = room =>
        room.type === "masterBedroom" && hasMasterEnsuite ? 0 :
        room.type === "livingRoom" && hasMasterEnsuite ? 1 :
        room.role === "masterEnsuite" ? 2 : 3;
      return priority(a) - priority(b) ||
        (b.width * b.depth) - (a.width * a.depth) ||
        a.type.localeCompare(b.type) ||
        a.index - b.index;
    });

    const placed = [];

    function sharedBoundary(a, b) {
      const epsilon = 1e-7;
      const vertical = (
        Math.abs(a.x + a.width - b.x) < epsilon ||
        Math.abs(b.x + b.width - a.x) < epsilon
      );
      if (vertical) {
        const length = Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y);
        if (length > epsilon) {
          const x = Math.abs(a.x + a.width - b.x) < epsilon
            ? a.x + a.width
            : b.x + b.width;
          const startY = Math.max(a.y, b.y);
          const endY = Math.min(a.y + a.depth, b.y + b.depth);
          return {
            orientation: "VERTICAL",
            length,
            start: { x, y: startY },
            end: { x, y: endY }
          };
        }
      }
      const horizontal = (
        Math.abs(a.y + a.depth - b.y) < epsilon ||
        Math.abs(b.y + b.depth - a.y) < epsilon
      );
      if (horizontal) {
        const length = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        if (length > epsilon) {
          const y = Math.abs(a.y + a.depth - b.y) < epsilon
            ? a.y + a.depth
            : b.y + b.depth;
          const startX = Math.max(a.x, b.x);
          const endX = Math.min(a.x + a.width, b.x + b.width);
          return {
            orientation: "HORIZONTAL",
            length,
            start: { x: startX, y },
            end: { x: endX, y }
          };
        }
      }
      return null;
    }

    function connectedCandidates(dimensions) {
      const candidates = new Map();
      const add = (x, y) => {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        if (x < 0 || y < 0 || x + dimensions.width > width || y + dimensions.depth > depth) return;
        candidates.set(`${x}:${y}`, { x, y });
      };

      for (const existing of placed) {
        const verticalOffsets = [
          existing.y,
          existing.y + existing.depth - dimensions.depth,
          existing.y + (existing.depth - dimensions.depth) / 2
        ];
        const horizontalOffsets = [
          existing.x,
          existing.x + existing.width - dimensions.width,
          existing.x + (existing.width - dimensions.width) / 2
        ];

        for (const y of verticalOffsets) {
          add(existing.x + existing.width, y);
          add(existing.x - dimensions.width, y);
        }
        for (const x of horizontalOffsets) {
          add(x, existing.y + existing.depth);
          add(x, existing.y - dimensions.depth);
        }
      }
      return [...candidates.values()];
    }

    const hasSharedBathroom = requested.some(room => room.role === "sharedBathroom");
    const hasCirculation = requested.some(room => room.type === "circulation");
    const publicRoomTypes = new Set(["livingRoom", "diningRoom", "kitchen", "guestWc"]);
    const MAX_SEARCH_CANDIDATES = 100000;
    const MAX_CANDIDATES_PER_ROOM = 96;
    let exploredCandidates = 0;
    let searchBudgetExceeded = false;
    let searchWasBounded = false;
    let deepestFailedRoom = null;

    function search(orderIndex) {
      if (orderIndex >= ordered.length) return true;
      const room = ordered[orderIndex];
      const orientations = [
        { width: room.width, depth: room.depth },
        ...(room.width === room.depth ? [] : [{ width: room.depth, depth: room.width }])
      ];
      const target = targetFor(room.type, strategy, seed, TYPES.indexOf(room.type) * 21 + room.index);
      const candidates = [];
      let sequence = 0;

      for (const dimensions of orientations) {
        const positionsForRoom = placed.length
          ? connectedCandidates(dimensions)
          : positions(width, dimensions.width).flatMap(x =>
              positions(depth, dimensions.depth).map(y => ({ x, y }))
            );
        for (const position of positionsForRoom) {
          if (exploredCandidates >= MAX_SEARCH_CANDIDATES) {
            searchBudgetExceeded = true;
            return false;
          }
          exploredCandidates += 1;
          const candidate = {
            id: room.id,
            type: room.type,
            name: room.name,
            ...(room.role == null ? {} : { role: room.role }),
            x: position.x,
            y: position.y,
            width: dimensions.width,
            depth: dimensions.depth
          };
          if (placed.some(existing => overlaps(candidate, existing))) continue;
          const shared = placed.reduce((total, existing) =>
            total + (sharedBoundary(candidate, existing)?.length ?? 0), 0);
          if (placed.length && shared <= 0) continue;

          if (room.role === "masterEnsuite") {
            const masterBedroom = placed.find(existing => existing.type === "masterBedroom");
            if (!masterBedroom || !sharedBoundary(candidate, masterBedroom)) continue;
            if (placed.some(existing => publicRoomTypes.has(existing.type) && sharedBoundary(candidate, existing))) continue;
          }
          if (room.role === "sharedBathroom" && hasCirculation) {
            const circulation = placed.find(existing => existing.type === "circulation");
            if (circulation && !sharedBoundary(candidate, circulation)) continue;
          }
          if (room.type === "circulation" && hasSharedBathroom) {
            const bathroom = placed.find(existing => existing.role === "sharedBathroom");
            if (bathroom && !sharedBoundary(candidate, bathroom)) continue;
          }
          if (publicRoomTypes.has(room.type) && placed.some(existing =>
            existing.role === "masterEnsuite" && sharedBoundary(candidate, existing)
          )) continue;

          const distance = scorePosition(
            candidate,
            dimensions,
            building,
            target,
            randomUnit(seed, orderIndex * 100000 + position.x * 31 + position.y)
          );
          const adjacencyReward = placed.length
            ? Math.min(shared / Math.max(dimensions.width, dimensions.depth), 1) * 0.25
            : 0;
          candidates.push({ candidate, score: distance - adjacencyReward, sequence: sequence++ });
        }
      }

      candidates.sort((a, b) => a.score - b.score || a.sequence - b.sequence);
      if (candidates.length > MAX_CANDIDATES_PER_ROOM) searchWasBounded = true;
      for (const entry of candidates.slice(0, MAX_CANDIDATES_PER_ROOM)) {
        placed.push(entry.candidate);
        if (search(orderIndex + 1)) return true;
        placed.pop();
        if (searchBudgetExceeded) return false;
      }
      if (!deepestFailedRoom) deepestFailedRoom = room;
      return false;
    }

    if (!search(0)) {
      if (searchBudgetExceeded || searchWasBounded) {
        fail("AFRICAD_LAYOUT_SEARCH_LIMIT_EXCEEDED");
      }
      if (deepestFailedRoom?.role === "masterEnsuite") {
        fail("AFRICAD_LAYOUT_MASTER_ENSUITE_PLACEMENT_FAILED:" + deepestFailedRoom.id);
      }
      fail("AFRICAD_LAYOUT_NO_VALID_PLACEMENT:" + (deepestFailedRoom?.id ?? "UNKNOWN"));
    }

    const adjacency = [];
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const boundary = sharedBoundary(placed[i], placed[j]);
        if (boundary) {
          adjacency.push({
            roomA: placed[i].id,
            roomB: placed[j].id,
            orientation: boundary.orientation,
            sharedLength: boundary.length,
            boundary: {
              start: { ...boundary.start },
              end: { ...boundary.end }
            }
          });
        }
      }
    }
    const rooms = requested.map(room => {
      const result = placed.find(item => item.id === room.id);
      return { ...result };
    });

    const candidate = {
      building: { width, depth },
      rooms
    };

    const validation = validator.validate(specification, candidate);

    if (!validation.valid) {
      const error = new Error("AFRICAD_LAYOUT_VALIDATION_FAILED");
      error.code = "AFRICAD_LAYOUT_VALIDATION_FAILED";
      error.validation = validation;
      throw error;
    }

    return {
      schemaVersion: 1,
      units: "mm",
      building: { width, depth },
      strategy,
      seed,
      rooms,
      adjacency,
      validation,
      metrics: validation.metrics
    };
  }

  return Object.freeze({ generate });
}

export default createAfriCADRoomLayoutEngine;
