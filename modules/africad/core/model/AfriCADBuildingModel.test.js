import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADBuildingModel } from "./AfriCADBuildingModel.js";

const valid = () => ({
  project: { id: "bungalow-001", name: "Three Bedroom Bungalow" },
  site: { width: 30000, depth: 20000 },
  building: { width: 15000, depth: 12000, origin: { x: 3000, y: 3000 } },
  storeys: [{
    id: "ground",
    name: "Ground Floor",
    elevation: 0,
    height: 3000,
    rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 5000, depth: 4000 }],
    walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 }, thickness: 150 }],
    openings: [{ id: "door-1", type: "door", wallId: "wall-1", offset: 500, width: 900, height: 2100 }]
  }],
  roof: { type: "gable", pitch: 25 }
});

test("creates a normalized building model in millimetres", () => {
  const model = createAfriCADBuildingModel(valid());
  assert.equal(model.schemaVersion, 1);
  assert.equal(model.units, "mm");
  assert.equal(model.storeys[0].rooms[0].name, "Living Room");
  assert.equal(model.storeys[0].openings[0].wallId, "wall-1");
  assert.equal(model.roof.type, "gable");
});

test("rejects a building footprint outside its site", () => {
  const input = valid();
  input.building.origin.x = 20000;
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_BUILDING_OUTSIDE_SITE/);
});

test("accepts a rotated building when its actual footprint fits the site", () => {
  const input = valid();
  input.site = { width: 20000, depth: 20000 };
  input.building = { width: 10000, depth: 8000, origin: { x: 11000, y: 1000 }, orientation: 90 };
  const model = createAfriCADBuildingModel(input);
  assert.equal(model.building.orientation, 90);
});

test("rejects a rotated building when its actual footprint crosses the site boundary", () => {
  const input = valid();
  input.site = { width: 20000, depth: 20000 };
  input.building = { width: 10000, depth: 8000, origin: { x: 1000, y: 1000 }, orientation: 90 };
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_BUILDING_OUTSIDE_SITE/);
});

test("rejects rooms outside the building footprint", () => {
  const input = valid();
  input.storeys[0].rooms[0].width = 16000;
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_ROOM_OUTSIDE_BUILDING/);
});

test("rejects duplicate identifiers within a storey collection", () => {
  const input = valid();
  input.storeys[0].rooms.push({ id: "living", name: "Bedroom", x: 0, y: 4000, width: 3000, depth: 3000 });
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_ROOM_ID_DUPLICATE/);
});

test("rejects openings referencing unknown walls", () => {
  const input = valid();
  input.storeys[0].openings[0].wallId = "missing-wall";
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_OPENING_WALL_NOT_FOUND/);
});

test("rejects openings extending beyond their host wall", () => {
  const input = valid();
  input.storeys[0].openings[0].offset = 4500;
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_OPENING_EXCEEDS_WALL/);
});

test("rejects zero-length walls", () => {
  const input = valid();
  input.storeys[0].walls[0].end = { x: 0, y: 0 };
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_WALL_ZERO_LENGTH/);
});

test("does not mutate the caller's input", () => {
  const input = valid();
  const before = structuredClone(input);
  createAfriCADBuildingModel(input);
  assert.deepEqual(input, before);
});


test("defaults project jurisdiction to the Nigeria national baseline", () => {
  const model = createAfriCADBuildingModel(valid());
  assert.deepEqual(model.project.jurisdiction, { country: "NG", state: null, localAuthority: null, estate: null });
});

test("normalizes and preserves the selected project jurisdiction", () => {
  const input = valid();
  input.project.jurisdiction = { country: "ng", state: " Oyo ", localAuthority: " Ibadan North ", estate: " Bodija " };
  const model = createAfriCADBuildingModel(input);
  assert.deepEqual(model.project.jurisdiction, { country: "NG", state: "Oyo", localAuthority: "Ibadan North", estate: "Bodija" });
});

test("rejects a malformed project jurisdiction", () => {
  const input = valid();
  input.project.jurisdiction = [];
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_PROJECT_JURISDICTION_INVALID/);
});

