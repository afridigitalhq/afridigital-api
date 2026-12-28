import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "./AfriCADDrawingDocument.js";
import { createAfriCADSectionGeometry } from "./AfriCADSectionGeometry.js";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const modelHashOf = (model, revision = model.revision ?? "1") => sha256(JSON.stringify({ ...model, revision: String(revision) }));
const geometry2D = createAfriCAD2DGeometryEngine();
const geometry3D = createAfriCAD3DGeometryEngine();

const perimeterWalls = (height = 3000) => [
  { id: "perimeter-north", start: { x: 0, y: 0 }, end: { x: 12000, y: 0 }, thickness: 200, height },
  { id: "perimeter-south", start: { x: 0, y: 9000 }, end: { x: 12000, y: 9000 }, thickness: 200, height },
  { id: "perimeter-west", start: { x: 0, y: 0 }, end: { x: 0, y: 9000 }, thickness: 200, height },
  { id: "perimeter-east", start: { x: 12000, y: 0 }, end: { x: 12000, y: 9000 }, thickness: 200, height }
];

const baseModel = (overrides = {}) => ({
  project: { id: "section-house", name: "Section House", jurisdiction: { country: "NG", state: "Lagos" } },
  site: { width: 30000, depth: 25000 },
  building: { width: 12000, depth: 9000, origin: { x: 3000, y: 3000 }, orientation: 0, ...overrides.building },
  storeys: overrides.storeys ?? [{
    id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
    rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500, type: "livingRoom" }],
    walls: overrides.walls ?? perimeterWalls(),
    openings: overrides.openings ?? [
      { id: "front-door", type: "door", wallId: "perimeter-north", offset: 1200, width: 900, height: 2100 },
      { id: "front-window", type: "window", wallId: "perimeter-north", offset: 5000, width: 1800, height: 1200, sillHeight: 900 }
    ],
    partitions: overrides.partitions ?? []
  }],
  sections: overrides.sections ?? [{
    id: "S-01",
    name: "Section A-A",
    storeyId: "ground",
    cut: { start: { x: 0, y: 4500 }, end: { x: 12000, y: 4500 } },
    viewDirection: "LEFT",
    provenance: { source: "test" }
  }],
  roof: { type: "flat", ...overrides.roof }
});

const create = (overrides = {}, { revision = "7" } = {}) => {
  const model = createAfriCADBuildingModel(baseModel(overrides));
  const result = createAfriCADDrawingDocument({
    model,
    geometry: geometry2D.generate(model),
    geometry3D: geometry3D.generate(model),
    revision,
    modelHash: modelHashOf(model, revision)
  });
  return { model, result };
};

test("rejects invalid section definitions (missing storey / bad direction / bad cut)", () => {
  assert.throws(() => create({ sections: [{ id: "S1", name: "Bad", storeyId: "missing", cut: { start: { x: 0, y: 1 }, end: { x: 1, y: 1 } }, viewDirection: "LEFT" }] }), /AFRICAD_SECTION_STOREY_NOT_FOUND/);
  assert.throws(() => create({ sections: [{ id: "S1", name: "Bad", storeyId: "ground", cut: { start: { x: 0, y: 1 }, end: { x: 1, y: 1 } }, viewDirection: "UP" }] }), /AFRICAD_SECTION_DIRECTION_INVALID/);
  assert.throws(() => create({ sections: [{ id: "S1", name: "Bad", storeyId: "ground", cut: { start: { x: 1, y: 1 }, end: { x: 1, y: 1 } }, viewDirection: "LEFT" }] }), /AFRICAD_SECTION_CUT_ZERO_LENGTH/);
});

test("section geometry is deterministic and carries revision/hash/provenance", () => {
  const { result, model } = create();
  const a = result.sections;
  const b = create().result.sections;
  assert.deepEqual(a, b);
  assert.equal(a.revision, "7");
  assert.equal(a.modelHash, modelHashOf(model, "7"));
  assert.equal(a.sections[0].provenance.source, "test");
  assert.equal(a.sections[0].viewDirection, "LEFT");
  assert.equal(a.sections[0].cut.start.y, 4500);
});

