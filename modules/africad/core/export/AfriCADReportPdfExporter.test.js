import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAfriCADReport } from "../reporting/AfriCADReportSchema.js";
import { exportAfriCADReportToPdf } from "./AfriCADReportPdfExporter.js";


const mockReport = () => createAfriCADReport({
  id: "project-1-architecture-1",
  projectId: "project-1",
  discipline: "architecture",
  revision: "1",
  generatedAt: "2026-12-13T20:00:00.000Z",
  status: "UNVERIFIED",
  source: { modelRevision: "A", modelHash: "mock-hash" },
  standards: { jurisdiction: { country: "NG", status: "BASELINE_REQUIRES_LEGAL_REVIEW" } },
  sections: [{
    id: "room-schedule",
    title: "Room schedule",
    status: "CALCULATED",
    results: [{ room: "Living room", areaM2: 24 }],
    assumptions: ["Mock test data, not for construction"],
    warnings: ["Engineering verification required"],
    issues: []
  }]
});

test("creates a readable PDF with metadata, report sections and disclaimers", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "africad-pdf-test-"));
  const output = join(workspace, "report.pdf");

  try {
    const result = await exportAfriCADReportToPdf(mockReport(), output);
    const pdf = await readFile(output);

    assert.equal(result.format, "PDF");
    assert.ok(result.pageCount >= 1);
    assert.ok(pdf.subarray(0, 8).toString().startsWith("%PDF-1.4"));
    assert.ok(pdf.toString("ascii").includes("xref"));
    assert.ok(pdf.toString("ascii").includes("%%EOF"));

    const stdout = pdf.toString("ascii");
    assert.match(stdout, /ENGINEERING REPORT/);
    assert.match(stdout, /project-1-architecture-1/);
    assert.match(stdout, /UNVERIFIED/);
    assert.match(stdout, /Room schedule/);
    assert.match(stdout, /Living room/);
    assert.match(stdout, /Engineering verification required/);
    assert.match(stdout, /MOCK \/ TEST DATA/);
    assert.match(stdout, /BASELINE_REQUIRES_LEGAL_REVIEW/);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("creates multiple pages when report content is long", async () => {
  const report = mockReport();
  const longReport = createAfriCADReport({
    ...report,
    sections: Array.from({ length: 12 }, (_, index) => ({
      id: `section-${index + 1}`,
      title: `Detailed section ${index + 1}`,
      status: "UNVERIFIED",
      results: Array.from({ length: 35 }, (_, item) => ({
        description: `Test result ${item + 1} with enough content to exercise page layout.`
      }))
    }))
  });

  const workspace = await mkdtemp(join(tmpdir(), "africad-pdf-pages-"));
  const output = join(workspace, "long-report.pdf");

  try {
    const result = await exportAfriCADReportToPdf(longReport, output);
    assert.ok(result.pageCount > 1);
    const pdf = await readFile(output, "ascii");
    assert.match(pdf, /\/Count (?:[2-9]|[1-9]\d+)/);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("rejects invalid reports and missing output paths", async () => {
  await assert.rejects(
    () => exportAfriCADReportToPdf(null, "/tmp/invalid.pdf"),
    /AFRICAD_PDF_REPORT_INVALID/
  );

  await assert.rejects(
    () => exportAfriCADReportToPdf(mockReport(), ""),
    /AFRICAD_PDF_OUTPUT_PATH_REQUIRED/
  );
});

test("exports living-dining partition quantities and project totals to PDF", async () => {
  const report = mockReport();
  const partition = (id, type, material, heightMm, singleFaceAreaM2, bothFacesAreaM2, volumeM3) => ({
    id, type, roomA: "livingRoom", roomB: "diningRoom", material,
    lengthMm: 2800, thicknessMm: type === "HALF_WALL_DEMARCATION" ? 150 : 50,
    heightMm, singleFaceAreaM2, bothFacesAreaM2, volumeM3
  });
  const partitionedReport = createAfriCADReport({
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
            totalSingleFaceAreaM2: 9.24, totalBothFacesAreaM2: 18.48,
            totalVolumeM3: 0.77
          }
        }],
        partitionQuantityTotals: {
          partitionCount: 2, totalLengthMm: 5600,
          totalSingleFaceAreaM2: 9.24, totalBothFacesAreaM2: 18.48,
          totalVolumeM3: 0.77
        }
      }]
    }]
  });

  const workspace = await mkdtemp(join(tmpdir(), "africad-pdf-partitions-"));
  const output = join(workspace, "partition-report.pdf");
  try {
    await exportAfriCADReportToPdf(partitionedReport, output);
    const pdf = (await readFile(output)).toString("ascii");
    for (const expected of [
      "PARTITION QUANTITY SCHEDULE",
      "Ground Floor",
      "HALF_WALL_DEMARCATION",
      "DECORATIVE_PARTITION",
      "living-dining-half-wall",
      "living-dining-screen",
      "rendered block",
      "timber screen",
      "1200 mm",
      "2800 mm",
      "1100 mm",
      "2200 mm",
      "3.08 m2",
      "6.16 m2",
      "12.32 m2",
      "0.462 m3",
      "0.308 m3",
      "STOREY TOTALS",
      "PROJECT PARTITION TOTALS",
      "18.48 m2",
      "0.77 m3"
    ]) {
      assert.ok(
        pdf.includes(expected),
        `PDF should include: ${expected}. Project-total stream: ${pdf.split("\\n").filter(line => /PROJECT|Partitions|both-face|volume/.test(line)).join(" | ")}`
      );
    }
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
