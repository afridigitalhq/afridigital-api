import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD3DGeometryEngine } from "./AfriCAD3DGeometryEngine.js";

const makeModel = (roof = { type: "flat" }, orientation = 0, origin = { x: 1000, y: 2000 }) =>
  createAfriCADBuildingModel({
    project: { id: "africad-3d-test" },
    site: { width: 20000, depth: 20000 },
    building: {
      width: 10000,
      depth: 8000,
      origin,
      orientation
    },
    storeys: [{
      id: "ground",
      name: "Ground Floor",
      elevation: 0,
      height: 3000,
      rooms: [],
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
      }, {
        id: "window-1",
        type: "window",
        wallId: "wall-1",
        offset: 2500,
        width: 1200,
        height: 1200,
        sillHeight: 900
      }]
    }],
    roof
  });

const engine = createAfriCAD3DGeometryEngine();

test("generates site-relative 3D building footprint", () => {
  const result = engine.generate(makeModel());
  assert.deepEqual(result.building.footprint[0], {
    x: 1000, y: 2000, z: 0
  });
  assert.deepEqual(result.building.footprint[2], {
    x: 11000, y: 10000, z: 0
  });
});

test("transforms entrance endpoints into site-relative 3D coordinates", () => {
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
    start: { x: 3000, y: 2000, z: 0 },
    end: { x: 4200, y: 2000, z: 0 },
    widthMm: 1200
  });
});

test("rotates 3D entrance endpoints with the building", () => {
  const model = makeModel({ type: "flat" }, 90, { x: 8000, y: 2000 });
  model.building.entrance = {
    side: "north",
    start: { x: 2000, y: 0 },
    end: { x: 3200, y: 0 },
    widthMm: 1200
  };
  const result = engine.generate(model);
  assert.deepEqual(result.building.entrance.start, { x: 8000, y: 4000, z: 0 });
  assert.deepEqual(result.building.entrance.end, { x: 8000, y: 5200, z: 0 });
});

test("generates floor and ceiling at correct elevations", () => {
  const result = engine.generate(makeModel());
  assert.equal(result.storeys[0].floor[0].z, 0);
  assert.equal(result.storeys[0].ceiling[0].z, 3000);
});

test("creates wall solids with door and window openings", () => {
  const result = engine.generate(makeModel());
  const solids = result.storeys[0].walls[0].solids;
  assert.ok(solids.length > 1);
  assert.ok(solids.every(s => s.mesh.vertices.length === 8));
  assert.ok(solids.every(s => s.mesh.faces.length === 6));
  assert.ok(!solids.some(s =>
    s.from >= 1000 && s.to <= 1900 &&
    s.bottom === 0 && s.top === 2100
  ));
});

test("preserves wall thickness and vertical geometry", () => {
  const result = engine.generate(makeModel());
  const wall = result.storeys[0].walls[0];
  assert.equal(wall.thickness, 200);
  assert.equal(wall.height, 3000);
  assert.ok(wall.solids.some(s => s.top === 3000));
});

test("transforms 3D geometry using building orientation", () => {
  const result = engine.generate(makeModel({ type: "flat" }, 90, { x: 8000, y: 2000 }));
  assert.deepEqual(result.building.footprint[1], {
    x: 8000, y: 12000, z: 0
  });
});

test("generates gable, hip and mono-pitch roof faces", () => {
  for (const type of ["gable", "hip", "mono-pitch"]) {
    const result = engine.generate(makeModel({ type, pitch: 25 }));
    assert.equal(result.roof.type, type);
    assert.equal(result.roof.faces.length, type === "mono-pitch" ? 1 : 4);
    assert.ok(result.roof.faces.flat().some(p => p.z > 3000));
  }
});

test("rejects invalid pitched roof angles", () => {
  assert.throws(
    () => engine.generate(makeModel({ type: "gable", pitch: 90 })),
    /AFRICAD_3D_ROOF_PITCH_INVALID/
  );
});

test("produces deterministic geometry without mutating the model", () => {
  const model = makeModel({ type: "gable", pitch: 25 });
  const before = structuredClone(model);
  assert.deepEqual(engine.generate(model), engine.generate(model));
  assert.deepEqual(model, before);
});

test("rejects malformed 3D input", () => {
  assert.throws(
    () => engine.generate({}),
    /AFRICAD_3D_MODEL_INVALID/
  );
});


test("creates separate 3D living-dining partition meshes at storey elevation", () => {
  const model = makeModel({ type: "flat" }, 90, { x: 8000, y: 2000 });
  const storey = model.storeys[0];
  storey.elevation = 3000;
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
  const partition = result.partitions[0];
  assert.equal(result.livingDiningArrangement, "HALF_WALL_DEMARCATION");
  assert.equal(result.clearPassageWidthMm, 1200);
  assert.equal(partition.solid.vertices.length, 8);
  assert.equal(partition.solid.faces.length, 6);
  const elevations = [...new Set(partition.solid.vertices.map(vertex => vertex.z))].sort((a, b) => a - b);
  assert.deepEqual(elevations, [3000, 4100]);
  assert.equal(result.walls.length, 1);
});
