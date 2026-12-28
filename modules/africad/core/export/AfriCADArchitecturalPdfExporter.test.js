import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import { createAfriCADArchitecturalPdfExporter } from "./AfriCADArchitecturalPdfExporter.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const modelHashOf = (model, revision = model.revision ?? "1") =>
  sha256(JSON.stringify({ ...model, revision: String(revision) }));

const model = {
  project: {
    id: "test-project",
    name: "AfriCAD Test House",
    jurisdiction: { country: "NG", state: "Lagos" }
  },
  site: { width: 20000, depth: 20000 },
  building: { width: 10000, depth: 8000, origin: { x: 1000, y: 2000 }, orientation: 0 },
  storeys: [{
    id: "ground",
    name: "Ground Floor",
    elevation: 0,
    height: 3000,
    rooms: [{ id: "room-1", name: "Living Room", x: 1000, y: 1000, width: 4000, depth: 3000 }],
    walls: [{
      id: "wall-1", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 },
      thickness: 200, height: 3000
    }],
    openings: [{
      id: "door-1", type: "door", wallId: "wall-1",
      offset: 1000, width: 900, height: 2100, sillHeight: 0
    }]
  }]
};

const geometry = createAfriCAD2DGeometryEngine().generate(model);
const exporter = createAfriCADArchitecturalPdfExporter();

test("exports a valid vector PDF architectural sheet", () => {
  const result = exporter.export({ model, geometry });
  const pdf = result.buffer.toString("binary");
  assert.ok(pdf.startsWith("%PDF-1.4"));
  assert.ok(pdf.includes("xref"));
  assert.ok(pdf.includes("%%EOF"));
  assert.ok(pdf.includes("AfriCAD Test House"));
  assert.ok(pdf.includes("Living Room"));
  assert.ok(pdf.includes("SCALE 1:100"));
  assert.ok(pdf.includes("Ground Floor"));
});

test("uses the supplied revision-bound drawing document for architectural geometry", () => {
  const drawingDocument = createAfriCADDrawingDocument({
    model, geometry, revision: "PDF-SHARED-R2", modelHash: modelHashOf(model, "PDF-SHARED-R2")
  });
  const shared = exporter.export({ model, geometry, drawingDocument });
  const documentOnly = exporter.export({ drawingDocument });
  const fallback = exporter.export({ model, geometry });
  assert.ok(shared.buffer.toString("binary").includes("Living Room"));
  assert.ok(documentOnly.buffer.toString("binary").includes("Living Room"));
  assert.ok(documentOnly.buffer.toString("binary").includes("REV: PDF-SHARED-R2"));
  assert.equal(documentOnly.storeyId, "ground");
  assert.equal(shared.storeyId, "ground");
  assert.ok(shared.buffer.toString("binary").includes("REV: PDF-SHARED-R2"));
  assert.ok(fallback.buffer.toString("binary").includes("REV: 1"));
  assert.throws(
    () => exporter.export({ model, geometry, drawingDocument: { schema: "Wrong", schemaVersion: 1, units: "mm", storeys: [] } }),
    /AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID/
  );
});

test("renders building and selected-storey dimensions from canonical drawing records", () => {
  const drawingDocument = createAfriCADDrawingDocument({
    model, geometry, revision: "PDF-DIMENSIONS-R1",
    modelHash: modelHashOf(model, "PDF-DIMENSIONS-R1")
  });
  const storeyDimensions = drawingDocument.storeys[0].dimensions;
  assert.ok(storeyDimensions.some(dimension => dimension.kind === "WALL_LENGTH"));
  assert.ok(storeyDimensions.some(dimension => dimension.kind === "ROOM_EDGE"));
  assert.ok(storeyDimensions.some(dimension => dimension.kind === "OPENING_WIDTH"));
  const expectedLabels = [
    ...drawingDocument.building.dimensions,
    ...storeyDimensions
  ].map(dimension => dimension.label);
  const pdf = exporter.export({ drawingDocument, mode: "raw" }).buffer.toString("binary");
  for (const label of expectedLabels) {
    assert.ok(pdf.includes(label), `missing canonical dimension label: ${label}`);
  }
});