test("preserves and normalizes optional room roles", () => {
  const input = valid();
  input.storeys[0].rooms[0].role = "  masterEnsuite  ";
  assert.equal(createAfriCADBuildingModel(input).storeys[0].rooms[0].role, "masterEnsuite");
});

test("rejects invalid optional room roles", () => {
  const input = valid();
  input.storeys[0].rooms[0].role = "   ";
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_ROOM_ROLE_INVALID/);
});


test("preserves normalized optional building entrance geometry", () => {
  const input = valid();
  input.building.entrance = {
    side: "north",
    start: { x: 2000, y: 0 },
    end: { x: 3200, y: 0 },
    widthMm: 1200
  };
  const model = createAfriCADBuildingModel(input);
  assert.deepEqual(model.building.entrance, input.building.entrance);
});

test("keeps entrance optional for existing canonical models", () => {
  assert.equal(createAfriCADBuildingModel(valid()).building.entrance, null);
});

test("rejects entrance geometry away from its declared boundary", () => {
  const input = valid();
  input.building.entrance = {
    side: "north",
    start: { x: 2000, y: 100 },
    end: { x: 3200, y: 100 },
    widthMm: 1200
  };
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_BUILDING_ENTRANCE_NOT_ON_BOUNDARY/);
});

test("rejects entrance width inconsistent with its endpoints", () => {
  const input = valid();
  input.building.entrance = {
    side: "north",
    start: { x: 2000, y: 0 },
    end: { x: 3200, y: 0 },
    widthMm: 900
  };
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_BUILDING_ENTRANCE_GEOMETRY_INVALID/);
});

test("rejects entrance endpoints outside the building footprint", () => {
  const input = valid();
  input.building.entrance = {
    side: "east",
    start: { x: 15000, y: 11000 },
    end: { x: 15000, y: 13000 },
    widthMm: 2000
  };
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_BUILDING_ENTRANCE_OUTSIDE_BOUNDARY/);
});


test("preserves optional room occupancy and clear ceiling height", () => {
  const input = valid();
  input.storeys[0].rooms[0].occupancyUse = "habitable";
  input.storeys[0].rooms[0].ceilingHeightMm = 2700;
  const room = createAfriCADBuildingModel(input).storeys[0].rooms[0];
  assert.equal(room.occupancyUse, "habitable");
  assert.equal(room.ceilingHeightMm, 2700);
});

test("rejects invalid optional room ceiling height", () => {
  const input = valid();
  input.storeys[0].rooms[0].ceilingHeightMm = 0;
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_ROOM_CEILING_HEIGHT_INVALID/);
});

test("preserves optional opening performance and room relationship metadata", () => {
  const input = valid();
  input.storeys[0].openings[0] = {
    ...input.storeys[0].openings[0],
    servesRoomIds: ["living"],
    clearWidthMm: 850,
    clearHeightMm: 2050
  };
  const opening = createAfriCADBuildingModel(input).storeys[0].openings[0];
  assert.equal(opening.clearWidthMm, 850);
  assert.equal(opening.clearHeightMm, 2050);
  assert.deepEqual(opening.servesRoomIds, ["living"]);
});

test("preserves optional window light, ventilation and exposure measurements", () => {
  const input = valid();
  input.storeys[0].openings = [{
    id: "window-1", type: "window", wallId: "wall-1",
    offset: 1500, width: 1200, height: 1200, sillHeight: 900,
    glazedAreaMm2: 1200000, openableAreaMm2: 600000,
    opensTo: "yard", servesRoomIds: ["living"]
  }];
  const window = createAfriCADBuildingModel(input).storeys[0].openings[0];
  assert.equal(window.glazedAreaMm2, 1200000);
  assert.equal(window.openableAreaMm2, 600000);
  assert.equal(window.opensTo, "yard");
});

test("rejects opening references to rooms outside their storey", () => {
  const input = valid();
  input.storeys[0].openings[0].servesRoomIds = ["unknown-room"];
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_OPENING_ROOM_NOT_FOUND/);
});

test("rejects invalid opening performance metadata", () => {
  const input = valid();
  input.storeys[0].openings[0].clearWidthMm = -1;
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_OPENING_CLEAR_WIDTH_INVALID/);
});

