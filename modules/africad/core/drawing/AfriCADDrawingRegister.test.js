import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "./AfriCADDrawingDocument.js";
import { createAfriCADElevationPdfExporter } from "../export/AfriCADElevationPdfExporter.js";
import {
  createAfriCADDrawingRegister,
  defaultElevationSvgPath,
  ELEVATION_SHEET_ORDER
} from "./AfriCADDrawingRegister.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const perimeterWalls = height => [
  { id: "perimeter-north", start: { x: 0, y: 0 }, end: { x: 12000, y: 0 }, thickness: 200, height },
  { id: "perimeter-south", start: { x: 0, y: 9000 }, end: { x: 12000, y: 9000 }, thickness: 200, height },
  { id: "perimeter-west", start: { x: 0, y: 0 }, end: { x: 0, y: 9000 }, thickness: 200, height },
  { id: "perimeter-east", start: { x: 12000, y: 0 }, end: { x: 12000, y: 9000 }, thickness: 200, height }
];
const makeDocument = (revision = "REG-3") => {
  const model = createAfriCADBuildingModel({
    project: { id: "register-test", name: "Register Test House", jurisdiction: { country: "NG", state: "Oyo" } },
    site: { width: 30000, depth: 25000 },
    building: { width: 12000, depth: 9000, origin: { x: 3000, y: 3000 }, orientation: 0 },
    storeys: [{
      id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
      rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500 }],
      walls: perimeterWalls(3000),
      openings: [{ id: "front-door", type: "door", wallId: "perimeter-north", offset: 1000, width: 1000, height: 2100, sillHeight: 0 }]
    }],
    roof: { type: "flat" }
  });
  return createAfriCADDrawingDocument({
    model,
    geometry: createAfriCAD2DGeometryEngine().generate(model),
    geometry3D: createAfriCAD3DGeometryEngine().generate(model),
    revision,
    modelHash: sha256(JSON.stringify({ ...model, revision: String(revision) }))
  });
};
const makeSetup = () => {
  const drawing = makeDocument();
  const elevationPackage = createAfriCADElevationPdfExporter().export({ drawingDocument: drawing, scale: 100 });
  const svgHashes = Object.fromEntries(ELEVATION_SHEET_ORDER
    .filter(key => key.startsWith("2D_"))
    .map(key => {
      const [representation, facade] = key.split(":");
      return [key, sha256(`<svg data-revision="${drawing.revision}" data-model-hash="${drawing.modelHash}" data-facade="${facade}" data-mode="${representation === "2D_RAW" ? "raw" : "finished"}"/>`)];
    }));
  return { drawing, elevationPackage, svgHashes };
};

test("registers all 12 sheets in exact 2D Raw, 2D Finished, 3D order with canonical metadata", () => {
  const { drawing, elevationPackage, svgHashes } = makeSetup();
  const register = createAfriCADDrawingRegister({
    drawingDocument: drawing,
    elevationPackage,
    svgHashes,
    scale: 100,
    units: "mm",
    generatedAt: "2026-12-24T00:00:00.000Z"
  });
  assert.equal(register.schemaVersion, 1);
  assert.equal(register.status, "UNVERIFIED");
  assert.equal(register.modelRevision, "REG-3");
  assert.equal(register.revision, "REG-3");
  assert.equal(register.modelHash, drawing.modelHash);
  assert.equal(register.scaleLabel, "1:100");
  assert.equal(register.units, "mm");
  assert.equal(register.sheetCount, 12);
  assert.deepEqual(register.order, ELEVATION_SHEET_ORDER);
  assert.equal(register.elevationPdfHash, sha256(elevationPackage.buffer));
  assert.equal(register.elevationPdfPath, "01_ARCHITECTURAL_PDF/elevation-sheets.pdf");
  assert.equal(register.unmodeled.length, 2);

  for (const [index, sheet] of register.sheets.entries()) {
    const [representation, facade] = ELEVATION_SHEET_ORDER[index].split(":");
    assert.equal(sheet.sheet, index + 1);
    assert.equal(sheet.page, index + 1);
    assert.equal(sheet.pdfPage, index + 1);
    assert.equal(sheet.representation, representation);
    assert.equal(sheet.facade, facade);
    assert.equal(sheet.modelRevision, "REG-3");
    assert.equal(sheet.modelHash, drawing.modelHash);
    assert.equal(sheet.status, "UNVERIFIED");
    assert.equal(sheet.verificationStatus, "UNVERIFIED");
    assert.equal(sheet.scale, 100);
    assert.equal(sheet.scaleLabel, "1:100");
    assert.equal(sheet.units, "mm");
    assert.equal(sheet.artifactPath, register.elevationPdfPath);
    assert.equal(sheet.pdfHash, register.elevationPdfHash);
    assert.ok(Array.isArray(sheet.unmodeledNotes) && sheet.unmodeledNotes.length > 0);
    assert.equal(sheet.svgPath, representation === "3D" ? null : defaultElevationSvgPath(facade, representation));
    assert.equal(sheet.svgHash, representation === "3D" ? null : svgHashes[`${representation}:${facade}`]);
  }
  assert.equal(register.artifactPaths.length, 9);
});

test("rejects mixed revision/hash, missing geometry and reordered PDF packages", () => {
  const { drawing, elevationPackage, svgHashes } = makeSetup();
  const base = { drawingDocument: drawing, elevationPackage, svgHashes };
  assert.throws(() => createAfriCADDrawingRegister({
    ...base, drawingDocument: { ...drawing, revision: "OTHER" }
  }), /AFRICAD_DRAWING_REGISTER_REVISION_MISMATCH/);
  assert.throws(() => createAfriCADDrawingRegister({
    ...base, elevationPackage: { ...elevationPackage, revision: "OTHER" }
  }), /AFRICAD_DRAWING_REGISTER_PACKAGE_ORDER_INVALID/);
  assert.throws(() => createAfriCADDrawingRegister({
    ...base, elevationPackage: { ...elevationPackage, modelHash: "0".repeat(64) }
  }), /AFRICAD_DRAWING_REGISTER_PACKAGE_ORDER_INVALID/);
  assert.throws(() => createAfriCADDrawingRegister({
    ...base, elevationPackage: { ...elevationPackage, order: [...elevationPackage.order].reverse() }
  }), /AFRICAD_DRAWING_REGISTER_PACKAGE_ORDER_INVALID/);
  assert.throws(() => createAfriCADDrawingRegister({
    ...base, drawingDocument: { ...drawing, elevations: null }
  }), /AFRICAD_DRAWING_REGISTER_GEOMETRY_UNAVAILABLE/);
  assert.throws(() => createAfriCADDrawingRegister({}), /AFRICAD_DRAWING_REGISTER_DOCUMENT_INVALID/);
});
