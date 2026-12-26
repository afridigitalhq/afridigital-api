import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "./AfriCADDrawingDocument.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const modelHashOf = (model, revision = model.revision ?? "1") =>
  sha256(JSON.stringify({ ...model, revision: String(revision) }));
const geometry2D = createAfriCAD2DGeometryEngine();
const geometry3D = createAfriCAD3DGeometryEngine();

const perimeterWalls = (height = 3000) => [
  { id: "perimeter-north", start: { x: 0, y: 0 }, end: { x: 12000, y: 0 }, thickness: 200, height },
  { id: "perimeter-south", start: { x: 0, y: 9000 }, end: { x: 12000, y: 9000 }, thickness: 200, height },
  { id: "perimeter-west", start: { x: 0, y: 0 }, end: { x: 0, y: 9000 }, thickness: 200, height },
  { id: "perimeter-east", start: { x: 12000, y: 0 }, end: { x: 12000, y: 9000 }, thickness: 200, height }
];

const makeModel = (overrides = {}) => createAfriCADBuildingModel({
  project: { id: "elevation-test", name: "Elevation Test House" },
  site: { width: 30000, depth: 25000 },
  building: { width: 12000, depth: 9000, origin: { x: 3000, y: 3000 }, orientation: 0 },
  ...overrides,
  storeys: overrides.storeys ?? [{
    id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
    rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500 }],
    walls: perimeterWalls(),
    openings: [
      { id: "front-door", type: "door", wallId: "perimeter-north", offset: 1000, width: 1000, height: 2100, sillHeight: 0 },
      { id: "left-window", type: "window", wallId: "perimeter-west", offset: 2000, width: 1500, height: 1200, sillHeight: 900 }
    ]
  }],
  roof: overrides.roof ?? { type: "gable", pitch: 25 }
});

const makeDrawing = (model, options = {}) => {
  const revision = options.revision ?? model.revision ?? "1";
  return createAfriCADDrawingDocument({
    model,
    geometry: geometry2D.generate(model),
    geometry3D: geometry3D.generate(model),
    revision,
    modelHash: modelHashOf(model, revision),
    ...options
  });
};

const facadeOf = (document, facade) => document.elevations.facades.find(item => item.facade === facade);
const dim = (record, kind, entityId = null) => record.dimensions.find(item =>
  item.kind === kind && (entityId === null || item.entityId === entityId)
);

test("derives four revision-bound facades from the same canonical model and 3D geometry", () => {
  const model = makeModel();
  const hash = modelHashOf(model, "ELEV-R4");
  const document = makeDrawing(model, { revision: "ELEV-R4", modelHash: hash });
  assert.equal(document.elevations.status, "DERIVED");
  assert.deepEqual([...document.elevations.facadeNames], ["FRONT", "REAR", "LEFT", "RIGHT"]);
  assert.equal(document.elevations.revision, "ELEV-R4");
  assert.equal(document.elevations.modelHash, hash);
  assert.equal(document.elevations.orientation, 0);
  assert.equal(document.elevations.facades.length, 4);
  assert.deepEqual(
    document.elevations.facades.map(face => [face.facade, face.side, face.compassDirection]),
    [["FRONT", "north", "N"], ["REAR", "south", "S"], ["LEFT", "west", "W"], ["RIGHT", "east", "E"]]
  );
  for (const face of document.elevations.facades) {
    assert.equal(face.revision, document.revision);
    assert.equal(face.modelHash, hash);
    assert.equal(face.status, "UNVERIFIED");
    assert.equal(face.storeys[0].revision, document.revision);
    assert.equal(face.storeys[0].modelHash, hash);
    assert.equal(Object.isFrozen(face), true);
    assert.equal(Object.isFrozen(face.dimensions), true);
    assert.equal(Object.isFrozen(face.storeys[0].wallBands[0]), true);
  }
  assert.equal(document.elevations.unmodeled.some(note => note.includes("MEP elements are not modelled")), true);
  assert.equal(Object.isFrozen(model.storeys[0].walls[0].start), false);
});

