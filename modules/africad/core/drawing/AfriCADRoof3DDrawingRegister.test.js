import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import {
  AFRICAD_ROOF_3D_PROJECTION,
  createAfriCADRoof3DSvgRenderer
} from "../rendering/AfriCADRoof3DSvgRenderer.js";
import { createAfriCADDrawingDocument } from "./AfriCADDrawingDocument.js";
import {
  createAfriCADRoof3DDrawingRegister,
  ROOF_3D_DRAWING_ID,
  ROOF_3D_REGISTER_PATH,
  ROOF_3D_REPRESENTATION,
  ROOF_3D_SVG_PATH
} from "./AfriCADRoof3DDrawingRegister.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const revision = "ROOF-3D-REG-1";
const generatedAt = "2026-12-26T00:00:00.000Z";
const renderer = createAfriCADRoof3DSvgRenderer();

const makeFixture = ({
  roof = { type: "gable", pitch: 25 },
  width = 12000,
  depth = 9000,
  docRevision = revision
} = {}) => {
  const model = createAfriCADBuildingModel({
    project: { id: "roof-3d-register-test", name: "Roof 3D Register House", jurisdiction: { country: "NG", state: "Oyo" } },
    site: { width: 30000, depth: 25000 },
    building: { width, depth, origin: { x: 3000, y: 3000 }, orientation: 0 },
    storeys: [{
      id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
      rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500 }],
      walls: [
        { id: "perimeter-north", start: { x: 0, y: 0 }, end: { x: width, y: 0 }, thickness: 200, height: 3000 },
        { id: "perimeter-south", start: { x: 0, y: depth }, end: { x: width, y: depth }, thickness: 200, height: 3000 },
        { id: "perimeter-west", start: { x: 0, y: 0 }, end: { x: 0, y: depth }, thickness: 200, height: 3000 },
        { id: "perimeter-east", start: { x: width, y: 0 }, end: { x: width, y: depth }, thickness: 200, height: 3000 }
      ],
      openings: []
    }],
    roof
  });
  const canonical = { ...model, revision: docRevision };
  const modelHash = sha256(JSON.stringify(canonical));
  const drawingDocument = createAfriCADDrawingDocument({
    model: canonical,
    geometry: createAfriCAD2DGeometryEngine().generate(canonical),
    geometry3D: createAfriCAD3DGeometryEngine().generate(canonical),
    revision: docRevision,
    modelHash
  });
  const svg3d = roof.type === "other" ? null : renderer.render({ drawingDocument });
  return { drawingDocument, modelHash, svg3d };
};

const { drawingDocument, modelHash, svg3d } = makeFixture();

const makeRegister = (overrides = {}) => createAfriCADRoof3DDrawingRegister({
  drawingDocument, svg3d, generatedAt, ...overrides
});

test("registers exact 3D roof SVG bytes, metadata, revision, model hash and UNVERIFIED status", () => {
  assert.equal(ROOF_3D_DRAWING_ID, "roof-3d");
  assert.equal(ROOF_3D_REPRESENTATION, "3D");
  assert.equal(ROOF_3D_SVG_PATH, "02_CAD_DRAWINGS/roof-plan-3d.svg");
  assert.equal(ROOF_3D_REGISTER_PATH, "08_PROJECT_DOCUMENTATION/Roof_3D_Drawing_Register.json");

  const register = makeRegister();
  assert.equal(register.schemaVersion, 1);
  assert.equal(register.packageType, "AFRICAD_ROOF_3D_DRAWING_REGISTER");
  assert.equal(register.generatedAt, generatedAt);
  assert.equal(register.id, ROOF_3D_DRAWING_ID);
  assert.equal(register.drawingId, ROOF_3D_DRAWING_ID);
  assert.equal(register.projectId, "Roof 3D Register House");
  assert.equal(register.status, "UNVERIFIED");
  assert.equal(register.revision, revision);
  assert.equal(register.modelRevision, revision);
  assert.equal(register.modelHash, modelHash);
  assert.equal(register.roofType, "gable");
  assert.equal(register.roofPitch, 25);
  assert.equal(register.roofFaceCount, drawingDocument.roof.faces.length);
  assert.equal(register.projection, AFRICAD_ROOF_3D_PROJECTION.id);
  assert.equal(register.units, "mm");
  assert.equal(register.drawingCount, 1);
  assert.deepEqual(register.order, [ROOF_3D_DRAWING_ID]);
  assert.deepEqual(register.artifactPaths, [ROOF_3D_SVG_PATH]);
  assert.ok(register.limitations.some(note => note.includes("UNVERIFIED")));

  assert.ok(Object.isFrozen(register));
  assert.ok(Object.isFrozen(register.order));
  assert.ok(Object.isFrozen(register.drawings));
  assert.ok(Object.isFrozen(register.drawings[0]));
  assert.ok(Object.isFrozen(register.limitations));
  assert.ok(Object.isFrozen(register.artifactPaths));

  const entry = register.drawings[0];
  assert.equal(entry.id, ROOF_3D_DRAWING_ID);
  assert.equal(entry.drawingId, ROOF_3D_DRAWING_ID);
  assert.equal(entry.mode, "3d");
  assert.equal(entry.representation, ROOF_3D_REPRESENTATION);
  assert.equal(entry.drawingKind, "ROOF_3D_SVG");
  assert.equal(entry.svgPath, ROOF_3D_SVG_PATH);
  assert.equal(entry.svgHash, sha256(Buffer.from(svg3d)));
  assert.equal(entry.svgBytes, Buffer.byteLength(svg3d));
  assert.equal(entry.revision, revision);
  assert.equal(entry.modelRevision, revision);
  assert.equal(entry.modelHash, modelHash);
  assert.equal(entry.status, "UNVERIFIED");
  assert.equal(entry.verificationStatus, "UNVERIFIED");
  assert.equal(entry.units, "mm");
  assert.equal(entry.projection, AFRICAD_ROOF_3D_PROJECTION.id);
  assert.equal(entry.faceCount, drawingDocument.roof.faces.length);
});

