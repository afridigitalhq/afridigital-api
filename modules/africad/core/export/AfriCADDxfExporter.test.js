import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { exportAfriCADToDxf } from "./AfriCADDxfExporter.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const modelHashOf = (model, revision = model.revision ?? "1") =>
  sha256(JSON.stringify({ ...model, revision: String(revision) }));

const makeInput = (orientation = 0) => {
  const model = createAfriCADBuildingModel({
    project: { id: "dxf-test", name: "DXF Test" },
    site: { width: 20000, depth: 20000 },
    building: {
      width: 10000,
      depth: 8000,
      origin: { x: orientation === 90 ? 9000 : 1000, y: 2000 },
      orientation
    },
    storeys: [{
      id: "ground",
      name: "Ground Floor",
      elevation: 0,
      height: 3000,
      rooms: [{
        id: "living",
        name: "Living Room",
        x: 1000,
        y: 1000,
        width: 4000,
        depth: 3000
      }],
      walls: [{
        id: "wall-1",
        start: { x: 0, y: 0 },
        end: { x: 5000, y: 0 },
        thickness: 200,
        height: 3000
      }],
      openings: [{
        id: "door-1",
        type: "door",
        wallId: "wall-1",
        offset: 1000,
        width: 900,
        height: 2100,
        sillHeight: 0
      }]
    }]
  });
  const geometry = createAfriCAD2DGeometryEngine().generate(model);
  return { model, geometry };
};

test("exports a millimetre-based AutoCAD DXF document", () => {
  const dxf = exportAfriCADToDxf(makeInput());
  assert.match(dxf, /\$ACADVER\n1\nAC1015/);
  assert.match(dxf, /\$INSUNITS\n70\n4/);
  assert.match(dxf, /SECTION\n2\nENTITIES/);
  assert.match(dxf, /SECTION\n2\nTABLES/);
  assert.match(dxf, /0\nEOF\n$/);
});

test("exports editable site, footprint, room, wall, door and dimension entities", () => {
  const dxf = exportAfriCADToDxf(makeInput());
  for (const layer of [
    "A-SITE", "A-FOOTPRINT", "A-ROOM", "A-WALL",
    "A-DOOR", "A-DIMS", "A-ANNOTATION"
  ]) {
    assert.ok(dxf.includes(`2\n${layer}\n`), `missing layer ${layer}`);
  }
  assert.match(dxf, /0\nLWPOLYLINE\n/);
  assert.match(dxf, /0\nLINE\n/);
  assert.match(dxf, /0\nARC\n/);
  assert.match(dxf, /Living Room/);
  assert.match(dxf, /8\.00 m/);
});

test("uses transformed site coordinates for rotated buildings", () => {
  const dxf = exportAfriCADToDxf(makeInput(90));
  assert.match(dxf, /10\n9000\n20\n2000/);
  assert.match(dxf, /10\n9000\n20\n12000/);
});

test("raw and finished modes preserve the same editable geometry", () => {
  const input = makeInput();
  const raw = exportAfriCADToDxf({ ...input, mode: "raw" });
  const finished = exportAfriCADToDxf({ ...input, mode: "finished" });
  assert.equal(raw, finished);
});

test("rejects invalid inputs and unsupported modes", () => {
  assert.throws(
    () => exportAfriCADToDxf(null),
    /AFRICAD_DXF_INPUT_INVALID/
  );
  assert.throws(
    () => exportAfriCADToDxf({ ...makeInput(), mode: "3d" }),
    /AFRICAD_DXF_MODE_INVALID/
  );
});

test("exports directly from a supplied shared drawing document", () => {
  const { model, geometry } = makeInput();
  const drawingDocument = createAfriCADDrawingDocument({
    model, geometry, revision: "DXF-SHARED-R3",
    modelHash: modelHashOf(model, "DXF-SHARED-R3")
  });
  const dxf = exportAfriCADToDxf({ drawingDocument });
  assert.match(dxf, /Living Room/);
  assert.match(dxf, /8\.00 m/);
  assert.match(dxf, /2\nA-DIMS\n/);
});

