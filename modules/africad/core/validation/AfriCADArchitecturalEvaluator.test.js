import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADArchitecturalEvaluator } from "./AfriCADArchitecturalEvaluator.js";

const specification = { building: {}, rooms: {} };

const room = (id, type, role) => ({ id, type, ...(role ? { role } : {}) });
const edge = (roomA, roomB) => ({
  roomA, roomB, orientation: "VERTICAL", sharedLength: 3000,
  boundary: { start: { x: 5000, y: 0 }, end: { x: 5000, y: 3000 } }
});

const baseLayout = () => ({
  rooms: [
    room("master", "masterBedroom"),
    room("living", "livingRoom"),
    room("dining", "diningRoom"),
    room("kitchen", "kitchen"),
    room("ensuite", "bathroom", "masterEnsuite"),
    room("shared", "bathroom", "sharedBathroom"),
    room("wc", "guestWc"),
    room("hall", "circulation")
  ],
  adjacency: [
    edge("master", "ensuite"),
    edge("living", "dining"),
    edge("dining", "kitchen"),
    edge("shared", "hall"),
    edge("wc", "hall"),
    edge("kitchen", "hall")
  ]
});

const evaluator = createAfriCADArchitecturalEvaluator();

test("accepts a layout with a master ensuite adjoining the master bedroom", () => {
  const result = evaluator.evaluate({ specification, layout: baseLayout() });
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
  assert.ok(result.findings.some(item =>
    item.code === "AFRICAD_ARCHITECTURAL_ENSUITE_RELATIONSHIP_CHECKED" &&
    item.masterBedroomBoundaryPresent === true
  ));
});

test("rejects a master ensuite without a master-bedroom shared boundary", () => {
  const layout = baseLayout();
  layout.adjacency = layout.adjacency.filter(item =>
    !(item.roomA === "master" && item.roomB === "ensuite")
  );
  const result = evaluator.evaluate({ specification, layout });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(item =>
    item.code === "AFRICAD_ARCHITECTURAL_ENSUITE_NOT_ADJACENT_TO_MASTER"
  ));
});

test("rejects a master ensuite adjoining a public room", () => {
  const layout = baseLayout();
  layout.adjacency.push(edge("ensuite", "kitchen"));
  const result = evaluator.evaluate({ specification, layout });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(item =>
    item.code === "AFRICAD_ARCHITECTURAL_ENSUITE_ADJACENT_TO_PUBLIC_ROOM"
  ));
});

test("reports unresolved doorway and entrance checks as warnings", () => {
  const result = evaluator.evaluate({ specification, layout: baseLayout() });
  assert.ok(result.warnings.some(item =>
    item.code === "AFRICAD_ARCHITECTURAL_DOORWAY_ACCESS_NOT_VERIFIED"
  ));
  assert.ok(result.warnings.some(item =>
    item.code === "AFRICAD_ARCHITECTURAL_ENTRANCE_TOPOLOGY_NOT_VERIFIED"
  ));
});

test("does not infer adjacency when no adjacency records are supplied", () => {
  const layout = baseLayout();
  layout.adjacency = [];
  const result = evaluator.evaluate({ specification, layout });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(item =>
    item.code === "AFRICAD_ARCHITECTURAL_ENSUITE_NOT_ADJACENT_TO_MASTER"
  ));
});

test("rejects malformed evaluator input", () => {
  assert.throws(
    () => evaluator.evaluate({ specification, layout: null }),
    { message: "AFRICAD_ARCHITECTURAL_EVALUATOR_INPUT_INVALID" }
  );
});
