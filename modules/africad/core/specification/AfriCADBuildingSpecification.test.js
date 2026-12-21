import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADBuildingSpecification } from "./AfriCADBuildingSpecification.js";

const input = () => ({
  project: { id: "client-001", name: "Family Bungalow" },
  site: { width: 30000, depth: 20000 },
  building: { width: 15000, depth: 12000, origin: { x: 3000, y: 3000 } },
  rooms: {
    masterBedroom: 1,
    bedroom: 2,
    livingRoom: 1,
    diningRoom: 1,
    kitchen: 1,
    bathroom: 2,
    veranda: 1
  },
  preferences: {
    strategy: "balanced",
    variantCount: 4,
    seed: 1001,
    budgetProfile: "affordable"
  },
  lockedRequirements: ["bedroom-count", "site-dimensions"]
});

test("normalizes a three-bedroom bungalow specification", () => {
  const spec = createAfriCADBuildingSpecification(input());
  assert.equal(spec.schemaVersion, 1);
  assert.equal(spec.units, "mm");
  assert.equal(spec.rooms.masterBedroom + spec.rooms.bedroom, 3);
  assert.equal(spec.preferences.variantCount, 4);
  assert.equal(spec.preferences.seed, 1001);
});

test("uses deterministic defaults for omitted optional preferences", () => {
  const value = input();
  delete value.preferences;
  const spec = createAfriCADBuildingSpecification(value);
  assert.equal(spec.preferences.strategy, "balanced");
  assert.equal(spec.preferences.variantCount, 4);
  assert.equal(spec.preferences.seed, 1001);
  assert.equal(spec.preferences.budgetProfile, "standard");
});

test("rejects a building outside the site", () => {
  const value = input();
  value.building.origin.x = 20000;
  assert.throws(
    () => createAfriCADBuildingSpecification(value),
    /AFRICAD_SPECIFICATION_BUILDING_OUTSIDE_SITE/
  );
});

test("rejects unsupported room types", () => {
  const value = input();
  value.rooms.garage = 1;
  assert.throws(
    () => createAfriCADBuildingSpecification(value),
    /AFRICAD_SPECIFICATION_ROOM_TYPE_UNSUPPORTED/
  );
});

test("rejects invalid variant counts", () => {
  const value = input();
  value.preferences.variantCount = 0;
  assert.throws(
    () => createAfriCADBuildingSpecification(value),
    /AFRICAD_SPECIFICATION_VARIANT_COUNT_OUT_OF_RANGE/
  );
});

test("rejects unsupported layout strategies", () => {
  const value = input();
  value.preferences.strategy = "random";
  assert.throws(
    () => createAfriCADBuildingSpecification(value),
    /AFRICAD_SPECIFICATION_STRATEGY_INVALID/
  );
});

test("rejects invalid seeds", () => {
  const value = input();
  value.preferences.seed = -1;
  assert.throws(
    () => createAfriCADBuildingSpecification(value),
    /AFRICAD_SPECIFICATION_SEED_INVALID/
  );
});

test("preserves locked requirements without mutating caller input", () => {
  const value = input();
  const before = structuredClone(value);
  const spec = createAfriCADBuildingSpecification(value);
  assert.deepEqual(value, before);
  assert.deepEqual(spec.lockedRequirements, ["bedroom-count", "site-dimensions"]);
});


test("assigns explicit default bathroom roles when using default room counts", () => {
  const value = input();
  delete value.rooms;
  const spec = createAfriCADBuildingSpecification(value);
  assert.deepEqual(spec.roomRoles, { bathroom: ["masterEnsuite", "sharedBathroom"] });
});

test("preserves explicitly supplied bathroom roles for custom specifications", () => {
  const value = input();
  value.roomRoles = { bathroom: ["sharedBathroom", "masterEnsuite"] };
  const spec = createAfriCADBuildingSpecification(value);
  assert.deepEqual(spec.roomRoles, value.roomRoles);
});

test("allows custom room counts without forcing default bathroom roles", () => {
  const value = input();
  value.rooms.bathroom = 1;
  const spec = createAfriCADBuildingSpecification(value);
  assert.deepEqual(spec.roomRoles, {});
});

test("rejects bathroom role counts that do not match requested bathrooms", () => {
  const value = input();
  value.roomRoles = { bathroom: ["masterEnsuite"] };
  assert.throws(() => createAfriCADBuildingSpecification(value), /AFRICAD_SPECIFICATION_ROOM_ROLE_COUNT_MISMATCH/);
});

