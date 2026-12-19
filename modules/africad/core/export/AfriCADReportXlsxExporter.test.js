import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createAfriCADReport } from "../reporting/AfriCADReportSchema.js";
import { exportAfriCADReportToXlsx } from "./AfriCADReportXlsxExporter.js";

const execFileAsync = promisify(execFile);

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
    results: [{ room: "Living room", areaM2: 24, dimensions: { width: 6000, depth: 4000 } }],
    assumptions: ["Mock test data, not for construction"],
    warnings: ["Engineering verification required"],
    issues: []
  }]
});

test("creates a valid XLSX package with report sheets and provenance", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "africad-xlsx-test-"));
  const output = join(workspace, "report.xlsx");

  try {
    const result = await exportAfriCADReportToXlsx(mockReport(), output);
    assert.equal(result.sheetCount, 7);
    assert.deepEqual(result.sheets, [
      "Summary", "Results", "Assumptions", "Warnings",
      "Issues", "Provenance", "Partitions"
    ]);

    const { stdout } = await execFileAsync("unzip", ["-t", output]);
    assert.match(stdout, /No errors detected/);

    const workbook = await execFileAsync("unzip", ["-p", output, "xl/workbook.xml"]);
    assert.match(workbook.stdout, /Summary/);
    assert.match(workbook.stdout, /Results/);
    assert.match(workbook.stdout, /Provenance/);

    const results = await execFileAsync("unzip", ["-p", output, "xl/worksheets/sheet2.xml"]);
    assert.match(results.stdout, /Living room/);
    assert.match(results.stdout, /areaM2/);
    assert.match(results.stdout, /dimensions/);

    const warnings = await execFileAsync("unzip", ["-p", output, "xl/worksheets/sheet4.xml"]);
    assert.match(warnings.stdout, /Engineering verification required/);

    const provenance = await execFileAsync("unzip", ["-p", output, "xl/worksheets/sheet6.xml"]);
    assert.match(provenance.stdout, /mock-hash/);
    assert.match(provenance.stdout, /BASELINE_REQUIRES_LEGAL_REVIEW/);

    const partitions = await execFileAsync("unzip", ["-p", output, "xl/worksheets/sheet7.xml"]);
    assert.match(partitions.stdout, /partition_id/);
    assert.match(partitions.stdout, /single_face_area_m2/);
    assert.match(partitions.stdout, /volume_m3/);
    assert.equal((partitions.stdout.match(/<row /g) ?? []).length, 1);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("rejects invalid reports and missing output paths", async () => {
  await assert.rejects(
    () => exportAfriCADReportToXlsx(null, "/tmp/invalid.xlsx"),
    /AFRICAD_XLSX_REPORT_INVALID/
  );

  await assert.rejects(
    () => exportAfriCADReportToXlsx(mockReport(), ""),
    /AFRICAD_XLSX_OUTPUT_PATH_REQUIRED/
  );
});

test("exports living-dining partition quantities as numeric XLSX cells", async () => {
  const report = mockReport();
  const partition = (id, type, material, heightMm, singleFaceAreaM2, bothFacesAreaM2, volumeM3) => ({
    id, type, roomA: "livingRoom", roomB: "diningRoom", material,
    lengthMm: 2800,
    thicknessMm: type === "HALF_WALL_DEMARCATION" ? 150 : 50,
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
          ]
        }]
      }]
    }]
  });

  const workspace = await mkdtemp(join(tmpdir(), "africad-xlsx-partitions-"));
  const output = join(workspace, "partition-report.xlsx");

  try {
    await exportAfriCADReportToXlsx(partitionedReport, output);
    const partitions = await execFileAsync("unzip", ["-p", output, "xl/worksheets/sheet7.xml"]);
    const xml = partitions.stdout;

    for (const expected of [
      "ground-floor", "Ground Floor", "HALF_WALL_DEMARCATION",
      "DECORATIVE_PARTITION", "living-dining-half-wall",
      "living-dining-screen", "rendered block", "timber screen",
      "single_face_area_m2", "both_faces_area_m2", "volume_m3"
    ]) {
      assert.ok(xml.includes(expected), `Partitions sheet should include: ${expected}`);
    }

    assert.equal((xml.match(/<row /g) ?? []).length, 3, "Expected header and two partition rows");

    for (const [cell, value] of Object.entries({
      G2: 1200, M2: 2800, N2: 150, O2: 1100,
      P2: 3.08, Q2: 6.16, R2: 0.462,
      M3: 2800, N3: 50, O3: 2200,
      P3: 6.16, Q3: 12.32, R3: 0.308
    })) {
      assert.match(
        xml,
        new RegExp(`<c r="${cell}"><v>${value}</v></c>`),
        `${cell} should contain numeric value ${value}`
      );
    }
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