test("supports all canonical 3D roof types including square hip roofs", () => {
  const cases = [
    { roof: { type: "flat" }, width: 12000, depth: 9000, expectedFaces: 1, expectedPitch: null },
    { roof: { type: "mono-pitch", pitch: 15 }, width: 12000, depth: 9000, expectedFaces: 1, expectedPitch: 15 },
    { roof: { type: "gable", pitch: 25 }, width: 12000, depth: 9000, expectedFaces: 4, expectedPitch: 25 },
    { roof: { type: "hip", pitch: 30 }, width: 8000, depth: 8000, expectedFaces: 4, expectedPitch: 30 }
  ];
  for (const item of cases) {
    const fixture = makeFixture({ roof: item.roof, width: item.width, depth: item.depth });
    const register = createAfriCADRoof3DDrawingRegister({
      drawingDocument: fixture.drawingDocument,
      svg3d: fixture.svg3d,
      generatedAt
    });
    assert.equal(register.roofType, item.roof.type);
    assert.equal(register.roofPitch, item.expectedPitch);
    assert.equal(register.roofFaceCount, item.expectedFaces);
    assert.equal(register.drawings[0].faceCount, item.expectedFaces);
    assert.equal(register.drawings[0].svgHash, sha256(Buffer.from(fixture.svg3d)));
    assert.equal(register.status, "UNVERIFIED");
    assert.equal(register.modelHash, fixture.modelHash);
  }
});

test("rejects invalid documents, revisions, model hashes and unsupported roof geometry", () => {
  assert.throws(() => createAfriCADRoof3DDrawingRegister({}), /AFRICAD_ROOF_3D_REGISTER_DOCUMENT_INVALID/);
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, schema: "Other" } }),
    /AFRICAD_ROOF_3D_REGISTER_DOCUMENT_INVALID/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, schemaVersion: 2 } }),
    /AFRICAD_ROOF_3D_REGISTER_DOCUMENT_INVALID/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, units: "m" } }),
    /AFRICAD_ROOF_3D_REGISTER_DOCUMENT_INVALID/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, site: null } }),
    /AFRICAD_ROOF_3D_REGISTER_DOCUMENT_INVALID/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, building: {} } }),
    /AFRICAD_ROOF_3D_REGISTER_DOCUMENT_INVALID/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, revision: "   " } }),
    /AFRICAD_ROOF_3D_REGISTER_REVISION_INVALID/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, modelHash: "A".repeat(64) } }),
    /AFRICAD_ROOF_3D_REGISTER_MODEL_HASH_INVALID/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, modelHash: "short" } }),
    /AFRICAD_ROOF_3D_REGISTER_MODEL_HASH_INVALID/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, roof: null } }),
    /AFRICAD_ROOF_3D_REGISTER_GEOMETRY_UNAVAILABLE/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, roof: { ...drawingDocument.roof, faces: [] } } }),
    /AFRICAD_ROOF_3D_REGISTER_GEOMETRY_UNAVAILABLE/
  );
  assert.throws(
    () => makeRegister({ drawingDocument: { ...drawingDocument, roof: { ...drawingDocument.roof, type: "other" } } }),
    /AFRICAD_ROOF_3D_REGISTER_GEOMETRY_UNAVAILABLE/
  );
});

test("rejects missing, mismatched, tampered or stale 3D roof SVG artifacts", () => {
  const withoutOnePolygon = svg3d.replace(/<polygon\b[^>]*\/>/, "");
  const withExtraPolygon = svg3d.replace("</g>", '<polygon points="0,0 1,0 0,1"/></g>');
  const cases = [
    { svg3d: null },
    { svg3d: "not-an-svg" },
    { svg3d: svg3d.replace(`data-drawing="${ROOF_3D_DRAWING_ID}"`, 'data-drawing="roof-plan"') },
    { svg3d: svg3d.replace('data-mode="3d"', 'data-mode="finished"') },
    { svg3d: svg3d.replace(`data-representation="${ROOF_3D_REPRESENTATION}"`, 'data-representation="2D_FINISHED"') },
    { svg3d: svg3d.replace(`data-projection="${AFRICAD_ROOF_3D_PROJECTION.id}"`, 'data-projection="orthographic"') },
    { svg3d: svg3d.replace('data-units="mm"', 'data-units="m"') },
    { svg3d: svg3d.replace(`data-revision="${revision}"`, 'data-revision="OTHER"') },
    { svg3d: svg3d.replace(`data-model-hash="${modelHash}"`, `data-model-hash="${"0".repeat(64)}"`) },
    { svg3d: svg3d.replace(`data-face-count="${drawingDocument.roof.faces.length}"`, 'data-face-count="99"') },
    { svg3d: withoutOnePolygon },
    { svg3d: withExtraPolygon },
    { drawingDocument: { ...drawingDocument, revision: "OTHER" } },
    { drawingDocument: { ...drawingDocument, modelHash: "0".repeat(64) } }
  ];
  for (const overrides of cases) {
    assert.throws(() => makeRegister(overrides), /AFRICAD_ROOF_3D_REGISTER_SVG_MISMATCH/);
  }
});
