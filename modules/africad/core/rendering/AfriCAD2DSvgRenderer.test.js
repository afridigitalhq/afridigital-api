import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import { createAfriCAD2DSvgRenderer } from "./AfriCAD2DSvgRenderer.js";

const model = createAfriCADBuildingModel({
  project: { id: "svg-test", name: "AfriCAD Test House" },
  site: { width: 20000, depth: 20000 },
  building: {
    width: 10000, depth: 8000,
    origin: { x: 1000, y: 2000 }, orientation: 0
  },
  storeys: [{
    id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
    rooms: [{
      id: "living", name: "Living Room",
      x: 1000, y: 1000, width: 4000, depth: 3000
    }],
    walls: [{
      id: "wall-1", start: { x: 0, y: 0 },
      end: { x: 5000, y: 0 }, thickness: 200, height: 3000
    }],
    openings: [
      {
        id: "door-1", type: "door", wallId: "wall-1",
        offset: 1000, width: 900, height: 2100, sillHeight: 0
      },
      {
        id: "window-1", type: "window", wallId: "wall-1",
        offset: 2500, width: 1200, height: 1200, sillHeight: 900
      }
    ]
  }]
});

const geometry = createAfriCAD2DGeometryEngine().generate(model);
const renderer = createAfriCAD2DSvgRenderer();

test("renders a valid SVG document", () => {
  const svg = renderer.render({ model, geometry });
  assert.match(svg, /^<svg xmlns=/);
  assert.match(svg, /<\/svg>$/);
  assert.match(svg, /viewBox=/);
});

test("renders site and building boundaries", () => {
  const svg = renderer.render({ model, geometry });
  assert.match(svg, /id="site-boundary"/);
  assert.match(svg, /id="building-footprint"/);
});

test("renders room polygons and escaped labels", () => {
  const svg = renderer.render({ model, geometry });
  assert.match(svg, /id="room-living"/);
  assert.match(svg, /Living Room/);
  assert.match(svg, /data-layer="A-ROOM"/);
});

test("finished 2D is a clean presentation plan and raw keeps technical styling", () => {
  const finished = renderer.render({ model, geometry, mode: "finished" });
  const raw = renderer.render({ model, geometry, mode: "raw" });
  // finished: white/light interiors, solid wall poche, unobtrusive labels, no dims
  assert.match(finished, /id="room-living"[^>]*fill="#FFFFFF" fill-opacity="1"/);
  assert.match(finished, /id="room-living"[^>]*stroke="#cbd5e1"[^>]*stroke-width="1"(?![^>]*stroke-dasharray)/);
  assert.match(finished, /id="room-label-living"[^>]*font-size="11" fill="#475569"/);
  assert.match(finished, /id="wall-wall-1-0"[^>]*fill="#000000"/);
  assert.match(finished, /id="layer-openings-0"[^>]*fill="none" stroke="#000000"/);
  assert.doesNotMatch(finished, /data-layer="A-DIMS"/);
  // raw: technical contrast, dashed room outline, dimensions present
  assert.match(raw, /id="room-living"[^>]*fill="none" fill-opacity="0"[^>]*stroke="#64748b"[^>]*stroke-dasharray="2 2"/);
  assert.match(raw, /id="room-label-living"[^>]*fill="#334155"/);
  assert.match(raw, /data-layer="A-DIMS"/);
});

test("renders walls as filled, thickness-accurate polygons", () => {
  const svg = renderer.render({ model, geometry });
  assert.match(svg, /data-layer="A-WALL"/);
  assert.match(svg, /<polygon id="wall-wall-1-0"[^>]*data-wall="wall-1"[^>]*fill="#000000"/);
  assert.doesNotMatch(svg, /<line id="wall-wall-1-/);
});

test("joins L and T wall junctions using actual wall thickness", () => {
  const junctionModel = structuredClone(model);
  junctionModel.storeys[0].walls = [
    { id: "horizontal", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 }, thickness: 200, height: 3000 },
    { id: "vertical", start: { x: 5000, y: 0 }, end: { x: 5000, y: 3000 }, thickness: 200, height: 3000 },
    { id: "tee", start: { x: 2500, y: 0 }, end: { x: 2500, y: 3000 }, thickness: 200, height: 3000 }
  ];
  junctionModel.storeys[0].openings = [];
  const junctionGeometry = createAfriCAD2DGeometryEngine().generate(junctionModel);
  const svg = renderer.render({ model: junctionModel, geometry: junctionGeometry });
  assert.match(svg, /id="wall-horizontal-0"[^>]*points="100,945 355,945 355,955 100,955"/);
  assert.match(svg, /id="wall-vertical-0"[^>]*points="345,955 345,800 355,800 355,955"/);
  assert.match(svg, /id="wall-tee-0"/);
});

