import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADBuildingSpecification } from "../specification/AfriCADBuildingSpecification.js";
import { createAfriCADDesignVariantEngine } from "./AfriCADDesignVariantEngine.js";

const createSpec = overrides => createAfriCADBuildingSpecification({
  site: { width: 30000, depth: 20000 },
  building: { width: 15000, depth: 12000, origin: { x: 3000, y: 3000 } },
  entrance: { side: "north", offsetMm: 2000, widthMm: 1200 },
  ...overrides
});

const engine = createAfriCADDesignVariantEngine();

test("generates the requested number of valid unique bungalow variants", () => {
  const result = engine.generate(createSpec());
  assert.equal(result.generatedCount, 4);
  assert.equal(result.variants.every(variant => variant.validation.valid), true);
  assert.equal(new Set(result.variants.map(variant => variant.variantId)).size, 4);
  assert.equal(new Set(result.variants.map(variant => JSON.stringify(variant.rooms))).size, 4);
});

test("produces reproducible variants for the same specification and seed", () => {
  const spec = createSpec();
  assert.deepEqual(engine.generate(spec), engine.generate(spec));
});

test("preserves exact shared-boundary adjacency in generated variants", () => {
  const result = engine.generate(createSpec());
  assert.ok(result.variants.some(variant => variant.adjacency.length > 0));
  for (const variant of result.variants) {
    for (const edge of variant.adjacency) {
      assert.ok(variant.rooms.some(room => room.id === edge.roomA));
      assert.ok(variant.rooms.some(room => room.id === edge.roomB));
      assert.ok(edge.sharedLength > 0);
      assert.ok(["VERTICAL", "HORIZONTAL"].includes(edge.orientation));
      assert.ok(Number.isFinite(edge.boundary.start.x));
      assert.ok(Number.isFinite(edge.boundary.start.y));
      assert.ok(Number.isFinite(edge.boundary.end.x));
      assert.ok(Number.isFinite(edge.boundary.end.y));
      assert.ok(Math.abs(Math.hypot(
        edge.boundary.end.x - edge.boundary.start.x,
        edge.boundary.end.y - edge.boundary.start.y
      ) - edge.sharedLength) < 1e-7);
    }
  }
});

test("copies adjacency boundaries without sharing mutable references", () => {
  const sourceAdjacency = [{
    roomA: "living-room",
    roomB: "bedroom",
    orientation: "VERTICAL",
    sharedLength: 3000,
    boundary: { start: { x: 5000, y: 0 }, end: { x: 5000, y: 3000 } }
  }];
  let calls = 0;
  const isolatedEngine = createAfriCADDesignVariantEngine({
    layoutEngine: {
      generate() {
        calls += 1;
        return {
          strategy: "balanced",
          building: { width: 10000, depth: 8000 },
          rooms: [
            { id: "living-room", type: "livingRoom", x: calls * 10, y: 0, width: 5000, depth: 3000 },
            { id: "bedroom", type: "bedroom", x: 5000, y: 0, width: 3000, depth: 3000 }
          ],
          adjacency: sourceAdjacency,
          validation: { valid: true },
          metrics: {}
        };
      }
    },
    scorer: { score: () => ({ score: 80, factors: {} }) }
  });
  const result = isolatedEngine.generate(createSpec(), { variantCount: 2 });
  assert.equal(result.generatedCount, 2);
  const [first, second] = result.variants;
  assert.deepEqual(first.adjacency, sourceAdjacency);
  assert.notStrictEqual(first.adjacency, sourceAdjacency);
  assert.notStrictEqual(first.adjacency[0].boundary, sourceAdjacency[0].boundary);
  assert.notStrictEqual(first.adjacency[0].boundary.start, sourceAdjacency[0].boundary.start);
  assert.notStrictEqual(first.adjacency[0].boundary, second.adjacency[0].boundary);
  first.adjacency[0].boundary.start.x = -999;
  assert.equal(sourceAdjacency[0].boundary.start.x, 5000);
  assert.equal(second.adjacency[0].boundary.start.x, 5000);
});

test("preserves exact shared-boundary adjacency in generated variants", () => {
  const result = engine.generate(createSpec());
  assert.ok(result.variants.some(variant => variant.adjacency.length > 0));
  for (const variant of result.variants) {
    for (const edge of variant.adjacency) {
      assert.ok(variant.rooms.some(room => room.id === edge.roomA));
      assert.ok(variant.rooms.some(room => room.id === edge.roomB));
      assert.ok(edge.sharedLength > 0);
      assert.ok(["VERTICAL", "HORIZONTAL"].includes(edge.orientation));
      assert.ok(Number.isFinite(edge.boundary.start.x));
      assert.ok(Number.isFinite(edge.boundary.start.y));
      assert.ok(Number.isFinite(edge.boundary.end.x));
      assert.ok(Number.isFinite(edge.boundary.end.y));
      assert.ok(Math.abs(Math.hypot(
        edge.boundary.end.x - edge.boundary.start.x,
        edge.boundary.end.y - edge.boundary.start.y
      ) - edge.sharedLength) < 1e-7);
    }
  }
});

