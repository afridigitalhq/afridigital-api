import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADBuildingSpecification } from "../specification/AfriCADBuildingSpecification.js";
import { createAfriCADRoomLayoutEngine } from "./AfriCADRoomLayoutEngine.js";

const createSpec = (overrides = {}) => createAfriCADBuildingSpecification({
  site: { width: 30000, depth: 20000 },
  building: { width: 15000, depth: 12000, origin: { x: 3000, y: 3000 } },
  ...overrides
});

const engine = createAfriCADRoomLayoutEngine();

test("generates a valid three-bedroom bungalow room arrangement", () => {
  const result = engine.generate(createSpec());
  assert.equal(result.rooms.length, 11);
  assert.equal(result.validation.valid, true);
  assert.equal(result.metrics.roomCounts.masterBedroom, 1);
  assert.equal(result.metrics.roomCounts.bedroom, 2);
  assert.equal(result.metrics.roomCounts.bathroom, 2);
});

test("labels secondary bedrooms Bedroom 2 and Bedroom 3", () => {
  const rooms = engine.generate(createSpec()).rooms;
  assert.equal(rooms.find(room => room.type === "masterBedroom").name, "Master Bedroom");
  assert.deepEqual(
    rooms.filter(room => room.type === "bedroom").map(room => room.name),
    ["Bedroom 2", "Bedroom 3"]
  );
  assert.deepEqual(
    rooms.filter(room => room.type === "bedroom").map(room => room.id),
    ["bedroom-1", "bedroom-2"]
  );
});

test("keeps every room within the building footprint", () => {
  const spec = createSpec();
  const result = engine.generate(spec);

  for (const room of result.rooms) {
    assert.ok(room.x >= 0 && room.y >= 0);
    assert.ok(room.x + room.width <= spec.building.width);
    assert.ok(room.y + room.depth <= spec.building.depth);
  }
});

test("produces reproducible coordinates for the same seed", () => {
  const spec = createSpec();
  assert.deepEqual(engine.generate(spec).rooms, engine.generate(spec).rooms);
});

test("supports a different deterministic seed", () => {
  const spec = createSpec();
  const first = engine.generate(spec, { seed: 1001 });
  const second = engine.generate(spec, { seed: 2026 });

  assert.notDeepEqual(first.rooms, second.rooms);
  assert.equal(second.validation.valid, true);
});

test("rejects a building too small for the required rooms", () => {
  const spec = createSpec({
    building: { width: 5000, depth: 5000 }
  });

  assert.throws(
    () => engine.generate(spec),
    /AFRICAD_LAYOUT_(?:NO_VALID_PLACEMENT|MASTER_ENSUITE_PLACEMENT_FAILED)/
  );
});

test("supports custom room counts", () => {
  const spec = createSpec({
    rooms: {
      masterBedroom: 1,
      bedroom: 1,
      livingRoom: 1,
      diningRoom: 1,
      kitchen: 1,
      bathroom: 1,
      guestWc: 0,
      circulation: 0,
      veranda: 1
    }
  });

  const result = engine.generate(spec);
  assert.equal(result.rooms.length, 7);
  assert.equal(result.validation.valid, true);
});

test("rejects an invalid seed override", () => {
  assert.throws(
    () => engine.generate(createSpec(), { seed: -1 }),
    /AFRICAD_LAYOUT_SEED_INVALID/
  );
});

test("returns genuine shared-boundary adjacency records", () => {
  const result = engine.generate(createSpec());
  assert.ok(Array.isArray(result.adjacency));
  for (const edge of result.adjacency) {
    assert.ok(result.rooms.some(room => room.id === edge.roomA));
    assert.ok(result.rooms.some(room => room.id === edge.roomB));
    assert.ok(edge.sharedLength > 0);
    assert.ok(["VERTICAL", "HORIZONTAL"].includes(edge.orientation));
  }
});

test("assigns explicit bathroom roles to generated rooms", () => {
  const result = createAfriCADRoomLayoutEngine().generate(createSpec());
  assert.deepEqual(result.rooms.filter(room => room.type === "bathroom").map(room => room.role).sort(), ["masterEnsuite", "sharedBathroom"].sort());
});


test("includes exact shared-boundary endpoints in adjacency records", () => {
  const result = engine.generate(createSpec(), { seed: 42 });
  assert.ok(result.adjacency.length > 0);

  for (const edge of result.adjacency) {
    const { start, end } = edge.boundary;
    assert.ok(Number.isFinite(start.x));
    assert.ok(Number.isFinite(start.y));
    assert.ok(Number.isFinite(end.x));
    assert.ok(Number.isFinite(end.y));

    const length = Math.hypot(end.x - start.x, end.y - start.y);
    assert.ok(Math.abs(length - edge.sharedLength) < 1e-7);

    if (edge.orientation === "VERTICAL") {
      assert.equal(start.x, end.x);
    } else {
      assert.equal(edge.orientation, "HORIZONTAL");
      assert.equal(start.y, end.y);
    }
  }
});

