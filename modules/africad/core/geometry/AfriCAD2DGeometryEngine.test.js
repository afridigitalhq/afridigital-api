import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "./AfriCAD2DGeometryEngine.js";

const makeModel = (overrides = {}) => createAfriCADBuildingModel({
  project: { id: "africad-test" },
  site: { width: 20000, depth: 20000 },
  building: {
    width: 10000,
    depth: 8000,
    origin: { x: 1000, y: 2000 },
    orientation: 0
  },
  storeys: [{
    id: "ground",
    name: "Ground Floor",
    elevation: 0,
    height: 3000,
    rooms: [{
      id: "living",
      name: "Living Room",
      x: 1000,
      y: 1000,
      width: 4000,
      depth: 3000
    }],
    walls: [{
      id: "wall-1",
      start: { x: 0, y: 0 },
      end: { x: 5000, y: 0 },
      thickness: 200,
      height: 3000
    }],
    openings: [{
      id: "door-1",
      type: "door",
      wallId: "wall-1",
      offset: 1000,
      width: 900,
      height: 2100,
      sillHeight: 0
    }]
  }],
  ...overrides
});

const engine = createAfriCAD2DGeometryEngine();

test("generates site-relative footprint and room polygons", () => {
  const result = engine.generate(makeModel());
  assert.deepEqual(result.building.footprint[0], { x: 1000, y: 2000 });
  assert.deepEqual(result.building.footprint[2], { x: 11000, y: 10000 });
  assert.deepEqual(result.storeys[0].rooms[0].polygon[0], {
    x: 2000, y: 3000
  });
});

test("transforms the canonical entrance into site coordinates", () => {
  const model = makeModel();
  model.building.entrance = {
    side: "north",
    start: { x: 2000, y: 0 },
    end: { x: 3200, y: 0 },
    widthMm: 1200
  };
  const result = engine.generate(model);
  assert.deepEqual(result.building.entrance, {
    side: "north",
    start: { x: 3000, y: 2000 },
    end: { x: 4200, y: 2000 },
    widthMm: 1200
  });
});

test("rotates entrance endpoints with the building", () => {
  const model = makeModel({
    building: {
      width: 8000,
      depth: 10000,
      origin: { x: 10000, y: 1000 },
      orientation: 90
    }
  });
  model.building.entrance = {
    side: "north",
    start: { x: 2000, y: 0 },
    end: { x: 3200, y: 0 },
    widthMm: 1200
  };
  const result = engine.generate(model);
  assert.deepEqual(result.building.entrance.start, { x: 10000, y: 3000 });
  assert.deepEqual(result.building.entrance.end, { x: 10000, y: 4200 });
});

test("transforms walls and opening segments into site coordinates", () => {
  const result = engine.generate(makeModel());
  assert.deepEqual(result.storeys[0].walls[0].start, {
    x: 1000, y: 2000
  });
  assert.deepEqual(result.storeys[0].walls[0].end, {
    x: 6000, y: 2000
  });
  assert.deepEqual(result.storeys[0].openings[0].start, {
    x: 2000, y: 2000
  });
  assert.deepEqual(result.storeys[0].openings[0].end, {
    x: 2900, y: 2000
  });
});

test("rotates building geometry 90 degrees around its local origin", () => {
  const model = makeModel({
    building: {
      width: 8000,
      depth: 10000,
      origin: { x: 10000, y: 1000 },
      orientation: 90
    }
  });
  const result = engine.generate(model);
  assert.deepEqual(result.building.footprint[0], {
    x: 10000, y: 1000
  });
  assert.deepEqual(result.building.footprint[1], {
    x: 10000, y: 9000
  });
});

test("rejects a rotated footprint outside the site", () => {
  const model = makeModel({
    building: {
      width: 10000,
      depth: 8000,
      origin: { x: 1000, y: 1000 },
      orientation: 0
    }
  });
  model.building.orientation = 90;
  assert.throws(
    () => engine.generate(model),
    /AFRICAD_ROTATED_BUILDING_OUTSIDE_SITE/
  );
});

test("rejects malformed geometry input", () => {
  assert.throws(
    () => engine.generate({}),
    /AFRICAD_GEOMETRY_MODEL_INVALID/
  );
});

test("produces deterministic output without mutating the model", () => {
  const model = makeModel();
  const before = structuredClone(model);
  const first = engine.generate(model);
  const second = engine.generate(model);
  assert.deepEqual(first, second);
  assert.deepEqual(model, before);
});


test("transforms living-dining partitions and preserves passage metadata", () => {
  const model = makeModel();
  const storey = model.storeys[0];
  storey.rooms = [
    { id: "living", name: "Living Room", type: "livingRoom", x: 1000, y: 1000, width: 4000, depth: 3000 },
    { id: "dining", name: "Dining Room", type: "diningRoom", x: 5000, y: 1000, width: 3000, depth: 3000 }
  ];
  storey.livingDiningArrangement = "HALF_WALL_DEMARCATION";
  storey.clearPassageWidthMm = 1200;
  storey.partitions = [{
    id: "screen", type: "HALF_WALL_DEMARCATION", roomA: "living", roomB: "dining",
    start: { x: 5000, y: 1000 }, end: { x: 5000, y: 2800 },
    thickness: 100, height: 1100, material: "blockwork"
  }];
  const result = engine.generate(model).storeys[0];
  assert.equal(result.livingDiningArrangement, "HALF_WALL_DEMARCATION");
  assert.equal(result.clearPassageWidthMm, 1200);
  assert.deepEqual(result.partitions[0].start, { x: 6000, y: 3000 });
  assert.deepEqual(result.partitions[0].end, { x: 6000, y: 4800 });
  assert.equal(result.partitions[0].height, 1100);
  assert.equal(result.walls.length, 1);
});
