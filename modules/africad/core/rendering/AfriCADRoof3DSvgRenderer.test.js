import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import {
  AFRICAD_ROOF_3D_PROJECTION,
  createAfriCADRoof3DSvgRenderer,
  projectAfriCADRoof3DPoint
} from "./AfriCADRoof3DSvgRenderer.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const renderer = createAfriCADRoof3DSvgRenderer();

const makeDocument = ({
  roof = { type: "flat" },
  width = 10000,
  depth = 8000,
  origin = { x: 1000, y: 2000 },
  orientation = 0,
  revision = "3D-REV-1"
} = {}) => {
  const model = createAfriCADBuildingModel({
    project: { id: "roof-3d-test", name: "Roof 3D Test" },
    site: { width: 40000, depth: 40000 },
    building: { width, depth, origin, orientation },
    storeys: [{
      id: "ground",
      name: "Ground Floor",
      elevation: 0,
      height: 3000,
      rooms: [],
      walls: [{
        id: "wall-1",
        start: { x: 0, y: 0 },
        end: { x: width, y: 0 },
        thickness: 200,
        height: 3000
      }],
      openings: []
    }],
    roof
  });
  const canonicalModel = { ...model, revision };
  const modelHash = sha256(JSON.stringify(canonicalModel));
  const drawingDocument = createAfriCADDrawingDocument({
    model: canonicalModel,
    geometry: createAfriCAD2DGeometryEngine().generate(canonicalModel),
    geometry3D: createAfriCAD3DGeometryEngine().generate(canonicalModel),
    revision,
    modelHash
  });
  return { canonicalModel, modelHash, drawingDocument };
};

const withRoof = (drawingDocument, roof) => ({ ...drawingDocument, roof });

const parsePolygons = svg => [...svg.matchAll(/<polygon\b([^>]*)\/>/g)].map(match => {
  const attrs = Object.fromEntries(
    [...match[1].matchAll(/([a-z-]+)="([^"]*)"/g)].map(item => [item[1], item[2]])
  );
  return {
    attrs,
    points: attrs.points.split(" ").map(pair => pair.split(",").map(Number))
  };
});

const polygonArea = points => Math.abs(points.reduce((sum, point, index) => {
  const next = points[(index + 1) % points.length];
  return sum + point[0] * next[1] - next[0] * point[1];
}, 0)) / 2;

const expectedScreenPoints = roof => {
  const raw = roof.faces.map(face => face.map(projectAfriCADRoof3DPoint));
  const all = raw.flat();
  const minU = Math.min(...all.map(p => p.u));
  const minV = Math.min(...all.map(p => p.v));
  const spanU = Math.max(...all.map(p => p.u)) - minU;
  const spanV = Math.max(...all.map(p => p.v)) - minV;
  const innerWidth = 1000 - 120;
  const innerHeight = 700 - 120;
  const scale = Math.min(innerWidth / spanU, innerHeight / spanV);
  const offsetU = 60 + (innerWidth - spanU * scale) / 2 - minU * scale;
  const offsetV = 60 + (innerHeight - spanV * scale) / 2 - minV * scale;
  const round = value => Object.is(Number(value.toFixed(4)), -0) ? 0 : Number(value.toFixed(4));
  return new Set(roof.faces.flat().map(point => {
    const p = projectAfriCADRoof3DPoint(point);
    return `${round(p.u * scale + offsetU)},${round(p.v * scale + offsetV)}`;
  }));
};

test("renders canonical site-coordinate roof faces for flat, mono-pitch, gable and hip", () => {
  const cases = [
    { type: "flat", faceCount: 1 },
    { type: "mono-pitch", pitch: 25, faceCount: 1 },
    { type: "gable", pitch: 25, faceCount: 4 },
    { type: "hip", pitch: 25, faceCount: 4 }
  ];
  for (const roof of cases) {
    const { drawingDocument, modelHash } = makeDocument({ roof });
    const svg = renderer.render({ drawingDocument });
    assert.ok(svg.startsWith("<svg "));
    assert.ok(svg.includes('data-drawing="roof-3d"'));
    assert.ok(svg.includes('data-mode="3d"'));
    assert.ok(svg.includes('data-representation="3D"'));
    assert.ok(svg.includes(`data-projection="${AFRICAD_ROOF_3D_PROJECTION.id}"`));
    assert.ok(svg.includes('data-units="mm"'));
    assert.ok(svg.includes(`data-revision="3D-REV-1"`));
    assert.ok(svg.includes(`data-model-hash="${modelHash}"`));
    assert.ok(svg.includes(`data-roof-type="${roof.type}"`));
    assert.ok(svg.includes(`data-face-count="${roof.faceCount}"`));
    assert.equal(renderer.render({ drawingDocument }), svg, `${roof.type} must be deterministic`);
    const polygons = parsePolygons(svg);
    assert.equal(polygons.length, roof.faceCount);
    assert.equal(polygons.length, drawingDocument.roof.faces.length);
    assert.ok(polygons.every(({ points }) => points.length >= 3 &&
      points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0)));
    assert.doesNotMatch(svg, /NaN|Infinity|-0\b|version="e[+-]\d/);
    assert.equal(sha256(Buffer.from(svg)), sha256(Buffer.from(renderer.render({ drawingDocument }))));
  }
});

