import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADBuildingSpecification } from "../specification/AfriCADBuildingSpecification.js";
import { createAfriCADDesignVariantEngine } from "../variants/AfriCADDesignVariantEngine.js";
import { createAfriCADVariantModelAdapter } from "./AfriCADVariantModelAdapter.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";

const specification = () => createAfriCADBuildingSpecification({
  project: { id: "bungalow-001", name: "Three Bedroom Bungalow", clientName: "AfriDigital Test Client" },
  jurisdiction: { country: "NG", state: "Oyo" },
  site: { width: 30000, depth: 20000 },
  building: {
    width: 15000,
    depth: 12000,
    origin: { x: 3000, y: 3000 },
    orientation: 0
  },
  entrance: { side: "north", offsetMm: 2000, widthMm: 1200 }
});

const variants = () => createAfriCADDesignVariantEngine()
  .generate(specification());

const adapter = createAfriCADVariantModelAdapter();

test("converts a selected variant into a canonical building model", () => {
  const spec = specification();
  const variant = variants().variants[0];
  const result = adapter.convert(spec, variant);

  assert.equal(result.variantId, variant.variantId);
  assert.equal(result.model.units, "mm");
  assert.equal(result.model.project.id, "bungalow-001");
  assert.equal(result.model.project.clientName, "AfriDigital Test Client");
  assert.deepEqual(result.model.project.jurisdiction, { country: "NG", state: "Oyo", localAuthority: null, estate: null });
  assert.equal(result.model.storeys.length, 1);
  assert.equal(result.model.storeys[0].rooms.length, variant.rooms.length);
  assert.deepEqual(
    result.model.storeys[0].rooms,
    variant.rooms.map(({ id, name, type, role, x, y, width, depth }) => ({
      id, name, type, ...(role == null ? {} : { role }), x, y, width, depth
    }))
  );
});

test("preserves site position and building orientation", () => {
  const spec = specification();
  const variant = variants().variants[0];
  const result = adapter.convert(spec, variant);

  assert.deepEqual(result.model.building.origin, { x: 3000, y: 3000 });
  assert.equal(result.model.building.orientation, 0);
  assert.deepEqual(result.model.site, { width: 30000, depth: 20000 });
});

test("generates perimeter and internal walls while preserving the open-plan boundary", () => {
  const variant = variants().variants[0];
  const result = adapter.convert(specification(), variant);
  const walls = result.model.storeys[0].walls;
  const perimeter = walls.filter(wall => wall.id.startsWith("perimeter-"));
  const internal = walls.filter(wall => wall.id.startsWith("room-boundary-"));

  assert.equal(perimeter.length, 4);
  assert.ok(internal.length > 0);
  assert.ok(perimeter.every(wall => wall.thickness === 225 && wall.height === 3000));
  assert.ok(internal.every(wall => wall.thickness === 150 && wall.height === 3000));
  assert.ok(perimeter.every(wall => wall.classification === "EXTERNAL"));
  assert.ok(internal.every(wall => wall.classification === "INTERNAL"));

  const boundaryKey = (start, end) => [start, end]
    .map(point => `${point.x},${point.y}`).sort().join("|");
  const livingDiningBoundaries = (variant.adjacency ?? [])
    .filter(item => {
      const pair = [item.roomA, item.roomB];
      return pair.some(id => id.startsWith("livingRoom-")) &&
        pair.some(id => id.startsWith("diningRoom-"));
    })
    .map(item => boundaryKey(item.boundary.start, item.boundary.end));

  for (const key of livingDiningBoundaries) {
    assert.ok(!walls.some(wall => boundaryKey(wall.start, wall.end) === key));
  }
});

