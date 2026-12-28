import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import { createAfriCADElevationSvgRenderer } from "./AfriCADElevationSvgRenderer.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const modelHashOf = (model, revision = model.revision ?? "1") =>
  sha256(JSON.stringify({ ...model, revision: String(revision) }));
const geometry2D = createAfriCAD2DGeometryEngine();
const geometry3D = createAfriCAD3DGeometryEngine();
const renderer = createAfriCADElevationSvgRenderer();

const perimeterWalls = (height = 3000) => [
  { id: "perimeter-north", start: { x: 0, y: 0 }, end: { x: 12000, y: 0 }, thickness: 200, height },
  { id: "perimeter-south", start: { x: 0, y: 9000 }, end: { x: 12000, y: 9000 }, thickness: 200, height },
  { id: "perimeter-west", start: { x: 0, y: 0 }, end: { x: 0, y: 9000 }, thickness: 200, height },
  { id: "perimeter-east", start: { x: 12000, y: 0 }, end: { x: 12000, y: 9000 }, thickness: 200, height }
];

const makeModel = (overrides = {}) => createAfriCADBuildingModel({
  project: { id: "elevation-svg-test", name: "Elevation SVG Test House" },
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
  const revision = options.revision ?? "SVG-R3";
  return createAfriCADDrawingDocument({
    model,
    geometry: geometry2D.generate(model),
    geometry3D: geometry3D.generate(model),
    revision,
    modelHash: modelHashOf(model, revision),
    ...options
  });
};

const svg = (drawing, facade, mode) => renderer.render({ drawingDocument: drawing, facade, mode });
const facadeRecord = (drawing, facade) => drawing.elevations.facades.find(item => item.facade === facade);
const geometryElements = svgText => svgText.match(/<(rect|polyline) [^>]*(data-unmodeled-span="true"|data-layer="A-WALL"|data-layer="A-DOOR"|data-layer="A-WINDOW"|id="roof-profile")[^>]*\/>/g) ?? [];

test("renders valid Raw and Finished SVGs for FRONT, REAR, LEFT and RIGHT", () => {
  const model = makeModel();
  const drawing = makeDrawing(model);
  const modelHash = modelHashOf(model, "SVG-R3");
  assert.deepEqual([...drawing.elevations.facadeNames], ["FRONT", "REAR", "LEFT", "RIGHT"]);
  for (const name of drawing.elevations.facadeNames) {
    const record = facadeRecord(drawing, name);
    for (const mode of ["raw", "finished"]) {
      const result = svg(drawing, name, mode);
      assert.match(result, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      assert.match(result, /<\/svg>$/);
      assert.match(result, new RegExp(`data-drawing="elevation" data-facade="${name}" data-side="${record.side}" data-mode="${mode}"`));
      assert.match(result, new RegExp(`data-revision="SVG-R3" data-model-hash="${modelHash}"`));
      assert.match(result, /data-status="UNVERIFIED"/);
      assert.match(result, new RegExp(`data-compass-direction="${record.compassDirection}"`));
      assert.match(result, /data-units="mm"/);
      assert.match(result, /data-storeys="ground"/);
      assert.match(result, /data-section="N\/A"/);
      assert.match(result, /id="site-frame-orientation"/);
      assert.match(result, /id="layer-walls" data-layer="A-WALL"/);
      assert.match(result, /id="layer-openings" data-layer="A-DOOR A-WINDOW"/);
      assert.match(result, /id="layer-roof" data-layer="A-ROOF"/);
      assert.match(result, /id="roof-profile"/);
      assert.match(result, new RegExp(`>${name} ELEVATION \\(${record.compassDirection}\\) - SVG-R3</title>`));
    }
  }
});

test("Raw and Finished consume identical canonical geometry, opening positions and roof profiles", () => {
  const drawing = makeDrawing(makeModel());
  for (const name of drawing.elevations.facadeNames) {
    const raw = svg(drawing, name, "raw");
    const finished = svg(drawing, name, "finished");
    assert.deepEqual(geometryElements(raw), geometryElements(finished), `${name} geometry differs between modes`);
    assert.equal(raw.match(/width="[^"]+" height="[^"]+"/)[0].split(" ")[0],
      finished.match(/width="[^"]+" height="[^"]+"/)[0].split(" ")[0]);
    assert.equal((raw.match(/id="wall-band-/g) ?? []).length,
      facadeRecord(drawing, name).storeys.flatMap(level => level.wallBands).length);
    assert.equal((raw.match(/id="opening-/g) ?? []).length,
      facadeRecord(drawing, name).storeys.flatMap(level => level.openings).length);
  }
  const frontRaw = svg(drawing, "FRONT", "raw");
  assert.match(frontRaw, /id="opening-front-door"[^>]*data-opening-type="door"[^>]*data-layer="A-DOOR"/);
  assert.match(frontRaw, /id="wall-band-elevation-front-ground-perimeter-north-1"/);
  const leftRaw = svg(drawing, "LEFT", "raw");
  assert.match(leftRaw, /id="opening-left-window"[^>]*data-opening-type="window"[^>]*data-layer="A-WINDOW"/);
  assert.match(leftRaw, /id="wall-band-elevation-left-ground-perimeter-west-1"[^>]*data-layer="A-WALL"/);
});

test("Raw mode renders every canonical dimension, chain, level annotation and unverified note", () => {
  const drawing = makeDrawing(makeModel());
  const front = facadeRecord(drawing, "FRONT");
  const left = facadeRecord(drawing, "LEFT");
  const raw = svg(drawing, "FRONT", "raw");
  const finished = svg(drawing, "FRONT", "finished");

  assert.equal((raw.match(/data-dimension-kind=/g) ?? []).length, front.dimensions.length);
  for (const dimension of front.dimensions) {
    assert.match(raw, new RegExp(`data-dimension-id="${dimension.id}" data-dimension-kind="${dimension.kind}"`));
    assert.match(raw, new RegExp(`>${dimension.label}</text>`));
  }
  for (const kind of ["FACADE_WIDTH", "OVERALL_HEIGHT", "FACADE_CHAIN", "ROOF_RISE", "STOREY_HEIGHT", "WALL_HEIGHT", "OPENING_OFFSET", "OPENING_WIDTH", "OPENING_HEIGHT", "OPENING_HEAD_HEIGHT"]) {
    assert.match(raw, new RegExp(`data-dimension-kind="${kind}"`));
  }
  assert.match(svg(drawing, "LEFT", "raw"), /data-dimension-kind="OPENING_SILL_HEIGHT"/);
  assert.equal((raw.match(/id="level-/g) ?? []).length, front.levelAnnotations.length);
  assert.match(raw, /\+0\.00 m/);
  assert.match(raw, /\+3\.00 m/);
  assert.equal((raw.match(/id="chain-/g) ?? []).length,
    front.storeys.flatMap(level => level.chainSegments).length);
  assert.match(raw, /data-chain-kind="OPENING" data-entity-id="front-door"/);
  assert.match(raw, /id="layer-notes" data-layer="A-ANNOTATION"/);
  assert.match(raw, /UNVERIFIED CANONICAL PROJECTION/);
  assert.match(raw, /No window openings are modelled on this facade\./);
  assert.equal((svg(drawing, "REAR", "raw").match(/id="unmodeled-note-/g) ?? []).length,
    [...facadeRecord(drawing, "REAR").unmodeled,
      ...facadeRecord(drawing, "REAR").storeys.flatMap(level => level.unmodeled),
      ...facadeRecord(drawing, "REAR").roof.unmodeled].length);
  assert.equal((raw.match(/id="roof-face-\d+-edge-\d+"/g) ?? []).length,
    front.roof.faces.reduce((sum, face) => sum + face.length, 0));
  assert.equal(left.dimensions.some(item => item.kind === "OPENING_SILL_HEIGHT"), true);

  assert.doesNotMatch(finished, /data-layer="A-DIMS"/);
  assert.doesNotMatch(finished, /id="layer-dimensions"/);
  assert.doesNotMatch(finished, /id="layer-levels"/);
  assert.doesNotMatch(finished, /id="layer-chain"/);
  assert.doesNotMatch(finished, /id="layer-notes"/);
  assert.doesNotMatch(finished, /UNVERIFIED CANONICAL PROJECTION/);
  assert.doesNotMatch(finished, /id="roof-face-\d+-edge-/);
  assert.doesNotMatch(finished, />12\.00 m</);
});

test("renders gable and flat roof profiles from canonical roof data only", () => {
  const gable = makeDrawing(makeModel());
  const left = facadeRecord(gable, "LEFT");
  const leftRaw = svg(gable, "LEFT", "raw");
  const profile = leftRaw.match(/<polyline id="roof-profile"[^>]*points="([^"]+)"/)?.[1];
  assert.ok(profile);
  const points = profile.split(" ").map(pair => pair.split(",").map(Number));
  assert.equal(points.length, left.roof.profile.length);
  assert.equal(points[0][1] > points[1][1], true);
  assert.equal(points[2][1], points[0][1]);

  const flat = makeDrawing(makeModel({ roof: { type: "flat" } }));
  const flatFront = svg(flat, "FRONT", "finished").match(/<polyline id="roof-profile"[^>]*points="([^"]+)"/)?.[1];
  assert.ok(flatFront);
  const flatPoints = flatFront.split(" ").map(pair => pair.split(",").map(Number));
  assert.equal(flatPoints.length, 2);
  assert.equal(flatPoints[0][1], flatPoints[1][1]);
  assert.doesNotMatch(svg(flat, "FRONT", "raw"), /data-dimension-kind="ROOF_RISE"/);
});

test("uses each facade's siteFrame axis, normal and origin for rotated buildings", () => {
  const base = makeModel();
  const rotated = structuredClone(base);
  rotated.building.orientation = 90;
  rotated.building.origin = { x: 10000, y: 3000 };
  const baseDoc = makeDrawing(base);
  const rotatedDoc = makeDrawing(rotated);

  const baseRaw = svg(baseDoc, "FRONT", "raw");
  const rotatedRaw = svg(rotatedDoc, "FRONT", "raw");
  const frameAttrs = text => text.match(/<g id="site-frame-orientation"[^>]*>/)[0];
  assert.match(baseRaw, /data-site-origin="3000,3000" data-site-axis="1,0" data-site-normal="0,-1"/);
  assert.match(rotatedRaw, /data-site-origin="10000,3000" data-site-axis="0,1" data-site-normal="1,0"/);
  assert.match(rotatedRaw, /data-compass-direction="E"/);
  assert.notEqual(frameAttrs(baseRaw), frameAttrs(rotatedRaw));
  assert.notEqual(baseRaw.match(/id="facade-normal-indicator"[^>]*>/)[0],
    rotatedRaw.match(/id="facade-normal-indicator"[^>]*>/)[0]);

  for (const name of baseDoc.elevations.facadeNames) {
    assert.deepEqual(geometryElements(svg(rotatedDoc, name, "raw")), geometryElements(svg(baseDoc, name, "raw")));
    assert.deepEqual(geometryElements(svg(rotatedDoc, name, "finished")), geometryElements(svg(baseDoc, name, "finished")));
  }

  const diagonal = structuredClone(base);
  diagonal.building.orientation = 45;
  diagonal.building.origin = { x: 10000, y: 10000 };
  const diagonalDoc = makeDrawing(diagonal);
  const diagonalRaw = svg(diagonalDoc, "FRONT", "raw");
  assert.match(diagonalRaw, /data-compass-direction="" data-status="UNVERIFIED"/);
  assert.match(diagonalRaw, /data-compass-asserted="false"/);
  assert.match(diagonalRaw, /true compass direction is not asserted/);
  assert.deepEqual(geometryElements(diagonalRaw), geometryElements(svg(diagonalDoc, "FRONT", "finished")));
});

test("preserves unmodeled spans and enforces failure codes instead of fabricating geometry", () => {
  const partial = makeModel();
  partial.storeys[0].walls = [{
    id: "perimeter-north", start: { x: 0, y: 0 },
    end: { x: 5000, y: 0 }, thickness: 200, height: 3000
  }];
  partial.storeys[0].openings = [];
  const partialDoc = makeDrawing(partial);
  const record = facadeRecord(partialDoc, "FRONT");
  const span = record.storeys[0].unmodeledSpans[0];
  for (const mode of ["raw", "finished"]) {
    const result = svg(partialDoc, "FRONT", mode);
    assert.match(result, new RegExp(`data-unmodeled-span="true"[^>]*data-u-start="${span.uStart}" data-u-end="${span.uEnd}"`));
    assert.equal((result.match(/data-unmodeled-span="true"/g) ?? []).length, 1);
    assert.equal((result.match(/id="wall-band-/g) ?? []).length, 1);
  }
  assert.match(svg(partialDoc, "FRONT", "raw"), /has no exterior wall geometry/);

  const no3DModel = makeModel();
  const no3D = createAfriCADDrawingDocument({
    model: no3DModel,
    geometry: geometry2D.generate(no3DModel),
    revision: "SVG-R3",
    modelHash: modelHashOf(no3DModel, "SVG-R3")
  });
  assert.equal(no3D.elevations, null);
  assert.throws(() => renderer.render({ drawingDocument: no3D, facade: "FRONT" }), /AFRICAD_ELEVATION_SVG_GEOMETRY_UNAVAILABLE/);
  assert.throws(() => renderer.render({}), /AFRICAD_ELEVATION_SVG_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: { ...no3D, elevations: [] } }), /AFRICAD_ELEVATION_SVG_GEOMETRY_UNAVAILABLE/);
  assert.throws(() => renderer.render({ drawingDocument: { ...no3D, elevations: { facades: [] } } }), /AFRICAD_ELEVATION_SVG_GEOMETRY_UNAVAILABLE/);
  assert.throws(() => renderer.render({ drawingDocument: partialDoc, facade: "FRONT", mode: "split" }), /AFRICAD_ELEVATION_SVG_MODE_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: partialDoc, facade: "BACK" }), /AFRICAD_ELEVATION_SVG_FACADE_INVALID/);
  assert.throws(() => createAfriCADElevationSvgRenderer({ pixelsPerMetre: 0 }), /AFRICAD_ELEVATION_SVG_RENDERER_CONFIG_INVALID/);

  const badFrame = structuredClone(partialDoc);
  badFrame.elevations.facades[0].siteFrame.axis = { x: 1, y: 1 };
  assert.throws(() => renderer.render({ drawingDocument: badFrame, facade: "FRONT" }), /AFRICAD_ELEVATION_SVG_SITE_FRAME_INVALID/);
  const wrongRevision = structuredClone(partialDoc);
  wrongRevision.elevations.facades[0].modelHash = "f".repeat(64);
  assert.throws(() => renderer.render({ drawingDocument: wrongRevision, facade: "FRONT" }), /AFRICAD_ELEVATION_SVG_REVISION_MISMATCH/);
});

test("tracks revision and modelHash in both modes and escapes user text", () => {
  const model = makeModel();
  model.project.name = "House <script> & Co";
  const firstHash = modelHashOf(model, "REV-A");
  const secondHash = modelHashOf(model, "REV-B");
  const first = makeDrawing(model, { revision: "REV-A", modelHash: firstHash });
  const second = makeDrawing(model, { revision: "REV-B", modelHash: secondHash });
  for (const mode of ["raw", "finished"]) {
    const a = svg(first, "FRONT", mode);
    const b = svg(second, "FRONT", mode);
    assert.match(a, new RegExp(`data-revision="REV-A" data-model-hash="${firstHash}"`));
    assert.match(b, new RegExp(`data-revision="REV-B" data-model-hash="${secondHash}"`));
    assert.doesNotMatch(a, /<script>/);
    assert.equal(svg(first, "FRONT", mode), a);
  }
  assert.equal(svg(first, "FRONT", "raw"), svg(first, "FRONT", "raw"));
});
