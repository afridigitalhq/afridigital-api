import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADRoofPlanSvgRenderer } from "./AfriCADRoofPlanSvgRenderer.js";

const drawingDocument = {
  schema: "AfriCADDrawingDocument",
  schemaVersion: 1,
  revision: "7",
  modelHash: "a".repeat(64),
  site: { width: 20000, depth: 20000 },
  building: {
    footprint: [
      { x: 3000, y: 3000 }, { x: 13000, y: 3000 },
      { x: 13000, y: 11000 }, { x: 3000, y: 11000 }
    ],
    dimensions: [
      {
        id: "building-edge-1", kind: "BUILDING_EDGE", entityId: "building",
        witnessStart: { x: 3000, y: 3000 }, witnessEnd: { x: 13000, y: 3000 },
        start: { x: 3000, y: 2500 }, end: { x: 13000, y: 2500 },
        labelAnchor: { x: 8000, y: 2500 }, lengthMm: 10000, label: "10.00 m"
      },
      {
        id: "building-edge-2", kind: "BUILDING_EDGE", entityId: "building",
        witnessStart: { x: 13000, y: 3000 }, witnessEnd: { x: 13000, y: 11000 },
        start: { x: 13500, y: 3000 }, end: { x: 13500, y: 11000 },
        labelAnchor: { x: 13500, y: 7000 }, lengthMm: 8000, label: "8.00 m"
      },
      {
        id: "building-edge-3", kind: "BUILDING_EDGE", entityId: "building",
        witnessStart: { x: 13000, y: 11000 }, witnessEnd: { x: 3000, y: 11000 },
        start: { x: 13000, y: 11500 }, end: { x: 3000, y: 11500 },
        labelAnchor: { x: 8000, y: 11500 }, lengthMm: 10000, label: "10.00 m"
      },
      {
        id: "building-edge-4", kind: "BUILDING_EDGE", entityId: "building",
        witnessStart: { x: 3000, y: 11000 }, witnessEnd: { x: 3000, y: 3000 },
        start: { x: 2500, y: 11000 }, end: { x: 2500, y: 3000 },
        labelAnchor: { x: 2500, y: 7000 }, lengthMm: 8000, label: "8.00 m"
      },
      {
        id: "site-clearance-west", kind: "SITE_CLEARANCE", entityId: "building", side: "west",
        witnessStart: { x: 0, y: 3000 }, witnessEnd: { x: 3000, y: 3000 },
        start: { x: 0, y: 2650 }, end: { x: 3000, y: 2650 },
        labelAnchor: { x: 1500, y: 2650 }, lengthMm: 3000, label: "3.00 m"
      }
    ]
  },
  roof: {
    type: "gable",
    pitch: 25,
    faces: [
      [{ x: 3000, y: 3000, z: 3000 }, { x: 13000, y: 3000, z: 3000 }, { x: 13000, y: 7000, z: 5000 }, { x: 3000, y: 7000, z: 5000 }],
      [{ x: 3000, y: 7000, z: 5000 }, { x: 13000, y: 7000, z: 5000 }, { x: 13000, y: 11000, z: 3000 }, { x: 3000, y: 11000, z: 3000 }]
    ]
  }
};

test("renders roof faces from the revision-bound drawing document", () => {
  const svg = createAfriCADRoofPlanSvgRenderer().render({ drawingDocument });
  assert.match(svg, /^<svg xmlns=/);
  assert.match(svg, /data-drawing="roof-plan"/);
  assert.match(svg, /data-revision="7"/);
  assert.match(svg, new RegExp(`data-model-hash="${"a".repeat(64)}"`));
  assert.match(svg, /data-roof-type="gable"/);
  assert.match(svg, /data-roof-pitch="25"/);
  assert.match(svg, /id="roof-face-1"/);
  assert.match(svg, /id="roof-face-2"/);
  assert.match(svg, /id="roof-building-footprint"/);
});

test("projects roof faces onto plan coordinates regardless of vertex elevation", () => {
  const renderer = createAfriCADRoofPlanSvgRenderer();
  const low = renderer.render({ drawingDocument });
  const elevated = structuredClone(drawingDocument);
  elevated.roof.faces = elevated.roof.faces.map(face =>
    face.map(point => ({ ...point, z: point.z + 9000 }))
  );
  assert.equal(renderer.render({ drawingDocument: elevated }), low);
});

