import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCADRoofPlanSvgRenderer } from "../rendering/AfriCADRoofPlanSvgRenderer.js";
import { createAfriCADDrawingDocument } from "./AfriCADDrawingDocument.js";
import {
  createAfriCADRoofDrawingRegister,
  ROOF_DRAWING_MODES,
  ROOF_DRAWING_REGISTER_PATH,
  ROOF_DRAWING_SVG_PATHS
} from "./AfriCADRoofDrawingRegister.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const revision = "ROOF-REG-2";
const model = createAfriCADBuildingModel({
  project: { id: "roof-register-test", name: "Roof Register House", jurisdiction: { country: "NG", state: "Oyo" } },
  site: { width: 30000, depth: 25000 },
  building: { width: 12000, depth: 9000, origin: { x: 3000, y: 3000 }, orientation: 0 },
  storeys: [{
    id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
    rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500 }],
    walls: [
      { id: "perimeter-north", start: { x: 0, y: 0 }, end: { x: 12000, y: 0 }, thickness: 200, height: 3000 },
      { id: "perimeter-south", start: { x: 0, y: 9000 }, end: { x: 12000, y: 9000 }, thickness: 200, height: 3000 },
      { id: "perimeter-west", start: { x: 0, y: 0 }, end: { x: 0, y: 9000 }, thickness: 200, height: 3000 },
      { id: "perimeter-east", start: { x: 12000, y: 0 }, end: { x: 12000, y: 9000 }, thickness: 200, height: 3000 }
    ],
    openings: []
  }],
  roof: { type: "gable", pitch: 25 }
});
const canonical = { ...model, revision };
const modelHash = sha256(JSON.stringify(canonical));
const drawingDocument = createAfriCADDrawingDocument({
  model: canonical,
  geometry: createAfriCAD2DGeometryEngine().generate(canonical),
  geometry3D: createAfriCAD3DGeometryEngine().generate(canonical),
  revision,
  modelHash
});
const renderer = createAfriCADRoofPlanSvgRenderer();
const rawSvg = renderer.render({ drawingDocument, mode: "raw" });
const finishedSvg = renderer.render({ drawingDocument, mode: "finished" });
const generatedAt = "2026-12-24T00:00:00.000Z";

const makeRegister = (overrides = {}) => createAfriCADRoofDrawingRegister({
  drawingDocument, rawSvg, finishedSvg, generatedAt, ...overrides
});

test("registers the exact raw and finished roof SVG bytes with revision and model hash", () => {
  const register = makeRegister();
  assert.equal(register.schemaVersion, 1);
  assert.equal(register.packageType, "AFRICAD_ROOF_DRAWING_REGISTER");
  assert.equal(register.generatedAt, generatedAt);
  assert.equal(register.status, "UNVERIFIED");
  assert.equal(register.revision, revision);
  assert.equal(register.modelRevision, revision);
  assert.equal(register.modelHash, modelHash);
  assert.equal(register.roofType, "gable");
  assert.equal(register.roofPitch, 25);
  assert.equal(register.units, "mm");
  assert.equal(register.drawingCount, 2);
  assert.deepEqual(register.order, ROOF_DRAWING_MODES);
  assert.deepEqual(register.artifactPaths, [
    "02_CAD_DRAWINGS/roof-plan-raw.svg",
    "02_CAD_DRAWINGS/roof-plan-finished.svg"
  ]);
  assert.equal(ROOF_DRAWING_REGISTER_PATH, "08_PROJECT_DOCUMENTATION/Roof_Drawing_Register.json");
  assert.ok(Object.isFrozen(register));
  for (const [index, mode] of ROOF_DRAWING_MODES.entries()) {
    const entry = register.drawings[index];
    const svg = mode === "raw" ? rawSvg : finishedSvg;
    assert.equal(entry.mode, mode);
    assert.equal(entry.representation, mode === "raw" ? "2D_RAW" : "2D_FINISHED");
    assert.equal(entry.drawingKind, "ROOF_PLAN_SVG");
    assert.equal(entry.svgPath, ROOF_DRAWING_SVG_PATHS[mode]);
    assert.equal(entry.svgHash, sha256(svg));
    assert.equal(entry.svgBytes, Buffer.byteLength(svg));
    assert.equal(entry.revision, revision);
    assert.equal(entry.modelRevision, revision);
    assert.equal(entry.modelHash, modelHash);
    assert.equal(entry.status, "UNVERIFIED");
    assert.equal(entry.verificationStatus, "UNVERIFIED");
    assert.equal(entry.units, "mm");
    assert.equal(entry.dimensionsLayer, mode === "raw" ? "A-DIMS" : null);
  }
});

test("rejects missing, mismatched or stale roof SVG artifacts and invalid documents", () => {
  assert.throws(() => makeRegister({ rawSvg: finishedSvg }), /AFRICAD_ROOF_DRAWING_REGISTER_SVG_MISMATCH/);
  assert.throws(() => makeRegister({ finishedSvg: rawSvg }), /AFRICAD_ROOF_DRAWING_REGISTER_SVG_MISMATCH/);
  assert.throws(
    () => makeRegister({ rawSvg: rawSvg.replace(`data-model-hash="${modelHash}"`, `data-model-hash="${"0".repeat(64)}"`) }),
    /AFRICAD_ROOF_DRAWING_REGISTER_SVG_MISMATCH/
  );
  assert.throws(
    () => makeRegister({ finishedSvg: finishedSvg.replace('data-mode="finished"', 'data-mode="raw"') }),
    /AFRICAD_ROOF_DRAWING_REGISTER_SVG_MISMATCH/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, revision: "OTHER" } }),
    /AFRICAD_ROOF_DRAWING_REGISTER_SVG_MISMATCH/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, modelHash: "0".repeat(64) } }),
    /AFRICAD_ROOF_DRAWING_REGISTER_SVG_MISMATCH/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, modelHash: "A".repeat(64) } }),
    /AFRICAD_ROOF_DRAWING_REGISTER_MODEL_HASH_INVALID/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, roof: null } }),
    /AFRICAD_ROOF_DRAWING_REGISTER_GEOMETRY_UNAVAILABLE/
  );
  assert.throws(() => createAfriCADRoofDrawingRegister({}), /AFRICAD_ROOF_DRAWING_REGISTER_DOCUMENT_INVALID/);
});
