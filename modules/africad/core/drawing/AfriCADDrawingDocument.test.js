import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "./AfriCADDrawingDocument.js";

const model = createAfriCADBuildingModel({
  project: { id: "drawing-test", name: "Drawing Test House" },
  site: { width: 20000, depth: 20000 },
  building: { width: 10000, depth: 8000, origin: { x: 1000, y: 2000 } },
  revision: "R2",
  storeys: [{
    id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
    rooms: [{ id: "living", name: "Living Room", x: 1000, y: 1000, width: 4000, depth: 3000 }],
    walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 }, thickness: 200, height: 3000 }],
    openings: [
      { id: "door-1", type: "door", wallId: "wall-1", offset: 1000, width: 900, height: 2100, sillHeight: 0 },
      { id: "window-1", type: "window", wallId: "wall-1", offset: 2500, width: 1200, height: 1200, sillHeight: 900 }
    ]
  }]
});

const geometry = createAfriCAD2DGeometryEngine().generate(model);
const sha256Hex = value => createHash("sha256").update(value).digest("hex");
const modelHashOf = (m, revision = m?.revision ?? "1") => sha256Hex(JSON.stringify({ ...m, revision: String(revision) }));
const EFFECTIVE_REVISION = "1"; // createAfriCADBuildingModel does not persist revision; default is "1"
const MODEL_HASH = modelHashOf(model, EFFECTIVE_REVISION);
const document = createAfriCADDrawingDocument({ model, geometry, revision: EFFECTIVE_REVISION, modelHash: MODEL_HASH });

test("creates a versioned millimetre drawing document", () => {
  assert.equal(document.schema, "AfriCADDrawingDocument");
  assert.equal(document.schemaVersion, 1);
  assert.equal(document.units, "mm");
  assert.equal(document.revision, String(model.revision ?? "1"));
  assert.equal(document.projectId, "drawing-test");
});

test("preserves room and wall geometry with actual opening gaps", () => {
  const storey = document.storeys[0];
  assert.equal(storey.rooms[0].id, "living");
  assert.equal(storey.walls[0].id, "wall-1");
  assert.equal(storey.wallPolygons.length, 3);
  assert.ok(storey.wallPolygons.every(segment => segment.layer === "A-WALL"));
});

test("creates door leaf and swing and window symbols", () => {
  const [door, window] = document.storeys[0].openings;
  assert.equal(door.layer, "A-DOOR");
  assert.ok(door.leaf.start && door.leaf.end);
  assert.equal(door.swing.radius, 900);
  assert.equal(window.layer, "A-WINDOW");
  assert.equal(window.symbol.length, 2);
});

test("exposes shared drawing layers and immutable document collections", () => {
  assert.ok(document.layers.includes("A-WALL"));
  assert.ok(document.layers.includes("A-PARTITION"));
  assert.ok(document.layers.includes("A-DOOR"));
  assert.ok(document.layers.includes("A-WINDOW"));
  assert.ok(Object.isFrozen(document));
  assert.ok(Object.isFrozen(document.storeys));
});

test("rejects invalid drawing input", () => {
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: null, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_DOCUMENT_INPUT_INVALID/
  );
});

test("deep-freezes copied drawing geometry without freezing source geometry", () => {
  assert.ok(Object.isFrozen(document.storeys[0].rooms[0].polygon));
  assert.ok(Object.isFrozen(document.storeys[0].rooms[0].polygon[0]));
  assert.ok(Object.isFrozen(document.storeys[0].walls[0].start));
  assert.ok(Object.isFrozen(document.building.footprint));
  assert.equal(Object.isFrozen(geometry.storeys[0].rooms[0].polygon), false);
  assert.throws(() => { document.storeys[0].rooms[0].polygon[0].x = 999; }, TypeError);
});

test("rejects openings that reference a missing wall", () => {
  const invalidGeometry = structuredClone(geometry);
  invalidGeometry.storeys[0].openings[0].wallId = "missing-wall";
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: invalidGeometry, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_OPENING_WALL_INVALID/
  );
});

test("provides shared room label anchors and rotated footprint dimensions", () => {
  assert.deepEqual(document.storeys[0].rooms[0].label.position, { x: 4000, y: 4500 });
  assert.equal(document.building.dimensions.length, 8);
  assert.equal(document.building.dimensions[0].lengthMm, 10000);
  assert.equal(document.building.dimensions[0].label, "10.00 m");
  assert.ok(Math.abs(document.building.dimensions[1].lengthMm - 8000) < 1e-6);
  assert.deepEqual(document.building.dimensions.slice(0, 4).map(d => d.kind), Array(4).fill("BUILDING_EDGE"));
  const clearances = document.building.dimensions.filter(d => d.kind === "SITE_CLEARANCE");
  assert.deepEqual(clearances.map(d => d.side), ["west", "east", "north", "south"]);
  assert.deepEqual(clearances.map(d => d.lengthMm), [1000, 9000, 2000, 10000]);
  assert.equal(document.storeys[0].dimensions.filter(d => d.kind === "WALL_LENGTH").length, 1);
  assert.equal(document.storeys[0].dimensions.filter(d => d.kind === "ROOM_EDGE").length, 4);
  assert.deepEqual(
    document.storeys[0].dimensions.filter(d => d.kind === "OPENING_WIDTH").map(d => d.lengthMm),
    [900, 1200]
  );
  const rotatedModel = structuredClone(model);
  rotatedModel.building.orientation = 90;
  rotatedModel.building.origin = { x: 8000, y: 2000 };
  const rotatedGeometry = createAfriCAD2DGeometryEngine().generate(rotatedModel);
  const rotated = createAfriCADDrawingDocument({ model: rotatedModel, geometry: rotatedGeometry, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(rotatedModel, EFFECTIVE_REVISION) });
  assert.equal(rotated.building.dimensions.length, 8);
  assert.deepEqual(
    rotated.building.dimensions.filter(d => d.kind === "SITE_CLEARANCE").map(d => d.lengthMm),
    [0, 12000, 2000, 8000]
  );
  assert.equal(rotated.building.dimensions[0].lengthMm, 10000);
  assert.ok(Math.abs(rotated.building.dimensions[1].lengthMm - 8000) < 1e-6);
  assert.ok(rotated.building.dimensions[0].labelAnchor.x < rotated.building.dimensions[0].start.x ||
            rotated.building.dimensions[0].labelAnchor.y !== rotated.building.dimensions[0].start.y);
});

