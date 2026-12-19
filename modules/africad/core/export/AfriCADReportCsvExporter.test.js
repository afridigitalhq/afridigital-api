import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADReport } from "../reporting/AfriCADReportSchema.js";
import { exportAfriCADReportToCsv } from "./AfriCADReportCsvExporter.js";

const mockReport = () => createAfriCADReport({
  id: "project-1-architecture-1",
  projectId: "project-1",
  discipline: "architecture",
  revision: "1",
  generatedAt: "2026-12-13T20:00:00.000Z",
  status: "UNVERIFIED",
  source: { modelRevision: "A", modelHash: "test-hash" },
  standards: { jurisdiction: { country: "NG" } },
  sections: [{
    id: "room-schedule",
    title: "Room schedule",
    status: "CALCULATED",
    results: [{ room: "Living room", areaM2: 24, dimensions: { width: 6000, depth: 4000 } }],
    assumptions: ["Mock test data, not for construction"],
    warnings: ["Engineering verification required"],
    issues: []
  }]
});

test("exports report metadata and section records as valid CSV", () => {
  const csv = exportAfriCADReportToCsv(mockReport());

  assert.match(csv, /^report_id,project_id,discipline,revision,/);
  assert.match(csv, /project-1-architecture-1/);
  assert.match(csv, /UNVERIFIED/);
  assert.match(csv, /CALCULATED/);
  assert.match(csv, /room-schedule/);
  assert.match(csv, /areaM2,24/);
  assert.match(csv, /dimensions,"\{""width"":6000,""depth"":4000\}"/);
  assert.match(csv, /ASSUMPTIONS/);
  assert.match(csv, /WARNINGS/);
  assert.match(csv, /not for construction/);
});

test("escapes commas, quotes, and newlines in CSV values", () => {
  const report = mockReport();
  const csv = exportAfriCADReportToCsv({
    ...report,
    sections: [{
      ...report.sections[0],
      results: [{ note: 'Room "A", north wing\nLevel 1' }]
    }]
  });

  assert.ok(csv.includes('"Room ""A"", north wing\nLevel 1"'));
});

test("rejects invalid report input and malformed section collections", () => {
  assert.throws(() => exportAfriCADReportToCsv(null), /AFRICAD_CSV_REPORT_INVALID/);

  const report = mockReport();
  assert.throws(() => exportAfriCADReportToCsv({
    ...report,
    sections: [{ ...report.sections[0], warnings: "not-an-array" }]
  }), /AFRICAD_CSV_SECTION_COLLECTION_INVALID/);
});

test("exports partition quantities with consistent 28-column CSV rows", () => {
  const report = mockReport();
  const partition = (id, type, material, heightMm, singleFaceAreaM2, bothFacesAreaM2, volumeM3) => ({
    id, type, roomA: "livingRoom", roomB: "diningRoom", material,
    lengthMm: 2800, thicknessMm: type === "HALF_WALL_DEMARCATION" ? 150 : 50,
    heightMm, singleFaceAreaM2, bothFacesAreaM2, volumeM3
  });
  const csv = exportAfriCADReportToCsv({
    ...report,
    sections: [{
      ...report.sections[0],
      id: "architectural-room-schedule",
      title: "Architectural room and partition quantity schedule",
      results: [{
        storeys: [{
          id: "ground-floor",
          name: "Ground Floor",
          livingDiningArrangement: "HALF_WALL_DEMARCATION",
          clearPassageWidthMm: 1200,
          partitionQuantities: [
            partition("living-dining-half-wall", "HALF_WALL_DEMARCATION", "rendered block", 1100, 3.08, 6.16, 0.462),
            partition("living-dining-screen", "DECORATIVE_PARTITION", "timber screen", 2200, 6.16, 12.32, 0.308)
          ],
          partitionQuantityTotals: {
            partitionCount: 2, totalLengthMm: 5600,
            totalSingleFaceAreaM2: 9.24, totalBothFaceAreaM2: 18.48,
            totalVolumeM3: 0.77
          }
        }],
        partitionQuantityTotals: {
          partitionCount: 2, totalLengthMm: 5600,
          totalSingleFaceAreaM2: 9.24, totalBothFaceAreaM2: 18.48,
          totalVolumeM3: 0.77
        }
      }]
    }]
  });

  const parseCsvRow = line => {
    const cells = [];
    let value = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (quoted && line[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = !quoted;
        }
      } else if (char === "," && !quoted) {
        cells.push(value);
        value = "";
      } else {
        value += char;
      }
    }
    cells.push(value);
    return cells;
  };
  const rows = csv.trimEnd().split("\r\n").map(parseCsvRow);
  assert.equal(rows[0].length, 28);
  assert.ok(rows.every(row => row.length === 28), `row widths: ${rows.map((row, i) => `${i}:${row.length}`).join(", ")}`);

  const partitionRows = rows.filter(row => row[9] === "PARTITION");
  assert.equal(partitionRows.length, 2);
  assert.ok(csv.includes("HALF_WALL_DEMARCATION"));
  assert.ok(csv.includes("DECORATIVE_PARTITION"));
  assert.ok(csv.includes("living-dining-half-wall"));
  assert.ok(csv.includes("living-dining-screen"));
  assert.ok(csv.includes("0.462"));
  assert.ok(csv.includes("0.308"));
});