test("projects FRONT and REAR wall bands and door opening from canonical 3D solids", () => {
  const document = makeDrawing(makeModel(), { revision: "7" });
  const front = facadeOf(document, "FRONT");
  const rear = facadeOf(document, "REAR");
  assert.equal(front.widthMm, 12000);
  assert.equal(rear.widthMm, 12000);
  assert.equal(overallHeight(front) > 3000, true);
  assert.deepEqual(
    front.storeys[0].wallBands.map(band => [band.uStart, band.uEnd, band.zBottom, band.zTop]),
    [[0, 1000, 0, 3000], [1000, 2000, 2100, 3000], [2000, 12000, 0, 3000]]
  );
  assert.ok(front.storeys[0].wallBands.every(band => band.layer === "A-WALL" && band.wallId === "perimeter-north"));
  assert.equal(front.storeys[0].openings.length, 1);
  assert.deepEqual({ ...front.storeys[0].openings[0] }, {
    id: "front-door", wallId: "perimeter-north", storeyId: "ground", type: "door",
    layer: "A-DOOR", uStart: 1000, uEnd: 2000, zBottom: 0, zTop: 2100,
    widthMm: 1000, heightMm: 2100, offsetMm: 1000, sillHeightMm: 0, headHeightMm: 2100
  });
  assert.deepEqual(
    rear.storeys[0].wallBands.map(band => [band.uStart, band.uEnd, band.zBottom, band.zTop]),
    [[0, 12000, 0, 3000]]
  );
  assert.equal(rear.storeys[0].openings.length, 0);
  assert.ok(rear.unmodeled.includes("No window openings are modelled on this facade."));
  assert.ok(rear.storeys[0].unmodeled.includes("No openings are modelled for Ground Floor on this facade."));
});

test("projects LEFT and RIGHT elevations with window sill and head wall bands", () => {
  const document = makeDrawing(makeModel());
  const left = facadeOf(document, "LEFT");
  const right = facadeOf(document, "RIGHT");
  assert.equal(left.widthMm, 9000);
  assert.equal(right.widthMm, 9000);
  assert.deepEqual(
    left.storeys[0].wallBands.map(band => [band.uStart, band.uEnd, band.zBottom, band.zTop]),
    [[0, 5500, 0, 3000], [5500, 7000, 0, 900], [5500, 7000, 2100, 3000], [7000, 9000, 0, 3000]]
  );
  assert.ok(left.storeys[0].wallBands.every(band => band.wallId === "perimeter-west"));
  assert.deepEqual({ ...left.storeys[0].openings[0] }, {
    id: "left-window", wallId: "perimeter-west", storeyId: "ground", type: "window",
    layer: "A-WINDOW", uStart: 5500, uEnd: 7000, zBottom: 900, zTop: 2100,
    widthMm: 1500, heightMm: 1200, offsetMm: 5500, sillHeightMm: 900, headHeightMm: 2100
  });
  assert.equal(right.storeys[0].openings.length, 0);
  assert.ok(right.storeys[0].unmodeled.includes("No openings are modelled for Ground Floor on this facade."));
});

