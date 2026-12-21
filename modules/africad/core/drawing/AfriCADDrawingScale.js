const STANDARD_DENOMINATORS = Object.freeze([20, 25, 50, 100, 200, 500, 1000]);

function positiveNumber(value, code) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(code);
  return number;
}

function normalizeScale(scale = {}) {
  const denominator = positiveNumber(scale.denominator ?? 100, "AFRICAD_SCALE_DENOMINATOR_INVALID");
  return Object.freeze({
    numerator: 1,
    denominator,
    label: `1:${denominator}`,
    standard: STANDARD_DENOMINATORS.includes(denominator)
  });
}

export function createAfriCADDrawingScale(input = {}) {
  const scale = normalizeScale(input);
  return Object.freeze({
    ...scale,
    actualToPaperMm(actualMm) {
      return positiveNumber(actualMm, "AFRICAD_ACTUAL_LENGTH_INVALID") / scale.denominator;
    },
    paperToActualMm(paperMm) {
      return positiveNumber(paperMm, "AFRICAD_PAPER_LENGTH_INVALID") * scale.denominator;
    },
    formatTitleBlock() {
      return `SCALE ${scale.label}`;
    }
  });
}

export function createAfriCADGraphicScale({
  scale: scaleInput = { denominator: 100 },
  totalLengthMm = 10000,
  divisions = 5
} = {}) {
  const scale = normalizeScale(scaleInput);
  const total = positiveNumber(totalLengthMm, "AFRICAD_GRAPHIC_SCALE_LENGTH_INVALID");

  if (!Number.isInteger(divisions) || divisions < 1 || divisions > 20) {
    throw new Error("AFRICAD_GRAPHIC_SCALE_DIVISIONS_INVALID");
  }

  const actualDivisionMm = total / divisions;
  const paperDivisionMm = actualDivisionMm / scale.denominator;

  const segments = Array.from({ length: divisions }, (_, index) =>
    Object.freeze({
      index,
      startActualMm: index * actualDivisionMm,
      endActualMm: (index + 1) * actualDivisionMm,
      startPaperMm: index * paperDivisionMm,
      endPaperMm: (index + 1) * paperDivisionMm,
      labelMetres: Number(((index + 1) * actualDivisionMm / 1000).toFixed(3))
    })
  );

  return Object.freeze({
    scale: scale.label,
    totalActualMm: total,
    totalActualMetres: total / 1000,
    totalPaperMm: total / scale.denominator,
    divisions,
    segments: Object.freeze(segments)
  });
}

export function calculateAfriCADPrintMeasurement({
  actualMm,
  scale: scaleInput = { denominator: 100 },
  printPercent = 100
} = {}) {
  const scale = normalizeScale(scaleInput);
  const actual = positiveNumber(actualMm, "AFRICAD_ACTUAL_LENGTH_INVALID");
  const percent = positiveNumber(printPercent, "AFRICAD_PRINT_PERCENT_INVALID");
  const expectedPaperMm = actual / scale.denominator;

  return Object.freeze({
    scale: scale.label,
    actualMm: actual,
    expectedPaperMm,
    printedPaperMm: expectedPaperMm * percent / 100,
    printPercent: percent,
    trueToScale: Math.abs(percent - 100) < 1e-9
  });
}

export const AFRICAD_STANDARD_SCALES = STANDARD_DENOMINATORS;
