const fail = code => { throw new Error(code); };
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const positive = (value, code) => {
  if (!Number.isFinite(value) || value <= 0) fail(code);
  return value;
};
const count = (value, code) => {
  if (!Number.isInteger(value) || value < 0 || value > 20) fail(code);
  return value;
};
const nonNegative = (value, code) => {
  if (!Number.isFinite(value) || value < 0) fail(code);
  return value;
};

const DEFAULT_ROOMS = Object.freeze({
  masterBedroom: 1,
  bedroom: 2,
  livingRoom: 1,
  diningRoom: 1,
  kitchen: 1,
  bathroom: 2,
  guestWc: 1,
  circulation: 1,
  veranda: 1
});

const ROOM_KEYS = Object.keys(DEFAULT_ROOMS);
const DEFAULT_ROOM_ROLES = Object.freeze({ bathroom: Object.freeze(["masterEnsuite", "sharedBathroom"]) });
const SUPPORTED_ROOM_ROLES = Object.freeze({ bathroom: Object.freeze(["masterEnsuite", "sharedBathroom"]) });
const STRATEGIES = ["balanced", "open-plan", "privacy", "compact", "ventilation"];

export function createAfriCADBuildingSpecification(input = {}) {
  if (!object(input)) fail("AFRICAD_SPECIFICATION_INPUT_INVALID");
  if (!object(input.site) || !object(input.building)) {
    fail("AFRICAD_SPECIFICATION_SITE_AND_BUILDING_REQUIRED");
  }

  const site = {
    width: positive(input.site.width, "AFRICAD_SPECIFICATION_SITE_WIDTH_INVALID"),
    depth: positive(input.site.depth, "AFRICAD_SPECIFICATION_SITE_DEPTH_INVALID")
  };

  const building = {
    width: positive(input.building.width, "AFRICAD_SPECIFICATION_BUILDING_WIDTH_INVALID"),
    depth: positive(input.building.depth, "AFRICAD_SPECIFICATION_BUILDING_DEPTH_INVALID"),
    origin: {
      x: nonNegative(input.building.origin?.x ?? 0, "AFRICAD_SPECIFICATION_ORIGIN_INVALID"),
      y: nonNegative(input.building.origin?.y ?? 0, "AFRICAD_SPECIFICATION_ORIGIN_INVALID")
    },
    orientation: input.building.orientation ?? 0
  };

  if (!Number.isFinite(building.orientation)) {
    fail("AFRICAD_SPECIFICATION_ORIENTATION_INVALID");
  }

  if (
    building.origin.x + building.width > site.width ||
    building.origin.y + building.depth > site.depth
  ) fail("AFRICAD_SPECIFICATION_BUILDING_OUTSIDE_SITE");

  let entrance = null;
  if (input.entrance != null) {
    const value = input.entrance;
    if (!object(value)) fail("AFRICAD_SPECIFICATION_ENTRANCE_INVALID");
    const side = value.side;
    if (!["north", "south", "east", "west"].includes(side)) {
      fail("AFRICAD_SPECIFICATION_ENTRANCE_SIDE_INVALID");
    }
    const offsetMm = nonNegative(value.offsetMm, "AFRICAD_SPECIFICATION_ENTRANCE_OFFSET_INVALID");
    const widthMm = positive(value.widthMm, "AFRICAD_SPECIFICATION_ENTRANCE_WIDTH_INVALID");
    const sideLength = side === "north" || side === "south" ? building.width : building.depth;
    if (offsetMm + widthMm > sideLength) {
      fail("AFRICAD_SPECIFICATION_ENTRANCE_OUTSIDE_BOUNDARY");
    }
    entrance = { side, offsetMm, widthMm };
  }

  const suppliedRooms = input.rooms ?? DEFAULT_ROOMS;
  if (!object(suppliedRooms)) fail("AFRICAD_SPECIFICATION_ROOMS_INVALID");

  const rooms = {};
  for (const key of ROOM_KEYS) {
    rooms[key] = count(
      suppliedRooms[key] ?? DEFAULT_ROOMS[key],
      "AFRICAD_SPECIFICATION_ROOM_COUNT_INVALID"
    );
  }

  for (const key of Object.keys(suppliedRooms)) {
    if (!ROOM_KEYS.includes(key)) fail("AFRICAD_SPECIFICATION_ROOM_TYPE_UNSUPPORTED");
  }

  if (rooms.masterBedroom + rooms.bedroom < 1) {
    fail("AFRICAD_SPECIFICATION_BEDROOM_REQUIRED");
  }

  if (rooms.livingRoom < 1) fail("AFRICAD_SPECIFICATION_LIVING_ROOM_REQUIRED");
  if (rooms.kitchen < 1) fail("AFRICAD_SPECIFICATION_KITCHEN_REQUIRED");

  const suppliedRoomRoles = input.roomRoles ?? (input.rooms == null ? DEFAULT_ROOM_ROLES : {});
  if (!object(suppliedRoomRoles)) fail("AFRICAD_SPECIFICATION_ROOM_ROLES_INVALID");
  const roomRoles = {};
  for (const [type, roles] of Object.entries(suppliedRoomRoles)) {
    if (!ROOM_KEYS.includes(type) || !SUPPORTED_ROOM_ROLES[type] || !Array.isArray(roles)) {
      fail("AFRICAD_SPECIFICATION_ROOM_ROLES_INVALID");
    }
    if (roles.length !== rooms[type]) fail("AFRICAD_SPECIFICATION_ROOM_ROLE_COUNT_MISMATCH");
    if (roles.some(role => typeof role !== "string" || !SUPPORTED_ROOM_ROLES[type].includes(role)) || new Set(roles).size !== roles.length) {
      fail("AFRICAD_SPECIFICATION_ROOM_ROLE_UNSUPPORTED");
    }
    roomRoles[type] = [...roles];
  }

  const preferences = input.preferences ?? {};
  if (!object(preferences)) fail("AFRICAD_SPECIFICATION_PREFERENCES_INVALID");

  const strategy = preferences.strategy ?? "balanced";
  if (!STRATEGIES.includes(strategy)) fail("AFRICAD_SPECIFICATION_STRATEGY_INVALID");

  const variantCount = count(
    preferences.variantCount ?? 4,
    "AFRICAD_SPECIFICATION_VARIANT_COUNT_INVALID"
  );
  if (variantCount < 1 || variantCount > 12) {
    fail("AFRICAD_SPECIFICATION_VARIANT_COUNT_OUT_OF_RANGE");
  }

  const seed = preferences.seed ?? 1001;
  if (!Number.isSafeInteger(seed) || seed < 0) {
    fail("AFRICAD_SPECIFICATION_SEED_INVALID");
  }

  const budgetProfile = preferences.budgetProfile ?? "standard";
  if (!["affordable", "standard", "premium"].includes(budgetProfile)) {
    fail("AFRICAD_SPECIFICATION_BUDGET_PROFILE_INVALID");
  }

  const constructionInput = input.constructionProfile ?? {};
  if (!object(constructionInput)) fail("AFRICAD_SPECIFICATION_CONSTRUCTION_PROFILE_INVALID");
  const constructionProfile = {
    exteriorWallThicknessMm: positive(constructionInput.exteriorWallThicknessMm ?? 225, "AFRICAD_SPECIFICATION_EXTERIOR_WALL_THICKNESS_INVALID"),
    internalWallThicknessMm: positive(constructionInput.internalWallThicknessMm ?? 150, "AFRICAD_SPECIFICATION_INTERNAL_WALL_THICKNESS_INVALID"),
    storeyHeightMm: positive(constructionInput.storeyHeightMm ?? 3000, "AFRICAD_SPECIFICATION_STOREY_HEIGHT_INVALID"),
    entranceDoorHeightMm: positive(constructionInput.entranceDoorHeightMm ?? 2100, "AFRICAD_SPECIFICATION_ENTRANCE_DOOR_HEIGHT_INVALID")
  };
  if (constructionProfile.entranceDoorHeightMm > constructionProfile.storeyHeightMm) {
    fail("AFRICAD_SPECIFICATION_ENTRANCE_DOOR_EXCEEDS_STOREY_HEIGHT");
  }

  const livingDiningArrangement = input.livingDiningArrangement ?? "OPEN_PLAN";
  if (!["OPEN_PLAN", "HALF_WALL_DEMARCATION", "DECORATIVE_PARTITION"].includes(livingDiningArrangement)) {
    fail("AFRICAD_SPECIFICATION_LIVING_DINING_ARRANGEMENT_INVALID");
  }
  const clearPassageWidthMm = positive(
    input.clearPassageWidthMm ?? 1200,
    "AFRICAD_SPECIFICATION_CLEAR_PASSAGE_WIDTH_INVALID"
  );
  const partitionInput = input.partitions ?? [];
  if (!Array.isArray(partitionInput) || partitionInput.some(item => !object(item))) {
    fail("AFRICAD_SPECIFICATION_PARTITIONS_INVALID");
  }
  if (livingDiningArrangement === "OPEN_PLAN" && partitionInput.length) {
    fail("AFRICAD_SPECIFICATION_OPEN_PLAN_PARTITIONS_NOT_ALLOWED");
  }
  if (livingDiningArrangement !== "OPEN_PLAN" && !partitionInput.length) {
    fail("AFRICAD_SPECIFICATION_LIVING_DINING_PARTITION_REQUIRED");
  }
  const partitions = partitionInput.map(item => structuredClone(item));

  const lockedRequirements = input.lockedRequirements ?? [];
  if (
    !Array.isArray(lockedRequirements) ||
    lockedRequirements.some(item => typeof item !== "string" || !item.trim()) ||
    new Set(lockedRequirements).size !== lockedRequirements.length
  ) fail("AFRICAD_SPECIFICATION_LOCKED_REQUIREMENTS_INVALID");

  return {
    schemaVersion: 1,
    units: "mm",
    project: {
      id: String(input.project?.id || "africad-project"),
      name: String(input.project?.name || "Three Bedroom Bungalow"),
    ...(input.project?.clientName == null ? {} : { clientName: String(input.project.clientName).trim() })
    },
    jurisdiction: {
      country: String(input.jurisdiction?.country || "NG"),
      state: String(input.jurisdiction?.state || ""),
      localAuthority: String(input.jurisdiction?.localAuthority || "")
    },
    buildingType: String(input.buildingType || "bungalow"),
    site,
    building,
    entrance,
    constructionProfile,
    livingDiningArrangement,
    clearPassageWidthMm,
    partitions,
    rooms,
    roomRoles,
    preferences: {
      strategy,
      variantCount,
      seed,
      budgetProfile
    },
    lockedRequirements: [...lockedRequirements]
  };
}

export default createAfriCADBuildingSpecification;
