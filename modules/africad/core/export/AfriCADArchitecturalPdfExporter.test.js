import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCADArchitecturalPdfExporter } from "./AfriCADArchitecturalPdfExporter.js";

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

test("renders half-wall and decorative partitions as distinct PDF outlines", () => {
  for (const [type, style] of [
    ["HALF_WALL_DEMARCATION", "0 0.55 0.55 RG 1.1 w [] 0 d"],
    ["DECORATIVE_PARTITION", "0.45 0.2 0.65 RG 1 w [4 2] 0 d"]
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
      geometry: createAfriCAD2DGeometryEngine().generate(source)
    });
    const pdf = result.buffer.toString("binary");
    assert.ok(pdf.includes(style));
    assert.ok(pdf.includes("[] 0 d 0 G 0.7 w"));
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