test("defines a deterministic axonometric projection that consumes z in millimetres", () => {
  const { cos45, cos30, sin30, viewDepthXy, viewDepthZ } = AFRICAD_ROOF_3D_PROJECTION;
  const p = projectAfriCADRoof3DPoint({ x: 12000, y: 8000, z: 3500 });
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 1e-9, `${actual} differs from ${expected}`);
  near(p.u, (12000 - 8000) * cos45);
  near(p.v, (12000 + 8000) * cos45 * sin30 - 3500 * cos30);
  near(p.depth, (12000 + 8000) * viewDepthXy + 3500 * viewDepthZ);

  const higher = projectAfriCADRoof3DPoint({ x: 12000, y: 8000, z: 4500 });
  near(higher.u, p.u);
  near(higher.v - p.v, -1000 * cos30);
  near(higher.depth - p.depth, 1000 * viewDepthZ);

  const low = renderer.render({ drawingDocument: makeDocument({ roof: { type: "mono-pitch", pitch: 10 } }).drawingDocument });
  const steep = renderer.render({ drawingDocument: makeDocument({ roof: { type: "mono-pitch", pitch: 30 } }).drawingDocument });
  assert.notEqual(low, steep, "roof rise (z) must change the projection");
  assert.deepEqual(new Set(parsePolygons(low)[0].points.map(([x, y]) => `${x},${y}`)), expectedScreenPoints(makeDocument({ roof: { type: "mono-pitch", pitch: 10 } }).drawingDocument.roof));
});

test("fits the projected roof uniformly inside the canvas using canonical vertices only", () => {
  const { drawingDocument } = makeDocument({
    roof: { type: "gable", pitch: 25 },
    width: 12000,
    depth: 9000,
    origin: { x: 5000, y: 3500 },
    orientation: 30
  });
  const svg = renderer.render({ drawingDocument });
  const polygons = parsePolygons(svg);
  const points = polygons.flatMap(item => item.points);
  assert.ok(points.every(([x, y]) => x >= 60 - 1e-4 && x <= 940 + 1e-4 && y >= 60 - 1e-4 && y <= 640 + 1e-4));
  assert.ok(
    Math.abs(Math.min(...points.map(p => p[0])) - 60) <= 1e-4 ||
    Math.abs(Math.max(...points.map(p => p[0])) - 940) <= 1e-4 ||
    Math.abs(Math.min(...points.map(p => p[1])) - 60) <= 1e-4 ||
    Math.abs(Math.max(...points.map(p => p[1])) - 640) <= 1e-4,
    "uniform fit must reach at least one canvas boundary"
  );
  const expected = expectedScreenPoints(drawingDocument.roof);
  const actual = new Set(points.map(p => `${p[0]},${p[1]}`));
  assert.deepEqual(actual, expected, "no invented or transformed vertices beyond the deterministic fit");
  for (const pointText of svg.matchAll(/points="([^"]+)"/g)) {
    for (const pair of pointText[1].split(" ")) {
      for (const value of pair.split(",")) {
        assert.match(value, /^-?\d+(\.\d{1,4})?$/, `unexpected numeric precision: ${value}`);
      }
    }
  }
});

test("orders roof faces back-to-front by mean view depth with deterministic tie-break", () => {
  const { drawingDocument } = makeDocument({ roof: { type: "gable", pitch: 25 } });
  const svg = renderer.render({ drawingDocument });
  const polygons = parsePolygons(svg);
  assert.deepEqual(polygons.map(item => Number(item.attrs["data-order"])), [1, 2, 3, 4]);
  const depths = polygons.map(item => Number(item.attrs["data-depth"]));
  assert.deepEqual(depths, [...depths].sort((a, b) => a - b));
  // Mean view depth determines order; the west gable face is nearest here.
  assert.deepEqual(polygons.map(item => item.attrs["data-face"]), ["3", "1", "2", "4"]);
  assert.ok(depths[0] < depths[1] && depths[1] < depths[2] && depths[2] < depths[3]);
  assert.deepEqual(
    polygons.map(item => item.attrs["data-face"]).sort(),
    ["1", "2", "3", "4"]
  );
});

test("handles equal-width/depth hip geometry as triangles without zero-area polygons", () => {
  const { drawingDocument } = makeDocument({
    roof: { type: "hip", pitch: 30 },
    width: 8000,
    depth: 8000
  });
  const svg = renderer.render({ drawingDocument });
  const polygons = parsePolygons(svg);
  assert.equal(polygons.length, 4);
  assert.ok(polygons.every(item => item.points.length === 3),
    "coincident ridge endpoints collapse to triangular faces");
  assert.ok(polygons.every(item => polygonArea(item.points) > 1e-6));
  const expected = expectedScreenPoints(drawingDocument.roof);
  assert.deepEqual(new Set(polygons.flatMap(item => item.points.map(p => `${p[0]},${p[1]}`))), expected);
  for (const item of polygons) {
    const keys = item.points.map(p => `${p[0]},${p[1]}`);
    assert.equal(new Set(keys).size, keys.length, "no repeated vertices in a polygon");
  }
});