test("derives comprehensive horizontal, vertical, level and chain dimensions in millimetres", () => {
  const document = makeDrawing(makeModel());
  const front = facadeOf(document, "FRONT");
  const left = facadeOf(document, "LEFT");
  const expectedKinds = [
    "FACADE_WIDTH", "OVERALL_HEIGHT", "FACADE_CHAIN", "ROOF_RISE",
    "STOREY_HEIGHT", "WALL_HEIGHT", "OPENING_OFFSET", "OPENING_WIDTH",
    "OPENING_HEIGHT", "OPENING_HEAD_HEIGHT", "OPENING_SILL_HEIGHT"
  ];
  for (const kind of expectedKinds) {
    assert.ok(front.dimensions.some(item => item.kind === kind) || left.dimensions.some(item => item.kind === kind), `missing ${kind}`);
  }
  assert.equal(dim(front, "FACADE_WIDTH").lengthMm, 12000);
  assert.equal(dim(front, "FACADE_WIDTH").label, "12.00 m");
  assert.equal(dim(front, "FACADE_WIDTH").orientation, "horizontal");
  assert.equal(dim(front, "OVERALL_HEIGHT").orientation, "vertical");
  assert.equal(dim(front, "OVERALL_HEIGHT").lengthMm, front.overallHeightMm);
  assert.equal(dim(front, "STOREY_HEIGHT").lengthMm, 3000);
  assert.equal(dim(front, "OPENING_OFFSET", "front-door").lengthMm, 1000);
  assert.equal(dim(front, "OPENING_WIDTH", "front-door").lengthMm, 1000);
  assert.equal(dim(front, "OPENING_HEIGHT", "front-door").lengthMm, 2100);
  assert.equal(dim(front, "OPENING_HEAD_HEIGHT", "front-door").lengthMm, 2100);
  assert.equal(dim(left, "OPENING_OFFSET", "left-window").lengthMm, 5500);
  assert.equal(dim(left, "OPENING_WIDTH", "left-window").lengthMm, 1500);
  assert.equal(dim(left, "OPENING_SILL_HEIGHT", "left-window").lengthMm, 900);
  assert.equal(dim(left, "OPENING_HEAD_HEIGHT", "left-window").lengthMm, 2100);
  assert.equal(dim(left, "OPENING_HEIGHT", "left-window").lengthMm, 1200);
  const chain = front.storeys[0].chainSegments;
  assert.deepEqual(chain.map(segment => segment.widthMm), [1000, 1000, 10000]);
  assert.deepEqual(chain.map(segment => segment.kind), ["WALL", "OPENING", "WALL"]);
  assert.equal(chain[1].entityId, "front-door");
  assert.equal(front.dimensions.filter(item => item.kind === "FACADE_CHAIN").length, chain.length);
  assert.equal(dim(front, "ROOF_RISE").lengthMm, front.roof.riseMm);
  assert.deepEqual(front.levelAnnotations.map(level => level.label), ["+0.00 m", "+3.00 m", `+${(front.roof.maxElevationMm / 1000).toFixed(2)} m`]);
  for (const face of document.elevations.facades) {
    assert.ok(face.dimensions.every(item => item.lengthMm > 0 && Number.isFinite(item.lengthMm) && /\d+\.\d{2} m$/.test(item.label)));
  }
});

test("derives roof elevation profile from projected 3D roof edges without fabricating a roof", () => {
  const gable = makeDrawing(makeModel());
  const front = facadeOf(gable, "FRONT");
  const left = facadeOf(gable, "LEFT");
  const expectedRise = 4500 * Math.tan(25 * Math.PI / 180);
  assert.ok(Math.abs(front.roof.riseMm - expectedRise) < 1e-3);
  assert.equal(front.roof.baseElevationMm, 3000);
  assert.equal(front.roof.profile.length, 2);
  assert.deepEqual(front.roof.profile.map(point => point.u), [0, 12000]);
  assert.ok(front.roof.profile.every(point => Math.abs(point.z - front.roof.maxElevationMm) < 1e-3));
  assert.deepEqual(left.roof.profile.map(point => point.u), [0, 4500, 9000]);
  assert.equal(left.roof.profile[0].z, 3000);
  assert.ok(Math.abs(left.roof.profile[1].z - (3000 + expectedRise)) < 1e-3);
  assert.equal(left.roof.profile[2].z, 3000);
  assert.equal(left.roof.faces.length, gable.roof.faces.length);

  const flat = makeDrawing(makeModel({ roof: { type: "flat" } }));
  for (const face of flat.elevations.facades) {
    assert.equal(face.roof.riseMm, 0);
    assert.equal(face.roof.maxElevationMm, 3000);
    assert.equal(face.dimensions.some(item => item.kind === "ROOF_RISE"), false);
  }

  const other = makeDrawing(makeModel({ roof: { type: "other" } }));
  assert.ok(facadeOf(other, "FRONT").unmodeled.some(note => note.includes("Roof type is 'other'")));
  assert.ok(facadeOf(other, "FRONT").roof.unmodeled.length > 0);
});