test("preserves an opening at a connected wall endpoint", () => {
  const endpointModel = structuredClone(model);
  endpointModel.storeys[0].walls = [
    { id: "host", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 }, thickness: 200, height: 3000 },
    { id: "return", start: { x: 0, y: 0 }, end: { x: 0, y: 3000 }, thickness: 200, height: 3000 }
  ];
  endpointModel.storeys[0].openings = [{
    id: "endpoint-door", type: "door", wallId: "host",
    offset: 0, width: 900, height: 2100, sillHeight: 0
  }];
  const endpointGeometry = createAfriCAD2DGeometryEngine().generate(endpointModel);
  const svg = renderer.render({ model: endpointModel, geometry: endpointGeometry });
  assert.match(svg, /id="wall-host-0"[^>]*points="145,945 350,945 350,955 145,955"/);
  assert.match(svg, /door-leaf-endpoint-door/);
});

test("leaves wall gaps at door and window openings", () => {
  const svg = renderer.render({ model, geometry });
  assert.match(svg, /door-leaf-door-1/);
  assert.match(svg, /door-swing-door-1/);
  assert.match(svg, /window-symbol-window-1/);
  assert.match(svg, /data-layer="A-DOOR A-WINDOW"/);
  assert.match(svg, /id="layer-openings-0" data-layer="A-DOOR A-WINDOW" fill="none" stroke="#000000"/);
});

test("renders half-wall and decorative partitions on a separate layer", () => {
  for (const type of ["HALF_WALL_DEMARCATION", "DECORATIVE_PARTITION"]) {
    const partitionModel = structuredClone(model);
    const partitionGeometry = structuredClone(geometry);
    const partition = {
      id: "living-dining-screen",
      type,
      roomA: "living",
      roomB: "dining",
      start: { x: 2000, y: 3000 },
      end: { x: 6000, y: 3000 },
      thickness: 80,
      height: type === "HALF_WALL_DEMARCATION" ? 1200 : 2100
    };
    partitionModel.storeys[0].partitions = [partition];
    partitionGeometry.storeys[0].partitions = [{
      ...partition,
      start: { x: 3000, y: 5000 },
      end: { x: 7000, y: 5000 }
    }];

    const svg = renderer.render({ model: partitionModel, geometry: partitionGeometry });
    assert.match(svg, /data-layer="A-PARTITION"/);
    assert.match(svg, /id="partition-living-dining-screen"/);
    assert.match(svg, new RegExp(`data-partition-type="${type}"`));
    assert.match(svg, /data-layer="A-WALL"/);
    const footprint = svg.match(/<polygon id="partition-living-dining-screen"[^>]*\/>/)?.[0];
    assert.ok(footprint, "partition thickness footprint should be rendered");
    assert.match(footprint, /points="200,798 400,798 400,802 200,802"/);
    assert.match(footprint, /stroke="#000000"/);
    assert.match(footprint, new RegExp(`data-height-mm="${partition.height}"`));
    const heightLabel = svg.match(/<text id="partition-height-living-dining-screen"[^>]*>(.*?)<\/text>/)?.[0];
    assert.ok(heightLabel, "partition height annotation should be rendered");
    assert.match(heightLabel, new RegExp(`H=${partition.height / 1000} m`));
    assert.match(heightLabel, /fill="#475569"/);
    if (type === "DECORATIVE_PARTITION") {
      assert.match(footprint, /stroke-dasharray="6 3"/);
      assert.match(footprint, /fill="none"/);
    } else {
      assert.doesNotMatch(footprint, /stroke-dasharray/);
      assert.match(footprint, /fill="#000000"/);
    }
  }
});

