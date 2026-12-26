import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import { createAfriCADElevationSvgRenderer } from "../rendering/AfriCADElevationSvgRenderer.js";
import { createAfriCADArchitecturalPdfExporter } from "./AfriCADArchitecturalPdfExporter.js";
import { createAfriCADElevationPdfExporter, exportAfriCADElevationPdf } from "./AfriCADElevationPdfExporter.js";

const PT_PER_MM = 72 / 25.4;
const fmt = n => Number(n.toFixed(3)).toString();
const exporter = createAfriCADElevationPdfExporter();
const svgRenderer = createAfriCADElevationSvgRenderer();

const perimeterWalls = (height = 3000) => [
  { id: "perimeter-north", start: { x: 0, y: 0 }, end: { x: 12000, y: 0 }, thickness: 200, height },
  { id: "perimeter-south", start: { x: 0, y: 9000 }, end: { x: 12000, y: 9000 }, thickness: 200, height },
  { id: "perimeter-west", start: { x: 0, y: 0 }, end: { x: 0, y: 9000 }, thickness: 200, height },
  { id: "perimeter-east", start: { x: 12000, y: 0 }, end: { x: 12000, y: 9000 }, thickness: 200, height }
];

const makeModel = (overrides = {}) => createAfriCADBuildingModel({
  project: { id: "pdf-elevation-test", name: "Elevation PDF Test House", jurisdiction: { country: "NG", state: "Oyo" } },
  site: { width: 30000, depth: 25000 },
  building: { width: 12000, depth: 9000, origin: { x: 3000, y: 3000 }, orientation: 0 },
  ...overrides,
  storeys: overrides.storeys ?? [{
    id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
    rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500 }],
    walls: perimeterWalls(),
    openings: [
      { id: "front-door", type: "door", wallId: "perimeter-north", offset: 1000, width: 1000, height: 2100, sillHeight: 0 },
      { id: "left-window", type: "window", wallId: "perimeter-west", offset: 2000, width: 1500, height: 1200, sillHeight: 900 }
    ]
  }],
  roof: overrides.roof ?? { type: "gable", pitch: 25 }
});

const sha256 = value => createHash("sha256").update(value).digest("hex");
const modelHashOf = (model, revision) => sha256(JSON.stringify({ ...model, revision: String(revision) }));
const makeDrawing = (model, options = {}) => {
  const revision = options.revision ?? "PDF-EL-R5";
  return createAfriCADDrawingDocument({
    model,
    geometry: createAfriCAD2DGeometryEngine().generate(model),
    geometry3D: createAfriCAD3DGeometryEngine().generate(model),
    revision,
    modelHash: modelHashOf(model, revision),
    ...options
  });
};

const objectsOf = pdf => {
  const map = new Map();
  for (const match of pdf.matchAll(/(\d+) 0 obj\n([\s\S]*?)\nendobj/g)) {
    map.set(Number(match[1]), match[2]);
  }
  return map;
};
const pageStreams = pdf => {
  const objects = objectsOf(pdf);
  const kids = pdf.match(/\/Kids \[([^\]]+)\]/)[1].match(/\d+ 0 R/g).map(ref => Number(ref.split(" ")[0]));
  return kids.map(pageId => {
    const contentId = Number(objects.get(pageId).match(/\/Contents (\d+) 0 R/)[1]);
    return objects.get(contentId);
  });
};
const sheetMarkers = pdf => [...pdf.matchAll(/% SHEET=(\d+) FACADE=(\w+) SIDE=(\w+) REPRESENTATION=(\w+) REV=([^\s]+) HASH=([^\s]+)/g)]
  .map(match => ({ index: Number(match[1]), facade: match[2], side: match[3], representation: match[4], revision: match[5], modelHash: match[6] }));