test("uses supplied drawing document labels and dimensions as authoritative", () => {
  const { model, geometry } = makeInput();
  const drawingDocument = structuredClone(createAfriCADDrawingDocument({
    model, geometry, modelHash: modelHashOf(model)
  }));
  drawingDocument.storeys[0].rooms[0].name = "Shared Document Room";
  drawingDocument.storeys[0].rooms[0].label.position = { x: 4321, y: 5678 };
  drawingDocument.building.dimensions[0].label = "SHARED 10.00 m";
  drawingDocument.storeys[0].dimensions[0].label = "SHARED STOREY DIMENSION 5.00 m";
  const dxf = exportAfriCADToDxf({ drawingDocument });
  assert.match(dxf, /Shared Document Room/);
  assert.match(dxf, /SHARED 10\.00 m/);
  assert.match(dxf, /SHARED STOREY DIMENSION 5\.00 m/);
  assert.match(dxf, /10\n4321\n20\n5678/);
});

test("exports valid zero-clearance dimensions from the shared drawing document", () => {
  const { model, geometry } = makeInput();
  const drawingDocument = structuredClone(
    createAfriCADDrawingDocument({ model, geometry, modelHash: modelHashOf(model) })
  );
  const clearance = drawingDocument.building.dimensions.find(
    dimension => dimension.kind === "SITE_CLEARANCE"
  );
  clearance.witnessEnd = structuredClone(clearance.witnessStart);
  clearance.start = structuredClone(clearance.witnessStart);
  clearance.end = structuredClone(clearance.witnessStart);
  clearance.labelAnchor = structuredClone(clearance.witnessStart);
  clearance.lengthMm = 0;
  clearance.label = "0.00 m";
  const dxf = exportAfriCADToDxf({ drawingDocument });
  assert.match(dxf, /0\.00 m/);
});

test("rejects invalid supplied shared drawing documents", () => {
  assert.throws(
    () => exportAfriCADToDxf({ drawingDocument: { schema: "Invalid" } }),
    /AFRICAD_DXF_DRAWING_DOCUMENT_INVALID/
  );
});

test("derives the canonical modelHash when no drawing document is supplied", () => {
  const { model, geometry } = makeInput();
  const revision = String(model.revision ?? "1");
  const modelHash = modelHashOf(model, revision);
  const drawingDocument = createAfriCADDrawingDocument({ model, geometry, revision, modelHash });
  assert.equal(exportAfriCADToDxf({ model, geometry }), exportAfriCADToDxf({ drawingDocument }));
});

test("exports half-wall and decorative partitions on a separate DXF layer", () => {
  for (const [type, color] of [
    ["HALF_WALL_DEMARCATION", "6"],
    ["DECORATIVE_PARTITION", "4"]
  ]) {
    const input = makeInput();
    const partition = {
      id: "partition-1",
      type,
      roomA: "living",
      roomB: "dining",
      start: { x: 1000, y: 4000 },
      end: { x: 5000, y: 4000 },
      thickness: 100,
      height: type === "HALF_WALL_DEMARCATION" ? 1200 : 2400,
      material: "test"
    };
    input.model.storeys[0].partitions = [partition];
    const geometry = createAfriCAD2DGeometryEngine().generate(input.model);
    const dxf = exportAfriCADToDxf({ ...input, geometry });
    assert.match(dxf, /2\nA-PARTITION\n/);
    const partitionLines = dxf.split("0\nLINE\n").slice(1)
      .filter(record => record.includes("8\nA-PARTITION\n"));
    assert.equal(partitionLines.length, 4);
    assert.ok(partitionLines.every(record => record.includes(`62\n${color}\n`)));
    assert.match(dxf, /8\nA-WALL\n/);
  }
});

test("writes unique document-wide handles and valid ownership references", () => {
  const dxf = exportAfriCADToDxf(makeInput());
  const lines = dxf.trim().split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([lines[i], lines[i + 1]]);
  const records = [];
  let current = null;
  for (const [code, value] of pairs) {
    if (code === "0") {
      if (current) records.push(current);
      current = { type: value, values: [] };
    } else if (current) current.values.push([code, value]);
  }
  if (current) records.push(current);
  const excluded = new Set(["SECTION", "ENDSEC", "ENDTAB", "EOF"]);
  const databaseRecords = records.filter(r => !excluded.has(r.type));
  const handles = databaseRecords.map(r => r.values.find(([c]) => c === "5")?.[1]).filter(Boolean);
  assert.ok(handles.length > 0, "DXF records must have handles");
  assert.equal(new Set(handles).size, handles.length, "handles must be unique");
  const known = new Set(handles);
  for (const record of databaseRecords) {
    for (const [code, value] of record.values) {
      if (code === "330") assert.ok(known.has(value), `unresolved owner handle ${value} in ${record.type}`);
    }
  }
  assert.match(dxf, /9\n\$HANDSEED\n5\n[0-9A-F]+\n/);
  assert.match(dxf, /0\nTABLE\n2\nBLOCK_RECORD\n/);
  assert.match(dxf, /0\nSECTION\n2\nBLOCKS\n/);
  assert.match(dxf, /0\nBLOCK\n/);
  assert.match(dxf, /0\nENDBLK\n/);
  const handseed = dxf.match(/9\n\$HANDSEED\n5\n([0-9A-F]+)/)?.[1];
  assert.ok(handseed, "HANDSEED must exist");
  assert.ok(parseInt(handseed, 16) > Math.max(...handles.map(h => parseInt(h, 16))), "HANDSEED must exceed all allocated handles");
});


