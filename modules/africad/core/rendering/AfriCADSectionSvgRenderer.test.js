import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import { createAfriCADSectionSvgRenderer } from "./AfriCADSectionSvgRenderer.js";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const modelHashOf = (model, revision = model.revision ?? "1") => sha256(JSON.stringify({ ...model, revision: String(revision) }));
const geometry2D = createAfriCAD2DGeometryEngine();
const geometry3D = createAfriCAD3DGeometryEngine();
const renderer = createAfriCADSectionSvgRenderer();

const modelInput = {
  project: { id: "section-svg", name: "Section SVG House", jurisdiction: { country: "NG", state: "Lagos" } },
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
  // Cut runs north-south in site coordinates (canonical geometry is translated by building.origin 3000,3000),
  // crossing the north wall at site y=3000 and front-window at site x 8000..9800, plus both roof edges.
  sections: [{ id: "S-01", name: "Section A-A", storeyId: "ground", cut: { start: { x: 9000, y: 1000 }, end: { x: 9000, y: 13000 } }, viewDirection: "LEFT" }],
  roof: { type: "flat" }
};

const makeDoc = (revision = "3") => {
  const model = createAfriCADBuildingModel(modelInput);
  return createAfriCADDrawingDocument({ model, geometry: geometry2D.generate(model), geometry3D: geometry3D.generate(model), revision, modelHash: modelHashOf(model, revision) });
};

test("renders raw and finished section SVG with deterministic metadata", () => {
  const drawing = makeDoc("5");
  const raw = renderer.render({ drawingDocument: drawing, sectionId: "S-01", mode: "raw" });
  const finished = renderer.render({ drawingDocument: drawing, sectionId: "S-01", mode: "finished" });
  assert.match(raw, /data-drawing="section"/);
  assert.match(raw, /data-section-id="S-01"/);
  assert.match(raw, /data-mode="raw"/);
  assert.match(finished, /data-mode="finished"/);
  assert.match(raw, /data-revision="5"/);
  assert.match(raw, new RegExp(`data-model-hash="${drawing.modelHash}"`));
  assert.match(raw, /A-WALL-CUT/);
  assert.match(raw, /A-OPENING-CUT/);
  assert.match(raw, /roof-cut-profile/);
  assert.notEqual(raw, finished);
});

test("section SVG uses actual cut widths from geometry (no symbolic fixed marker)", () => {
  // Cut runs north-south across the north wall (east-west wall, thickness 200mm) at site x=9000.
  // Actual cut width must be 200mm in SVG units.
  const model = createAfriCADBuildingModel({
    project: { id: "section-svg", name: "Section SVG House", jurisdiction: { country: "NG", state: "Lagos" } },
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
      openings: [{ id: "front-window", type: "window", wallId: "perimeter-north", offset: 5000, width: 1800, height: 1200, sillHeight: 900 }],
      partitions: []
    }],
    sections: [{ id: "S-N", name: "North Cut", storeyId: "ground", cut: { start: { x: 9000, y: 1000 }, end: { x: 9000, y: 13000 } }, viewDirection: "LEFT" }],
    roof: { type: "flat" }
  });
  const drawing = createAfriCADDrawingDocument({ model, geometry: geometry2D.generate(model), geometry3D: geometry3D.generate(model), revision: "5", modelHash: modelHashOf(model, "5") });
  const raw = renderer.render({ drawingDocument: drawing, sectionId: "S-N", mode: "raw" });
  const wallRect = raw.match(/<rect[^>]*data-layer="A-WALL-CUT"[^>]*data-wall-id="perimeter-north"[^>]*\/>/)?.[0];
  assert.ok(wallRect);
  const width = Number(wallRect.match(/\bwidth="([^"]+)"/)[1]);
  assert.ok(Math.abs(width - 200) < 0.5, `expected actual 200mm cut width, got ${width}`);
});

test("rejects section svg render on revision/hash mismatch", () => {
  const drawing = makeDoc("5");
  const bad = { ...drawing, revision: "9", sections: { ...drawing.sections, revision: "9" } };
  assert.throws(() => renderer.render({ drawingDocument: bad, sectionId: "S-01", mode: "raw" }), /AFRICAD_SECTION_SVG_REVISION_MISMATCH/);
});
