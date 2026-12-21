import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADAccessGraph } from "./AfriCADAccessGraph.js";

const validInput = () => ({
  mainEntranceId: "main-entrance",
  rooms: [
    { id: "masterBedroom-1", type: "masterBedroom" },
    { id: "bedroom-1", type: "bedroom" },
    { id: "bedroom-2", type: "bedroom" },
    { id: "livingRoom-1", type: "livingRoom" },
    { id: "diningRoom-1", type: "diningRoom" },
    { id: "kitchen-1", type: "kitchen" },
    { id: "bathroom-1", type: "bathroom", role: "masterEnsuite" },
    { id: "bathroom-2", type: "bathroom", role: "sharedBathroom" },
    { id: "guestWc-1", type: "guestWc" },
    { id: "circulation-1", type: "circulation" },
    { id: "veranda-1", type: "veranda" }
  ],
  entrances: [
    { id: "main-entrance", type: "main" },
    { id: "veranda-entrance", type: "secondary" }
  ],
  connections: [
    { id: "c1", from: "main-entrance", to: "livingRoom-1" },
    { id: "c2", from: "livingRoom-1", to: "circulation-1" },
    { id: "c3", from: "circulation-1", to: "masterBedroom-1" },
    { id: "c4", from: "circulation-1", to: "bedroom-1" },
    { id: "c5", from: "circulation-1", to: "bedroom-2" },
    { id: "c6", from: "masterBedroom-1", to: "bathroom-1" },
    { id: "c7", from: "circulation-1", to: "bathroom-2" },
    { id: "c8", from: "circulation-1", to: "guestWc-1" },
    { id: "c9", from: "circulation-1", to: "diningRoom-1" },
    { id: "c10", from: "diningRoom-1", to: "kitchen-1" },
    { id: "c11", from: "veranda-entrance", to: "veranda-1" }
  ]
});

test("accepts the required three-bedroom access topology", () => {
  const graph = createAfriCADAccessGraph(validInput());
  assert.equal(graph.validation.valid, true);
  assert.equal(graph.validation.errors.length, 0);
  assert.equal(graph.validation.metrics.roomCount, 11);
});

test("requires every bedroom to have a circulation route", () => {
  const input = validInput();
  input.connections = input.connections.filter(edge => edge.id !== "c5");
  const graph = createAfriCADAccessGraph(input);
  assert.ok(graph.validation.errors.some(
    error => error.code === "AFRICAD_ACCESS_BEDROOM_CIRCULATION_REQUIRED" &&
      error.nodeId === "bedroom-2"
  ));
});

test("rejects master ensuite access from circulation", () => {
  const input = validInput();
  input.connections.push({
    id: "c12",
    from: "bathroom-1",
    to: "circulation-1"
  });
  const graph = createAfriCADAccessGraph(input);
  assert.ok(graph.validation.errors.some(
    error => error.code === "AFRICAD_ACCESS_MASTER_ENSUITE_PRIVACY_VIOLATION"
  ));
});

test("rejects a direct exterior entrance connection to the master ensuite", () => {
  const input = validInput();
  input.connections.push({
    id: "c12",
    from: "bathroom-1",
    to: "veranda-entrance"
  });
  const graph = createAfriCADAccessGraph(input);
  assert.ok(graph.validation.errors.some(
    error => error.code === "AFRICAD_ACCESS_MASTER_ENSUITE_PRIVACY_VIOLATION"
  ));
});

test("requires the guest WC to have public access", () => {
  const input = validInput();
  input.connections = input.connections.filter(edge => edge.id !== "c8");
  const graph = createAfriCADAccessGraph(input);
  assert.ok(graph.validation.errors.some(
    error => error.code === "AFRICAD_ACCESS_GUEST_WC_PUBLIC_ACCESS_REQUIRED"
  ));
});

test("requires an exterior entrance connection for the veranda", () => {
  const input = validInput();
  input.connections = input.connections.filter(edge => edge.id !== "c11");
  const graph = createAfriCADAccessGraph(input);
  assert.ok(graph.validation.errors.some(
    error => error.code === "AFRICAD_ACCESS_VERANDA_EXTERIOR_ACCESS_REQUIRED"
  ));
});


test("does not allow shared bathroom access through a bedroom", () => {
  const input = validInput();
  input.connections = input.connections.filter(edge => edge.id !== "c7");
  input.connections.push({ id: "c12", from: "bathroom-2", to: "masterBedroom-1" });
  const graph = createAfriCADAccessGraph(input);
  assert.ok(graph.validation.errors.some(
    error => error.code === "AFRICAD_ACCESS_SHARED_BATHROOM_CIRCULATION_REQUIRED"
  ));
});

test("identifies veranda by room type rather than a fixed identifier", () => {
  const input = validInput();
  input.rooms.find(room => room.type === "veranda").id = "frontVeranda";
  input.connections.find(edge => edge.id === "c11").to = "frontVeranda";
  const graph = createAfriCADAccessGraph(input);
  assert.equal(graph.validation.valid, true);
});

test("rejects multiple main entrances", () => {
  const input = validInput();
  input.entrances.push({ id: "second-main", type: "main" });
  assert.throws(
    () => createAfriCADAccessGraph(input),
    /AFRICAD_ACCESS_MAIN_ENTRANCE_COUNT_INVALID/
  );
});

test("rejects connections that reference missing nodes", () => {
  const input = validInput();
  input.connections[0].to = "missing-room";
  assert.throws(
    () => createAfriCADAccessGraph(input),
    /AFRICAD_ACCESS_NODE_NOT_FOUND/
  );
});

test("rejects duplicate connection identifiers", () => {
  const input = validInput();
  input.connections[1].id = input.connections[0].id;
  assert.throws(
    () => createAfriCADAccessGraph(input),
    /AFRICAD_ACCESS_CONNECTION_DUPLICATE/
  );
});

test("rejects a missing main entrance", () => {
  const input = validInput();
  input.mainEntranceId = "unknown-entrance";
  assert.throws(
    () => createAfriCADAccessGraph(input),
    /AFRICAD_ACCESS_MAIN_ENTRANCE_REQUIRED/
  );
});