test("preserves zero site clearance when the footprint touches site boundaries", () => {
  const boundaryModel = structuredClone(model);
  boundaryModel.building.origin = { x: 0, y: 0 };
  const boundaryGeometry = createAfriCAD2DGeometryEngine().generate(boundaryModel);
  const boundaryDocument = createAfriCADDrawingDocument({
    model: boundaryModel,
    geometry: boundaryGeometry,
    revision: EFFECTIVE_REVISION,
    modelHash: modelHashOf(boundaryModel, EFFECTIVE_REVISION)
  });
  const clearances = boundaryDocument.building.dimensions.filter(
    dimension => dimension.kind === "SITE_CLEARANCE"
  );
  assert.deepEqual(clearances.map(d => d.lengthMm), [0, 10000, 0, 12000]);
  assert.equal(clearances[0].label, "0.00 m");
  assert.equal(clearances[2].label, "0.00 m");
});

test("includes revision-bound 3D roof geometry when supplied", () => {
  const roofModel = structuredClone(model);
  roofModel.roof = { type: "gable", pitch: 25 };
  const geometry3D = createAfriCAD3DGeometryEngine().generate(roofModel);
  const drawing = createAfriCADDrawingDocument({
    model: roofModel,
    geometry,
    geometry3D,
    revision: "ROOF-R3",
    modelHash: modelHashOf(roofModel, "ROOF-R3")
  });

  assert.equal(drawing.revision, "ROOF-R3");
  assert.equal(drawing.roof.type, "gable");
  assert.equal(drawing.roof.pitch, 25);
  assert.equal(drawing.roof.faces.length, 4);
  assert.equal(drawing.topElevation, 3000);
  assert.ok(drawing.roof.faces.flat().some(point => point.z > 3000));
  assert.ok(Object.isFrozen(drawing.roof.faces));
  assert.ok(Object.isFrozen(drawing.roof.faces[0][0]));
  assert.equal(Object.isFrozen(geometry3D.roof.faces), false);
  assert.equal(drawing.geometry3D.storeys[0].id, "ground");
  assert.ok(drawing.geometry3D.storeys[0].walls[0].solids.length > 1);
  assert.ok(drawing.geometry3D.storeys[0].walls[0].solids.every(solid => solid.mesh.vertices.length === 8));
  assert.ok(Array.isArray(drawing.geometry3D.storeys[0].floor));
  assert.ok(Array.isArray(drawing.geometry3D.storeys[0].ceiling));
  assert.ok(Object.isFrozen(drawing.geometry3D.storeys[0].walls[0].solids[0].mesh.vertices[0]));
  assert.equal(Object.isFrozen(geometry3D.storeys[0].walls[0].solids[0].mesh.vertices[0]), false);
});

test("preserves compatibility when 3D geometry is not supplied", () => {
  assert.equal(document.roof, null);
  assert.equal(document.topElevation, null);
  assert.equal(document.geometry3D, null);
});

const byKind = (drawing, kind) => drawing.storeys[0].dimensions.filter(item => item.kind === kind);

test("derives setting-out wall chains, opening offsets and wall thickness from canonical geometry", () => {
  const dimensions = document.storeys[0].dimensions;
  assert.equal(document.storeys[0].walls[0].classification, "EXTERNAL");
  assert.deepEqual(
    byKind(document, "WALL_CHAIN").map(item => item.lengthMm),
    [1000, 600, 1300]
  );
  assert.deepEqual(
    byKind(document, "WALL_CHAIN").map(item => [item.witnessStart, item.witnessEnd]),
    [
      [{ x: 1000, y: 2000 }, { x: 2000, y: 2000 }],
      [{ x: 2900, y: 2000 }, { x: 3500, y: 2000 }],
      [{ x: 4700, y: 2000 }, { x: 6000, y: 2000 }]
    ]
  );
  const offsets = byKind(document, "OPENING_OFFSET");
  assert.deepEqual(offsets.map(item => [item.entityId, item.lengthMm, item.label]), [
    ["door-1", 1000, "1.00 m"],
    ["window-1", 2500, "2.50 m"]
  ]);
  assert.deepEqual(offsets.map(item => item.witnessStart), [
    { x: 1000, y: 2000 }, { x: 1000, y: 2000 }
  ]);
  assert.deepEqual(offsets.map(item => item.witnessEnd), [
    { x: 2000, y: 2000 }, { x: 3500, y: 2000 }
  ]);
  const thickness = byKind(document, "WALL_THICKNESS");
  assert.equal(thickness.length, 1);
  assert.equal(thickness[0].entityId, "wall-1");
  assert.equal(thickness[0].lengthMm, 200);
  assert.equal(thickness[0].label, "0.20 m");
  assert.deepEqual([thickness[0].witnessStart, thickness[0].witnessEnd], [
    { x: 1000, y: 1900 }, { x: 1000, y: 2100 }
  ]);
  for (const dimension of [...byKind(document, "WALL_CHAIN"), ...offsets, ...thickness]) {
    assert.equal(dimension.classification, "EXTERNAL");
    assert.ok(Object.isFrozen(dimension));
    assert.ok(Object.isFrozen(dimension.witnessStart));
    assert.ok(Object.isFrozen(dimension.labelAnchor));
    assert.ok(Math.hypot(
      dimension.witnessEnd.x - dimension.witnessStart.x,
      dimension.witnessEnd.y - dimension.witnessStart.y
    ) - dimension.lengthMm < 1e-6);
  }
  assert.equal(new Set(dimensions.map(item => item.id)).size, dimensions.length);
});

