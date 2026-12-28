import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCAD2DSvgRenderer } from "../rendering/AfriCAD2DSvgRenderer.js";
import { createAfriCADArchitecturalPdfExporter } from "../export/AfriCADArchitecturalPdfExporter.js";
import { createAfriCADDrawingDocument } from "./AfriCADDrawingDocument.js";
import {
  AFRICAD_NO_3D_STRUCTURAL_GEOMETRY_NOTE,
  AFRICAD_STRUCTURAL_KIND_RULES,
  AFRICAD_RAW_ANNOTATION_SCALAR_KINDS,
  AFRICAD_STRUCTURAL_UNMODELED,
  assertAfriCADDrawingDocumentShape,
  computeAfriCADModelHash,
  getAfriCADArchitecturalDimensions,
  getAfriCADCanonicalDimensions,
  getAfriCADStructuralDimensions,
  resolveAfriCADDrawingDocument
} from "./AfriCADRevisionIntegrity.js";

const REVISION = "R7";
const pdfText = buffer => buffer.toString("binary");

const canonicalModel = () => createAfriCADBuildingModel({
  project: { id: "canonical-dimensions", name: "Canonical Dimensions House" },
  site: { width: 26000, depth: 22000 },
  building: { width: 14000, depth: 10000, origin: { x: 3000, y: 4000 } },
  storeys: [
    {
      id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
      rooms: [
        { id: "living", name: "Living Room", type: "livingRoom", x: 0, y: 0, width: 7000, depth: 4000, ceilingHeightMm: 2900 },
        { id: "dining", name: "Dining Room", type: "diningRoom", x: 7000, y: 0, width: 5000, depth: 4000, ceilingHeightMm: 2900 },
        { id: "bedroom", name: "Bedroom", type: "bedroom", x: 0, y: 4000, width: 7000, depth: 4000, ceilingHeightMm: 2800 }
      ],
      walls: [
        { id: "ext-north", start: { x: 0, y: 0 }, end: { x: 14000, y: 0 }, thickness: 200, height: 3000, classification: "EXTERNAL" },
        { id: "ext-south", start: { x: 0, y: 10000 }, end: { x: 14000, y: 10000 }, thickness: 200, height: 3000, classification: "EXTERNAL" },
        { id: "int-mid", start: { x: 0, y: 4000 }, end: { x: 7000, y: 4000 }, thickness: 120, height: 3000, classification: "INTERNAL" }
      ],
      openings: [
        { id: "front-door", type: "door", wallId: "ext-north", offset: 1200, width: 950, height: 2100, sillHeight: 0 },
        { id: "living-window", type: "window", wallId: "ext-north", offset: 4000, width: 1500, height: 1200, sillHeight: 900 },
        { id: "interior-door", type: "door", wallId: "int-mid", offset: 2000, width: 800, height: 2050, sillHeight: 0 }
      ],
      livingDiningArrangement: "HALF_WALL_DEMARCATION", clearPassageWidthMm: 1200,
      partitions: [{
        id: "half-screen", type: "HALF_WALL_DEMARCATION", roomA: "living", roomB: "dining",
        start: { x: 7000, y: 0 }, end: { x: 7000, y: 2800 },
        thickness: 150, height: 1100, material: "rendered block"
      }]
    },
    {
      id: "first", name: "First Floor", elevation: 3000, height: 2800,
      rooms: [
        { id: "upper-living", name: "Upper Living", type: "livingRoom", x: 0, y: 0, width: 6000, depth: 4000, ceilingHeightMm: 2700 },
        { id: "upper-dining", name: "Upper Dining", type: "diningRoom", x: 6000, y: 0, width: 5000, depth: 4000, ceilingHeightMm: 2700 }
      ],
      walls: [
        { id: "ext-north", start: { x: 0, y: 0 }, end: { x: 14000, y: 0 }, thickness: 200, height: 2800, classification: "EXTERNAL" }
      ],
      openings: [
        { id: "upper-window", type: "window", wallId: "ext-north", offset: 3000, width: 1200, height: 1100, sillHeight: 1000 }
      ],
      livingDiningArrangement: "DECORATIVE_PARTITION", clearPassageWidthMm: 1200,
      partitions: [{
        id: "decor-screen", type: "DECORATIVE_PARTITION", roomA: "upper-living", roomB: "upper-dining",
        start: { x: 6000, y: 0 }, end: { x: 6000, y: 2600 },
        thickness: 50, height: 2400
      }]
    }
  ]
});

const canonicalFixture = () => {
  const model = canonicalModel();
  const geometry = createAfriCAD2DGeometryEngine().generate(model);
  const geometry3D = createAfriCAD3DGeometryEngine().generate(model);
  const modelHash = computeAfriCADModelHash(model, REVISION);
  const document = createAfriCADDrawingDocument({ model, geometry, geometry3D, revision: REVISION, modelHash });
  return { model, geometry, geometry3D, modelHash, document };
};

const REQUIRED_KINDS = [
  "BUILDING_EDGE", "BUILDING_WIDTH", "BUILDING_DEPTH",
  "BUILDING_ORIGIN_OFFSET_X", "BUILDING_ORIGIN_OFFSET_Y",
  "SITE_CLEARANCE", "SITE_WIDTH", "SITE_DEPTH",
  "WALL_LENGTH", "WALL_THICKNESS", "WALL_HEIGHT", "WALL_POSITION_X", "WALL_POSITION_Y", "WALL_CHAIN",
  "ROOM_EDGE", "ROOM_WIDTH", "ROOM_DEPTH", "ROOM_AREA", "ROOM_CEILING_HEIGHT",
  "OPENING_OFFSET", "OPENING_END_OFFSET", "OPENING_WIDTH", "OPENING_HEIGHT",
  "OPENING_SILL_HEIGHT", "OPENING_HEAD_HEIGHT",
  "PARTITION_LENGTH", "PARTITION_THICKNESS", "PARTITION_HEIGHT",
  "PARTITION_POSITION_X", "PARTITION_POSITION_Y", "CLEAR_PASSAGE_WIDTH",
  "STOREY_ELEVATION", "STOREY_HEIGHT",
  ...Object.keys(AFRICAD_STRUCTURAL_KIND_RULES)
];