test("copies adjacency boundaries without sharing mutable references", () => {
  const sourceAdjacency = [{
    roomA: "living-room",
    roomB: "bedroom",
    orientation: "VERTICAL",
    sharedLength: 3000,
    boundary: { start: { x: 5000, y: 0 }, end: { x: 5000, y: 3000 } }
  }];
  let calls = 0;
  const isolatedEngine = createAfriCADDesignVariantEngine({
    layoutEngine: {
      generate() {
        calls += 1;
        return {
          strategy: "balanced",
          building: { width: 10000, depth: 8000 },
          rooms: [
            { id: "living-room", type: "livingRoom", x: calls * 10, y: 0, width: 5000, depth: 3000 },
            { id: "bedroom", type: "bedroom", x: 5000, y: 0, width: 3000, depth: 3000 }
          ],
          adjacency: sourceAdjacency,
          validation: { valid: true },
          metrics: {}
        };
      }
    },
    scorer: { score: () => ({ score: 80, factors: {} }) }
  });
  const result = isolatedEngine.generate(createSpec(), { variantCount: 2 });
  assert.equal(result.generatedCount, 2);
  const [first, second] = result.variants;
  assert.deepEqual(first.adjacency, sourceAdjacency);
  assert.notStrictEqual(first.adjacency, sourceAdjacency);
  assert.notStrictEqual(first.adjacency[0].boundary, sourceAdjacency[0].boundary);
  assert.notStrictEqual(first.adjacency[0].boundary.start, sourceAdjacency[0].boundary.start);
  assert.notStrictEqual(first.adjacency[0].boundary, second.adjacency[0].boundary);
  first.adjacency[0].boundary.start.x = -999;
  assert.equal(sourceAdjacency[0].boundary.start.x, 5000);
  assert.equal(second.adjacency[0].boundary.start.x, 5000);
});

test("ranks variants and assigns sequential ranks", () => {
  const result = engine.generate(createSpec());
  assert.deepEqual(result.variants.map(variant => variant.rank), [1, 2, 3, 4]);
  for (let index = 1; index < result.variants.length; index += 1) {
    assert.ok(result.variants[index - 1].score >= result.variants[index].score);
  }
});

test("supports a different base seed without mutating the specification", () => {
  const spec = createSpec();
  const original = structuredClone(spec);
  const first = engine.generate(spec, { seed: 1001 });
  const second = engine.generate(spec, { seed: 2026 });
  assert.notDeepEqual(first.variants.map(item => item.rooms), second.variants.map(item => item.rooms));
  assert.deepEqual(spec, original);
});

test("supports a requested variant count override", () => {
  const result = engine.generate(createSpec(), { variantCount: 2 });
  assert.equal(result.generatedCount, 2);
});

test("rejects invalid variant counts and seeds", () => {
  const spec = createSpec();
  assert.throws(() => engine.generate(spec, { variantCount: 0 }), /AFRICAD_VARIANT_COUNT_INVALID/);
  assert.throws(() => engine.generate(spec, { seed: -1 }), /AFRICAD_VARIANT_SEED_INVALID/);
});

test("requires an explicit entrance before invoking layout generation", () => {
  let calls = 0;
  const guardedEngine = createAfriCADDesignVariantEngine({
    layoutEngine: {
      generate() {
        calls += 1;
        throw new Error("LAYOUT_SHOULD_NOT_RUN");
      }
    }
  });
  const spec = createSpec();
  spec.entrance = null;
  assert.throws(() => guardedEngine.generate(spec), /AFRICAD_VARIANT_ENTRANCE_REQUIRED/);
  assert.equal(calls, 0);
});

test("rejects malformed entrance data before invoking layout generation", () => {
  let calls = 0;
  const guardedEngine = createAfriCADDesignVariantEngine({
    layoutEngine: {
      generate() {
        calls += 1;
        throw new Error("LAYOUT_SHOULD_NOT_RUN");
      }
    }
  });
  const spec = createSpec();
  spec.entrance.widthMm = 0;
  assert.throws(() => guardedEngine.generate(spec), /AFRICAD_VARIANT_ENTRANCE_INVALID/);
  assert.equal(calls, 0);
});

test("rejects an entrance extending beyond its building boundary", () => {
  const spec = createSpec();
  spec.entrance.offsetMm = 14500;
  assert.throws(() => engine.generate(spec), /AFRICAD_VARIANT_ENTRANCE_INVALID/);
});

test("supports more than twelve requested floor-plan variants", () => {
  let calls = 0;
  const scalableEngine = createAfriCADDesignVariantEngine({
    layoutEngine: {
      generate() {
        calls += 1;
        return {
          strategy: "balanced",
          building: { width: 10000, depth: 8000 },
          rooms: [
            { id: "living-room", type: "livingRoom", x: calls * 10, y: 0, width: 5000, depth: 3000 },
            { id: "bedroom", type: "bedroom", x: 5000, y: 0, width: 3000, depth: 3000 }
          ],
          adjacency: [],
          validation: { valid: true },
          metrics: {}
        };
      }
    },
    scorer: { score: () => ({ score: 80, factors: {} }) }
  });
  const result = scalableEngine.generate(createSpec(), { variantCount: 13 });
  assert.equal(result.generatedCount, 13);
  assert.equal(result.variants.length, 13);
});

test("rejects floor-plan variant counts above one hundred", () => {
  assert.throws(
    () => engine.generate(createSpec(), { variantCount: 101 }),
    /AFRICAD_VARIANT_COUNT_INVALID/
  );
});
