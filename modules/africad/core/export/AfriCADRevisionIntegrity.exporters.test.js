import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import { createAfriCAD2DSvgRenderer } from "../rendering/AfriCAD2DSvgRenderer.js";
import { createAfriCADArchitecturalPdfExporter } from "./AfriCADArchitecturalPdfExporter.js";
import { exportAfriCADToDxf } from "./AfriCADDxfExporter.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const modelHashOf = (model, revision = model.revision ?? "1") =>
  sha256(JSON.stringify({ ...model, revision: String(revision) }));

const make = () => {
  const model = createAfriCADBuildingModel({
    project: { id: "consistency", name: "Consistency House" },
    site: { width: 20000, depth: 20000 },
    building: { width: 10000, depth: 8000, origin: { x: 1000, y: 2000 }, orientation: 0 },
    revision: "R5",
    storeys: [{
      id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
      rooms: [{ id: "living", name: "Living Room", x: 1000, y: 1000, width: 4000, depth: 3000 }],
      walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 }, thickness: 200, height: 3000 }],
      openings: [{ id: "door-1", type: "door", wallId: "wall-1", offset: 1000, width: 900, height: 2100, sillHeight: 0 }]
    }]
  });
  const geometry = createAfriCAD2DGeometryEngine().generate(model);
  return { model, geometry };
};

test("all three exporters derive identical hash for identical canonical model/revision inputs", () => {
  const { model, geometry } = make();
  const revision = "R5";
  const modelHash = modelHashOf(model, revision);
  const drawingDocument = createAfriCADDrawingDocument({ model, geometry, revision, modelHash });

  const svg = createAfriCAD2DSvgRenderer().render({ model: { ...model, revision }, geometry, viewRotation: 0 });
  const svgFromDoc = createAfriCAD2DSvgRenderer().render({ drawingDocument });
  assert.equal(svg, svgFromDoc);

  const pdf = createAfriCADArchitecturalPdfExporter().export({ model, geometry, revision, generatedAt: "2026-01-01T00:00:00.000Z" }).buffer.toString("binary");
  const pdfFromDoc = createAfriCADArchitecturalPdfExporter().export({ model, geometry, drawingDocument, revision, generatedAt: "2026-01-01T00:00:00.000Z" }).buffer.toString("binary");
  assert.equal(pdf, pdfFromDoc);

  const dxf = exportAfriCADToDxf({ model, geometry });
  const dxfFromDoc = exportAfriCADToDxf({ drawingDocument });
  assert.equal(dxf, dxfFromDoc);

  // Cross-check: exporters produce same output as the shared canonical drawing doc (same hash/revision source)
  assert.equal(drawingDocument.modelHash, modelHash);
  assert.equal(drawingDocument.revision, revision);
});

test("all three exporters reject stale hash / mixed revision supplied docs", () => {
  const { model, geometry } = make();
  const good = createAfriCADDrawingDocument({ model, geometry, revision: "R5", modelHash: modelHashOf(model, "R5") });
  const stale = { ...good, modelHash: "0".repeat(64) };
  const mixed = { ...good, revision: "R6" };

  for (const bad of [stale, mixed]) {
    assert.throws(() => createAfriCAD2DSvgRenderer().render({ model, geometry, drawingDocument: bad }), /AFRICAD_SVG_DRAWING_DOCUMENT_INVALID/);
    assert.throws(() => createAfriCADArchitecturalPdfExporter().export({ model, geometry, drawingDocument: bad }), /AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID/);
    assert.throws(() => exportAfriCADToDxf({ model, geometry, drawingDocument: bad }), /AFRICAD_DXF_DRAWING_DOCUMENT_INVALID/);
  }
});

test("PDF override equivalence: override generates canonical R6, stale R5 doc rejected for R6", () => {
  const { model, geometry } = make();
  const staleR5 = createAfriCADDrawingDocument({ model, geometry, revision: "R5", modelHash: modelHashOf(model, "R5") });
  // override to R6 with no doc -> canonical
  const pdfR6 = createAfriCADArchitecturalPdfExporter().export({ model, geometry, revision: "R6", generatedAt: "2026-01-01T00:00:00.000Z" }).buffer.toString("binary");
  const docR6 = createAfriCADDrawingDocument({ model: { ...model, revision: "R6" }, geometry, revision: "R6", modelHash: modelHashOf({ ...model, revision: "R6" }, "R6") });
  const pdfR6FromDoc = createAfriCADArchitecturalPdfExporter().export({ model, geometry, drawingDocument: docR6, revision: "R6", generatedAt: "2026-01-01T00:00:00.000Z" }).buffer.toString("binary");
  assert.equal(pdfR6, pdfR6FromDoc);
  // stale R5 doc cannot be relabeled as R6
  assert.throws(() => createAfriCADArchitecturalPdfExporter().export({ model, geometry, drawingDocument: staleR5, revision: "R6" }), /AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID/);
});