test("section cuts modeled walls/openings/partitions and respects storey filtering", () => {
  const { result } = create({
    storeys: [
      {
        id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
        rooms: [
          { id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500, type: "livingRoom" },
          { id: "dining", name: "Dining Room", x: 6000, y: 0, width: 6000, depth: 4500, type: "diningRoom" }
        ],
        walls: perimeterWalls(3000),
        openings: [{ id: "front-window", type: "window", wallId: "perimeter-north", offset: 5000, width: 1800, height: 1200, sillHeight: 900 }],
        livingDiningArrangement: "HALF_WALL_DEMARCATION",
        clearPassageWidthMm: 1200,
        partitions: [{ id: "p1", type: "HALF_WALL_DEMARCATION", roomA: "living", roomB: "dining", start: { x: 6000, y: 0 }, end: { x: 6000, y: 3000 }, thickness: 120, height: 1200 }]
      },
      {
        id: "first", name: "First Floor", elevation: 3000, height: 2800,
        rooms: [{ id: "bed1", name: "Bedroom 1", x: 0, y: 0, width: 4000, depth: 3000, type: "bedroom" }],
        walls: perimeterWalls(2800),
        openings: [{ id: "upper-window", type: "window", wallId: "perimeter-north", offset: 5000, width: 1200, height: 1000, sillHeight: 900 }],
        partitions: []
      }
    ],
    // Cut coordinates are site coordinates: canonical 2D/3D geometry is translated by building.origin (3000, 3000).
    // Ground cut crosses north/south perimeter walls, front-window (site x 8000..9800 at y=3000) and p1 (site x 8940..9060, y 3000..6000).
    // First-floor cut crosses north/south perimeter walls and upper-window (site x 8000..9200 at y=3000).
    sections: [
      { id: "S-G", name: "Ground Section", storeyId: "ground", cut: { start: { x: 8000, y: 1000 }, end: { x: 11000, y: 12000 } }, viewDirection: "LEFT" },
      { id: "S-1", name: "First Section", storeyId: "first", cut: { start: { x: 8600, y: 1000 }, end: { x: 8600, y: 13000 } }, viewDirection: "RIGHT" }
    ]
  });

  const ground = result.sections.sections.find((s) => s.id === "S-G");
  const first = result.sections.sections.find((s) => s.id === "S-1");
  assert.ok(ground.wallCuts.length >= 2);
  assert.ok(ground.wallCuts.every((c) => c.storeyId === "ground"));
  assert.ok(ground.openingCuts.some((c) => c.id === "front-window" && c.storeyId === "ground"));
  assert.ok(ground.partitionCuts.some((c) => c.id === "p1" && c.zTop === 1200)); // partition height from model, not full storey
  assert.ok(!ground.openingCuts.some((c) => c.id === "upper-window"));

  assert.ok(first.wallCuts.length >= 2);
  assert.ok(first.wallCuts.every((c) => c.storeyId === "first"));
  assert.ok(first.openingCuts.some((c) => c.id === "upper-window" && c.storeyId === "first"));
  assert.ok(!first.openingCuts.some((c) => c.id === "front-window"));
  assert.equal(first.viewDirection, "RIGHT");
});

test("section geometry does not invent cuts when no section intersects modeled elements", () => {
  const { result } = create({
    sections: [{ id: "S-OFF", name: "Off", storeyId: "ground", cut: { start: { x: 20000, y: 20000 }, end: { x: 25000, y: 20000 } }, viewDirection: "LEFT" }]
  });
  const section = result.sections.sections[0];
  assert.equal(section.wallCuts.length, 0);
  assert.equal(section.openingCuts.length, 0);
  assert.equal(section.floorSegments.length, 0);
  assert.match(section.unmodeled.join(" "), /No modeled wall cut intersections/);
});

test("revision/hash mismatch is rejected by section geometry consumer path", () => {
  const { model } = create();
  assert.throws(() => createAfriCADSectionGeometry({
    model,
    geometry: geometry2D.generate(model),
    geometry3D: geometry3D.generate(model),
    revision: "7",
    modelHash: "bad"
  }), /AFRICAD_SECTION_MODEL_HASH_INVALID/);
});