const REQUIRED_CATEGORIES = [
  "BUILDING_FOOTPRINT", "SITE_SETTING_OUT", "SETTING_OUT_CHAIN",
  "WALL", "ROOM", "OPENING", "PARTITION", "STOREY", "STRUCTURAL"
];

test("every canonical dimension record carries a stable ID, category, mm value and source reference", () => {
  const { document, modelHash } = canonicalFixture();
  const records = getAfriCADCanonicalDimensions(document);
  assert.equal(document.units, "mm");
  assert.equal(document.revision, REVISION);
  assert.equal(document.modelHash, modelHash);
  assert.equal(document.dimensionProvenance.revision, REVISION);
  assert.equal(document.dimensionProvenance.modelHash, modelHash);
  assert.equal(document.dimensionProvenance.units, "mm");
  assert.equal(document.dimensionProvenance.recordCount, records.length);
  assert.equal(new Set(records.map(record => record.id)).size, records.length);
  assert.equal(new Set(records.map(record => record.kind)).size >= REQUIRED_KINDS.length, true);
  for (const kind of REQUIRED_KINDS) assert.ok(records.some(record => record.kind === kind), `missing kind: ${kind}`);
  for (const category of REQUIRED_CATEGORIES) {
    assert.ok(records.some(record => record.category === category), `missing category: ${category}`);
  }
  assert.deepEqual([...document.dimensionProvenance.categories].sort(), [...REQUIRED_CATEGORIES].sort());
  for (const record of records) {
    assert.equal(typeof record.id, "string");
    assert.ok(record.id.length > 0);
    assert.equal(typeof record.category, "string");
    assert.ok(record.category.length > 0);
    if (record.kind === "ROOM_AREA") {
      assert.equal(record.unit, "mm2");
      assert.match(record.label, /m²$/);
    } else {
      assert.equal(record.unit, "mm");
    }
    assert.equal(typeof record.valueMm, "number");
    assert.ok(Number.isFinite(record.valueMm) && record.valueMm >= 0);
    assert.equal(typeof record.label, "string");
    assert.ok(record.label.length > 0);
    assert.ok(["INTERNAL", "EXTERNAL", "LEVEL"].includes(record.classification), record.id);
    assert.equal(typeof record.sourceRef, "string");
    assert.match(record.sourceRef, /^model\//);
    assert.equal(typeof record.sourceElement?.type, "string");
    assert.equal(typeof record.sourceElement?.id, "string");
    assert.equal(record.revision, REVISION);
    assert.equal(record.modelHash, modelHash);
    assert.equal(Object.isFrozen(record), true);
    if (record.lengthMm !== undefined) assert.ok(Math.abs(record.lengthMm - record.valueMm) < 1e-6);
  }
  assert.equal(assertAfriCADDrawingDocumentShape(document).modelHash, modelHash);
});

test("classifies interior and exterior dimensions and links door/window records to their source elements", () => {
  const { document } = canonicalFixture();
  const records = getAfriCADCanonicalDimensions(document);
  const ofElement = (type, id, kind) => records.find(record =>
    record.sourceElement?.type === type && record.sourceElement?.id === id && record.kind === kind
  );

  assert.equal(ofElement("wall", "ext-north", "WALL_LENGTH").classification, "EXTERNAL");
  assert.equal(ofElement("wall", "int-mid", "WALL_LENGTH").classification, "INTERNAL");
  assert.equal(ofElement("wall", "int-mid", "WALL_HEIGHT").classification, "INTERNAL");
  assert.equal(ofElement("room", "living", "ROOM_EDGE").classification, "INTERNAL");
  assert.equal(ofElement("partition", "half-screen", "PARTITION_LENGTH").classification, "INTERNAL");
  assert.ok(records.filter(record => record.kind === "STOREY_HEIGHT").every(record => record.classification === "LEVEL"));
  assert.ok(records.filter(record => record.kind === "BUILDING_EDGE").every(record => record.classification === "EXTERNAL"));
  assert.ok(records.filter(record => record.kind === "SITE_CLEARANCE").every(record => record.classification === "EXTERNAL"));

  const frontDoor = ofElement("door", "front-door", "OPENING_HEIGHT");
  const livingWindow = ofElement("window", "living-window", "OPENING_HEIGHT");
  const interiorDoor = ofElement("door", "interior-door", "OPENING_HEIGHT");
  assert.equal(frontDoor.classification, "EXTERNAL");
  assert.equal(frontDoor.sourceElement.wallId, "ext-north");
  assert.equal(frontDoor.sourceRef, "model/storeys/ground/openings/front-door");
  assert.equal(frontDoor.valueMm, 2100);
  assert.equal(ofElement("door", "front-door", "OPENING_WIDTH").valueMm, 950);
  assert.equal(ofElement("door", "front-door", "OPENING_SILL_HEIGHT").valueMm, 0);
  assert.equal(ofElement("door", "front-door", "OPENING_HEAD_HEIGHT").valueMm, 2100);
  assert.equal(livingWindow.classification, "EXTERNAL");
  assert.equal(livingWindow.sourceElement.wallId, "ext-north");
  assert.equal(livingWindow.valueMm, 1200);
  assert.equal(ofElement("window", "living-window", "OPENING_WIDTH").valueMm, 1500);
  assert.equal(ofElement("window", "living-window", "OPENING_SILL_HEIGHT").valueMm, 900);
  assert.equal(ofElement("window", "living-window", "OPENING_HEAD_HEIGHT").valueMm, 2100);
  assert.equal(interiorDoor.classification, "INTERNAL");
  assert.equal(interiorDoor.sourceElement.wallId, "int-mid");
  assert.equal(interiorDoor.valueMm, 2050);
  assert.equal(ofElement("door", "interior-door", "OPENING_OFFSET").valueMm, 2000);
  assert.equal(ofElement("window", "upper-window", "OPENING_SILL_HEIGHT").valueMm, 1000);
});

test("records actual partition heights, room/storey/wall scalars and setting-out offsets without fabricating values", () => {
  const { model, document } = canonicalFixture();
  const records = getAfriCADCanonicalDimensions(document);
  const by = (kind, id) => records.find(record => record.kind === kind && record.sourceElement?.id === id);

  assert.equal(by("PARTITION_HEIGHT", "half-screen").valueMm, 1100);
  assert.equal(by("PARTITION_HEIGHT", "half-screen").label, "H=1.1 m");
  assert.equal(by("PARTITION_HEIGHT", "half-screen").sourceElement.partitionType, "HALF_WALL_DEMARCATION");
  assert.equal(by("PARTITION_HEIGHT", "decor-screen").valueMm, 2400);
  assert.equal(by("PARTITION_HEIGHT", "decor-screen").label, "H=2.4 m");
  assert.equal(by("PARTITION_HEIGHT", "decor-screen").sourceElement.partitionType, "DECORATIVE_PARTITION");
  assert.equal(by("PARTITION_LENGTH", "half-screen").valueMm, 2800);
  assert.equal(by("PARTITION_THICKNESS", "decor-screen").valueMm, 50);

  assert.equal(by("STOREY_HEIGHT", "ground").valueMm, 3000);
  assert.equal(by("STOREY_ELEVATION", "ground").valueMm, 0);
  assert.equal(by("STOREY_HEIGHT", "first").valueMm, 2800);
  assert.equal(by("STOREY_ELEVATION", "first").valueMm, 3000);
  assert.equal(by("STOREY_ELEVATION", "first").label, "+3.00 m");
  assert.equal(by("WALL_HEIGHT", "int-mid").valueMm, 3000);
  assert.equal(by("WALL_THICKNESS", "ext-north").valueMm, 200);
  assert.equal(by("WALL_THICKNESS", "int-mid").valueMm, 120);
  assert.equal(by("ROOM_WIDTH", "living").valueMm, 7000);
  assert.equal(by("ROOM_DEPTH", "living").valueMm, 4000);
  assert.equal(by("ROOM_AREA", "living").valueMm, 28000000);
  assert.equal(by("ROOM_AREA", "living").label, "28.00 m²");
  assert.equal(by("ROOM_CEILING_HEIGHT", "living").valueMm, 2900);
  assert.equal(by("ROOM_CEILING_HEIGHT", "bedroom").valueMm, 2800);
  assert.equal(by("CLEAR_PASSAGE_WIDTH", "ground").valueMm, 1200);
  assert.equal(by("CLEAR_PASSAGE_WIDTH", "first").valueMm, 1200);
  assert.equal(by("BUILDING_WIDTH", "building").valueMm, model.building.width);
  assert.equal(by("BUILDING_DEPTH", "building").valueMm, model.building.depth);
  assert.equal(by("BUILDING_ORIGIN_OFFSET_X", "building").valueMm, model.building.origin.x);
  assert.equal(by("BUILDING_ORIGIN_OFFSET_Y", "building").valueMm, model.building.origin.y);
  assert.equal(by("SITE_WIDTH", "site").valueMm, model.site.width);
  assert.equal(by("SITE_DEPTH", "site").valueMm, model.site.depth);

  assert.equal(document.dimensionProvenance.unmodeled.length > 0, true);
  assert.equal(records.some(record => /ROOF|FOUNDATION|MEP/.test(record.kind)), false);
  assert.throws(() => assertAfriCADDrawingDocumentShape({
    ...document,
    dimensionRecords: [...document.dimensionRecords, { ...document.dimensionRecords[0], id: "fabricated-roof-overhang", valueMm: 600 }]
  }), /AFRICAD_DRAWING_DOCUMENT_INVALID/);
});

test("Raw 2D SVG and Architectural Drawing PDF consume identical canonical records, revision and model hash", () => {
  const { model, geometry, geometry3D, modelHash, document } = canonicalFixture();
  const renderer = createAfriCAD2DSvgRenderer();
  const pdfExporter = createAfriCADArchitecturalPdfExporter();
  const records = getAfriCADCanonicalDimensions(document);

  const generatedAt = "2026-12-26T00:00:00.000Z";
  const svgRaw = renderer.render({ drawingDocument: document, mode: "raw" });
  const svgFinished = renderer.render({ drawingDocument: document, mode: "finished" });
  const pdfRaw = pdfText(pdfExporter.export({ model, geometry, geometry3D, revision: REVISION, mode: "raw", generatedAt }).buffer);
  const pdfFinished = pdfText(pdfExporter.export({ drawingDocument: document, mode: "finished", generatedAt }).buffer);
  const pdfFromDocument = pdfText(pdfExporter.export({ drawingDocument: document, mode: "raw", generatedAt }).buffer);
  const canonicalLines = stream => stream.split("\n").filter(line =>
    line.startsWith("% AFRICAD_ARCHITECTURAL_DRAWING ") || line.startsWith("% DIMENSION=")
  );
  assert.deepEqual(canonicalLines(pdfRaw), canonicalLines(pdfFromDocument));

  assert.match(svgRaw, new RegExp(`data-revision="${REVISION}" data-model-hash="${modelHash}"`));
  assert.match(svgFinished, new RegExp(`data-revision="${REVISION}" data-model-hash="${modelHash}"`));
  assert.match(pdfRaw, new RegExp(`% AFRICAD_ARCHITECTURAL_DRAWING REV=${REVISION} HASH=${modelHash} UNITS=mm`));
  assert.match(pdfRaw, new RegExp(`\\(MODEL HASH: ${modelHash}\\) Tj`));
  assert.match(pdfRaw, /\(SHEET: [^)]*REV: R7\) Tj/);
  assert.match(pdfFinished, new RegExp(`% AFRICAD_ARCHITECTURAL_DRAWING REV=${REVISION} HASH=${modelHash} UNITS=mm`));
  assert.match(pdfFinished, new RegExp(`\\(MODEL HASH: ${modelHash}\\) Tj`));

  const svgAttrs = [...svgRaw.matchAll(/<g\s+id="dimension-[^"]+"\s+data-dimension-id="([^"]+)"([^>]*?)\/?>/g)]
    .map(match => {
      const attrs = Object.fromEntries([...match[2].matchAll(/data-([a-z-]+)="([^"]*)"/g)].map(a => [a[1], a[2]]));
      return { "dimension-id": match[1], ...attrs };
    });
  assert.equal(svgAttrs.length, records.length);

  for (const [index, record] of records.entries()) {
    const svg = svgAttrs[index];
    assert.equal(svg["dimension-id"], record.id);
    assert.equal(svg["dimension-kind"], record.kind);
    assert.equal(svg["dimension-category"], record.category);
    assert.equal(svg["dimension-classification"], record.classification);
    assert.equal(svg["value-mm"], String(record.valueMm));
    assert.equal(svg.unit, record.unit);
    assert.equal(svg.label, record.label);
    assert.equal(svg["source-ref"], record.sourceRef);
    assert.equal(svg["entity-id"], record.sourceElement.id);
    assert.equal(svg["model-revision"], REVISION);
    assert.equal(svg["model-hash"], modelHash);

    // Scope 3: Raw PDF retains the complete canonical record set; Finished PDF suppresses raw-only dimension comments.
    const rawLine = pdfRaw.split("\n").find(item => item.startsWith(`% DIMENSION=${record.id} `));
    assert.ok(rawLine, `PDF missing canonical record: ${record.id}`);
    assert.ok(rawLine.includes(`KIND=${record.kind} `));
    assert.ok(rawLine.includes(`CATEGORY=${record.category} `));
    assert.ok(rawLine.includes(`CLASSIFICATION=${record.classification} `));
    assert.ok(rawLine.includes(`VALUE_MM=${record.valueMm} `));
    assert.ok(rawLine.includes(`UNIT=${record.unit} `));
    assert.ok(rawLine.includes(`LABEL=${record.label} `));
    assert.ok(rawLine.includes(`SOURCE=${record.sourceRef} `));
    assert.ok(rawLine.includes(`ENTITY=${record.sourceElement.id} `));
    assert.ok(rawLine.includes(`REVISION=${REVISION} MODEL_HASH=${modelHash}`));
    assert.equal(
      pdfFinished.split("\n").some(item => item.startsWith(`% DIMENSION=${record.id} `)),
      false,
      `Finished PDF must suppress raw-only dimension comment: ${record.id}`
    );
  }

  assert.equal(svgFinished.includes("data-dimension-id"), false);
  assert.equal(svgFinished.includes('data-layer="A-DIMS"'), false);
  assert.match(svgRaw, /<text id="partition-height-half-screen"[^>]*>H=1\.1 m<\/text>/);
  assert.match(svgRaw, /<text id="partition-height-decor-screen"[^>]*>H=2\.4 m<\/text>/);
  assert.match(svgFinished, /<text id="partition-height-half-screen"[^>]*>H=1\.1 m<\/text>/);
  assert.match(pdfRaw, /\(H=1\.1 m\) Tj/);
  assert.match(pdfFinished, /\(H=1\.1 m\) Tj/);
  const pdfFirstStorey = pdfText(pdfExporter.export({ drawingDocument: document, storeyId: "first", generatedAt }).buffer);
  assert.match(pdfFirstStorey, /\(H=2\.4 m\) Tj/);
});

test("derives structural dimensions from actual 3D model geometry and reports unmodelled elements", () => {
  const { document, modelHash, geometry3D } = canonicalFixture();
  const structural = getAfriCADStructuralDimensions(document);
  const architectural = getAfriCADArchitecturalDimensions(document);
  const records = getAfriCADCanonicalDimensions(document);

  assert.equal(structural.length + architectural.length, records.length);
  assert.ok(structural.length > 0);
  assert.equal(document.dimensionProvenance.structural.recordCount, structural.length);
  assert.equal(document.dimensionProvenance.structural.geometrySource, "geometry3d");
  assert.deepEqual([...document.dimensionProvenance.structural.categories].sort(), ["STRUCTURAL"]);
  assert.deepEqual(
    [...document.dimensionProvenance.structural.kinds].sort(),
    [...new Set(structural.map(record => record.kind))].sort()
  );
  assert.deepEqual(
    [...document.dimensionProvenance.structural.unmodeled].sort(),
    [...AFRICAD_STRUCTURAL_UNMODELED].sort()
  );
  for (const note of AFRICAD_STRUCTURAL_UNMODELED) {
    assert.ok(document.dimensionProvenance.unmodeled.includes(note));
  }
  assert.ok(document.dimensionProvenance.unmodeled.some(note => /foundations/i.test(note)));
  assert.ok(document.dimensionProvenance.unmodeled.some(note => /columns|beams|lintels|slab thickness/i.test(note)));

  const byId = new Map(structural.map(record => [record.id, record]));
  const of = (kind, storeyId, elementId) => structural.find(record =>
    record.kind === kind && record.sourceElement?.storeyId === storeyId &&
    record.sourceElement?.id === elementId
  );

  assert.equal(byId.get("structural-footprint-width").valueMm, 14000);
  assert.equal(byId.get("structural-footprint-depth").valueMm, 10000);
  assert.equal(byId.get("structural-overall-height").valueMm, geometry3D.topElevation);
  assert.equal(byId.get("structural-overall-height").valueMm, 5800);
  assert.equal(byId.get("structural-overall-height").sourceRef, "model/geometry3d/topElevation");

  assert.equal(of("STRUCTURAL_FLOOR_ELEVATION", "ground", "ground").valueMm, 0);
  assert.equal(of("STRUCTURAL_FLOOR_ELEVATION", "ground", "ground").label, "+0.00 m");
  assert.equal(of("STRUCTURAL_FLOOR_ELEVATION", "first", "first").valueMm, 3000);
  assert.equal(of("STRUCTURAL_FLOOR_TO_FLOOR", "ground", "ground").valueMm, 3000);
  assert.equal(of("STRUCTURAL_FLOOR_TO_FLOOR", "first", "first").valueMm, 2800);
  assert.equal(of("STRUCTURAL_FLOOR_SPAN_X", "ground", "ground").valueMm, 14000);
  assert.equal(of("STRUCTURAL_FLOOR_SPAN_Y", "first", "first").valueMm, 10000);
  assert.equal(of("STRUCTURAL_FLOOR_SPAN_X", "ground", "ground").sourceRef, "model/geometry3d/storeys/ground/floor");

  assert.equal(of("STRUCTURAL_WALL_LENGTH", "ground", "ext-north").valueMm, 14000);
  assert.equal(of("STRUCTURAL_WALL_THICKNESS", "ground", "ext-north").valueMm, 200);
  assert.equal(of("STRUCTURAL_WALL_THICKNESS", "ground", "int-mid").valueMm, 120);
  assert.equal(of("STRUCTURAL_WALL_HEIGHT", "first", "ext-north").valueMm, 2800);
  assert.equal(of("STRUCTURAL_WALL_LENGTH", "ground", "int-mid").classification, "INTERNAL");
  assert.equal(of("STRUCTURAL_WALL_LENGTH", "ground", "ext-north").classification, "EXTERNAL");

  // Full-height wall pier widths match the actual 3D solid slices between openings.
  const piers = structural.filter(record => record.kind === "STRUCTURAL_WALL_PIER_WIDTH");
  assert.equal(piers.length, 7);
  assert.deepEqual(
    piers.filter(record => record.sourceElement.wallId === "ext-north" && record.sourceElement.storeyId === "ground")
      .map(record => record.valueMm),
    [1200, 1850, 8500]
  );
  assert.deepEqual(
    piers.filter(record => record.sourceElement.wallId === "int-mid")
      .map(record => record.valueMm),
    [2000, 4200]
  );
  assert.deepEqual(
    piers.filter(record => record.sourceElement.storeyId === "first")
      .map(record => record.valueMm),
    [3000, 9800]
  );

  for (const record of structural) {
    assert.equal(record.category, "STRUCTURAL");
    assert.equal(record.scalar, true);
    assert.equal(record.unit, "mm");
    assert.equal(record.revision, REVISION);
    assert.equal(record.modelHash, modelHash);
    assert.match(record.sourceRef, /^model\/geometry3d\//);
    assert.equal(Object.isFrozen(record), true);
  }
  // Partitions are non-structural; no structural record may link to one.
  assert.equal(structural.some(record => record.sourceElement?.type === "partition"), false);
  assert.equal(structural.some(record => /FOUNDATION|COLUMN|BEAM|LINTEL|SLAB_THICKNESS|GRID/.test(record.kind)), false);
  assert.equal(assertAfriCADDrawingDocumentShape(document).modelHash, modelHash);
});

test("supports 2D-only structural derivation and rejects missing or inconsistent 3D geometry", () => {
  const { model, geometry, modelHash } = canonicalFixture();
  const document = createAfriCADDrawingDocument({ model, geometry, revision: REVISION, modelHash });
  const structural = getAfriCADStructuralDimensions(document);

  assert.equal(document.dimensionProvenance.structural.geometrySource, "geometry2d");
  assert.equal(document.dimensionProvenance.structural.recordCount, structural.length);
  assert.ok(document.dimensionProvenance.structural.unmodeled.includes(AFRICAD_NO_3D_STRUCTURAL_GEOMETRY_NOTE));
  assert.ok(document.dimensionProvenance.unmodeled.includes(AFRICAD_NO_3D_STRUCTURAL_GEOMETRY_NOTE));
  assert.equal(structural.some(record => record.kind === "STRUCTURAL_WALL_PIER_WIDTH"), false);
  assert.ok(structural.every(record => record.sourceRef.startsWith("model/geometry2d/")));
  assert.equal(assertAfriCADDrawingDocumentShape(document).modelHash, modelHash);

  const geometry3D = createAfriCAD3DGeometryEngine().generate(model);
  const make = geo3D => createAfriCADDrawingDocument({
    model, geometry, geometry3D: geo3D, revision: REVISION, modelHash
  });

  const noSolids = structuredClone(geometry3D);
  noSolids.storeys[0].walls[0].solids = [];
  assert.throws(() => make(noSolids), /AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID/);

  const shiftedFloor = structuredClone(geometry3D);
  shiftedFloor.storeys[1].floor[0].z += 500;
  assert.throws(() => make(shiftedFloor), /AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID/);

  const fabricatedPier = structuredClone(geometry3D);
  fabricatedPier.storeys[0].walls[0].solids[0].to += 250;
  assert.throws(() => make(fabricatedPier), /AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID/);

  const missingFootprint = structuredClone(geometry3D);
  missingFootprint.building.footprint.pop();
  assert.throws(() => make(missingFootprint), /AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID/);
});

test("3D wall solids tile the wall material around openings exactly", () => {
  const { model, geometry, geometry3D, modelHash } = canonicalFixture();
  const make = geo3D => createAfriCADDrawingDocument({
    model, geometry, geometry3D: geo3D, revision: REVISION, modelHash
  });
  const solids = (storeyIndex, wallId) =>
    geometry3D.storeys[storeyIndex].walls.find(wall => wall.id === wallId).solids
      .map(({ from, to, bottom, top }) => [from, to, bottom, top]);

  // Full-height piers between openings; doors leave only a lintel band;
  // windows leave both a sill band and a lintel band.
  assert.deepEqual(solids(0, "ext-north"), [
    [0, 1200, 0, 3000],
    [1200, 2150, 2100, 3000],
    [2150, 4000, 0, 3000],
    [4000, 5500, 0, 900],
    [4000, 5500, 2100, 3000],
    [5500, 14000, 0, 3000]
  ]);
  assert.deepEqual(solids(0, "int-mid"), [
    [0, 2000, 0, 3000],
    [2000, 2800, 2050, 3000],
    [2800, 7000, 0, 3000]
  ]);
  assert.deepEqual(solids(1, "ext-north"), [
    [0, 3000, 0, 2800],
    [3000, 4200, 0, 1000],
    [3000, 4200, 2100, 2800],
    [4200, 14000, 0, 2800]
  ]);
  assert.equal(make(structuredClone(geometry3D)).dimensionProvenance.structural.geometrySource, "geometry3d");
  assert.equal(make(null).dimensionProvenance.structural.geometrySource, "geometry2d");

  const tamper = (storeyIndex, wallId, mutate) => {
    const candidate = structuredClone(geometry3D);
    const wall = candidate.storeys[storeyIndex].walls.find(item => item.id === wallId);
    mutate(wall.solids);
    assert.throws(() => make(candidate), /AFRICAD_DRAWING_STRUCTURAL_GEOMETRY_INVALID/);
  };

  // Fabricating wall material inside an opening void.
  tamper(0, "int-mid", items => items.push({ ...items[1], bottom: 0, top: 2050 }));
  // Dropping a lintel or a window sill leaves a gap in the wall material.
  tamper(0, "int-mid", items => items.splice(1, 1));
  tamper(0, "ext-north", items => items.splice(3, 1));
  // Duplicate overlapping band and shifted band boundary break exact tiling.
  tamper(0, "int-mid", items => items.push({ ...items[1] }));
  tamper(0, "ext-north", items => { items[1].top = 2900; });
});

test("rejects invalid structural values, fabricated structural elements and broken provenance", () => {
  const { document, modelHash } = canonicalFixture();
  const structural = getAfriCADStructuralDimensions(document);
  const width = structural.find(record => record.kind === "STRUCTURAL_FOOTPRINT_WIDTH");
  for (const valueMm of [-14000, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => assertAfriCADDrawingDocumentShape({
      ...document,
      dimensionRecords: document.dimensionRecords.map(record =>
        record.id === width.id ? { ...record, valueMm } : record
      )
    }), /AFRICAD_DRAWING_DOCUMENT_INVALID/);
  }
  const storedElevation = structural.find(record => record.kind === "STRUCTURAL_FLOOR_ELEVATION" && record.valueMm === 0);
  assert.equal(assertAfriCADDrawingDocumentShape({
    ...document,
    dimensionRecords: document.dimensionRecords.map(record =>
      record.id === storedElevation.id ? { ...record, valueMm: 0 } : record
    )
  }).modelHash, modelHash);
  assert.throws(() => assertAfriCADDrawingDocumentShape({
    ...document,
    dimensionRecords: document.dimensionRecords.map(record =>
      record.id === storedElevation.id ? { ...record, valueMm: -300 } : record
    )
  }), /AFRICAD_DRAWING_DOCUMENT_INVALID/);

  const wall = structural.find(record => record.kind === "STRUCTURAL_WALL_LENGTH");
  for (const patch of [
    { sourceRef: "model/storeys/ground/walls/ext-north" },
    { category: "WALL" },
    { scalar: false },
    { sourceElement: { type: "column", id: "col-1", storeyId: "ground" } },
    { revision: "R8" },
    { modelHash: "f".repeat(64) }
  ]) {
    assert.throws(() => assertAfriCADDrawingDocumentShape({
      ...document,
      dimensionRecords: document.dimensionRecords.map(record =>
        record.id === wall.id ? { ...record, ...patch } : record
      )
    }), /AFRICAD_DRAWING_DOCUMENT_INVALID/);
  }

  // A fabricated structural element cannot be smuggled into the canonical records.
  assert.throws(() => assertAfriCADDrawingDocumentShape({
    ...document,
    dimensionRecords: [...document.dimensionRecords, {
      ...width,
      id: "structural-column-size",
      kind: "STRUCTURAL_COLUMN_WIDTH",
      valueMm: 300,
      label: "0.30 m",
      sourceRef: "model/geometry3d/storeys/ground/columns/c1",
      sourceElement: { type: "column", id: "c1", storeyId: "ground" }
    }]
  }), /AFRICAD_DRAWING_DOCUMENT_INVALID/);

  assert.throws(() => assertAfriCADDrawingDocumentShape({
    ...document,
    dimensionProvenance: {
      ...document.dimensionProvenance,
      structural: {
        ...document.dimensionProvenance.structural,
        recordCount: document.dimensionProvenance.structural.recordCount + 1
      }
    }
  }), /AFRICAD_DRAWING_DOCUMENT_INVALID/);
});

test("structural records keep stable IDs across regeneration and across storeys", () => {
  const { model, geometry, geometry3D, modelHash, document } = canonicalFixture();
  const regenerate = () => createAfriCADDrawingDocument({
    model: structuredClone(model),
    geometry: structuredClone(geometry),
    geometry3D: structuredClone(geometry3D),
    revision: REVISION,
    modelHash
  });
  const first = getAfriCADStructuralDimensions(document);
  const second = getAfriCADStructuralDimensions(regenerate());
  assert.deepEqual(first.map(record => record.id), second.map(record => record.id));
  assert.deepEqual(first.map(record => record.valueMm), second.map(record => record.valueMm));
  assert.equal(new Set(first.map(record => record.id)).size, first.length);

  // Wall IDs repeat on ground and first; storey-scoped IDs stay distinct.
  const extNorth = first.filter(record =>
    record.sourceElement?.type === "wall" && record.sourceElement?.id === "ext-north" &&
    record.kind === "STRUCTURAL_WALL_LENGTH"
  );
  assert.equal(extNorth.length, 2);
  assert.notEqual(extNorth[0].id, extNorth[1].id);
  assert.deepEqual(extNorth.map(record => record.valueMm), [14000, 14000]);
  assert.deepEqual(extNorth.map(record => record.sourceElement.storeyId), ["ground", "first"]);
});

test("legacy drawing documents without structural records remain readable and compatible", () => {
  const { model, geometry, modelHash, document } = canonicalFixture();
  const isStructuralRecordRecord = record =>
    record.category === "STRUCTURAL" || record.kind.startsWith("STRUCTURAL_");
  const architectural = getAfriCADArchitecturalDimensions(document);
  const legacy = {
    ...document,
    dimensionRecords: document.dimensionRecords.filter(record => !isStructuralRecordRecord(record)),
    dimensionProvenance: {
      revision: REVISION,
      modelHash,
      units: "mm",
      recordCount: architectural.length,
      categories: Object.freeze(document.dimensionProvenance.categories.filter(category => category !== "STRUCTURAL")),
      kinds: Object.freeze(document.dimensionProvenance.kinds.filter(kind => !kind.startsWith("STRUCTURAL_"))),
      unmodeled: document.dimensionProvenance.unmodeled
    }
  };
  assert.equal(assertAfriCADDrawingDocumentShape(legacy).modelHash, modelHash);
  assert.equal(getAfriCADStructuralDimensions(legacy).length, 0);
  assert.deepEqual(getAfriCADCanonicalDimensions(legacy), getAfriCADArchitecturalDimensions(document));

  const noRecords = { ...document };
  delete noRecords.dimensionRecords;
  delete noRecords.dimensionProvenance;
  assert.equal(assertAfriCADDrawingDocumentShape(noRecords).modelHash, modelHash);
  assert.equal(getAfriCADStructuralDimensions(noRecords).length, 0);
  assert.deepEqual(
    getAfriCADCanonicalDimensions(noRecords),
    [...document.building.dimensions, ...document.storeys.flatMap(storey => storey.dimensions)]
  );
  assert.equal(
    createAfriCAD2DSvgRenderer().render({ drawingDocument: noRecords, mode: "raw" }).includes("STRUCTURAL_"),
    false
  );
  assert.equal(
    pdfText(createAfriCADArchitecturalPdfExporter().export({
      drawingDocument: noRecords, mode: "raw"
    }).buffer).includes("KIND=STRUCTURAL_"),
    false
  );
  assert.equal(
    pdfText(createAfriCADArchitecturalPdfExporter().export({
      model, geometry, revision: REVISION, mode: "raw"
    }).buffer).includes("KIND=STRUCTURAL_"),
    true
  );
});

test("canonical SVG/PDF share canonical geometry, opening symbols and raw/finished separation", () => {
  const { model, geometry, geometry3D, modelHash, document } = canonicalFixture();
  const renderer = createAfriCAD2DSvgRenderer();
  const exporter = createAfriCADArchitecturalPdfExporter();
  const generatedAt = "2026-12-26T12:00:00.000Z";
  const canonicalRecords = getAfriCADCanonicalDimensions(document);
  const scalarKinds = new Set(AFRICAD_RAW_ANNOTATION_SCALAR_KINDS);
  const visibleScalars = canonicalRecords.filter(record => scalarKinds.has(record.kind));

  for (const mode of ["raw", "finished"]) {
    const svg = renderer.render({ drawingDocument: document, mode });
    const fromInputs = renderer.render({ model, geometry, geometry3D, revision: REVISION, mode });
    const pdf = pdfText(exporter.export({ model, drawingDocument: document, mode, generatedAt }).buffer);
    const pdfFromInputs = pdfText(exporter.export({
      model, geometry, geometry3D, revision: REVISION, mode, generatedAt
    }).buffer);
    assert.equal(svg, fromInputs);
    assert.equal(pdf, pdfFromInputs);
    assert.match(svg, new RegExp(`data-revision="${REVISION}" data-model-hash="${modelHash}"`));
    assert.ok(pdf.includes(`REV=${REVISION} HASH=${modelHash} UNITS=mm`));
    // Scope 3: Raw PDF retains complete canonical dimension comments; Finished PDF suppresses them.
    assert.equal(pdf.match(/% DIMENSION=/g)?.length ?? 0, mode === "raw" ? canonicalRecords.length : 0);
    assert.equal((svg.match(/data-dimension-id="/g) ?? []).length, mode === "raw" ? canonicalRecords.length : 0);
    assert.equal(pdf.match(/ c$/gm)?.length, 2, "both ground-storey door swings must be drawn as arcs");
    assert.match(svg, /id="door-swing-front-door"/);
    assert.match(svg, /id="window-symbol-living-window"/);
    assert.match(pdf, /\(H=1\.1 m\) Tj/);
  }

  const svgRaw = renderer.render({ drawingDocument: document, mode: "raw" });
  const svgFinished = renderer.render({ drawingDocument: document, mode: "finished" });
  const pdfRaw = pdfText(exporter.export({ model, drawingDocument: document, mode: "raw", generatedAt }).buffer);
  const pdfFinished = pdfText(exporter.export({ model, drawingDocument: document, mode: "finished", generatedAt }).buffer);

  // Finished presentation: white/light room interiors, solid black wall poche.
  assert.match(svgFinished, /fill="#FFFFFF" fill-opacity="1"/);
  assert.match(svgFinished, /fill="#000000"/);
  assert.ok(pdfFinished.includes("0.58 0.65 0.72 RG 1 1 1 rg 0.7 w [4 3] 0 d"));
  assert.ok(pdfFinished.includes("0 G 0 g 0.7 w"));
  // Finished PDF partition appearance is type-driven (canonical partition records):
  // ground-storey half-wall demarcation renders as solid black poche.
  assert.ok(pdfFinished.includes("0 G 0 g 0.8 w [] 0 d"));
  assert.equal(pdfFinished.includes("0 G 1 1 1 rg 0.8 w [4 2] 0 d"), false);
  // Raw technical annotations come from the same canonical scalar subset.
  for (const record of visibleScalars) {
    assert.ok(svgRaw.includes(`>${record.label}</text>`), `SVG raw missing scalar annotation: ${record.id}`);
    assert.ok(pdfRaw.includes(`(${record.label}) Tj`), `PDF raw missing scalar annotation: ${record.id}`);
  }
  assert.doesNotMatch(svgFinished, /data-layer="A-DIMS"/);
  assert.equal(svgFinished.includes("data-dimension-scalar"), false);
  assert.equal(pdfFinished.includes("0.06 0.46 0.49"), false);
  assert.equal(pdfFinished.includes("(14.00 m) Tj"), false);
  assert.ok(pdfRaw.includes("(14.00 m) Tj"));
  assert.ok(pdfRaw.includes("0.06 0.46 0.49 RG 0.7 w"));
  // Canonical room label anchor, not a renderer-recomputed polygon average.
  const room = document.storeys[0].rooms[0];
  const anchor = room.label.position;
  const expectedX = ((anchor.x + 1000) * 0.05).toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  const expectedY = ((document.site.depth + 1000 - anchor.y) * 0.05).toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  assert.match(svgRaw, new RegExp(`<text id="room-label-${room.id}" x="${expectedX}" y="${expectedY}"`));
});

test("SVG and PDF storey selection and revision overrides are revision/hash equivalent", () => {
  const { model, geometry, geometry3D, modelHash, document } = canonicalFixture();
  const renderer = createAfriCAD2DSvgRenderer();
  const exporter = createAfriCADArchitecturalPdfExporter();
  const generatedAt = "2026-12-26T12:00:00.000Z";

  const svgFirst = renderer.render({ drawingDocument: document, storeyId: "first", mode: "raw" });
  const pdfFirst = pdfText(exporter.export({ model, drawingDocument: document, storeyId: "first", mode: "raw", generatedAt }).buffer);
  assert.match(svgFirst, /data-storey="first"/);
  assert.doesNotMatch(svgFirst, /data-storey="ground"/);
  assert.match(svgFirst, new RegExp(`data-revision="${REVISION}" data-model-hash="${modelHash}"`));
  assert.ok(pdfFirst.includes(`REV=${REVISION} HASH=${modelHash} UNITS=mm`));
  assert.ok(pdfFirst.includes("(H=2.4 m) Tj"));
  assert.equal(pdfFirst.includes("(H=1.1 m) Tj"), false);
  assert.throws(() => renderer.render({ drawingDocument: document, storeyId: "missing" }), /AFRICAD_SVG_STOREY_NOT_FOUND/);

  const overrideRevision = "R8";
  const revisedModel = { ...model, revision: overrideRevision };
  const revisedHash = computeAfriCADModelHash(revisedModel, overrideRevision);
  const revisedDocument = createAfriCADDrawingDocument({
    model: revisedModel, geometry, geometry3D, revision: overrideRevision, modelHash: revisedHash
  });
  const svgFromOverride = renderer.render({ model, geometry, geometry3D, revision: overrideRevision, mode: "raw" });
  const svgFromDoc = renderer.render({ drawingDocument: revisedDocument, mode: "raw" });
  assert.equal(svgFromOverride, svgFromDoc);
  assert.match(svgFromOverride, new RegExp(`data-revision="${overrideRevision}" data-model-hash="${revisedHash}"`));
  assert.throws(
    () => renderer.render({ drawingDocument: revisedDocument, revision: REVISION }),
    /AFRICAD_SVG_DRAWING_DOCUMENT_INVALID/
  );
  assert.equal(
    pdfText(exporter.export({ model, geometry, geometry3D, revision: overrideRevision, generatedAt }).buffer),
    pdfText(exporter.export({ model, drawingDocument: revisedDocument, revision: overrideRevision, generatedAt }).buffer)
  );
});

test("storey selection filters canonical dimensions/annotations to the selected storey in raw SVG and PDF", () => {
  const { model, geometry, geometry3D, document } = canonicalFixture();
  const renderer = createAfriCAD2DSvgRenderer();
  const exporter = createAfriCADArchitecturalPdfExporter();
  const generatedAt = "2026-12-26T12:00:00.000Z";

  const svgFirst = renderer.render({ drawingDocument: document, storeyId: "first", mode: "raw" });
  const pdfFirst = pdfText(exporter.export({ model, drawingDocument: document, storeyId: "first", mode: "raw", generatedAt }).buffer);

  // First-storey elements present
  assert.match(svgFirst, /dimension-(?:first:)?room-area-upper-living/);
  assert.match(svgFirst, /dimension-(?:first:)?opening-width-upper-window/);
  assert.ok(pdfFirst.includes("ENTITY=upper-living"));
  assert.ok(pdfFirst.includes("ENTITY=upper-window"));
  assert.ok(pdfFirst.includes("24.00 m²"));

  // Ground-only storey-scoped elements must not leak into first-storey output
  assert.doesNotMatch(svgFirst, /dimension-(?:ground:)?room-area-living/);
  assert.doesNotMatch(svgFirst, /dimension-(?:ground:)?opening-width-front-door/);
  assert.doesNotMatch(svgFirst, /dimension-(?:ground:)?partition-height-half-screen/);
  assert.equal(pdfFirst.includes("ENTITY=living "), false);
  assert.equal(pdfFirst.includes("ENTITY=front-door"), false);
  assert.equal(pdfFirst.includes("ENTITY=half-screen"), false);
  assert.equal(pdfFirst.includes("28.00 m²"), false);

  // Building/site dimensions remain (not storey-scoped)
  assert.match(svgFirst, /dimension-building-width/);
  assert.ok(pdfFirst.includes("ENTITY=building"));
});