test("renders footprint dimensions only in raw roof-plan mode", () => {
  const renderer = createAfriCADRoofPlanSvgRenderer();
  const raw = renderer.render({ drawingDocument, mode: "raw" });
  const finished = renderer.render({ drawingDocument, mode: "finished" });
  assert.match(raw, /data-mode="raw"/);
  assert.match(raw, /data-layer="A-DIMS"/);
  assert.match(raw, /10\.00 m/);
  assert.match(raw, /8\.00 m/);
  assert.match(finished, /data-mode="finished"/);
  assert.doesNotMatch(finished, /data-layer="A-DIMS"/);
  assert.match(raw, /data-revision="7"/);
  assert.match(finished, /data-revision="7"/);
  assert.match(raw, /data-model-hash="a{64}"/);
  assert.match(finished, /data-model-hash="a{64}"/);
  assert.match(raw, /id="roof-face-1"/);
  assert.match(finished, /id="roof-face-1"/);
});

test("raw roof-plan footprint dimensions consume canonical BUILDING_EDGE records authoritatively", () => {
  const custom = structuredClone(drawingDocument);
  custom.revision = "9";
  custom.modelHash = "b".repeat(64);
  // Only BUILDING_EDGE records should be rendered; labels/coords must come from records, not footprint math.
  custom.building.dimensions = [
    {
      id: "building-edge-1", kind: "BUILDING_EDGE", entityId: "building",
      witnessStart: { x: 3000, y: 3000 }, witnessEnd: { x: 13000, y: 3000 },
      start: { x: 3000, y: 2500 }, end: { x: 13000, y: 2500 },
      labelAnchor: { x: 8000, y: 2500 }, lengthMm: 9999, label: "CUSTOM-A"
    },
    {
      id: "building-edge-2", kind: "BUILDING_EDGE", entityId: "building",
      witnessStart: { x: 13000, y: 3000 }, witnessEnd: { x: 13000, y: 11000 },
      start: { x: 13500, y: 3000 }, end: { x: 13500, y: 11000 },
      labelAnchor: { x: 13500, y: 7000 }, lengthMm: 8888, label: "CUSTOM-B"
    },
    {
      id: "building-edge-3", kind: "BUILDING_EDGE", entityId: "building",
      witnessStart: { x: 13000, y: 11000 }, witnessEnd: { x: 3000, y: 11000 },
      start: { x: 13000, y: 11500 }, end: { x: 3000, y: 11500 },
      labelAnchor: { x: 8000, y: 11500 }, lengthMm: 10000, label: "CUSTOM-C"
    },
    {
      id: "building-edge-4", kind: "BUILDING_EDGE", entityId: "building",
      witnessStart: { x: 3000, y: 11000 }, witnessEnd: { x: 3000, y: 3000 },
      start: { x: 2500, y: 11000 }, end: { x: 2500, y: 3000 },
      labelAnchor: { x: 2500, y: 7000 }, lengthMm: 8000, label: "CUSTOM-D"
    },
    {
      id: "site-clearance-west", kind: "SITE_CLEARANCE", entityId: "building", side: "west",
      witnessStart: { x: 0, y: 3000 }, witnessEnd: { x: 3000, y: 3000 },
      start: { x: 0, y: 2650 }, end: { x: 3000, y: 2650 },
      labelAnchor: { x: 1500, y: 2650 }, lengthMm: 3000, label: "3.00 m"
    }
  ];
  const svg = createAfriCADRoofPlanSvgRenderer().render({ drawingDocument: custom, mode: "raw" });
  assert.match(svg, /data-revision="9"/);
  assert.match(svg, new RegExp(`data-model-hash="${"b".repeat(64)}"`));
  assert.match(svg, /CUSTOM-A/);
  assert.match(svg, /CUSTOM-B/);
  assert.match(svg, /CUSTOM-C/);
  assert.match(svg, /CUSTOM-D/);
  assert.doesNotMatch(svg, />10\.00 m</);
  assert.doesNotMatch(svg, />8\.00 m</);
  assert.doesNotMatch(svg, /3\.00 m/); // non-BUILDING_EDGE must not be rendered
  // witness/offset coordinates come from supplied records (2500mm y => sy maps to 925 in 1000px canvas)
  assert.match(svg, /x1="200" y1="925" x2="700" y2="925"/);
});