const expectedOrder = () => [
  "2D_RAW:FRONT", "2D_RAW:REAR", "2D_RAW:LEFT", "2D_RAW:RIGHT",
  "2D_FINISHED:FRONT", "2D_FINISHED:REAR", "2D_FINISHED:LEFT", "2D_FINISHED:RIGHT",
  "3D:FRONT", "3D:REAR", "3D:LEFT", "3D:RIGHT"
];

test("assembles a valid 12-page PDF in exact 2D Raw, 2D Finished, 3D facade order", () => {
  const drawing = makeDrawing(makeModel());
  const result = exporter.export({ drawingDocument: drawing, generatedAt: "2026-12-24T00:00:00.000Z" });
  const pdf = result.buffer.toString("binary");
  assert.ok(pdf.startsWith("%PDF-1.4"));
  assert.ok(pdf.includes("%%EOF"));
  assert.match(pdf, /\/Type \/Pages \/Kids \[[^\]]+\] \/Count 12/);
  assert.equal((pdf.match(/\/Type \/Page /g) ?? []).length, 12);
  assert.equal(result.pageCount, 12);
  assert.deepEqual([...result.order], expectedOrder());

  const streams = pageStreams(pdf);
  assert.equal(streams.length, 12);
  assert.equal(new Set(streams).size, 12, "each view must be on its own distinct PDF page");
  const markers = sheetMarkers(streams.join("\n"));
  assert.equal(markers.length, 12);
  assert.deepEqual(markers.map(item => `${item.representation}:${item.facade}`), expectedOrder());
  assert.deepEqual(markers.map(item => item.index), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  for (let i = 0; i < 12; i++) {
    assert.equal(markers[i].side, drawing.elevations.facades.find(f => f.facade === markers[i].facade).side);
    assert.match(streams[i], new RegExp(`FACADE: ${markers[i].facade} \\| SIDE: ${markers[i].side}`));
    assert.match(streams[i], /SCALE 1:100 \| UNITS: mm/);
    assert.match(streams[i], /STATUS: UNVERIFIED/);
    assert.match(streams[i], /PAGE \d+ OF 12 \| 2026-12-24T00:00:00\.000Z/);
  }
});

test("raw and finished PDF sheets reuse the exact approved Stage 2 SVG geometry", () => {
  const drawing = makeDrawing(makeModel());
  const scale = 100;
  const result = exporter.export({ drawingDocument: drawing, scale });
  const streams = pageStreams(result.buffer.toString("binary"));
  const svg = createAfriCADElevationSvgRenderer({ pixelsPerMetre: 1000 / scale });
  const pageHeightMm = 297;
  const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];

  for (let i = 0; i < 8; i++) {
    const marker = sheetMarkers(streams[i])[0];
    const mode = marker.representation === "2D_RAW" ? "raw" : "finished";
    const svgText = svg.render({ drawingDocument: drawing, facade: marker.facade, mode });
    const svgWidth = Number(attr(svgText, "width"));
    const svgHeight = Number(attr(svgText, "height"));
    const record = drawing.elevations.facades.find(f => f.facade === marker.facade);
    const notes = [...record.unmodeled, ...record.storeys.flatMap(s => s.unmodeled), ...record.roof.unmodeled].slice(0, 6);
    const notesBlockMm = notes.length ? 6 + notes.length * 4.2 : 0;
    const areaLeftPt = 16 * PT_PER_MM;
    const areaBottomPt = 54 * PT_PER_MM;
    const areaWidthPt = (420 - 32) * PT_PER_MM;
    const areaHeightPt = (pageHeightMm - 64 - notesBlockMm) * PT_PER_MM;
    const originX = areaLeftPt + (areaWidthPt - svgWidth * PT_PER_MM) / 2;
    const originY = areaBottomPt + (areaHeightPt - svgHeight * PT_PER_MM) / 2;
    const sx = x => originX + x * PT_PER_MM;
    const sy = y => originY + (svgHeight - y) * PT_PER_MM;

    for (const tag of svgText.match(/<rect\b[^>]*\/>/g) ?? []) {
      if (!/(data-unmodeled-span="true"|data-layer="A-(WALL|DOOR|WINDOW)")/.test(tag)) continue;
      const x = Number(attr(tag, "x")), y = Number(attr(tag, "y"));
      const w = Number(attr(tag, "width")), h = Number(attr(tag, "height"));
      const command = `${fmt(sx(x))} ${fmt(sy(y + h))} ${fmt(w * PT_PER_MM)} ${fmt(h * PT_PER_MM)} re`;
      assert.ok(streams[i].includes(command), `${marker.facade} ${mode}: missing translated Stage 2 rect ${command}`);
    }
    for (const tag of svgText.match(/<polyline id="roof-profile"[^>]*\/>/g) ?? []) {
      const points = attr(tag, "points").trim().split(/\s+/).map(pair =>
        pair.split(",").map(Number).map((value, idx) => idx === 0 ? sx(value) : sy(value))
      );
      assert.ok(streams[i].includes(`${fmt(points[0][0])} ${fmt(points[0][1])} m`));
      assert.ok(streams[i].includes(`${fmt(points.at(-1)[0])} ${fmt(points.at(-1)[1])} l`));
    }
    if (mode === "raw") {
      for (const dimension of drawing.elevations.facades.find(f => f.facade === marker.facade).dimensions) {
        assert.ok(streams[i].includes(`(${dimension.label}) Tj`), `missing raw dimension label ${dimension.label}`);
      }
    } else {
      assert.doesNotMatch(streams[i], /\(12\.00 m\) Tj/);
    }
  }
});