test("keeps setting-out dimensions aligned with rotated walls and openings", () => {
  const rotatedModel = structuredClone(model);
  rotatedModel.building.orientation = 90;
  rotatedModel.building.origin = { x: 8000, y: 2000 };
  const rotatedGeometry = createAfriCAD2DGeometryEngine().generate(rotatedModel);
  const rotated = createAfriCADDrawingDocument({ model: rotatedModel, geometry: rotatedGeometry, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(rotatedModel, EFFECTIVE_REVISION) });
  assert.deepEqual(byKind(rotated, "OPENING_OFFSET").map(item => item.lengthMm), [1000, 2500]);
  assert.deepEqual(byKind(rotated, "WALL_CHAIN").map(item => item.lengthMm), [1000, 600, 1300]);
  assert.deepEqual(byKind(rotated, "OPENING_OFFSET").map(item => item.witnessEnd), [
    { x: 8000, y: 3000 }, { x: 8000, y: 4500 }
  ]);
  assert.deepEqual(byKind(rotated, "WALL_CHAIN").map(item => [item.witnessStart, item.witnessEnd]), [
    [{ x: 8000, y: 2000 }, { x: 8000, y: 3000 }],
    [{ x: 8000, y: 3900 }, { x: 8000, y: 4500 }],
    [{ x: 8000, y: 5700 }, { x: 8000, y: 7000 }]
  ]);
  const thickness = byKind(rotated, "WALL_THICKNESS")[0];
  assert.equal(thickness.lengthMm, 200);
  assert.deepEqual([thickness.witnessStart, thickness.witnessEnd], [
    { x: 8100, y: 2000 }, { x: 7900, y: 2000 }
  ]);
  assert.ok(Math.abs(thickness.start.y - 1820) < 1e-6);
  assert.ok(Math.abs(thickness.start.x - 8100) < 1e-6);
});

const adjacentRoomsInput = (withPartyWall = true) => createAfriCADBuildingModel({
  site: { width: 20000, depth: 20000 },
  building: { width: 8000, depth: 4000 },
  storeys: [{
    id: "ground", height: 3000,
    rooms: [
      { id: "room-a", name: "Room A", x: 0, y: 0, width: 4000, depth: 4000 },
      { id: "room-b", name: "Room B", x: 4000, y: 0, width: 4000, depth: 4000 }
    ],
    walls: withPartyWall
      ? [{ id: "party", classification: "INTERNAL", start: { x: 4000, y: 0 }, end: { x: 4000, y: 4000 }, thickness: 150 }]
      : []
  }]
});

test("avoids duplicate and wall-covered room-edge dimensions", () => {
  const withWall = adjacentRoomsInput(true);
  const withWallDrawing = createAfriCADDrawingDocument({
    model: withWall, geometry: createAfriCAD2DGeometryEngine().generate(withWall),
      revision: EFFECTIVE_REVISION, modelHash: modelHashOf(withWall, EFFECTIVE_REVISION)
    });
  assert.equal(byKind(withWallDrawing, "ROOM_EDGE").length, 6);
  assert.equal(withWallDrawing.storeys[0].walls[0].classification, "INTERNAL");
  assert.equal(byKind(withWallDrawing, "WALL_LENGTH").length, 1);
  assert.equal(byKind(withWallDrawing, "WALL_CHAIN").length, 0);
  assert.equal(byKind(withWallDrawing, "WALL_THICKNESS").length, 1);
  assert.ok(!byKind(withWallDrawing, "ROOM_EDGE").some(item =>
    sameSegment(item.witnessStart, item.witnessEnd, { x: 4000, y: 0 }, { x: 4000, y: 4000 })
  ));

  const withoutWall = adjacentRoomsInput(false);
  const withoutWallDrawing = createAfriCADDrawingDocument({
    model: withoutWall, geometry: createAfriCAD2DGeometryEngine().generate(withoutWall),
      revision: EFFECTIVE_REVISION, modelHash: modelHashOf(withoutWall, EFFECTIVE_REVISION)
    });
  assert.equal(byKind(withoutWallDrawing, "ROOM_EDGE").length, 7);
  assert.equal(byKind(withoutWallDrawing, "ROOM_EDGE").filter(item =>
    sameSegment(item.witnessStart, item.witnessEnd, { x: 4000, y: 0 }, { x: 4000, y: 4000 })
  ).length, 1);
});

function sameSegment(a, b, c, d) {
  return (a.x === c.x && a.y === c.y && b.x === d.x && b.y === d.y) ||
    (a.x === d.x && a.y === d.y && b.x === c.x && b.y === c.y);
}

test("supports legacy models without wall classification and zero-offset openings", () => {
  const rawModel = structuredClone(model);
  delete rawModel.storeys[0].walls[0].classification;
  rawModel.storeys[0].openings[0].offset = 0;
  const rawGeometry = createAfriCAD2DGeometryEngine().generate(rawModel);
  const legacy = createAfriCADDrawingDocument({ model: rawModel, geometry: rawGeometry, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(rawModel, EFFECTIVE_REVISION) });
  assert.equal(legacy.storeys[0].walls[0].classification, "EXTERNAL");
  const zeroOffset = byKind(legacy, "OPENING_OFFSET").find(item => item.entityId === "door-1");
  assert.equal(zeroOffset.lengthMm, 0);
  assert.equal(zeroOffset.label, "0.00 m");
  assert.deepEqual(zeroOffset.witnessStart, { x: 1000, y: 2000 });
  assert.deepEqual(zeroOffset.witnessEnd, { x: 1000, y: 2000 });
});

test("rejects overlapping openings in setting-out geometry", () => {
  const overlapping = structuredClone(geometry);
  overlapping.storeys[0].openings[1].start = { x: 2200, y: 2000 };
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: overlapping, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_OPENINGS_OVERLAP/
  );
});