test("classifies every generated wall as external or internal in the canonical model", () => {
  const spec = specification();
  spec.constructionProfile = {
    exteriorWallThicknessMm: 250,
    internalWallThicknessMm: 120,
    storeyHeightMm: 3000,
    entranceDoorHeightMm: 2100
  };
  const result = adapter.convert(spec, variants().variants[0]);
  const walls = result.model.storeys[0].walls;
  assert.ok(walls.every(wall => ["EXTERNAL", "INTERNAL"].includes(wall.classification)));
  assert.deepEqual(
    walls.filter(wall => wall.classification === "EXTERNAL").map(wall => wall.thickness),
    [250, 250, 250, 250]
  );
  assert.ok(walls.filter(wall => wall.classification === "INTERNAL")
    .every(wall => wall.thickness === 120));
});

test("creates the configured main entrance door opening", () => {
  const result = adapter.convert(specification(), variants().variants[0]);
  assert.deepEqual(result.model.storeys[0].openings, [{
    id: "main-entrance-door",
    type: "door",
    wallId: "perimeter-north",
    offset: 2000,
    width: 1200,
    height: 2100,
    sillHeight: 0
  }]);
});

test("generates geometry accepted by both existing geometry engines", () => {
  const result = adapter.convert(specification(), variants().variants[0]);

  const geometry2D = createAfriCAD2DGeometryEngine().generate(result.model);
  const geometry3D = createAfriCAD3DGeometryEngine().generate(result.model);

  assert.equal(geometry2D.storeys[0].rooms.length, 11);
  assert.equal(geometry3D.storeys.length, 1);
  assert.ok(geometry3D.storeys[0].walls.length > 0);
  assert.ok(geometry3D.storeys[0].floor);
  assert.ok(geometry3D.storeys[0].ceiling);
  assert.ok(geometry3D.roof);
});

test("supports explicit storey height and roof configuration", () => {
  const result = adapter.convert(specification(), variants().variants[0], {
    storeyHeight: 3200,
    roof: { type: "gable", pitch: 25 }
  });

  assert.equal(result.model.storeys[0].height, 3200);
  assert.equal(result.model.roof.type, "gable");
  assert.equal(result.model.roof.pitch, 25);
});

test("rejects invalid variants and storey dimensions", () => {
  const spec = specification();

  assert.throws(
    () => adapter.convert(spec, { variantId: "bad", rooms: [] }),
    /AFRICAD_VARIANT_ADAPTER_VARIANT_INVALID/
  );

  assert.throws(
    () => adapter.convert(spec, variants().variants[0], { storeyHeight: 0 }),
    /AFRICAD_VARIANT_ADAPTER_STOREY_DIMENSIONS_INVALID/
  );
});

test("preserves explicit bathroom roles in the canonical model", () => {
  const result = adapter.convert(specification(), variants().variants[0]);
  assert.deepEqual(result.model.storeys[0].rooms.filter(room => room.type === "bathroom").map(room => room.role).sort(), ["masterEnsuite", "sharedBathroom"].sort());
});


test("preserves explicit entrance geometry in the canonical building model", () => {
  const spec = specification();
  spec.entrance = { side: "north", offsetMm: 2000, widthMm: 1200 };
  const result = adapter.convert(spec, variants().variants[0]);
  assert.deepEqual(result.model.building.entrance, {
    side: "north",
    start: { x: 2000, y: 0 },
    end: { x: 3200, y: 0 },
    widthMm: 1200
  });
});

test("maps entrance geometry correctly for all four building sides", () => {
  const cases = [
    ["north", { x: 2000, y: 0 }, { x: 3200, y: 0 }],
    ["south", { x: 2000, y: 12000 }, { x: 3200, y: 12000 }],
    ["east", { x: 15000, y: 2000 }, { x: 15000, y: 3200 }],
    ["west", { x: 0, y: 2000 }, { x: 0, y: 3200 }]
  ];
  for (const [side, start, end] of cases) {
    const spec = specification();
    spec.entrance = { side, offsetMm: 2000, widthMm: 1200 };
    const result = adapter.convert(spec, variants().variants[0]);
    assert.deepEqual(result.model.building.entrance, {
      side, start, end, widthMm: 1200
    }, side);
  }
});