test("renders building dimensions and units", () => {
  const svg = renderer.render({ model, geometry, mode: "raw" });
  assert.match(svg, /10\.00 m/);
  assert.match(svg, /8\.00 m/);
  assert.match(svg, /data-layer="A-DIMS"/);
  assert.match(svg, /data-dimension-kind="BUILDING_EDGE"/);
  assert.match(svg, /data-dimension-kind="SITE_CLEARANCE"/);
  assert.match(svg, /data-dimension-kind="WALL_LENGTH"/);
  assert.match(svg, /data-dimension-kind="ROOM_EDGE"/);
  assert.match(svg, /data-dimension-kind="OPENING_WIDTH"/);
});

test("shows footprint dimensions only in raw mode", () => {
  const raw = renderer.render({ model, geometry, mode: "raw" });
  const finished = renderer.render({ model, geometry, mode: "finished" });
  assert.match(raw, /data-layer="A-DIMS"/);
  assert.match(raw, /10\.00 m/);
  assert.match(raw, /8\.00 m/);
  assert.doesNotMatch(finished, /data-layer="A-DIMS"/);
  assert.doesNotMatch(finished, />10\.00 m</);
  assert.doesNotMatch(finished, />8\.00 m</);
  // raw-only scalar annotations must not leak into finished
  assert.match(raw, /data-dimension-scalar="true"/);
  assert.doesNotMatch(finished, /data-dimension-scalar="true"/);
  assert.doesNotMatch(finished, /STOREY_HEIGHT|WALL_HEIGHT|OPENING_HEIGHT|OPENING_SILL_HEIGHT|OPENING_HEAD_HEIGHT/);
});

test("escapes project and room text", () => {
  const unsafe = structuredClone(model);
  unsafe.project.name = "House <script>";
  unsafe.storeys[0].rooms[0].name = "Living & Dining";
  const result = createAfriCAD2DGeometryEngine().generate(unsafe);
  const svg = renderer.render({ model: unsafe, geometry: result });
  assert.match(svg, /House &lt;script&gt;/);
  assert.match(svg, /Living &amp; Dining/);
  assert.doesNotMatch(svg, /<script>/);
});

test("rejects invalid renderer input and configuration", () => {
  assert.throws(
    () => renderer.render({}),
    /AFRICAD_SVG_RENDER_INPUT_INVALID/
  );
  assert.throws(
    () => createAfriCAD2DSvgRenderer({ pixelsPerMetre: 0 }),
    /AFRICAD_SVG_RENDERER_CONFIG_INVALID/
  );
});

test("supports raw and finished drawing modes", () => {
  const raw = renderer.render({ model, geometry, mode: "raw" });
  const finished = renderer.render({ model, geometry, mode: "finished" });
  assert.match(raw, /data-mode="raw"/);
  assert.match(raw, /fill="none" fill-opacity="0"/);
  assert.match(finished, /data-mode="finished"/);
  assert.match(finished, /stroke="#000000"/);
  assert.match(finished, /fill="#FFFFFF" fill-opacity="1"/);
});