test("rejects openings displaced off their host wall axis", () => {
  const displacedStart = structuredClone(geometry);
  displacedStart.storeys[0].openings[0].start.y += 25;
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: displacedStart, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_OPENING_WALL_COLLINEARITY_INVALID/
  );

  const displacedEnd = structuredClone(geometry);
  displacedEnd.storeys[0].openings[1].end.y -= 25;
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: displacedEnd, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_OPENING_WALL_COLLINEARITY_INVALID/
  );

  const withinTolerance = structuredClone(geometry);
  withinTolerance.storeys[0].openings[0].start.y += 1e-4;
  assert.equal(
    createAfriCADDrawingDocument({ model, geometry: withinTolerance, modelHash: MODEL_HASH }).storeys[0].openings.length,
    2
  );
});

test("rejects openings displaced off rotated host walls", () => {
  const rotatedModel = structuredClone(model);
  rotatedModel.building.orientation = 30;
  rotatedModel.building.origin = { x: 6000, y: 6000 };
  const rotatedGeometry = createAfriCAD2DGeometryEngine().generate(rotatedModel);
  assert.equal(
    createAfriCADDrawingDocument({ model: rotatedModel, geometry: rotatedGeometry, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(rotatedModel, EFFECTIVE_REVISION) })
      .storeys[0].openings.length,
    2
  );

  const wall = rotatedGeometry.storeys[0].walls[0];
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
  const nx = -(wall.end.y - wall.start.y) / length;
  const ny = (wall.end.x - wall.start.x) / length;
  const displaced = structuredClone(rotatedGeometry);
  displaced.storeys[0].openings[0].end.x += nx * 50;
  displaced.storeys[0].openings[0].end.y += ny * 50;
  assert.throws(
    () => createAfriCADDrawingDocument({ model: rotatedModel, geometry: displaced, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(rotatedModel, EFFECTIVE_REVISION) }),
    /AFRICAD_DRAWING_OPENING_WALL_COLLINEARITY_INVALID/
  );
});

test("deep-freezing opening geometry does not freeze caller-owned points", () => {
  const customGeometry = structuredClone(geometry);
  const callerStart = customGeometry.storeys[0].openings[0].start;
  const callerEnd = customGeometry.storeys[0].openings[0].end;
  const drawing = createAfriCADDrawingDocument({ model, geometry: customGeometry, revision: EFFECTIVE_REVISION, modelHash: MODEL_HASH });
  const door = drawing.storeys[0].openings[0];

  assert.equal(Object.isFrozen(callerStart), false);
  assert.equal(Object.isFrozen(callerEnd), false);
  assert.notEqual(door.start, callerStart);
  assert.notEqual(door.end, callerEnd);
  assert.equal(Object.isFrozen(door.start), true);
  assert.equal(Object.isFrozen(door.end), true);
  callerStart.x = 12345;
  callerEnd.y = 67890;
  assert.notEqual(door.start.x, 12345);
  assert.notEqual(door.end.y, 67890);
});

test("deduplicates exact wall-chain room edges while keeping partial overlaps", () => {
  const chainModel = createAfriCADBuildingModel({
    site: { width: 20000, depth: 20000 },
    building: { width: 8000, depth: 4000, origin: { x: 0, y: 0 } },
    storeys: [{
      id: "ground", height: 3000,
      rooms: [
        { id: "room-a", name: "Room A", x: 0, y: 0, width: 4000, depth: 4000 },
        { id: "room-b", name: "Room B", x: 4000, y: 0, width: 4000, depth: 4000 }
      ],
      walls: [{
        id: "south", classification: "EXTERNAL",
        start: { x: 0, y: 0 }, end: { x: 6000, y: 0 }, thickness: 200, height: 3000
      }],
      openings: [{
        id: "door-s", type: "door", wallId: "south",
        offset: 4000, width: 1000, height: 2100, sillHeight: 0
      }]
    }]
  });
  const drawing = createAfriCADDrawingDocument({
    model: chainModel, geometry: createAfriCAD2DGeometryEngine().generate(chainModel), revision: EFFECTIVE_REVISION, modelHash: modelHashOf(chainModel, EFFECTIVE_REVISION)
  });
  assert.deepEqual(byKind(drawing, "WALL_CHAIN").map(item => item.lengthMm), [4000, 1000]);
  const edges = byKind(drawing, "ROOM_EDGE");
  assert.equal(edges.some(item =>
    sameSegment(item.witnessStart, item.witnessEnd, { x: 0, y: 0 }, { x: 4000, y: 0 })
  ), false);
  assert.equal(edges.filter(item =>
    sameSegment(item.witnessStart, item.witnessEnd, { x: 4000, y: 0 }, { x: 8000, y: 0 })
  ).length, 1);
  assert.equal(edges.length, 6);
});

test("keeps door leaf endpoints on the swing arc at the opening radius", () => {
  const radiusOf = (center, end) => Math.hypot(end.x - center.x, end.y - center.y);
  for (const opening of document.storeys[0].openings.filter(item => item.type === "door")) {
    const { leaf, swing, start, end } = opening;
    assert.equal(leaf.start, swing.center);
    assert.equal(leaf.end, swing.start);
    assert.equal(swing.end, end);
    assert.equal(swing.radius, Math.hypot(end.x - start.x, end.y - start.y));
    assert.ok(Math.abs(radiusOf(leaf.start, leaf.end) - swing.radius) < 1e-9);
    assert.ok(Math.abs(radiusOf(swing.center, swing.end) - swing.radius) < 1e-9);
  }

  const rotatedModel = structuredClone(model);
  rotatedModel.building.orientation = 30;
  rotatedModel.building.origin = { x: 6000, y: 6000 };
  rotatedModel.storeys[0].walls[0].thickness = 1200;
  const rotated = createAfriCADDrawingDocument({
    model: rotatedModel, geometry: createAfriCAD2DGeometryEngine().generate(rotatedModel), revision: EFFECTIVE_REVISION, modelHash: modelHashOf(rotatedModel, EFFECTIVE_REVISION)
  });
  const door = rotated.storeys[0].openings.find(item => item.type === "door");
  assert.ok(Math.abs(door.swing.radius - 900) < 1e-6);
  assert.ok(Math.abs(radiusOf(door.leaf.start, door.leaf.end) - door.swing.radius) < 1e-9);
  assert.ok(Math.abs(radiusOf(door.swing.center, door.swing.end) - door.swing.radius) < 1e-9);
});

