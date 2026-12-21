import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADDesignValidator } from "./AfriCADDesignValidator.js";

const specification = {
  building: { width: 15000, depth: 12000 },
  rooms: {
    masterBedroom: 1, bedroom: 2, livingRoom: 1,
    diningRoom: 1, kitchen: 1, bathroom: 2, veranda: 1
  }
};

const rooms = () => [
  { id: "master", type: "masterBedroom", x: 0, y: 0, width: 4000, depth: 4000 },
  { id: "bed1", type: "bedroom", x: 4000, y: 0, width: 3000, depth: 3500 },
  { id: "bed2", type: "bedroom", x: 7000, y: 0, width: 3000, depth: 3500 },
  { id: "living", type: "livingRoom", x: 0, y: 4000, width: 5000, depth: 4000 },
  { id: "dining", type: "diningRoom", x: 5000, y: 4000, width: 3000, depth: 3000 },
  { id: "kitchen", type: "kitchen", x: 8000, y: 4000, width: 3000, depth: 3000 },
  { id: "bath1", type: "bathroom", x: 11000, y: 0, width: 1500, depth: 2000 },
  { id: "bath2", type: "bathroom", x: 11000, y: 2500, width: 1500, depth: 2000 },
  { id: "veranda", type: "veranda", x: 0, y: 8000, width: 5000, depth: 2000 }
];

test("accepts a valid room arrangement with required room counts", () => {
  const result = createAfriCADDesignValidator().validate(specification, { rooms: rooms() });
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
  assert.equal(result.metrics.roomCount, 9);
  assert.ok(result.metrics.unallocatedArea > 0);
});

test("rejects missing required rooms", () => {
  const candidate = rooms().filter(room => room.id !== "bed2");
  const result = createAfriCADDesignValidator().validate(specification, { rooms: candidate });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "AFRICAD_VALIDATOR_ROOM_COUNT_MISMATCH" && error.type === "bedroom"));
});

test("rejects rooms outside the building footprint", () => {
  const candidate = rooms();
  candidate[0].x = 14000;
  const result = createAfriCADDesignValidator().validate(specification, { rooms: candidate });
  assert.ok(result.errors.some(error => error.code === "AFRICAD_VALIDATOR_ROOM_OUTSIDE_BUILDING"));
});

test("rejects overlapping rooms but permits rooms sharing an edge", () => {
  const candidate = rooms();
  candidate[1].x = 3000;
  const result = createAfriCADDesignValidator().validate(specification, { rooms: candidate });
  assert.ok(result.errors.some(error => error.code === "AFRICAD_VALIDATOR_ROOMS_OVERLAP"));

  const edgeCandidate = rooms();
  edgeCandidate[1].x = 4000;
  const edgeResult = createAfriCADDesignValidator().validate(specification, { rooms: edgeCandidate });
  assert.ok(!edgeResult.errors.some(error => error.code === "AFRICAD_VALIDATOR_ROOMS_OVERLAP"));
});

test("rejects duplicate room identifiers", () => {
  const candidate = rooms();
  candidate[1].id = candidate[0].id;
  const result = createAfriCADDesignValidator().validate(specification, { rooms: candidate });
  assert.ok(result.errors.some(error => error.code === "AFRICAD_VALIDATOR_ROOM_ID_DUPLICATE"));
});

test("rejects unsupported room types", () => {
  const candidate = rooms();
  candidate[0].type = "swimmingPool";
  const result = createAfriCADDesignValidator().validate(specification, { rooms: candidate });
  assert.ok(result.errors.some(error => error.code === "AFRICAD_VALIDATOR_ROOM_TYPE_UNSUPPORTED"));
});

test("applies configurable minimum room dimensions and areas", () => {
  const validator = createAfriCADDesignValidator({
    roomMinimums: { bedroom: { minWidth: 3500, minArea: 12000000 } }
  });
  const result = validator.validate(specification, { rooms: rooms() });
  assert.ok(result.errors.some(error => error.code === "AFRICAD_VALIDATOR_ROOM_WIDTH_BELOW_MINIMUM"));
  assert.ok(result.errors.some(error => error.code === "AFRICAD_VALIDATOR_ROOM_AREA_BELOW_MINIMUM"));
});

test("returns structured errors for missing candidate data", () => {
  const result = createAfriCADDesignValidator().validate(specification, {});
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "AFRICAD_VALIDATOR_CANDIDATE_ROOMS_REQUIRED"));
});

test("rejects invalid room standards at validator creation", () => {
  assert.throws(
    () => createAfriCADDesignValidator({ roomMinimums: { bedroom: { minArea: -1 } } }),
    /AFRICAD_VALIDATOR_ROOM_STANDARDS_INVALID/
  );
});