test("honours building orientation for compass exposure and site frame without changing local facades", () => {
  const base = makeModel();
  const rotated = structuredClone(base);
  rotated.building.orientation = 90;
  rotated.building.origin = { x: 10000, y: 3000 };
  const unrotatedDoc = makeDrawing(base);
  const rotatedDoc = makeDrawing(rotated);

  assert.deepEqual(
    rotatedDoc.elevations.facades.map(face => face.compassDirection),
    ["E", "W", "N", "S"]
  );
  assert.deepEqual(
    rotatedDoc.elevations.facades.map(face => face.side),
    ["north", "south", "west", "east"]
  );
  assert.deepEqual(rotatedDoc.elevations.facades[0].siteFrame.axis, { x: 0, y: 1 });
  assert.deepEqual(rotatedDoc.elevations.facades[0].siteFrame.origin, { x: 10000, y: 3000 });
  assert.equal(unrotatedDoc.elevations.facades[0].uMin, 0);
  assert.equal(unrotatedDoc.elevations.facades[0].uMax, 12000);
  for (let i = 0; i < 4; i++) {
    const a = unrotatedDoc.elevations.facades[i];
    const b = rotatedDoc.elevations.facades[i];
    assert.equal(b.facade, a.facade);
    assert.equal(b.widthMm, a.widthMm);
    assert.equal(b.overallHeightMm, a.overallHeightMm);
    assert.deepEqual(b.storeys[0].wallBands, a.storeys[0].wallBands);
    assert.deepEqual(b.storeys[0].openings, a.storeys[0].openings);
    assert.deepEqual(b.dimensions, a.dimensions);
    assert.deepEqual(b.roof.profile, a.roof.profile);
  }

  const diagonal = structuredClone(base);
  diagonal.building.orientation = 45;
  diagonal.building.origin = { x: 10000, y: 10000 };
  const diagonalDoc = makeDrawing(diagonal);
  assert.ok(diagonalDoc.elevations.facades.every(face => face.compassDirection === null));
  assert.ok(diagonalDoc.elevations.facades.every(face =>
    face.unmodeled.some(note => note.includes("true compass direction is not asserted"))
  ));
  const diagonalFront = facadeOf(diagonalDoc, "FRONT");
  assert.equal(diagonalFront.uMin, 0);
  assert.equal(diagonalFront.uMax, 12000);
  assert.equal(diagonalFront.widthMm, 12000);
  assert.deepEqual(diagonalFront.storeys[0].wallBands, unrotatedDoc.elevations.facades[0].storeys[0].wallBands);
});

test("binds every facade to the selected canonical model revision and hash", () => {
  const model = makeModel();
  const firstHash = modelHashOf(model, "R1");
  const secondHash = modelHashOf(model, "R2");
  const first = makeDrawing(model, { revision: "R1", modelHash: firstHash });
  const second = makeDrawing(model, { revision: "R2", modelHash: secondHash });
  for (const face of second.elevations.facades) {
    assert.equal(face.revision, "R2");
    assert.equal(face.modelHash, secondHash);
    assert.equal(face.storeys[0].revision, "R2");
    assert.equal(face.storeys[0].modelHash, secondHash);
  }
  assert.equal(first.elevations.facades[0].revision, "R1");
  assert.equal(first.elevations.facades[0].modelHash, firstHash);
  assert.deepEqual(
    first.elevations.facades.map(face => face.dimensions),
    second.elevations.facades.map(face => face.dimensions)
  );
  const numeric = makeDrawing(model, { revision: 9 });
  assert.ok(numeric.elevations.facades.every(face => face.revision === "9"));
});

test("derives multi-storey elevations with storey levels and elevated substructure notes", () => {
  const model = makeModel({
    storeys: [
      {
        id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
        rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500 }],
        walls: perimeterWalls(),
        openings: [{ id: "front-door", type: "door", wallId: "perimeter-north", offset: 1000, width: 1000, height: 2100, sillHeight: 0 }]
      },
      {
        id: "first", name: "First Floor", elevation: 3000, height: 2800,
        rooms: [{ id: "bedroom", name: "Bedroom", x: 0, y: 0, width: 6000, depth: 4500 }],
        walls: perimeterWalls(2800),
        openings: []
      }
    ]
  });
  const document = makeDrawing(model);
  const front = facadeOf(document, "FRONT");
  assert.equal(front.storeys.length, 2);
  assert.equal(front.storeys[1].wallBands[0].zBottom, 3000);
  assert.equal(front.storeys[1].wallBands[0].zTop, 5800);
  assert.equal(dim(front, "STOREY_ELEVATION", "first").lengthMm, 3000);
  assert.equal(dim(front, "STOREY_HEIGHT", "first").lengthMm, 2800);
  assert.equal(front.storeys[1].levelAnnotation.label, "+3.00 m");
  assert.equal(front.roof.baseElevationMm, 5800);
  assert.ok(front.storeys[1].unmodeled.some(note => note.includes("Substructure below +3.00 m is not modelled")));
});