test("rejects stale or mixed-revision drawing documents", () => {
  const { model, geometry } = makeInput();
  const goodHash = modelHashOf(model, "R8");
  const drawingDocument = createAfriCADDrawingDocument({ model, geometry, revision: "R8", modelHash: goodHash });
  assert.throws(() => exportAfriCADToDxf({ model, geometry, drawingDocument: { ...drawingDocument, modelHash: "e".repeat(64) } }), /AFRICAD_DXF_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => exportAfriCADToDxf({ model, geometry, drawingDocument: { ...drawingDocument, revision: "R9" } }), /AFRICAD_DXF_DRAWING_DOCUMENT_INVALID/);
  // model revision mismatch (no explicit override) must reject
  assert.throws(() => exportAfriCADToDxf({ model: { ...model, revision: "R9" }, geometry, drawingDocument }), /AFRICAD_DXF_DRAWING_DOCUMENT_INVALID/);
});

test("exports from valid document-only drawing without model/geometry", () => {
  const { model, geometry } = makeInput();
  const revision = "DOC-ONLY-2";
  const modelHash = modelHashOf(model, revision);
  const drawingDocument = createAfriCADDrawingDocument({ model, geometry, revision, modelHash });
  const dxf = exportAfriCADToDxf({ drawingDocument });
  assert.match(dxf, /Living Room/);
  assert.equal(dxf, exportAfriCADToDxf({ model: { ...model, revision }, geometry, drawingDocument }));
});

test("rejects malformed drawing documents safely", () => {
  assert.throws(() => exportAfriCADToDxf({ drawingDocument: {} }), /AFRICAD_DXF_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => exportAfriCADToDxf({ drawingDocument: { schema: "AfriCADDrawingDocument", schemaVersion: 1, units: "mm", revision: "", modelHash: "a".repeat(64), site: {}, building: { footprint: [], dimensions: [] }, storeys: [] } }), /AFRICAD_DXF_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => exportAfriCADToDxf({ drawingDocument: { schema: "AfriCADDrawingDocument", schemaVersion: 2, units: "mm", revision: "R1", modelHash: "a".repeat(64), site: {}, building: { footprint: [], dimensions: [] }, storeys: [] } }), /AFRICAD_DXF_DRAWING_DOCUMENT_INVALID/);
});

test("handles missing/blank/non-string revisions safely on generation path", () => {
  const { model, geometry } = makeInput();
  assert.throws(() => exportAfriCADToDxf({ model: { ...model, revision: "  " }, geometry }), /AFRICAD_DXF_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => exportAfriCADToDxf({ model: { ...model, revision: {} }, geometry }), /AFRICAD_DXF_DRAWING_DOCUMENT_INVALID/);
  // missing/null revision falls back to "1" deterministically
  const noRev = { ...model }; delete noRev.revision;
  const dxf = exportAfriCADToDxf({ model: noRev, geometry });
  const doc = createAfriCADDrawingDocument({ model: noRev, geometry, revision: "1", modelHash: modelHashOf(noRev, "1") });
  assert.equal(dxf, exportAfriCADToDxf({ drawingDocument: doc }));
  const nullRev = { ...model, revision: null };
  const dxfNull = exportAfriCADToDxf({ model: nullRev, geometry });
  const docNull = createAfriCADDrawingDocument({ model: nullRev, geometry, revision: "1", modelHash: modelHashOf(nullRev, "1") });
  assert.equal(dxfNull, exportAfriCADToDxf({ drawingDocument: docNull }));
});