test("raw roof-plan uses canonical BUILDING_EDGE records for rotated footprint geometry", () => {
  const rotated = structuredClone(drawingDocument);
  rotated.revision = "11";
  rotated.modelHash = "c".repeat(64);
  // Diamond footprint (rotated) but dimensions are authoritative canonical records.
  rotated.building.footprint = [
    { x: 8000, y: 3000 }, { x: 13000, y: 7000 },
    { x: 8000, y: 11000 }, { x: 3000, y: 7000 }
  ];
  rotated.building.dimensions = [
    {
      id: "building-edge-1", kind: "BUILDING_EDGE", entityId: "building",
      witnessStart: { x: 8000, y: 3000 }, witnessEnd: { x: 13000, y: 7000 },
      start: { x: 8353.5534, y: 2646.4466 }, end: { x: 13353.5534, y: 6646.4466 },
      labelAnchor: { x: 10853.5534, y: 4646.4466 }, lengthMm: 6403.124, label: "ROT-A"
    },
    {
      id: "building-edge-2", kind: "BUILDING_EDGE", entityId: "building",
      witnessStart: { x: 13000, y: 7000 }, witnessEnd: { x: 8000, y: 11000 },
      start: { x: 13353.5534, y: 7353.5534 }, end: { x: 8353.5534, y: 11353.5534 },
      labelAnchor: { x: 10853.5534, y: 9353.5534 }, lengthMm: 6403.124, label: "ROT-B"
    },
    {
      id: "building-edge-3", kind: "BUILDING_EDGE", entityId: "building",
      witnessStart: { x: 8000, y: 11000 }, witnessEnd: { x: 3000, y: 7000 },
      start: { x: 7646.4466, y: 11353.5534 }, end: { x: 2646.4466, y: 7353.5534 },
      labelAnchor: { x: 5146.4466, y: 9353.5534 }, lengthMm: 6403.124, label: "ROT-C"
    },
    {
      id: "building-edge-4", kind: "BUILDING_EDGE", entityId: "building",
      witnessStart: { x: 3000, y: 7000 }, witnessEnd: { x: 8000, y: 3000 },
      start: { x: 2646.4466, y: 6646.4466 }, end: { x: 7646.4466, y: 2646.4466 },
      labelAnchor: { x: 5146.4466, y: 4646.4466 }, lengthMm: 6403.124, label: "ROT-D"
    }
  ];
  const svg = createAfriCADRoofPlanSvgRenderer().render({ drawingDocument: rotated, mode: "raw" });
  assert.match(svg, /data-revision="11"/);
  assert.match(svg, /ROT-A/);
  assert.match(svg, /ROT-B/);
  assert.match(svg, /ROT-C/);
  assert.match(svg, /ROT-D/);
  assert.doesNotMatch(svg, />6\.40 m</);
  // uses the supplied record coordinates, not recomputed footprint edge math
  assert.match(svg, /x1="467\.6777" y1="917\.6777" x2="717\.6777" y2="717\.6777"/);
});

test("rejects missing roof geometry instead of fabricating a roof plan", () => {
  assert.throws(
    () => createAfriCADRoofPlanSvgRenderer().render({
      drawingDocument: { ...drawingDocument, roof: null }
    }),
    /AFRICAD_ROOF_PLAN_GEOMETRY_UNAVAILABLE/
  );
});