const livingDiningInput = () => {
  const input = valid();
  input.storeys[0].rooms = [
    { id: "living", name: "Living Room", type: "livingRoom", x: 0, y: 0, width: 5000, depth: 4000 },
    { id: "dining", name: "Dining Room", type: "diningRoom", x: 5000, y: 0, width: 3000, depth: 4000 }
  ];
  input.storeys[0].livingDiningArrangement = "HALF_WALL_DEMARCATION";
  input.storeys[0].partitions = [{
    id: "living-dining-screen", type: "HALF_WALL_DEMARCATION",
    roomA: "living", roomB: "dining",
    start: { x: 5000, y: 0 }, end: { x: 5000, y: 2800 },
    thickness: 100, height: 1100
  }];
  return input;
};

test("defaults living-dining arrangement and passage width for legacy models", () => {
  const storey = createAfriCADBuildingModel(valid()).storeys[0];
  assert.equal(storey.livingDiningArrangement, "OPEN_PLAN");
  assert.equal(storey.clearPassageWidthMm, 1200);
  assert.deepEqual(storey.partitions, []);
});

test("accepts a partition while preserving a continuous 1200 mm passage", () => {
  const storey = createAfriCADBuildingModel(livingDiningInput()).storeys[0];
  assert.equal(storey.partitions.length, 1);
  assert.equal(storey.clearPassageWidthMm, 1200);
});

test("rejects partitions that leave no sufficiently wide continuous gap", () => {
  const input = livingDiningInput();
  input.storeys[0].partitions = [
    { ...input.storeys[0].partitions[0], id: "screen-a", start: { x: 5000, y: 0 }, end: { x: 5000, y: 1900 } },
    { ...input.storeys[0].partitions[0], id: "screen-b", start: { x: 5000, y: 2100 }, end: { x: 5000, y: 4000 } }
  ];
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_LIVING_DINING_CLEAR_PASSAGE_INSUFFICIENT/);
});

test("rejects a partition that is not on the shared living-dining boundary", () => {
  const input = livingDiningInput();
  input.storeys[0].partitions[0].start.x = 4900;
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_PARTITION_NOT_ON_SHARED_BOUNDARY/);
});

test("allows a configurable wider living-dining passage", () => {
  const input = livingDiningInput();
  input.storeys[0].clearPassageWidthMm = 1500;
  input.storeys[0].partitions[0].end.y = 2500;
  assert.equal(createAfriCADBuildingModel(input).storeys[0].clearPassageWidthMm, 1500);
});

test("infers explicit external and internal wall classification from canonical geometry", () => {
  const input = valid();
  input.storeys[0].openings = [];
  input.storeys[0].walls = [
    { id: "north", start: { x: 0, y: 0 }, end: { x: 15000, y: 0 }, thickness: 225 },
    { id: "east", start: { x: 15000, y: 0 }, end: { x: 15000, y: 12000 }, thickness: 225 },
    { id: "south", start: { x: 0, y: 12000 }, end: { x: 15000, y: 12000 }, thickness: 225 },
    { id: "west", start: { x: 0, y: 0 }, end: { x: 0, y: 12000 }, thickness: 225 },
    { id: "party", start: { x: 5000, y: 0 }, end: { x: 5000, y: 4000 }, thickness: 150 },
    { id: "diagonal", start: { x: 0, y: 0 }, end: { x: 15000, y: 12000 }, thickness: 150 }
  ];
  const walls = createAfriCADBuildingModel(input).storeys[0].walls;
  assert.deepEqual(walls.map(wall => wall.classification), [
    "EXTERNAL", "EXTERNAL", "EXTERNAL", "EXTERNAL", "INTERNAL", "INTERNAL"
  ]);
});

test("normalizes explicit wall classification and rejects invalid values", () => {
  const input = valid();
  input.storeys[0].walls[0].classification = " internal ";
  assert.equal(createAfriCADBuildingModel(input).storeys[0].walls[0].classification, "INTERNAL");
  input.storeys[0].walls[0].classification = "LOAD_BEARING";
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_WALL_CLASSIFICATION_INVALID/);
  input.storeys[0].walls[0].classification = 1;
  assert.throws(() => createAfriCADBuildingModel(input), /AFRICAD_WALL_CLASSIFICATION_INVALID/);
});