test("rejects unsupported roof types including other", () => {
  const { drawingDocument } = makeDocument({ roof: { type: "other" } });
  assert.equal(drawingDocument.roof.type, "other");
  assert.throws(() => renderer.render({ drawingDocument }), /AFRICAD_ROOF_3D_ROOF_TYPE_UNSUPPORTED/);
  assert.throws(
    () => renderer.render({ drawingDocument: withRoof(drawingDocument, { type: "shed", faces: drawingDocument.roof.faces }) }),
    /AFRICAD_ROOF_3D_ROOF_TYPE_UNSUPPORTED/
  );
});

test("rejects invalid coordinates, missing topology and degenerate faces", () => {
  const { drawingDocument } = makeDocument({ roof: { type: "gable", pitch: 25 } });
  const cloneRoof = faces => withRoof(drawingDocument, { ...drawingDocument.roof, faces });
  const face = drawingDocument.roof.faces[0];

  assert.throws(() => renderer.render({ drawingDocument: cloneRoof(null) }), /AFRICAD_ROOF_3D_GEOMETRY_UNAVAILABLE/);
  assert.throws(() => renderer.render({ drawingDocument: cloneRoof([]) }), /AFRICAD_ROOF_3D_GEOMETRY_UNAVAILABLE/);
  assert.throws(() => renderer.render({ drawingDocument: cloneRoof(drawingDocument.roof.faces.slice(0, 3)) }), /AFRICAD_ROOF_3D_TOPOLOGY_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: cloneRoof([{ x: 0, y: 0, z: 3000 }]) }), /AFRICAD_ROOF_3D_FACE_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: cloneRoof([face.map(p => ({ ...p, z: Number.NaN })), ...drawingDocument.roof.faces.slice(1)]) }), /AFRICAD_ROOF_3D_COORDINATE_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: cloneRoof([face.map(p => ({ x: p.x, y: p.y })), ...drawingDocument.roof.faces.slice(1)]) }), /AFRICAD_ROOF_3D_COORDINATE_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: cloneRoof([face.map(p => ({ ...p, z: Infinity })), ...drawingDocument.roof.faces.slice(1)]) }), /AFRICAD_ROOF_3D_COORDINATE_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: cloneRoof([face.map(p => ({ ...p, x: "1000" })), ...drawingDocument.roof.faces.slice(1)]) }), /AFRICAD_ROOF_3D_COORDINATE_INVALID/);

  const collinear = [
    { x: 1000, y: 2000, z: 3000 },
    { x: 2000, y: 2000, z: 3000 },
    { x: 3000, y: 2000, z: 3000 },
    { x: 4000, y: 2000, z: 3000 }
  ];
  const flatDoc = makeDocument().drawingDocument;
  assert.throws(() => renderer.render({ drawingDocument: withRoof(flatDoc, { type: "flat", faces: [collinear] }) }), /AFRICAD_ROOF_3D_FACE_DEGENERATE/);
  assert.throws(() => renderer.render({ drawingDocument: withRoof(flatDoc, { type: "flat", faces: [collinear.slice(0, 3)] }) }), /AFRICAD_ROOF_3D_TOPOLOGY_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: withRoof(flatDoc, { type: "flat", faces: [[collinear[0], collinear[1], collinear[0], collinear[3]]] }) }), /AFRICAD_ROOF_3D_FACE_DEGENERATE/);
  assert.throws(() => renderer.render({ drawingDocument: cloneRoof(drawingDocument.roof.faces.map((f, i) => f.map(p => ({ ...p, x: p.x + i * 50000 })))) }), /AFRICAD_ROOF_3D_TOPOLOGY_INVALID/);
});

test("rejects invalid document metadata and renderer configuration", () => {
  const { drawingDocument, modelHash } = makeDocument();
  assert.throws(() => renderer.render(), /AFRICAD_ROOF_3D_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: { ...drawingDocument, schemaVersion: 2 } }), /AFRICAD_ROOF_3D_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: { ...drawingDocument, units: "m" } }), /AFRICAD_ROOF_3D_DRAWING_DOCUMENT_INVALID/);
  assert.throws(() => renderer.render({ drawingDocument: { ...drawingDocument, revision: "  " } }), /AFRICAD_ROOF_3D_REVISION_REQUIRED/);
  assert.throws(() => renderer.render({ drawingDocument: { ...drawingDocument, modelHash: modelHash.toUpperCase() } }), /AFRICAD_ROOF_3D_MODEL_HASH_INVALID/);
  assert.throws(() => createAfriCADRoof3DSvgRenderer({ width: 0 }), /AFRICAD_ROOF_3D_RENDERER_CONFIG_INVALID/);
  assert.throws(() => createAfriCADRoof3DSvgRenderer({ margin: 400 }), /AFRICAD_ROOF_3D_RENDERER_CONFIG_INVALID/);
});