test("rotates the drawing view without mutating the building model", () => {
  const before = structuredClone(model);
  const svg = renderer.render({ model, geometry, viewRotation: 90 });
  assert.match(svg, /data-view-rotation="90"/);
  assert.match(svg, /id="orientation-indicator" data-view-rotation="90"/);
  assert.match(svg, /id="drawing-view" transform="translate\([^)]*\) rotate\(90 /);
  assert.deepEqual(model, before);
  assert.deepEqual(model, before);
});

test("normalizes view rotation and keeps true north upright at zero degrees", () => {
  const north = renderer.render({ model, geometry, viewRotation: 360 });
  const rotated = renderer.render({ model, geometry, viewRotation: -90 });
  assert.match(north, /data-view-rotation="0"/);
  assert.match(rotated, /data-view-rotation="270"/);
  assert.match(north, /<text x="[^"]+" y="[^"]+" fill="#0f172a" stroke="none" text-anchor="middle" font-size="12">N<\/text>/);
});

test("rejects unsupported modes and non-finite view rotation", () => {
  assert.throws(() => renderer.render({ model, geometry, mode: "split" }), /AFRICAD_SVG_MODE_INVALID/);
  assert.throws(() => renderer.render({ model, geometry, viewRotation: NaN }), /AFRICAD_SVG_VIEW_ROTATION_INVALID/);
});

test("produces deterministic SVG output", () => {
  const first = renderer.render({ model, geometry });
  const second = renderer.render({ model, geometry });
  assert.equal(first, second);
});

test("raw and finished share canonical geometry/records/revision/hash for same selection", () => {
  const revision = "S3-PARITY";
  const modelHash = modelHashOf({ ...model, revision }, revision);
  const drawingDocument = createAfriCADDrawingDocument({ model: { ...model, revision }, geometry, revision, modelHash });
  const raw = renderer.render({ drawingDocument, mode: "raw" });
  const finished = renderer.render({ drawingDocument, mode: "finished" });
  // same canonical identity and geometry-bearing records
  for (const svg of [raw, finished]) {
    assert.match(svg, /data-revision="S3-PARITY"/);
    assert.match(svg, new RegExp(`data-model-hash="${modelHash}"`));
    assert.match(svg, /id="building-footprint"/);
    assert.match(svg, /id="wall-wall-1-0"/);
    assert.match(svg, /id="room-living"/);
    assert.match(svg, /door-leaf-door-1/);
    assert.match(svg, /window-symbol-window-1/);
  }
  // identical wall/room/opening geometry (points/paths) across modes
  const grab = (svg, re) => (svg.match(re) || [])[0];
  assert.equal(grab(raw, /id="wall-wall-1-0"[^>]*points="[^"]+"/), grab(finished, /id="wall-wall-1-0"[^>]*points="[^"]+"/));
  assert.equal(grab(raw, /id="room-living"[^>]*points="[^"]+"/), grab(finished, /id="room-living"[^>]*points="[^"]+"/));
  assert.equal(grab(raw, /id="door-leaf-door-1"[^>]*/), grab(finished, /id="door-leaf-door-1"[^>]*/));
  assert.equal(grab(raw, /id="door-swing-door-1"[^>]*/), grab(finished, /id="door-swing-door-1"[^>]*/));
  assert.equal(grab(raw, /id="window-symbol-window-1"[^>]*x1="[^"]+"[^>]*y2="[^"]+"/), grab(finished, /id="window-symbol-window-1"[^>]*x1="[^"]+"[^>]*y2="[^"]+"/));
  // raw carries canonical dimension metadata; finished does not render it
  assert.match(raw, /data-dimension-id="building-edge-1"[^>]*data-model-revision="S3-PARITY"/);
  assert.doesNotMatch(finished, /data-dimension-id="building-edge-1"/);
});

test("storey selection is identical across modes and preserves canonical parity", () => {
  const twoStorey = structuredClone(model);
  twoStorey.storeys.push({
    id: "first", name: "First Floor", elevation: 3000, height: 3000,
    rooms: [{ id: "bed", name: "Bedroom", x: 1000, y: 1000, width: 3000, depth: 3000 }],
    walls: [{ id: "wall-2", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 }, thickness: 200, height: 3000 }],
    openings: []
  });
  const geo2 = createAfriCAD2DGeometryEngine().generate(twoStorey);
  const revision = "S3-STOREY";
  const mh = modelHashOf({ ...twoStorey, revision }, revision);
  const doc = createAfriCADDrawingDocument({ model: { ...twoStorey, revision }, geometry: geo2, revision, modelHash: mh });
  const rawGround = renderer.render({ drawingDocument: doc, mode: "raw", storeyId: "ground" });
  const finGround = renderer.render({ drawingDocument: doc, mode: "finished", storeyId: "ground" });
  assert.match(rawGround, /data-storey="ground"/);
  assert.doesNotMatch(rawGround, /data-storey="first"/);
  assert.match(finGround, /data-storey="ground"/);
  assert.doesNotMatch(finGround, /data-storey="first"/);
  assert.equal((rawGround.match(/id="wall-wall-1-0"/g) || []).length, 1);
  assert.equal((finGround.match(/id="wall-wall-1-0"/g) || []).length, 1);
  assert.doesNotMatch(finGround, /wall-wall-2/);
  // selected-storey dimension scope matches canonical records
  assert.match(rawGround, /data-entity-id="wall-1"/);
  assert.doesNotMatch(rawGround, /data-entity-id="wall-2"/);
  assert.doesNotMatch(finGround, /data-dimension-id=/);
});