test("shared-boundary endpoints lie on both adjacent room boundaries", () => {
  const result = engine.generate(createSpec(), { seed: 42 });
  const rooms = new Map(result.rooms.map(room => [room.id, room]));

  for (const edge of result.adjacency) {
    const a = rooms.get(edge.roomA);
    const b = rooms.get(edge.roomB);

    for (const point of [edge.boundary.start, edge.boundary.end]) {
      const onBoundary = room =>
        (
          (Math.abs(point.x - room.x) < 1e-7 ||
            Math.abs(point.x - (room.x + room.width)) < 1e-7) &&
          point.y >= room.y - 1e-7 &&
          point.y <= room.y + room.depth + 1e-7
        ) ||
        (
          (Math.abs(point.y - room.y) < 1e-7 ||
            Math.abs(point.y - (room.y + room.depth)) < 1e-7) &&
          point.x >= room.x - 1e-7 &&
          point.x <= room.x + room.width + 1e-7
        );

      assert.ok(onBoundary(a), `Endpoint is not on ${a.id}`);
      assert.ok(onBoundary(b), `Endpoint is not on ${b.id}`);
    }
  }
});

test("places the master ensuite beside the master bedroom without public-room adjacency", () => {
  const result = engine.generate(createSpec());
  const ensuite = result.rooms.find(room => room.role === "masterEnsuite");
  const master = result.rooms.find(room => room.type === "masterBedroom");
  const adjacentIds = result.adjacency
    .filter(edge => edge.roomA === ensuite.id || edge.roomB === ensuite.id)
    .map(edge => edge.roomA === ensuite.id ? edge.roomB : edge.roomA);
  assert.ok(adjacentIds.includes(master.id));
  for (const id of adjacentIds) {
    const adjacent = result.rooms.find(room => room.id === id);
    assert.ok(!["livingRoom", "diningRoom", "kitchen", "guestWc"].includes(adjacent.type));
  }
});

test("requires shared bathroom adjacency to circulation", () => {
  for (const seed of [42, 1001, 2026]) {
    const result = engine.generate(createSpec(), { seed });
    const bathroom = result.rooms.find(room => room.role === "sharedBathroom");
    const circulation = result.rooms.find(room => room.type === "circulation");
    assert.ok(bathroom, "Shared bathroom must exist");
    assert.ok(circulation, "Circulation must exist");
    assert.ok(result.adjacency.some(edge =>
      (edge.roomA === bathroom.id && edge.roomB === circulation.id) ||
      (edge.roomB === bathroom.id && edge.roomA === circulation.id)
    ), `Shared bathroom must touch circulation for seed ${seed}`);
  }
});

test("requires shared bathroom adjacency in a custom room schedule", () => {
  const spec = createSpec({
    rooms: { masterBedroom: 1, bedroom: 1, livingRoom: 1, diningRoom: 0, kitchen: 1, bathroom: 1, guestWc: 0, circulation: 1, veranda: 1 },
    roomRoles: { bathroom: ["sharedBathroom"] }
  });
  for (const seed of [42, 1001, 2026]) {
    const result = engine.generate(spec, { seed });
    const bathroom = result.rooms.find(room => room.role === "sharedBathroom");
    const circulation = result.rooms.find(room => room.type === "circulation");
    assert.ok(bathroom, "Shared bathroom must exist");
    assert.ok(circulation, "Circulation must exist");
    assert.ok(result.adjacency.some(edge =>
      (edge.roomA === bathroom.id && edge.roomB === circulation.id) ||
      (edge.roomB === bathroom.id && edge.roomA === circulation.id)
    ), `Custom schedule bathroom must touch circulation for seed ${seed}`);
  }
});

test("preserves master ensuite placement constraints across deterministic seeds", () => {
  for (const seed of [42, 1001, 2026]) {
    const result = engine.generate(createSpec(), { seed });
    const ensuite = result.rooms.find(room => room.role === "masterEnsuite");
    const master = result.rooms.find(room => room.type === "masterBedroom");
    assert.ok(result.adjacency.some(edge =>
      (edge.roomA === ensuite.id && edge.roomB === master.id) ||
      (edge.roomB === ensuite.id && edge.roomA === master.id)
    ));
  }
});