test("requires a non-blank revision and canonical lowercase SHA-256 modelHash before rendering", () => {
  const renderer = createAfriCADRoofPlanSvgRenderer();
  for (const revision of [undefined, null, "", "   ", 7]) {
    for (const mode of ["finished", "raw"]) {
      assert.throws(
        () => renderer.render({ drawingDocument: { ...drawingDocument, revision }, mode }),
        /AFRICAD_ROOF_PLAN_REVISION_REQUIRED/
      );
    }
  }
  for (const modelHash of [undefined, null, "", "   ", "short", "A".repeat(64), 123]) {
    for (const mode of ["finished", "raw"]) {
      assert.throws(
        () => renderer.render({ drawingDocument: { ...drawingDocument, modelHash }, mode }),
        /AFRICAD_ROOF_PLAN_MODEL_HASH_INVALID/
      );
    }
  }
  assert.throws(
    () => renderer.render({ drawingDocument: { ...drawingDocument, revision: "", roof: null } }),
    /AFRICAD_ROOF_PLAN_REVISION_REQUIRED/
  );
  assert.throws(
    () => renderer.render({ drawingDocument: { ...drawingDocument, modelHash: null, roof: null } }),
    /AFRICAD_ROOF_PLAN_MODEL_HASH_INVALID/
  );
});

test("rejects missing, empty, insufficient, or malformed BUILDING_EDGE dimensions in raw mode", () => {
  const renderer = createAfriCADRoofPlanSvgRenderer();
  const missing = structuredClone(drawingDocument);
  delete missing.building.dimensions;
  const [edge1, edge2, clearance] = drawingDocument.building.dimensions;
  const edge3 = {
    id: "building-edge-3", kind: "BUILDING_EDGE", entityId: "building",
    witnessStart: { x: 13000, y: 11000 }, witnessEnd: { x: 3000, y: 11000 },
    start: { x: 13000, y: 11500 }, end: { x: 3000, y: 11500 },
    labelAnchor: { x: 8000, y: 11500 }, lengthMm: 10000, label: "10.00 m"
  };
  const edge4 = {
    id: "building-edge-4", kind: "BUILDING_EDGE", entityId: "building",
    witnessStart: { x: 3000, y: 11000 }, witnessEnd: { x: 3000, y: 3000 },
    start: { x: 2500, y: 11000 }, end: { x: 2500, y: 3000 },
    labelAnchor: { x: 2500, y: 7000 }, lengthMm: 8000, label: "8.00 m"
  };
  const invalidSets = [
    missing,
    { ...drawingDocument, building: { ...drawingDocument.building, dimensions: null } },
    { ...drawingDocument, building: { ...drawingDocument.building, dimensions: [] } },
    { ...drawingDocument, building: { ...drawingDocument.building, dimensions: [clearance] } },
    { ...drawingDocument, building: { ...drawingDocument.building, dimensions: [edge1] } },
    { ...drawingDocument, building: { ...drawingDocument.building, dimensions: [edge1, edge2, edge3, null] } }
  ];
  for (const bad of invalidSets) {
    assert.throws(
      () => renderer.render({ drawingDocument: bad, mode: "raw" }),
      /AFRICAD_ROOF_PLAN_DIMENSIONS_INVALID/
    );
  }
  const nonFinite = structuredClone(drawingDocument);
  nonFinite.building.dimensions = [structuredClone(edge1), structuredClone(edge2), edge3, edge4];
  nonFinite.building.dimensions[0].start = { x: Number.NaN, y: 2500 };
  assert.throws(
    () => renderer.render({ drawingDocument: nonFinite, mode: "raw" }),
    /AFRICAD_ROOF_PLAN_DIMENSION_INVALID/
  );
  const missingPoint = structuredClone(drawingDocument);
  missingPoint.building.dimensions = [structuredClone(edge1), structuredClone(edge2), edge3, edge4];
  delete missingPoint.building.dimensions[1].labelAnchor;
  assert.throws(
    () => renderer.render({ drawingDocument: missingPoint, mode: "raw" }),
    /AFRICAD_ROOF_PLAN_DIMENSION_INVALID/
  );
  assert.match(renderer.render({ drawingDocument: missing, mode: "finished" }), /data-mode="finished"/);
});