test("3D sheets derive from canonical geometry3D and share the selected facade's roof profile", () => {
  const model = makeModel();
  const drawing = makeDrawing(model);
  const result = exporter.export({ drawingDocument: drawing });
  const streams = pageStreams(result.buffer.toString("binary"));
  const geo3D = drawing.geometry3D;
  for (let i = 8; i < 12; i++) {
    const marker = sheetMarkers(streams[i])[0];
    assert.equal(marker.representation, "3D");
    const record = drawing.elevations.facades.find(f => f.facade === marker.facade);
    const expectedWallSolids = record.storeys.flatMap(level => level.wallBands).length;
    assert.equal((streams[i].match(/0 G 0\.85 g 0\.7 w \[\] 0 d/g) ?? []).length, expectedWallSolids);
    assert.equal((streams[i].match(/0\.15 0\.30 0\.60 RG 0\.6 w \[\] 0 d/g) ?? []).length, geo3D.roof.faces.length);
    const noteCount = [...record.unmodeled, ...record.storeys.flatMap(s => s.unmodeled), ...record.roof.unmodeled].length;
    if (noteCount) assert.match(streams[i], /UNMODELED \/ UNVERIFIED NOTES/);

    const profileLine = streams[i].match(/0 G 1\.1 w \[\] 0 d\n([\s\S]*?)\n0 G 0 g/)[1];
    const points = profileLine.match(/(-?\d+\.\d+) (-?\d+\.\d+) [ml]/g).map(pair => pair.split(" ").map(Number));
    assert.equal(points.length, record.roof.profile.length);
    for (let j = 1; j < points.length; j++) {
      const dx = points[j][0] - points[j - 1][0];
      const dy = points[j][1] - points[j - 1][1];
      assert.ok(dx > 0);
      assert.ok(Math.sign(dy) === Math.sign(record.roof.profile[j].z - record.roof.profile[j - 1].z));
    }
  }
});