test("section wall/opening/partition cut widths are derived from actual model geometry", () => {
  // Cut coordinates are site coordinates (building.origin = 3000,3000), so west/east wall centrelines are at x=3000 / x=15000.
  const { result } = create({
    sections: [{ id: "S-01", name: "Section A-A", storeyId: "ground", cut: { start: { x: 3000, y: 4500 }, end: { x: 15000, y: 4500 } }, viewDirection: "LEFT" }]
  });
  const section = result.sections.sections[0];
  const west = section.wallCuts.find((c) => c.id === "perimeter-west");
  const east = section.wallCuts.find((c) => c.id === "perimeter-east");
  assert.ok(west);
  assert.ok(east);
  // Cut runs east-west along y=4500 from x=3000 to x=15000. West/east perimeter walls are 200mm thick
  // but centered on the building boundary (site x=3000 / x=15000), so only the half that falls inside the
  // cut's [3000, 15000] extent intersects: actual canonical intersection width is 100mm.
  assert.ok(Math.abs(west.cutWidthMm - 100) < 1e-3);
  assert.ok(Math.abs(east.cutWidthMm - 100) < 1e-3);
  assert.ok(west.uEnd > west.uStart);
  assert.ok(Math.abs((west.uEnd - west.uStart) - west.cutWidthMm) < 1e-3);

  // Opening sits on north perimeter wall (runs east-west at site y=3000). Our cut is at y=4500 so it won't intersect north wall;
  // use a non-negative north-south cut at site x=9000 (through front-window at site x 8000..9800) to verify opening cut width.
  const { result: r2 } = create({
    sections: [{ id: "S-N", name: "North Cut", storeyId: "ground", cut: { start: { x: 9000, y: 1000 }, end: { x: 9000, y: 5000 } }, viewDirection: "LEFT" }]
  });
  const s2 = r2.sections.sections[0];
  const north = s2.wallCuts.find((c) => c.id === "perimeter-north");
  assert.ok(north);
  assert.ok(Math.abs(north.cutWidthMm - 200) < 1e-3); // north wall thickness
  const win = s2.openingCuts.find((c) => c.id === "front-window");
  assert.ok(win);
  assert.ok(Math.abs(win.cutWidthMm - 200) < 1e-3); // opening cut width follows actual wall cut thickness at intersection
  assert.equal(win.widthMm, 1800);
  assert.equal(win.heightMm, 1200);
  assert.equal(win.zBottom, 900);
  assert.equal(win.zTop, 2100);
});

test("partition cut width is derived from partition thickness", () => {
  const model = createAfriCADBuildingModel({
    project: { id: "p", name: "P", jurisdiction: { country: "NG", state: "Lagos" } },
    site: { width: 30000, depth: 25000 },
    building: { width: 12000, depth: 9000, origin: { x: 3000, y: 3000 }, orientation: 0 },
    storeys: [{
      id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
      rooms: [
        { id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500, type: "livingRoom" },
        { id: "dining", name: "Dining Room", x: 6000, y: 0, width: 6000, depth: 4500, type: "diningRoom" }
      ],
      walls: perimeterWalls(3000),
      openings: [],
      livingDiningArrangement: "HALF_WALL_DEMARCATION",
      clearPassageWidthMm: 1200,
      partitions: [{ id: "p1", type: "HALF_WALL_DEMARCATION", roomA: "living", roomB: "dining", start: { x: 6000, y: 0 }, end: { x: 6000, y: 3000 }, thickness: 120, height: 1200 }]
    }],
    // Site y=4500 (local y=1500) crosses partition p1 at site x=8940..9060, y=3000..6000.
    sections: [{ id: "S-P", name: "P", storeyId: "ground", cut: { start: { x: 0, y: 4500 }, end: { x: 12000, y: 4500 } }, viewDirection: "LEFT" }],
    roof: { type: "flat" }
  });
  const result = createAfriCADDrawingDocument({ model, geometry: geometry2D.generate(model), geometry3D: geometry3D.generate(model), revision: "1", modelHash: modelHashOf(model, "1") });
  const section = result.sections.sections[0];
  const p = section.partitionCuts.find((c) => c.id === "p1");
  assert.ok(p);
  assert.ok(Math.abs(p.cutWidthMm - 120) < 1e-3);
  assert.equal(p.zTop, 1200);
});