test("rejects empty and whitespace-only dimension labels without altering authoritative labels", () => {
  const renderer = createAfriCADRoofPlanSvgRenderer();
  const edge3 = {
    id: "building-edge-3", kind: "BUILDING_EDGE", entityId: "building",
    witnessStart: { x: 13000, y: 11000 }, witnessEnd: { x: 3000, y: 11000 },
    start: { x: 13000, y: 11500 }, end: { x: 3000, y: 11500 },
    labelAnchor: { x: 8000, y: 11500 }, lengthMm: 10000, label: "10.00 m"
  };
  const edge4 = {
    id: "building-edge-4", kind: "BUILDING_EDGE", entityId: "building",
    witnessStart: { x: 3000, y: 11000 }, witnessEnd: { x: 3000, y: 3000 },
    start: { x: 2500, y: 11000 }, end: { x: 2500, y: 3000 },
    labelAnchor: { x: 2500, y: 7000 }, lengthMm: 8000, label: "8.00 m"
  };
  for (const label of ["", "   ", "\t\n "]) {
    const blank = structuredClone(drawingDocument);
    blank.building.dimensions = [structuredClone(drawingDocument.building.dimensions[0]), structuredClone(drawingDocument.building.dimensions[1]), structuredClone(edge3), structuredClone(edge4)];
    blank.building.dimensions[1].label = label;
    assert.throws(
      () => renderer.render({ drawingDocument: blank, mode: "raw" }),
      /AFRICAD_ROOF_PLAN_DIMENSION_INVALID/
    );
    assert.match(renderer.render({ drawingDocument: blank, mode: "finished" }), /data-mode="finished"/);
  }
  const padded = structuredClone(drawingDocument);
  padded.building.dimensions = [structuredClone(drawingDocument.building.dimensions[0]), structuredClone(drawingDocument.building.dimensions[1]), structuredClone(edge3), structuredClone(edge4)];
  padded.building.dimensions[0].label = "  CUSTOM  ";
  assert.match(renderer.render({ drawingDocument: padded, mode: "raw" }), />  CUSTOM  </);
});


test("raw roof-plan rejects null/malformed records, duplicates, wrong count, and extra non-edge records mixed incorrectly", () => {
  const renderer = createAfriCADRoofPlanSvgRenderer();
  const base = structuredClone(drawingDocument);
  const [e1,e2,e3,e4] = [
    { id:"building-edge-1", kind:"BUILDING_EDGE", entityId:"building", witnessStart:{x:3000,y:3000}, witnessEnd:{x:13000,y:3000}, start:{x:3000,y:2500}, end:{x:13000,y:2500}, labelAnchor:{x:8000,y:2500}, lengthMm:10000, label:"10.00 m" },
    { id:"building-edge-2", kind:"BUILDING_EDGE", entityId:"building", witnessStart:{x:13000,y:3000}, witnessEnd:{x:13000,y:11000}, start:{x:13500,y:3000}, end:{x:13500,y:11000}, labelAnchor:{x:13500,y:7000}, lengthMm:8000, label:"8.00 m" },
    { id:"building-edge-3", kind:"BUILDING_EDGE", entityId:"building", witnessStart:{x:13000,y:11000}, witnessEnd:{x:3000,y:11000}, start:{x:13000,y:11500}, end:{x:3000,y:11500}, labelAnchor:{x:8000,y:11500}, lengthMm:10000, label:"10.00 m" },
    { id:"building-edge-4", kind:"BUILDING_EDGE", entityId:"building", witnessStart:{x:3000,y:11000}, witnessEnd:{x:3000,y:3000}, start:{x:2500,y:11000}, end:{x:2500,y:3000}, labelAnchor:{x:2500,y:7000}, lengthMm:8000, label:"8.00 m" },
  ];
  const cases = [
    { name: "null record", dimensions: [e1, e2, e3, null] },
    { name: "malformed record", dimensions: [e1, e2, e3, { kind: "BUILDING_EDGE" }] },
    { name: "duplicate edge geometry", dimensions: [e1, e2, e3, { ...e4, id:"building-edge-4b", witnessStart:{x:3000,y:3000}, witnessEnd:{x:13000,y:3000}, start:{x:3000,y:2400}, end:{x:13000,y:2400}, labelAnchor:{x:8000,y:2400} }] },
    { name: "duplicate edge id", dimensions: [e1, e2, e3, { ...e4, id:"building-edge-1" }] },
    { name: "only 3 edges", dimensions: [e1, e2, e3] },
    { name: "5 edges", dimensions: [e1, e2, e3, e4, { ...e4, id:"building-edge-5", witnessStart:{x:1,y:1}, witnessEnd:{x:2,y:2}, start:{x:1,y:0}, end:{x:2,y:0}, labelAnchor:{x:1.5,y:0} }] },
  ];
  for (const c of cases) {
    const doc = structuredClone(base);
    doc.building.dimensions = c.dimensions;
    assert.throws(() => renderer.render({ drawingDocument: doc, mode: "raw" }), /AFRICAD_ROOF_PLAN_DIMENSION_INVALID|AFRICAD_ROOF_PLAN_DIMENSIONS_INVALID/, c.name);
  }
  // valid 4 edges plus a non-edge record is allowed (SITE_CLEARANCE exists in canonical docs)
  const ok = structuredClone(base);
  ok.building.dimensions = [e1, e2, e3, e4, { id:"site-clearance-west", kind:"SITE_CLEARANCE", entityId:"building", side:"west", witnessStart:{x:0,y:3000}, witnessEnd:{x:3000,y:3000}, start:{x:0,y:2650}, end:{x:3000,y:2650}, labelAnchor:{x:1500,y:2650}, lengthMm:3000, label:"3.00 m" }];
  const svg = renderer.render({ drawingDocument: ok, mode: "raw" });
  assert.match(svg, /10\.00 m/);
  assert.doesNotMatch(svg, /3\.00 m/);
});