test("rejects unsupported or duplicate bathroom roles", () => {
  const unsupported = input();
  unsupported.roomRoles = { bathroom: ["masterEnsuite", "guestBathroom"] };
  assert.throws(() => createAfriCADBuildingSpecification(unsupported), /AFRICAD_SPECIFICATION_ROOM_ROLE_UNSUPPORTED/);
  const duplicate = input();
  duplicate.roomRoles = { bathroom: ["masterEnsuite", "masterEnsuite"] };
  assert.throws(() => createAfriCADBuildingSpecification(duplicate), /AFRICAD_SPECIFICATION_ROOM_ROLE_UNSUPPORTED/);
});

test("returns defensive copies of room role mappings", () => {
  const value = input();
  value.roomRoles = { bathroom: ["masterEnsuite", "sharedBathroom"] };
  const spec = createAfriCADBuildingSpecification(value);
  spec.roomRoles.bathroom[0] = "changed";
  assert.equal(value.roomRoles.bathroom[0], "masterEnsuite");
});

test("preserves an omitted entrance as null", () => {
  assert.equal(createAfriCADBuildingSpecification(input()).entrance, null);
});

test("normalizes an explicit entrance on the north building boundary", () => {
  const value = input();
  value.entrance = { side: "north", offsetMm: 2000, widthMm: 1200 };
  assert.deepEqual(createAfriCADBuildingSpecification(value).entrance, value.entrance);
});

test("validates entrance fit against the selected boundary dimension", () => {
  const north = input();
  north.entrance = { side: "north", offsetMm: 14500, widthMm: 1000 };
  assert.throws(() => createAfriCADBuildingSpecification(north), /AFRICAD_SPECIFICATION_ENTRANCE_OUTSIDE_BOUNDARY/);

  const east = input();
  east.entrance = { side: "east", offsetMm: 11500, widthMm: 1000 };
  assert.throws(() => createAfriCADBuildingSpecification(east), /AFRICAD_SPECIFICATION_ENTRANCE_OUTSIDE_BOUNDARY/);
});

test("rejects invalid entrance sides, offsets, widths and structures", () => {
  for (const entrance of [
    "north",
    { side: "front", offsetMm: 0, widthMm: 1000 },
    { side: "north", offsetMm: -1, widthMm: 1000 },
    { side: "north", offsetMm: 0, widthMm: 0 },
    { side: "north", offsetMm: 0, widthMm: "1200" }
  ]) {
    const value = input();
    value.entrance = entrance;
    assert.throws(() => createAfriCADBuildingSpecification(value), /AFRICAD_SPECIFICATION_ENTRANCE_/);
  }
});

test("returns a defensive copy of entrance configuration", () => {
  const value = input();
  value.entrance = { side: "west", offsetMm: 1000, widthMm: 1100 };
  const spec = createAfriCADBuildingSpecification(value);
  spec.entrance.side = "east";
  assert.equal(value.entrance.side, "west");
});


test("defaults living-dining arrangement to open plan with a 1200 mm passage", () => {
  const spec = createAfriCADBuildingSpecification(input());
  assert.equal(spec.livingDiningArrangement, "OPEN_PLAN");
  assert.equal(spec.clearPassageWidthMm, 1200);
  assert.deepEqual(spec.partitions, []);
});

test("preserves configured living-dining arrangement and partition definitions", () => {
  const value = input();
  value.livingDiningArrangement = "HALF_WALL_DEMARCATION";
  value.clearPassageWidthMm = 1500;
  value.partitions = [{
    id: "living-dining-screen",
    type: "HALF_WALL_DEMARCATION",
    roomA: "livingRoom-1",
    roomB: "diningRoom-1",
    start: { x: 5000, y: 0 },
    end: { x: 5000, y: 2500 },
    thickness: 100,
    height: 1100
  }];
  const spec = createAfriCADBuildingSpecification(value);
  assert.equal(spec.livingDiningArrangement, value.livingDiningArrangement);
  assert.equal(spec.clearPassageWidthMm, 1500);
  assert.deepEqual(spec.partitions, value.partitions);
  assert.notEqual(spec.partitions, value.partitions);
});

test("rejects missing partitions for a partitioned living-dining arrangement", () => {
  const value = input();
  value.livingDiningArrangement = "HALF_WALL_DEMARCATION";
  assert.throws(
    () => createAfriCADBuildingSpecification(value),
    /AFRICAD_SPECIFICATION_LIVING_DINING_PARTITION_REQUIRED/
  );
});

test("rejects partitions in an open-plan specification", () => {
  const value = input();
  value.partitions = [{ id: "unexpected" }];
  assert.throws(
    () => createAfriCADBuildingSpecification(value),
    /AFRICAD_SPECIFICATION_OPEN_PLAN_PARTITIONS_NOT_ALLOWED/
  );
});
