import test from "node:test";
import assert from "node:assert/strict";
import { getAfriCADBuildingBoundarySegment } from "./AfriCADBuildingCoordinates.js";

const building = { width: 15000, depth: 12000 };

test("maps north boundary to y zero", () => {
  assert.deepEqual(getAfriCADBuildingBoundarySegment(building, "north"), {
    side: "north",
    start: { x: 0, y: 0 },
    end: { x: 15000, y: 0 }
  });
});

test("maps south boundary to building depth", () => {
  assert.deepEqual(getAfriCADBuildingBoundarySegment(building, "south"), {
    side: "south",
    start: { x: 0, y: 12000 },
    end: { x: 15000, y: 12000 }
  });
});

test("maps east boundary to building width", () => {
  assert.deepEqual(getAfriCADBuildingBoundarySegment(building, "east"), {
    side: "east",
    start: { x: 15000, y: 0 },
    end: { x: 15000, y: 12000 }
  });
});

test("maps west boundary to x zero", () => {
  assert.deepEqual(getAfriCADBuildingBoundarySegment(building, "west"), {
    side: "west",
    start: { x: 0, y: 0 },
    end: { x: 0, y: 12000 }
  });
});

test("returns defensive coordinate copies", () => {
  const result = getAfriCADBuildingBoundarySegment(building, "north");
  result.start.x = 999;
  assert.equal(building.width, 15000);
  assert.deepEqual(
    getAfriCADBuildingBoundarySegment(building, "north").start,
    { x: 0, y: 0 }
  );
});

test("rejects invalid building dimensions and sides", () => {
  assert.throws(
    () => getAfriCADBuildingBoundarySegment({ width: 0, depth: 12000 }, "north"),
    /AFRICAD_BUILDING_COORDINATES_DIMENSIONS_INVALID/
  );
  assert.throws(
    () => getAfriCADBuildingBoundarySegment(building, "northeast"),
    /AFRICAD_BUILDING_COORDINATES_SIDE_INVALID/
  );
});
