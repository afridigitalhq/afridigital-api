import test from "node:test";
import assert from "node:assert/strict";
import {
  AFRICAD_STANDARD_SCALES,
  calculateAfriCADPrintMeasurement,
  createAfriCADDrawingScale,
  createAfriCADGraphicScale
} from "./AfriCADDrawingScale.js";

test("supports standard architectural drawing scales", () => {
  assert.deepEqual(AFRICAD_STANDARD_SCALES, [20, 25, 50, 100, 200, 500, 1000]);
  assert.equal(createAfriCADDrawingScale({ denominator: 200 }).label, "1:200");
});

test("converts actual millimetres to paper millimetres", () => {
  const scale = createAfriCADDrawingScale({ denominator: 100 });
  assert.equal(scale.actualToPaperMm(10000), 100);
  assert.equal(scale.paperToActualMm(100), 10000);
  assert.equal(scale.formatTitleBlock(), "SCALE 1:100");
});

test("supports valid custom scales", () => {
  const scale = createAfriCADDrawingScale({ denominator: 75 });
  assert.equal(scale.standard, false);
  assert.equal(scale.actualToPaperMm(7500), 100);
});

test("creates a correctly measured graphic scale ruler", () => {
  const ruler = createAfriCADGraphicScale({
    scale: { denominator: 200 },
    totalLengthMm: 10000,
    divisions: 5
  });
  assert.equal(ruler.totalActualMetres, 10);
  assert.equal(ruler.totalPaperMm, 50);
  assert.equal(ruler.segments.length, 5);
  assert.equal(ruler.segments[0].endPaperMm, 10);
  assert.equal(ruler.segments[4].labelMetres, 10);
});

test("detects print fitting that changes the drawing scale", () => {
  const trueScale = calculateAfriCADPrintMeasurement({
    actualMm: 10000,
    scale: { denominator: 100 }
  });
  assert.equal(trueScale.expectedPaperMm, 100);
  assert.equal(trueScale.printedPaperMm, 100);
  assert.equal(trueScale.trueToScale, true);

  const fitted = calculateAfriCADPrintMeasurement({
    actualMm: 10000,
    scale: { denominator: 100 },
    printPercent: 95
  });
  assert.equal(fitted.printedPaperMm, 95);
  assert.equal(fitted.trueToScale, false);
});

test("rejects invalid scale, ruler and print inputs", () => {
  assert.throws(() => createAfriCADDrawingScale({ denominator: 0 }), /SCALE_DENOMINATOR_INVALID/);
  assert.throws(() => createAfriCADDrawingScale({ denominator: Infinity }), /SCALE_DENOMINATOR_INVALID/);
  assert.throws(() => createAfriCADGraphicScale({ divisions: 0 }), /GRAPHIC_SCALE_DIVISIONS_INVALID/);
  assert.throws(() => createAfriCADGraphicScale({ totalLengthMm: -1 }), /GRAPHIC_SCALE_LENGTH_INVALID/);
  assert.throws(() => calculateAfriCADPrintMeasurement({ actualMm: 1000, printPercent: 0 }), /PRINT_PERCENT_INVALID/);
});