test("preserves full-precision door swing for fractional widths across orientations", () => {
  const radiusOf = (center, end) => Math.hypot(end.x - center.x, end.y - center.y);
  for (const [orientation, origin] of [[0, { x: 1000, y: 2000 }], [33, { x: 6000, y: 6000 }], [90, { x: 8000, y: 2000 }]]) {
    const fractionalModel = structuredClone(model);
    fractionalModel.building.orientation = orientation;
    fractionalModel.building.origin = origin;
    fractionalModel.storeys[0].openings[0].width = 900.12345; // >3 decimal places
    const fractionalGeometry = createAfriCAD2DGeometryEngine().generate(fractionalModel);
    const drawing = createAfriCADDrawingDocument({ model: fractionalModel, geometry: fractionalGeometry, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(fractionalModel, EFFECTIVE_REVISION) });
    const door = drawing.storeys[0].openings.find(item => item.type === "door");
    const openingWidth = Math.hypot(door.end.x - door.start.x, door.end.y - door.start.y);
    const leafLength = Math.hypot(door.leaf.end.x - door.leaf.start.x, door.leaf.end.y - door.leaf.start.y);
    assert.ok(Math.abs(openingWidth - 900.12345) < 1e-6, `opening width drifted at orientation ${orientation}`);
    assert.ok(Math.abs(leafLength - door.swing.radius) < 1e-9, `leaf/radius mismatch at orientation ${orientation}`);
    assert.ok(Math.abs(radiusOf(door.swing.center, door.swing.end) - door.swing.radius) < 1e-9, `swing end/radius mismatch at orientation ${orientation}`);
    // precision probe: no 3-decimal rounding artefact
    assert.notEqual(door.swing.radius, Number(door.swing.radius.toFixed(3)));
  }
});

const sortedEndpoints = dimension => [dimension.start, dimension.end]
  .sort((a, b) => a.x - b.x || a.y - b.y);
const dimensionSignature = dimension => JSON.stringify([
  sortedEndpoints(dimension), dimension.labelAnchor, dimension.lengthMm
]);

function canonicalWallNormal(wall) {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy);
  const nx = -dy / length;
  const ny = dx / length;
  return nx > 1e-6 || (Math.abs(nx) <= 1e-6 && ny > 0)
    ? { x: nx, y: ny } : { x: -nx, y: -ny };
}

function perpendicularOffset(dimension, wall, normal) {
  return (dimension.start.x - wall.start.x) * normal.x +
    (dimension.start.y - wall.start.y) * normal.y;
}

test("keeps WALL_LENGTH and WALL_CHAIN on distinct, reversal-invariant offsets", () => {
  for (const [orientation, origin] of [[0, { x: 1000, y: 2000 }], [30, { x: 6000, y: 6000 }]]) {
    const build = reverseWall => {
      const candidateModel = structuredClone(model);
      candidateModel.building.orientation = orientation;
      candidateModel.building.origin = origin;
      if (reverseWall) {
        const wall = candidateModel.storeys[0].walls[0];
        [wall.start, wall.end] = [wall.end, wall.start];
      }
      const candidateGeometry = createAfriCAD2DGeometryEngine().generate(candidateModel);
      return {
        wall: candidateGeometry.storeys[0].walls[0],
        drawing: createAfriCADDrawingDocument({ model: candidateModel, geometry: candidateGeometry, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(candidateModel, EFFECTIVE_REVISION) })
      };
    };
    const forward = build(false);
    const reversed = build(true);
    const normal = canonicalWallNormal(forward.wall);
    const offsetOf = dimension => perpendicularOffset(dimension, forward.wall, normal);
    const length = byKind(forward.drawing, "WALL_LENGTH");
    const chains = byKind(forward.drawing, "WALL_CHAIN");
    const openingOffsets = byKind(forward.drawing, "OPENING_OFFSET");
    assert.equal(length.length, 1);
    assert.equal(chains.length, 3);
    const lengthOffset = offsetOf(length[0]);
    const chainOffsets = chains.map(offsetOf);
    assert.ok(Math.abs(lengthOffset) > 0);
    assert.ok(new Set(chainOffsets.map(value => value.toFixed(6))).size === 1);
    for (const offset of chainOffsets) {
      assert.ok(Math.abs(lengthOffset - offset) >= 100,
        `WALL_LENGTH and WALL_CHAIN lines overlap at orientation ${orientation}`);
    }
    for (const openingOffset of openingOffsets) {
      assert.ok(Math.abs(lengthOffset - offsetOf(openingOffset)) >= 100);
    }
    assert.deepEqual(
      [length[0].start, length[0].end],
      [reversed.drawing.storeys[0].dimensions.find(d => d.kind === "WALL_LENGTH").end,
        reversed.drawing.storeys[0].dimensions.find(d => d.kind === "WALL_LENGTH").start]
    );
    assert.equal(
      dimensionSignature(length[0]),
      dimensionSignature(byKind(reversed.drawing, "WALL_LENGTH")[0])
    );
    // Reversing a model wall also reverses the openings' offset datum, so
    // pier spans mirror along the wall, but the chain line placement stays put.
    const reversedChains = byKind(reversed.drawing, "WALL_CHAIN");
    for (const chain of reversedChains) {
      assert.ok(Math.abs(offsetOf(chain) - chainOffsets[0]) <= 1e-6);
    }
    const forwardLengths = chains.map(item => item.lengthMm).sort((a, b) => a - b);
    const reversedLengths = reversedChains.map(item => item.lengthMm).sort((a, b) => a - b);
    assert.equal(reversedLengths.length, forwardLengths.length);
    for (let index = 0; index < forwardLengths.length; index++) {
      assert.ok(Math.abs(reversedLengths[index] - forwardLengths[index]) <= 1e-3);
    }

    // Reversing only the geometry wall endpoints also keeps placement stable.
    const unchangedModel = structuredClone(model);
    unchangedModel.building.orientation = orientation;
    unchangedModel.building.origin = origin;
    const geometryReversed = createAfriCAD2DGeometryEngine().generate(unchangedModel);
    [geometryReversed.storeys[0].walls[0].start, geometryReversed.storeys[0].walls[0].end] =
      [geometryReversed.storeys[0].walls[0].end, geometryReversed.storeys[0].walls[0].start];
    const geometryOnlyReversed = createAfriCADDrawingDocument({
      model: unchangedModel, geometry: geometryReversed, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(unchangedModel, EFFECTIVE_REVISION)
    });
    assert.equal(
      dimensionSignature(byKind(geometryOnlyReversed, "WALL_LENGTH")[0]),
      dimensionSignature(length[0])
    );
    assert.deepEqual(
      byKind(geometryOnlyReversed, "WALL_CHAIN").map(dimensionSignature).sort(),
      chains.map(dimensionSignature).sort()
    );
  }
});