const partitionSpecification = () => {
  const spec = specification();
  spec.livingDiningArrangement = "HALF_WALL_DEMARCATION";
  spec.clearPassageWidthMm = 1200;
  spec.partitions = [{
    id: "living-dining-screen",
    type: "HALF_WALL_DEMARCATION",
    thickness: 100,
    height: 1100
  }];
  return spec;
};

test("derives a vertical living-dining partition and leaves passage at the far end", () => {
  let captured;
  const testAdapter = createAfriCADVariantModelAdapter({
    modelFactory: input => (captured = input)
  });
  const spec = partitionSpecification();
  const variant = {
    variantId: "vertical-test",
    validation: { valid: true },
    building: { width: 8000, depth: 4000 },
    rooms: [
      { id: "livingRoom-1", type: "livingRoom", x: 0, y: 0, width: 5000, depth: 4000 },
      { id: "diningRoom-1", type: "diningRoom", x: 5000, y: 0, width: 3000, depth: 4000 }
    ],
    adjacency: [{
      roomA: "livingRoom-1", roomB: "diningRoom-1",
      boundary: { start: { x: 5000, y: 0 }, end: { x: 5000, y: 4000 } }
    }]
  };
  testAdapter.convert(spec, variant);
  assert.deepEqual(captured.storeys[0].partitions[0], {
    id: "living-dining-screen",
    type: "HALF_WALL_DEMARCATION",
    roomA: "livingRoom-1",
    roomB: "diningRoom-1",
    start: { x: 5000, y: 0 },
    end: { x: 5000, y: 2800 },
    thickness: 100,
    height: 1100
  });
});

test("derives a horizontal living-dining partition and leaves passage at the far end", () => {
  let captured;
  const testAdapter = createAfriCADVariantModelAdapter({
    modelFactory: input => (captured = input)
  });
  const variant = {
    variantId: "horizontal-test",
    validation: { valid: true },
    building: { width: 8000, depth: 8000 },
    rooms: [
      { id: "diningRoom-1", type: "diningRoom", x: 0, y: 4000, width: 8000, depth: 4000 },
      { id: "livingRoom-1", type: "livingRoom", x: 0, y: 0, width: 8000, depth: 4000 }
    ],
    adjacency: [{
      roomA: "diningRoom-1", roomB: "livingRoom-1",
      boundary: { start: { x: 0, y: 4000 }, end: { x: 8000, y: 4000 } }
    }]
  };
  testAdapter.convert(partitionSpecification(), variant);
  assert.deepEqual(captured.storeys[0].partitions[0], {
    id: "living-dining-screen",
    type: "HALF_WALL_DEMARCATION",
    roomA: "diningRoom-1",
    roomB: "livingRoom-1",
    start: { x: 0, y: 4000 },
    end: { x: 6800, y: 4000 },
    thickness: 100,
    height: 1100
  });
});

test("rejects missing living-dining adjacency and boundaries too short for the passage", () => {
  const testAdapter = createAfriCADVariantModelAdapter({ modelFactory: input => input });
  const spec = partitionSpecification();
  const base = {
    variantId: "invalid-test",
    validation: { valid: true },
    building: { width: 8000, depth: 4000 },
    rooms: [
      { id: "livingRoom-1", type: "livingRoom", x: 0, y: 0, width: 5000, depth: 4000 },
      { id: "diningRoom-1", type: "diningRoom", x: 5000, y: 0, width: 3000, depth: 4000 }
    ],
    adjacency: []
  };
  assert.throws(
    () => testAdapter.convert(spec, base),
    /AFRICAD_VARIANT_ADAPTER_LIVING_DINING_ADJACENCY_INVALID/
  );
  const short = {
    ...base,
    adjacency: [{
      roomA: "livingRoom-1", roomB: "diningRoom-1",
      boundary: { start: { x: 5000, y: 0 }, end: { x: 5000, y: 1000 } }
    }]
  };
  assert.throws(
    () => testAdapter.convert(spec, short),
    /AFRICAD_VARIANT_ADAPTER_PARTITION_PASSAGE_INVALID/
  );
});