test("derives the canonical modelHash when no drawing document is supplied", () => {
  const revision = String(model.revision ?? "1");
  const modelHash = createHash("sha256").update(JSON.stringify({ ...model, revision })).digest("hex");
  const drawingDocument = createAfriCADDrawingDocument({ model, geometry, revision, modelHash });
  assert.equal(drawingDocument.modelHash, modelHash);
  assert.equal(renderer.render({ model, geometry }), renderer.render({ model, geometry, drawingDocument }));
});


const modelHashOf = (m, revision = m.revision ?? "1") =>
  createHash("sha256").update(JSON.stringify({ ...m, revision: String(revision) })).digest("hex");

test("rejects stale or mixed-revision drawing documents", () => {
  const goodHash = modelHashOf(model, "R9");
  const drawingDocument = createAfriCADDrawingDocument({ model, geometry, revision: "R9", modelHash: goodHash });
  const stale = { ...drawingDocument, modelHash: "f".repeat(64) };
  assert.throws(() => renderer.render({ model, geometry, drawingDocument: stale }), /AFRICAD_SVG_DRAWING_DOCUMENT_INVALID/);

  const mixed = { ...drawingDocument, revision: "R10" };
  assert.throws(() => renderer.render({ model, geometry, drawingDocument: mixed }), /AFRICAD_SVG_DRAWING_DOCUMENT_INVALID/);

  // revision override via mismatched model revision should reject
  const modelR10 = { ...model, revision: "R10" };
  assert.throws(() => renderer.render({ model: modelR10, geometry, drawingDocument }), /AFRICAD_SVG_DRAWING_DOCUMENT_INVALID/);
});

test("renders from a valid document-only drawing without model/geometry", () => {
  const revision = "DOC-ONLY-1";
  const modelHash = modelHashOf(model, revision);
  const drawingDocument = createAfriCADDrawingDocument({ model, geometry, revision, modelHash });
  const svg = renderer.render({ drawingDocument });
  assert.match(svg, /<svg /);
  assert.match(svg, /id="building-footprint"/);
  assert.match(svg, /Living Room/);
  // equivalent to supplying matching model/geometry
  assert.equal(svg, renderer.render({ model: { ...model, revision }, geometry, drawingDocument }));
});

test("rejects malformed drawing documents safely", () => {
  assert.throws(() => renderer.render({ drawingDocument: null }), /AFRICAD_SVG_RENDER_INPUT_INVALID|AFRICAD_SVG_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: {} }), /AFRICAD_SVG_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: { schema: "AfriCADDrawingDocument", schemaVersion: 1, units: "mm" } }), /AFRICAD_SVG_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: { schema: "AfriCADDrawingDocument", schemaVersion: 1, units: "mm", revision: "R1", modelHash: "z".repeat(64), site: {}, building: { footprint: [], dimensions: [] }, storeys: [] } }), /AFRICAD_SVG_DRAWING_DOCUMENT_INVALID/);
});

test("handles missing/blank/non-string revisions safely on generation path", () => {
  assert.throws(() => renderer.render({ model: { ...model, revision: "   " }, geometry }), /AFRICAD_SVG_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => renderer.render({ model: { ...model, revision: {} }, geometry }), /AFRICAD_SVG_DRAWING_DOCUMENT_INVALID/);
  // missing revision falls back to "1" deterministically
  const noRev = { ...model };
  delete noRev.revision;
  const svg = renderer.render({ model: noRev, geometry });
  const doc = createAfriCADDrawingDocument({ model: noRev, geometry, revision: "1", modelHash: modelHashOf(noRev, "1") });
  assert.equal(svg, renderer.render({ drawingDocument: doc }));
});