test("raw roof-plan escapes HTML-sensitive labels and preserves authoritative coordinates for a genuinely rotated roof/footprint", () => {
  const renderer = createAfriCADRoofPlanSvgRenderer();
  const rotated = structuredClone(drawingDocument);
  rotated.building.footprint = [
    { x: 8000, y: 2000 }, { x: 14000, y: 8000 },
    { x: 8000, y: 14000 }, { x: 2000, y: 8000 }
  ];
  rotated.building.dimensions = [
    { id:"building-edge-1", kind:"BUILDING_EDGE", entityId:"building", witnessStart:{x:8000,y:2000}, witnessEnd:{x:14000,y:8000}, start:{x:8353.5534,y:1646.4466}, end:{x:14353.5534,y:7646.4466}, labelAnchor:{x:11353.5534,y:4646.4466}, lengthMm:8485.281, label:"A <B> & \"C\" 'D'" },
    { id:"building-edge-2", kind:"BUILDING_EDGE", entityId:"building", witnessStart:{x:14000,y:8000}, witnessEnd:{x:8000,y:14000}, start:{x:14353.5534,y:8353.5534}, end:{x:8353.5534,y:14353.5534}, labelAnchor:{x:11353.5534,y:11353.5534}, lengthMm:8485.281, label:"ROT-2" },
    { id:"building-edge-3", kind:"BUILDING_EDGE", entityId:"building", witnessStart:{x:8000,y:14000}, witnessEnd:{x:2000,y:8000}, start:{x:7646.4466,y:14353.5534}, end:{x:1646.4466,y:8353.5534}, labelAnchor:{x:4646.4466,y:11353.5534}, lengthMm:8485.281, label:"ROT-3" },
    { id:"building-edge-4", kind:"BUILDING_EDGE", entityId:"building", witnessStart:{x:2000,y:8000}, witnessEnd:{x:8000,y:2000}, start:{x:1646.4466,y:7646.4466}, end:{x:7646.4466,y:1646.4466}, labelAnchor:{x:4646.4466,y:4646.4466}, lengthMm:8485.281, label:"ROT-4" },
  ];
  const svg = renderer.render({ drawingDocument: rotated, mode: "raw" });
  assert.match(svg, /A &lt;B&gt; &amp; &quot;C&quot; &apos;D&apos;/);
  assert.doesNotMatch(svg, /A <B>/);
  // authoritative rotated record coords rendered (edge 1 start/end)
  assert.match(svg, /x1="467\.6777" y1="967\.6777" x2="767\.6777" y2="667\.6777"/);
  assert.match(svg, /data-mode="raw"/);
});