test("keeps dimension placement stable when a wall through the building centre is reversed", () => {
  const centreWallModel = input => createAfriCADBuildingModel({
    site: { width: 20000, depth: 20000 },
    building: { width: 10000, depth: 8000, origin: { x: 1000, y: 2000 } },
    storeys: [{
      id: "ground", height: 3000,
      rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 4000, depth: 3000 }],
      walls: [input]
    }]
  });
  const forwardModel = centreWallModel({
    id: "diagonal", start: { x: 0, y: 0 }, end: { x: 10000, y: 8000 },
    thickness: 200, height: 3000
  });
  const reverseModel = centreWallModel({
    id: "diagonal", start: { x: 10000, y: 8000 }, end: { x: 0, y: 0 },
    thickness: 200, height: 3000
  });
  const forward = createAfriCADDrawingDocument({
    model: forwardModel, geometry: createAfriCAD2DGeometryEngine().generate(forwardModel), revision: EFFECTIVE_REVISION, modelHash: modelHashOf(forwardModel, EFFECTIVE_REVISION)
  });
  const reversed = createAfriCADDrawingDocument({
    model: reverseModel, geometry: createAfriCAD2DGeometryEngine().generate(reverseModel), revision: EFFECTIVE_REVISION, modelHash: modelHashOf(reverseModel, EFFECTIVE_REVISION)
  });
  assert.equal(
    dimensionSignature(byKind(forward, "WALL_LENGTH")[0]),
    dimensionSignature(byKind(reversed, "WALL_LENGTH")[0])
  );
});

test("rejects missing, extra and mismatched model/geometry walls", () => {
  const missingWall = structuredClone(geometry);
  missingWall.storeys[0].walls.pop();
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: missingWall, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_WALL_MISSING/
  );

  const extraWall = structuredClone(geometry);
  extraWall.storeys[0].walls.push({
    id: "ghost", start: { x: 0, y: 0 }, end: { x: 1000, y: 0 },
    thickness: 200, height: 3000
  });
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: extraWall, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_WALL_EXTRA/
  );

  const wrongId = structuredClone(geometry);
  wrongId.storeys[0].walls[0].id = "renamed-wall";
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: wrongId, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_WALL_MISSING|AFRICAD_DRAWING_WALL_EXTRA/
  );

  const shiftedEnd = structuredClone(geometry);
  shiftedEnd.storeys[0].walls[0].end.x += 5;
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: shiftedEnd, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_WALL_MISMATCH/
  );

  const thicknessMismatch = structuredClone(geometry);
  thicknessMismatch.storeys[0].walls[0].thickness += 10;
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: thicknessMismatch, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_WALL_MISMATCH/
  );

  const heightMismatch = structuredClone(geometry);
  heightMismatch.storeys[0].walls[0].height += 100;
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: heightMismatch, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_WALL_MISMATCH/
  );

  const withinTolerance = structuredClone(geometry);
  withinTolerance.storeys[0].walls[0].end.x += 1e-4;
  withinTolerance.storeys[0].walls[0].height += 1e-7;
  assert.equal(
    createAfriCADDrawingDocument({ model, geometry: withinTolerance, modelHash: MODEL_HASH })
      .storeys[0].walls.length, 1
  );
});

test("accepts reversed and rotated model/geometry walls within tolerance and rejects rotated mismatches", () => {
  const rotatedModel = structuredClone(model);
  rotatedModel.building.orientation = 30;
  rotatedModel.building.origin = { x: 6000, y: 6000 };
  const wall = rotatedModel.storeys[0].walls[0];
  [wall.start, wall.end] = [wall.end, wall.start];
  const rotatedGeometry = createAfriCAD2DGeometryEngine().generate(rotatedModel);
  assert.equal(
    createAfriCADDrawingDocument({ model: rotatedModel, geometry: rotatedGeometry, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(rotatedModel, EFFECTIVE_REVISION) })
      .storeys[0].walls.length, 1
  );

  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy);
  const shifted = structuredClone(rotatedGeometry);
  shifted.storeys[0].walls[0].start.x += -dy / length * 5;
  shifted.storeys[0].walls[0].start.y += dx / length * 5;
  assert.throws(
    () => createAfriCADDrawingDocument({ model: rotatedModel, geometry: shifted, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(rotatedModel, EFFECTIVE_REVISION) }),
    /AFRICAD_DRAWING_WALL_MISMATCH/
  );
});