test("tracks revision and modelHash across all 12 pages and rejects mismatched or unavailable geometry", () => {
  const model = makeModel();
  const first = makeDrawing(model, { revision: "REV-1", modelHash: modelHashOf(model, "REV-1") });
  const second = makeDrawing(model, { revision: "REV-2", modelHash: modelHashOf(model, "REV-2") });
  for (const drawing of [first, second]) {
    const result = exporter.export({ drawingDocument: drawing });
    const streams = pageStreams(result.buffer.toString("binary"));
    assert.equal(result.revision, drawing.revision);
    assert.equal(result.modelHash, drawing.modelHash);
    for (const stream of streams) {
      assert.ok(stream.includes(`REV=${drawing.revision} HASH=${drawing.modelHash}`));
      assert.ok(stream.includes(`MODEL HASH: ${drawing.modelHash}`));
      assert.ok(stream.includes(`REV: ${drawing.revision}`));
    }
  }
  const wrong = structuredClone(first);
  wrong.elevations.facades[0].revision = "OTHER";
  assert.throws(() => exporter.export({ drawingDocument: wrong }), /AFRICAD_ELEVATION_PDF_REVISION_MISMATCH/);

  const no3D = structuredClone(first);
  no3D.elevations = null;
  no3D.geometry3D = null;
  assert.throws(() => exporter.export({ drawingDocument: no3D }), /AFRICAD_ELEVATION_PDF_GEOMETRY_UNAVAILABLE/);
  const missing3D = structuredClone(first);
  missing3D.geometry3D = null;
  assert.throws(() => exporter.export({ drawingDocument: missing3D }), /AFRICAD_ELEVATION_PDF_3D_GEOMETRY_UNAVAILABLE/);
  assert.throws(() => exporter.export({}), /AFRICAD_ELEVATION_PDF_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => exporter.export({ drawingDocument: first, pageSize: "A0" }), /AFRICAD_ELEVATION_PDF_PAGE_SIZE_UNSUPPORTED/);
  assert.throws(() => exporter.export({ drawingDocument: first, scale: 0 }), /AFRICAD_ELEVATION_PDF_SCALE_INVALID/);
  assert.throws(() => exporter.export({ drawingDocument: first, pageSize: "A4", scale: 10 }), /AFRICAD_ELEVATION_PDF_SCALE_DOES_NOT_FIT/);
});

test("derives rotated-building 3D sheets from each facade's siteFrame", () => {
  const model = makeModel({
    site: { width: 40000, depth: 40000 },
    building: { width: 12000, depth: 9000, origin: { x: 12000, y: 12000 }, orientation: 45 }
  });
  const rotatedHash = modelHashOf(model, "ROT-45");
  const drawing = makeDrawing(model, { revision: "ROT-45", modelHash: rotatedHash });
  const result = exporter.export({ drawingDocument: drawing });
  assert.equal(result.pageCount, 12);
  const streams = pageStreams(result.buffer.toString("binary"));
  assert.deepEqual(result.order, expectedOrder());
  for (let i = 8; i < 12; i++) {
    const marker = sheetMarkers(streams[i])[0];
    assert.equal(marker.representation, "3D");
    assert.ok(streams[i].includes(`REV=ROT-45 HASH=${rotatedHash}`));
    assert.match(streams[i], /COMPASS: UNVERIFIED/);
    assert.match(streams[i], /orientation 45/);
    const record = drawing.elevations.facades.find(f => f.facade === marker.facade);
    assert.equal((streams[i].match(/0 G 0\.85 g 0\.7 w \[\] 0 d/g) ?? []).length,
      record.storeys.flatMap(level => level.wallBands).length);
  }
});

test("exposes the package through the architectural exporter without altering single-sheet output", async () => {
  const drawing = makeDrawing(makeModel());
  const options = { drawingDocument: drawing, generatedAt: "2026-12-24T00:00:00.000Z" };
  const packageResult = await exportAfriCADElevationPdf(options);
  assert.equal(packageResult.pageCount, 12);
  const architectural = createAfriCADArchitecturalPdfExporter();
  const delegated = await architectural.exportElevationPackage(options);
  assert.equal(delegated.pageCount, 12);
  assert.equal(delegated.buffer.toString("binary"), packageResult.buffer.toString("binary"));
  const singlePage = architectural.export({ drawingDocument: drawing, scale: 150 });
  assert.match(singlePage.buffer.toString("binary"), /\/Count 1/);
  assert.equal(singlePage.storeyId, "ground");
});