test("models with no sections create valid drawing documents (including legacy 2D path)", () => {
  const model = createAfriCADBuildingModel(baseModel({ sections: [] }));
  const geometry = geometry2D.generate(model);
  const revision = "7";
  const modelHash = modelHashOf(model, revision);

  // Ordinary/legacy drawing document creation has geometry3D === null.
  const legacy = createAfriCADDrawingDocument({ model, geometry, revision, modelHash });
  assert.equal(legacy.schema, "AfriCADDrawingDocument");
  assert.equal(legacy.revision, revision);
  assert.equal(legacy.modelHash, modelHash);
  assert.equal(legacy.geometry3D, null);
  assert.equal(legacy.elevations, null);
  assert.ok(legacy.building.dimensions.length > 0);
  assert.ok(legacy.storeys[0].dimensions.length > 0);
  assert.equal(legacy.sections.status, "DERIVED");
  assert.equal(legacy.sections.revision, revision);
  assert.equal(legacy.sections.modelHash, modelHash);
  assert.deepEqual(legacy.sections.sectionIds, []);
  assert.deepEqual(legacy.sections.sections, []);
  assert.ok(legacy.sections.unmodeled.some(note => /No section is invented/.test(note)));
  assert.ok(Object.isFrozen(legacy.sections));
  assert.ok(Object.isFrozen(legacy.sections.sections));
  assert.deepEqual(
    createAfriCADSectionGeometry({ model, geometry, geometry3D: null, revision, modelHash }),
    legacy.sections
  );

  // Elevations and canonical dimensions remain intact when 3D geometry is supplied.
  const with3D = createAfriCADDrawingDocument({
    model, geometry, geometry3D: geometry3D.generate(model), revision, modelHash
  });
  assert.deepEqual(with3D.sections, legacy.sections);
  assert.ok(with3D.elevations);
  assert.ok(with3D.storeys[0].dimensions.length > 0);
});

test("malformed explicitly supplied section input is never silently accepted", () => {
  const model = createAfriCADBuildingModel(baseModel({ sections: [] }));
  const geometry = geometry2D.generate(model);
  const geometry3DGenerated = geometry3D.generate(model);
  const revision = "7";
  const validSection = {
    id: "S-01", name: "Section A-A", storeyId: "ground",
    cut: { start: { x: 0, y: 4500 }, end: { x: 12000, y: 4500 } },
    viewDirection: "LEFT"
  };
  const malformedInputs = [
    { sections: { not: "an array" }, code: /AFRICAD_SECTION_DEFINITIONS_INVALID/ },
    { sections: [{ ...validSection, viewDirection: "UP" }], code: /AFRICAD_SECTION_DIRECTION_INVALID/ },
    {
      sections: [{ ...validSection, cut: { start: { x: 1, y: 1 }, end: { x: 1, y: 1 } } }],
      code: /AFRICAD_SECTION_CUT_ZERO_LENGTH/
    },
    { sections: [{ ...validSection, storeyId: "missing" }], code: /AFRICAD_SECTION_STOREY_NOT_FOUND/ },
    { sections: [validSection, { ...validSection }], code: /AFRICAD_SECTION_ID_DUPLICATE/ }
  ];
  for (const { sections, code } of malformedInputs) {
    const malformedModel = { ...model, sections };
    const modelHash = modelHashOf(malformedModel, revision);
    assert.throws(() => createAfriCADSectionGeometry({
      model: malformedModel, geometry, geometry3D: geometry3DGenerated, revision, modelHash
    }), code);
    assert.throws(() => createAfriCADDrawingDocument({
      model: malformedModel, geometry, geometry3D: geometry3DGenerated, revision, modelHash
    }), code);
  }

  // Explicit sections still require canonical 3D geometry and valid revision/hash provenance.
  const explicitModel = { ...model, sections: [validSection] };
  const explicitHash = modelHashOf(explicitModel, revision);
  assert.throws(() => createAfriCADDrawingDocument({
    model: explicitModel, geometry, revision, modelHash: explicitHash
  }), /AFRICAD_SECTION_INPUT_INVALID/);
  assert.throws(() => createAfriCADSectionGeometry({
    model: explicitModel, geometry, geometry3D: geometry3DGenerated, revision, modelHash: "bad"
  }), /AFRICAD_SECTION_MODEL_HASH_INVALID/);
});