const partitionModel = (orientation = 0) => createAfriCADBuildingModel({
  project: { id: "drawing-partition-test", name: "Partition Test" },
  site: { width: 25000, depth: 25000 },
  building: { width: 12000, depth: 10000, origin: { x: orientation ? 10000 : 2000, y: 2000 }, orientation },
  storeys: [{
    id: "ground", height: 3000,
    livingDiningArrangement: "HALF_WALL_DEMARCATION", clearPassageWidthMm: 1200,
    rooms: [
      { id: "living", name: "Living Room", type: "livingRoom", x: 0, y: 0, width: 5000, depth: 4000 },
      { id: "dining", name: "Dining Room", type: "diningRoom", x: 5000, y: 0, width: 4000, depth: 4000 }
    ],
    walls: [{ id: "north", start: { x: 0, y: 0 }, end: { x: 12000, y: 0 }, thickness: 200, height: 3000 }],
    openings: [],
    partitions: [{
      id: "living-dining-partition", type: "HALF_WALL_DEMARCATION",
      roomA: "living", roomB: "dining",
      start: { x: 5000, y: 0 }, end: { x: 5000, y: 2800 },
      thickness: 150, height: 1100, material: "rendered block"
    }]
  }]
});

test("derives partition length and thickness dimensions from canonical geometry", () => {
  for (const orientation of [0, 30]) {
    const partitionSource = partitionModel(orientation);
    const partitionGeometry = createAfriCAD2DGeometryEngine().generate(partitionSource);
    const drawing = createAfriCADDrawingDocument({
      model: partitionSource, geometry: partitionGeometry,
      revision: EFFECTIVE_REVISION, modelHash: modelHashOf(partitionSource, EFFECTIVE_REVISION)
    });
    const dimensions = drawing.storeys[0].dimensions;
    const length = dimensions.filter(item => item.kind === "PARTITION_LENGTH");
    const thickness = dimensions.filter(item => item.kind === "PARTITION_THICKNESS");
    assert.equal(length.length, 1);
    assert.equal(thickness.length, 1);
    assert.equal(length[0].entityId, "living-dining-partition");
    assert.equal(length[0].lengthMm, 2800);
    assert.equal(length[0].label, "2.80 m");
    assert.equal(thickness[0].id, "partition-thickness-living-dining-partition");
    assert.equal(thickness[0].entityId, "living-dining-partition");
    assert.equal(thickness[0].lengthMm, 150);
    assert.equal(thickness[0].label, "0.15 m");
    assert.ok(Object.isFrozen(thickness[0]));
    assert.ok(Object.isFrozen(thickness[0].witnessStart));
    assert.ok(Math.hypot(
      thickness[0].witnessEnd.x - thickness[0].witnessStart.x,
      thickness[0].witnessEnd.y - thickness[0].witnessStart.y
    ) - thickness[0].lengthMm < 1e-6);
    assert.equal(new Set(dimensions.map(item => item.id)).size, dimensions.length);
    const byId = id => dimensions.find(item => item.id === id);
    const angle = ((orientation % 360) + 360) % 360 * Math.PI / 180;
    const origin = partitionSource.building.origin;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const local = { x: 5000, y: 0 };
    const expectedStart = {
      x: Math.round((origin.x + local.x * cos - local.y * sin) * 1e6) / 1e6,
      y: Math.round((origin.y + local.x * sin + local.y * cos) * 1e6) / 1e6
    };
    const t = thickness[0];
    assert.ok(Math.abs(((t.witnessStart.x + t.witnessEnd.x) / 2) - expectedStart.x) < 1e-3);
    assert.ok(Math.abs(((t.witnessStart.y + t.witnessEnd.y) / 2) - expectedStart.y) < 1e-3);
  }
});

test("rejects partition model/geometry mismatches including rotated partitions", () => {
  for (const orientation of [0, 30]) {
    const partitionSource = partitionModel(orientation);
    const partitionGeometry = createAfriCAD2DGeometryEngine().generate(partitionSource);
    const partition = () => partitionGeometry.storeys[0].partitions[0];
    const build = () => createAfriCADDrawingDocument({
      model: partitionSource, geometry: partitionGeometry, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(partitionSource, EFFECTIVE_REVISION)
    });
    assert.equal(build().storeys[0].partitions.length, 1);

    const missing = structuredClone(partitionGeometry);
    missing.storeys[0].partitions.pop();
    assert.throws(() => createAfriCADDrawingDocument({
      model: partitionSource, geometry: missing, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(partitionSource, EFFECTIVE_REVISION)
    }), /AFRICAD_DRAWING_PARTITION_MISSING/);

    const extra = structuredClone(partitionGeometry);
    extra.storeys[0].partitions.push({ ...structuredClone(partition()), id: "extra-partition" });
    assert.throws(() => createAfriCADDrawingDocument({
      model: partitionSource, geometry: extra, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(partitionSource, EFFECTIVE_REVISION)
    }), /AFRICAD_DRAWING_PARTITION_EXTRA/);

    const mutations = [
      ["type", p => { p.type = "DECORATIVE_PARTITION"; }],
      ["roomA", p => { p.roomA = "dining"; p.roomB = "living"; }],
      ["thickness", p => { p.thickness += 10; }],
      ["height", p => { p.height += 100; }],
      ["material", p => { p.material = "timber"; }],
      ["endpoint", p => { p.end.x += 5; }]
    ];
    for (const [name, mutate] of mutations) {
      const modified = structuredClone(partitionGeometry);
      mutate(modified.storeys[0].partitions[0]);
      assert.throws(() => createAfriCADDrawingDocument({
        model: partitionSource, geometry: modified, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(partitionSource, EFFECTIVE_REVISION)
      }), /AFRICAD_DRAWING_PARTITION_MISMATCH/, `expected rejection for ${name} at orientation ${orientation}`);
    }

    const withinTolerance = structuredClone(partitionGeometry);
    withinTolerance.storeys[0].partitions[0].end.x += 1e-4;
    withinTolerance.storeys[0].partitions[0].height += 1e-7;
    assert.equal(createAfriCADDrawingDocument({
      model: partitionSource, geometry: withinTolerance,
      revision: EFFECTIVE_REVISION, modelHash: modelHashOf(partitionSource, EFFECTIVE_REVISION)
    }).storeys[0].partitions.length, 1);

    const reversedEndpoints = structuredClone(partitionGeometry);
    [reversedEndpoints.storeys[0].partitions[0].start, reversedEndpoints.storeys[0].partitions[0].end] =
      [reversedEndpoints.storeys[0].partitions[0].end, reversedEndpoints.storeys[0].partitions[0].start];
    assert.equal(createAfriCADDrawingDocument({
      model: partitionSource, geometry: reversedEndpoints,
      revision: EFFECTIVE_REVISION, modelHash: modelHashOf(partitionSource, EFFECTIVE_REVISION)
    }).storeys[0].partitions.length, 1);
  }
});