test("finished PDF suppresses raw dimension labels/comments while preserving canonical geometry identity", () => {
  const drawingDocument = createAfriCADDrawingDocument({
    model, geometry, revision: "PDF-FINISH-R1",
    modelHash: modelHashOf(model, "PDF-FINISH-R1")
  });
  const raw = exporter.export({ drawingDocument, mode: "raw" }).buffer.toString("binary");
  const finished = exporter.export({ drawingDocument, mode: "finished" }).buffer.toString("binary");
  // both share canonical identity and key geometry labels/content
  for (const pdf of [raw, finished]) {
    assert.ok(pdf.includes("REV: PDF-FINISH-R1"));
    assert.ok(pdf.includes(`MODEL HASH: ${drawingDocument.modelHash}`));
    assert.ok(pdf.includes("Living Room"));
    assert.ok(pdf.includes("AfriCAD Test House"));
  }
  // raw exposes dimension metadata/comments and visible labels; finished does not
  assert.ok(raw.includes("% DIMENSION="));
  assert.ok(raw.includes("10.00 m"));
  assert.ok(!finished.includes("% DIMENSION="));
  assert.ok(!finished.includes("10.00 m"));
  // finished keeps clean room fill (white) and solid wall poche paint op
  assert.ok(finished.includes("0.58 0.65 0.72 RG 1 1 1 rg 0.7 w [4 3] 0 d"));
  assert.ok(finished.includes("0 G 0 g 0.7 w"));
});

test("supports A4, A3, A2 and A1 sheet sizes", () => {
  for (const pageSize of ["A4", "A3", "A2", "A1"]) {
    const scale = pageSize === "A4" ? 200 : 100;
    const result = exporter.export({ model, geometry, pageSize, scale });
    assert.ok(result.buffer.length > 500);
    assert.equal(result.pageSize, pageSize);
    assert.equal(result.scale, scale);
  }
});

test("preserves explicit scale and rejects drawings that do not fit", () => {
  assert.equal(exporter.export({ model, geometry, scale: 100 }).scale, 100);
  assert.throws(
    () => exporter.export({ model, geometry, pageSize: "A4", scale: 10 }),
    /AFRICAD_ARCH_PDF_SCALE_DOES_NOT_FIT/
  );
});

test("supports raw and finished drawing modes", () => {
  assert.equal(exporter.export({ model, geometry, mode: "raw" }).mode, "raw");
  assert.equal(exporter.export({ model, geometry, mode: "finished" }).mode, "finished");
});

test("renders half-wall and decorative partitions as distinct finished PDF presentation", () => {
  for (const [type, expected, forbidden] of [
    ["HALF_WALL_DEMARCATION", ["0 G 0 g 0.8 w [] 0 d", "B", "H=1.2 m"], ["[4 2] 0 d\n"]],
    ["DECORATIVE_PARTITION", ["0 G 1 1 1 rg 0.8 w [4 2] 0 d", "B", "H=2.4 m"], []]
  ]) {
    const source = structuredClone(model);
    source.storeys[0].partitions = [{
      id: "partition-1",
      type,
      roomA: "room-1",
      roomB: "dining",
      start: { x: 2000, y: 5000 },
      end: { x: 6000, y: 5000 },
      thickness: 100,
      height: type === "HALF_WALL_DEMARCATION" ? 1200 : 2400,
      material: "test"
    }];
    const result = exporter.export({
      model: source,
      geometry: createAfriCAD2DGeometryEngine().generate(source),
      mode: "finished"
    });
    const pdf = result.buffer.toString("binary");
    for (const token of expected) assert.ok(pdf.includes(token), `missing ${token} for ${type}`);
    for (const token of forbidden) assert.ok(!pdf.includes(token), `unexpected ${token} for ${type}`);
    assert.ok(pdf.includes("[] 0 d 0 G 0 g 0.7 w"));
  }
});

test("uses canonical revision and supplied generation date in the title block", () => {
  const result = exporter.export({
    model: { ...model, revision: "R7" },
    geometry,
    generatedAt: "2026-12-21T12:30:00.000Z"
  });
  const pdf = result.buffer.toString("binary");
  assert.ok(pdf.includes("REV: R7"));
  assert.ok(pdf.includes("DATE: 2026-12-21T12:30:00.000Z"));
  assert.ok(pdf.includes("AfriCAD Test House"));
  assert.ok(!pdf.includes("REV: 0"));
});

