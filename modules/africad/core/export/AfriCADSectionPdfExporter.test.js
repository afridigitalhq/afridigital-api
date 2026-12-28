import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import { sectionSheetOrder as legacySectionSheetOrder } from "../drawing/AfriCADDrawingRegister.js";
import { sectionSheetOrder } from "../drawing/AfriCADSectionDrawingRegister.js";
import { createAfriCADSectionPdfExporter } from "./AfriCADSectionPdfExporter.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const modelHashOf = (model, revision = model.revision ?? "1") =>
  sha256(JSON.stringify({ ...model, revision: String(revision) }));
const geometry2D = createAfriCAD2DGeometryEngine();
const geometry3D = createAfriCAD3DGeometryEngine();
const exporter = createAfriCADSectionPdfExporter();

const baseModel = () => ({
  project: {
    id: "section-pdf",
    name: "Section PDF House",
    clientName: "A. Client",
    jurisdiction: { country: "NG", state: "Lagos" }
  },
  site: { width: 30000, depth: 25000 },
  building: { width: 12000, depth: 9000, origin: { x: 3000, y: 3000 }, orientation: 0 },
  storeys: [{
    id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
    rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500, type: "livingRoom" }],
    walls: [
      { id: "perimeter-north", start: { x: 0, y: 0 }, end: { x: 12000, y: 0 }, thickness: 200, height: 3000 },
      { id: "perimeter-south", start: { x: 0, y: 9000 }, end: { x: 12000, y: 9000 }, thickness: 200, height: 3000 },
      { id: "perimeter-west", start: { x: 0, y: 0 }, end: { x: 0, y: 9000 }, thickness: 200, height: 3000 },
      { id: "perimeter-east", start: { x: 12000, y: 0 }, end: { x: 12000, y: 9000 }, thickness: 200, height: 3000 }
    ],
    openings: [
      { id: "front-door", type: "door", wallId: "perimeter-north", offset: 1200, width: 900, height: 2100 },
      { id: "front-window", type: "window", wallId: "perimeter-north", offset: 5000, width: 1800, height: 1200, sillHeight: 900 }
    ],
    partitions: []
  }],
  sections: [
    { id: "S-01", name: "Section A-A", storeyId: "ground", cut: { start: { x: 9000, y: 1000 }, end: { x: 9000, y: 13000 } }, viewDirection: "LEFT" },
    { id: "S-02", name: "Section B-B", storeyId: "ground", cut: { start: { x: 4000, y: 1000 }, end: { x: 4000, y: 13000 } }, viewDirection: "LEFT" }
  ],
  roof: { type: "flat" }
});

const makeDoc = (revision = "3") => {
  const model = createAfriCADBuildingModel(baseModel());
  return createAfriCADDrawingDocument({
    model,
    geometry: geometry2D.generate(model),
    geometry3D: geometry3D.generate(model),
    revision,
    modelHash: modelHashOf(model, revision)
  });
};

const pdfText = buffer => [...buffer.toString("latin1").matchAll(/\(([^()]*)\) Tj/g)]
  .map(match => match[1].replace(/\\\(/g, "(").replace(/\\\)/g, ")").replace(/\\\\/g, "\\"))
  .join(" ");

test("orders all 2D Raw sections before all 2D Finished sections", () => {
  const drawingDocument = makeDoc("4");
  const built = exporter.renderPackage({ drawingDocument, scale: 100, clientName: "A. Client" });
  const expected = sectionSheetOrder(["S-01", "S-02"]);

  assert.deepEqual([...built.order], [
    "2D_RAW:S-01", "2D_RAW:S-02", "2D_FINISHED:S-01", "2D_FINISHED:S-02"
  ]);
  assert.deepEqual([...built.order], expected);
  assert.deepEqual([...built.order], legacySectionSheetOrder(["S-01", "S-02"]));
  assert.equal(built.pageCount, 4);
  assert.equal(built.streams.length, 4);
  assert.equal(built.revision, "4");
  assert.equal(built.modelHash, drawingDocument.modelHash);
  assert.ok(built.pages.every(page => page.revision === "4" && page.modelHash === drawingDocument.modelHash));
});

test("section sheets carry client, drawing number, revision, scale and legend", () => {
  const drawingDocument = makeDoc("5");
  const { buffer } = exporter.export({
    drawingDocument, scale: 100, generatedAt: "2026-12-27T00:00:00.000Z", clientName: "A. Client"
  });
  const text = pdfText(buffer);

  assert.ok(buffer.toString("latin1").startsWith("%PDF-1.4"));
  assert.ok(text.includes("CLIENT: A. Client"));
  assert.ok(text.includes("DRAWING NO: section-pdf-A-001"));
  assert.ok(text.includes("DRAWING NO: section-pdf-A-004"));
  assert.ok(text.includes("SCALE 1:100"));
  assert.ok(text.includes("REV: 5"));
  assert.ok(text.includes(`MODEL HASH: ${drawingDocument.modelHash}`));
  assert.ok(text.includes("LEGEND: OUTLINED WALL CUTS"));
  assert.ok(text.includes("LEGEND: SOLID WALL POCHE"));
});

test("rejects empty section geometry and mixed revisions", () => {
  const drawingDocument = makeDoc("6");
  assert.throws(
    () => exporter.renderPackage({ drawingDocument: { ...drawingDocument, sections: { ...drawingDocument.sections, sections: [] } } }),
    /AFRICAD_SECTION_PDF_GEOMETRY_UNAVAILABLE/
  );
  assert.throws(
    () => exporter.renderPackage({ drawingDocument: { ...drawingDocument, modelHash: "e".repeat(64) } }),
    /AFRICAD_SECTION_PDF_REVISION_MISMATCH/
  );
  assert.throws(
    () => exporter.renderPackage({ drawingDocument, scale: 0 }),
    /AFRICAD_SECTION_PDF_SCALE_INVALID/
  );
});