test("rejects opening segments inconsistent with declared widths", () => {
  const stretchedEnd = structuredClone(geometry);
  stretchedEnd.storeys[0].openings[0].end.x += 50;
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: stretchedEnd, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_OPENING_WIDTH_MISMATCH/
  );

  const wrongWidth = structuredClone(geometry);
  wrongWidth.storeys[0].openings[1].width = 1300;
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry: wrongWidth, modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_OPENING_WIDTH_MISMATCH/
  );

  const withinTolerance = structuredClone(geometry);
  withinTolerance.storeys[0].openings[0].end.x += 1e-4;
  assert.equal(
    createAfriCADDrawingDocument({ model, geometry: withinTolerance, modelHash: MODEL_HASH })
      .storeys[0].openings.length, 2
  );

  const rotatedModel = structuredClone(model);
  rotatedModel.building.orientation = 30;
  rotatedModel.building.origin = { x: 6000, y: 6000 };
  const rotatedGeometry = createAfriCAD2DGeometryEngine().generate(rotatedModel);
  const opening = rotatedGeometry.storeys[0].openings[0];
  const dx = opening.end.x - opening.start.x;
  const dy = opening.end.y - opening.start.y;
  const length = Math.hypot(dx, dy);
  opening.end.x += dx / length * 50;
  opening.end.y += dy / length * 50;
  assert.throws(
    () => createAfriCADDrawingDocument({ model: rotatedModel, geometry: rotatedGeometry, revision: EFFECTIVE_REVISION, modelHash: modelHashOf(rotatedModel, EFFECTIVE_REVISION) }),
    /AFRICAD_DRAWING_OPENING_WIDTH_MISMATCH/
  );
});


test("rejects whitespace-only revision and uppercase modelHash while preserving valid revision formats", () => {
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry, revision: "   ", modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_REVISION_INVALID/
  );
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry, revision: "\n\t", modelHash: MODEL_HASH }),
    /AFRICAD_DRAWING_REVISION_INVALID/
  );
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry, revision: "R2", modelHash: "A".repeat(64) }),
    /AFRICAD_DRAWING_MODEL_HASH_INVALID/
  );
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry, revision: "R2", modelHash: "g".repeat(64) }),
    /AFRICAD_DRAWING_MODEL_HASH_INVALID/
  );
  const numeric = createAfriCADDrawingDocument({ model, geometry, revision: 3, modelHash: modelHashOf(model, "3") });
  assert.equal(numeric.revision, "3");
  const stringRev = createAfriCADDrawingDocument({ model, geometry, revision: "  R3  ".trim(), modelHash: modelHashOf(model, "R3") });
  assert.equal(stringRev.revision, "R3");
});


test("requires canonical lowercase SHA-256 modelHash on drawing-document creation", () => {
  for (const modelHash of [null, undefined, "", "A".repeat(64), "abc", 123]) {
    assert.throws(
      () => createAfriCADDrawingDocument({ model, geometry, revision: "R2", modelHash }),
      /AFRICAD_DRAWING_MODEL_HASH_INVALID/
    );
  }
  const r2Hash = modelHashOf(model, "R2");
  assert.equal(
    createAfriCADDrawingDocument({ model, geometry, revision: "R2", modelHash: r2Hash }).modelHash,
    r2Hash
  );
});



test("rejects stale modelHash that does not match canonical model+revision", () => {
  const staleHash = "f".repeat(64);
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry, revision: "R2", modelHash: staleHash }),
    /AFRICAD_DRAWING_MODEL_HASH_INVALID/
  );
  const hashForR2 = modelHashOf(model, "R2");
  const r3Model = { ...model, revision: "R3" };
  const r3Hash = modelHashOf(r3Model, "R3");
  assert.notEqual(hashForR2, r3Hash);
  assert.throws(
    () => createAfriCADDrawingDocument({ model: r3Model, geometry, revision: "R3", modelHash: hashForR2 }),
    /AFRICAD_DRAWING_MODEL_HASH_INVALID/
  );
});

test("rejects mixed revision when supplied hash belongs to different revision", () => {
  const hashForR2 = modelHashOf(model, "R2");
  // same model payload but revision arg R3 with R2 hash
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry, revision: "R3", modelHash: hashForR2 }),
    /AFRICAD_DRAWING_MODEL_HASH_INVALID/
  );
});

test("normalizes numeric revision and binds hash to normalized revision", () => {
  const hashNumeric = modelHashOf({ ...model, revision: "3" }, "3");
  const doc = createAfriCADDrawingDocument({ model: { ...model, revision: 3 }, geometry, revision: 3, modelHash: hashNumeric });
  assert.equal(doc.revision, "3");
  assert.equal(doc.modelHash, hashNumeric);
});