test("rejects invalid input, page sizes, scales and storeys", () => {
  assert.throws(() => exporter.export({}), /AFRICAD_ARCH_PDF_INPUT_INVALID/);
  assert.throws(() => exporter.export({ model, geometry, pageSize: "A0" }), /AFRICAD_ARCH_PDF_PAGE_SIZE_UNSUPPORTED/);
  assert.throws(() => exporter.export({ model, geometry, scale: 0 }), /AFRICAD_ARCH_PDF_SCALE_INVALID/);
  assert.throws(() => exporter.export({ model, geometry, storeyId: "missing" }), /AFRICAD_ARCH_PDF_STOREY_NOT_FOUND/);
});

test("derives the canonical modelHash when no drawing document is supplied", () => {
  const revision = "R7";
  const canonicalModel = { ...model, revision };
  const modelHash = modelHashOf(canonicalModel, revision);
  const drawingDocument = createAfriCADDrawingDocument({ model: canonicalModel, geometry, revision, modelHash });
  const generatedAt = "2026-12-21T12:30:00.000Z";
  assert.equal(
    exporter.export({ model: canonicalModel, geometry, generatedAt }).buffer.toString("binary"),
    exporter.export({ model: canonicalModel, geometry, drawingDocument, generatedAt }).buffer.toString("binary")
  );
});


test("rejects stale or mixed-revision drawing documents", () => {
  const goodHash = modelHashOf(model, "R8");
  const drawingDocument = createAfriCADDrawingDocument({ model, geometry, revision: "R8", modelHash: goodHash });
  assert.throws(() => exporter.export({ model, geometry, drawingDocument: { ...drawingDocument, modelHash: "e".repeat(64) } }), /AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => exporter.export({ model, geometry, drawingDocument: { ...drawingDocument, revision: "R9" } }), /AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID/);
  // model revision mismatch rejects
  assert.throws(() => exporter.export({ model: { ...model, revision: "R9" }, geometry, drawingDocument }), /AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID/);
});

test("accepts PDF revision override only when it matches document/model canonical hash", () => {
  // Model R1, caller requests revision R2: must generate canonical R2 doc and NOT relabel R1 doc.
  const r2 = exporter.export({ model, geometry, revision: "R2", generatedAt: "2026-01-01T00:00:00.000Z" });
  const canonicalR2Doc = createAfriCADDrawingDocument({
    model: { ...model, revision: "R2" }, geometry, revision: "R2", modelHash: modelHashOf({ ...model, revision: "R2" }, "R2")
  });
  const fromDoc = exporter.export({ model: { ...model, revision: "R2" }, geometry, drawingDocument: canonicalR2Doc, revision: "R2", generatedAt: "2026-01-01T00:00:00.000Z" });
  assert.equal(r2.buffer.toString("binary"), fromDoc.buffer.toString("binary"));

  // Stale R1 document must NOT be accepted just because caller asked for R2
  const staleR1Doc = createAfriCADDrawingDocument({ model, geometry, revision: "R1", modelHash: modelHashOf(model, "R1") });
  assert.throws(() => exporter.export({ model, geometry, drawingDocument: staleR1Doc, revision: "R2" }), /AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID/);
});

test("rejects malformed drawing documents safely", () => {
  assert.throws(() => exporter.export({ drawingDocument: {} }), /AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => exporter.export({ drawingDocument: { schema: "AfriCADDrawingDocument" } }), /AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => exporter.export({ drawingDocument: { schema: "AfriCADDrawingDocument", schemaVersion: 1, units: "mm", revision: "R1", modelHash: "ZZ".repeat(32), site: {width:1,depth:1}, building: { footprint: [{x:0,y:0},{x:1,y:0},{x:1,y:1}], dimensions: [] }, storeys: [] } }), /AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID/);
});

test("handles missing/blank/non-string revisions safely on generation path", () => {
  assert.throws(() => exporter.export({ model: { ...model, revision: " " }, geometry }), /AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => exporter.export({ model: { ...model, revision: [] }, geometry }), /AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID/);
  const noRev = { ...model }; delete noRev.revision;
  const out = exporter.export({ model: noRev, geometry, generatedAt: "2026-01-01T00:00:00.000Z" });
  const doc = createAfriCADDrawingDocument({ model: noRev, geometry, revision: "1", modelHash: modelHashOf(noRev, "1") });
  const fromDoc = exporter.export({ model: noRev, geometry, drawingDocument: doc, revision: "1", generatedAt: "2026-01-01T00:00:00.000Z" });
  assert.equal(out.buffer.toString("binary"), fromDoc.buffer.toString("binary"));
});