test("identifies unmodeled facade spans and missing 3D geometry without fabricating elevations", () => {
  const partial = makeModel();
  partial.storeys[0].walls = [{
    id: "perimeter-north", start: { x: 0, y: 0 },
    end: { x: 5000, y: 0 }, thickness: 200, height: 3000
  }];
  partial.storeys[0].openings = [];
  const partialDoc = makeDrawing(partial);
  const front = facadeOf(partialDoc, "FRONT");
  assert.deepEqual(front.storeys[0].unmodeledSpans, [{ uStart: 5000, uEnd: 12000, widthMm: 7000 }]);
  assert.deepEqual(front.storeys[0].chainSegments.map(segment => segment.widthMm), [5000]);
  assert.equal(front.storeys[0].wallBands[0].uEnd, 5000);
  assert.ok(front.storeys[0].unmodeled.some(note => note.includes("5.00 m - 12.00 m")));
  assert.equal(facadeOf(partialDoc, "REAR").storeys[0].wallBands.length, 0);
  assert.ok(facadeOf(partialDoc, "REAR").storeys[0].unmodeled.some(note => note.includes("No exterior wall is modelled")));

  const no3DModel = makeModel();
  const no3D = createAfriCADDrawingDocument({
    model: no3DModel,
    geometry: geometry2D.generate(no3DModel),
    revision: String(no3DModel.revision ?? "1"),
    modelHash: modelHashOf(no3DModel)
  });
  assert.equal(no3D.elevations, null);
  assert.equal(no3D.geometry3D, null);
  assert.equal(no3D.roof, null);
});

test("rejects inconsistent 3D wall, opening and roof geometry instead of fabricating elevations", () => {
  const model = makeModel();
  const geometry = geometry2D.generate(model);
  const documentOptions = {
    revision: String(model.revision ?? "1"),
    modelHash: modelHashOf(model)
  };

  const coveredOpening = geometry3D.generate(model);
  const lintel = coveredOpening.storeys[0].walls.find(wall => wall.id === "perimeter-north")
    .solids.find(solid => solid.from === 1000 && solid.to === 2000);
  lintel.bottom = 0;
  for (const vertex of lintel.mesh.vertices.slice(0, 4)) vertex.z = 0;
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry, geometry3D: coveredOpening, ...documentOptions }),
    /AFRICAD_DRAWING_ELEVATION_OPENING_MISMATCH/
  );

  const tooTall = geometry3D.generate(model);
  tooTall.storeys[0].walls.find(wall => wall.id === "perimeter-north").solids[0].mesh.vertices[4].z = 3500;
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry, geometry3D: tooTall, ...documentOptions }),
    /AFRICAD_DRAWING_ELEVATION_WALL_EXTENT_INVALID/
  );

  const shiftedRoof = geometry3D.generate(model);
  shiftedRoof.roof.faces[0][0].z = 2900;
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry, geometry3D: shiftedRoof, ...documentOptions }),
    /AFRICAD_DRAWING_ELEVATION_ROOF_INVALID/
  );

  const emptyRoof = geometry3D.generate(model);
  emptyRoof.roof.faces = [];
  assert.throws(
    () => createAfriCADDrawingDocument({ model, geometry, geometry3D: emptyRoof, ...documentOptions }),
    /AFRICAD_DRAWING_ELEVATION_ROOF_INVALID/
  );
});

test("derives canonical lowercase SHA-256 modelHash from model and revision", () => {
  const model = makeModel();
  const expected = sha256(JSON.stringify({ ...model, revision: "R9" }));
  const document = makeDrawing(model, { revision: "R9" });
  assert.equal(document.modelHash, expected);
  assert.equal(document.elevations.modelHash, expected);
});

function overallHeight(face) {
  return dim(face, "OVERALL_HEIGHT").lengthMm;
}
