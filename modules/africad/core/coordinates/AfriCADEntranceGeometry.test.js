import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADEntranceGeometry } from "./AfriCADEntranceGeometry.js";

const building = { width: 15000, depth: 12000 };
const entrance = (side, offsetMm = 2000, widthMm = 1200) => ({
  side,
  offsetMm,
  widthMm
});

test("calculates north entrance endpoints", () => {
  assert.deepEqual(createAfriCADEntranceGeometry(building, entrance("north")), {
    side: "north",
    start: { x: 2000, y: 0 },
    end: { x: 3200, y: 0 },
    widthMm: 1200
  });
});

test("calculates south entrance endpoints", () => {
  assert.deepEqual(createAfriCADEntranceGeometry(building, entrance("south")), {
    side: "south",
    start: { x: 2000, y: 12000 },
    end: { x: 3200, y: 12000 },
    widthMm: 1200
  });
});

test("calculates east entrance endpoints", () => {
  assert.deepEqual(createAfriCADEntranceGeometry(building, entrance("east")), {
    side: "east",
    start: { x: 15000, y: 2000 },
    end: { x: 15000, y: 3200 },
    widthMm: 1200
  });
});

test("calculates west entrance endpoints", () => {
  assert.deepEqual(createAfriCADEntranceGeometry(building, entrance("west")), {
    side: "west",
    start: { x: 0, y: 2000 },
    end: { x: 0, y: 3200 },
    widthMm: 1200
  });
});

test("accepts an entrance ending exactly at the boundary limit", () => {
  assert.equal(
    createAfriCADEntranceGeometry(building, entrance("north", 13800, 1200)).end.x,
    15000
  );
  assert.equal(
    createAfriCADEntranceGeometry(building, entrance("east", 10800, 1200)).end.y,
    12000
  );
});

test("rejects missing entrance configuration", () => {
  assert.throws(
    () => createAfriCADEntranceGeometry(building, null),
    /AFRICAD_ENTRANCE_GEOMETRY_SPECIFICATION_INVALID/
  );
});

test("rejects invalid offsets and widths", () => {
  assert.throws(
    () => createAfriCADEntranceGeometry(building, entrance("north", -1, 1200)),
    /AFRICAD_ENTRANCE_GEOMETRY_OFFSET_INVALID/
  );
  assert.throws(
    () => createAfriCADEntranceGeometry(building, entrance("north", 1000, 0)),
    /AFRICAD_ENTRANCE_GEOMETRY_WIDTH_INVALID/
  );
});

test("rejects an entrance extending beyond its building boundary", () => {
  assert.throws(
    () => createAfriCADEntranceGeometry(building, entrance("north", 14500, 1000)),
    /AFRICAD_ENTRANCE_GEOMETRY_OUTSIDE_BOUNDARY/
  );
});
