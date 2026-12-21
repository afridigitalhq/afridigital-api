import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { exportAfriCADToDxf } from "./AfriCADDxfExporter.js";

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
