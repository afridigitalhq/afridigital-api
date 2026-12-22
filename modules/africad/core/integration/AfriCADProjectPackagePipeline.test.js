import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createAfriCADProjectPackagePipeline } from "./AfriCADProjectPackagePipeline.js";
import { MISSING_DELIVERABLES } from "../export/AfriCADProjectZipExporter.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");

const FOLDERS = [
  "01_ARCHITECTURAL_PDF",
  "02_CAD_DRAWINGS",
  "03_STRUCTURAL_PDF_AND_CAD",
  "04_PLUMBING_AND_DRAINAGE",
  "05_ELECTRICAL",
  "06_MECHANICAL",
  "07_LAND_DEVELOPMENT_AND_PLANNING",
  "08_PROJECT_DOCUMENTATION"
];

const SITE_PLANNING_PDFS = [
  "Site_Development_Plan.pdf",
  "Site_Levels_and_Grading.pdf",
  "Access_Roads_and_Circulation.pdf",
  "External_Drainage.pdf",
  "Water_and_Utility_Infrastructure.pdf",
  "Site_Coverage_and_Density_Assessment.pdf",
  "Planning_Report_and_Supporting_Drawings.pdf"
];

test("generates the contract project package from the canonical Oyo design pipeline", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "africad-package-test-"));
  const outputPath = join(workspace, "AfriCAD-First-Test-House.zip");
  const generatedAt = "2026-12-20T00:00:00.000Z";
  const revision = "7";

  try {
    const result = await createAfriCADProjectPackagePipeline().generate({
      outputPath,
      revision,
      generatedAt
    });

    assert.equal(result.status, "UNVERIFIED");
    assert.equal(result.variantCount, 4);
    assert.equal(result.roomCount, 11);
    assert.equal(result.livingDiningArrangement, "OPEN_PLAN");
    assert.equal(result.modelRevision, revision);
    assert.match(result.modelHash, /^[a-f0-9]{64}$/);
    assert.equal(result.reportRevision, revision);
    assert.equal(result.documentationReportIds.length, 2);

    const listingText = execFileSync("unzip", ["-Z1", outputPath], { encoding: "utf8" });
    const listing = listingText.split("\n").filter(Boolean);

    for (const folder of FOLDERS) {
      assert.ok(listing.some(path => path.startsWith(`${folder}/`)), `missing folder: ${folder}`);
    }
    for (const path of [
      "01_ARCHITECTURAL_PDF/architectural-floor-plan.pdf",
      "01_ARCHITECTURAL_PDF/architecture-report.pdf",
      "01_ARCHITECTURAL_PDF/architecture-report.csv",
      "01_ARCHITECTURAL_PDF/architecture-report.xlsx",
      "01_ARCHITECTURAL_PDF/architecture-report.json",
      "02_CAD_DRAWINGS/floor-plan-finished.svg",
      "02_CAD_DRAWINGS/floor-plan-raw.svg",
      "02_CAD_DRAWINGS/floor-plan.dxf",
      "03_STRUCTURAL_PDF_AND_CAD/README.txt",
      "04_PLUMBING_AND_DRAINAGE/README.txt",
      "05_ELECTRICAL/README.txt",
      "06_MECHANICAL/README.txt",
      "07_LAND_DEVELOPMENT_AND_PLANNING/README.txt",
      "08_PROJECT_DOCUMENTATION/Canonical_Model.json",
      "08_PROJECT_DOCUMENTATION/Model_Revision_and_Hash.json",
      "08_PROJECT_DOCUMENTATION/Project_Manifest.json",
      "08_PROJECT_DOCUMENTATION/Export_Register.json",
      "08_PROJECT_DOCUMENTATION/Unverified_and_Missing_Information.pdf",
      "08_PROJECT_DOCUMENTATION/Engineering_References_and_Provenance.pdf",
      "08_PROJECT_DOCUMENTATION/2d-geometry.json",
      "08_PROJECT_DOCUMENTATION/3d-geometry.json",
      "08_PROJECT_DOCUMENTATION/design-variants.json",
      "08_PROJECT_DOCUMENTATION/deliverables-status.json",
      "README.txt",
      "checksums.sha256"
    ]) {
      assert.ok(listing.includes(path), `missing package entry: ${path}`);
    }

    for (const name of SITE_PLANNING_PDFS) {
      const path = `07_LAND_DEVELOPMENT_AND_PLANNING/${name}`;
      assert.ok(!listing.includes(path), `placeholder deliverable present: ${path}`);
    }

    execFileSync("unzip", ["-t", outputPath], { stdio: "pipe" });

    const readEntry = name => execFileSync("unzip", ["-p", outputPath, name]);
    const readJson = name => JSON.parse(readEntry(name).toString());

    const modelRaw = readEntry("08_PROJECT_DOCUMENTATION/Canonical_Model.json");
    const model = JSON.parse(modelRaw.toString());
    assert.equal(model.project.jurisdiction.state, "Oyo");
    assert.equal(model.revision, revision);
    assert.equal(model.storeys.reduce((sum, storey) => sum + storey.rooms.length, 0), 11);
    assert.equal(sha256(modelRaw), result.modelHash);

    const architectureReport = readJson("01_ARCHITECTURAL_PDF/architecture-report.json");
    assert.equal(architectureReport.revision, revision);
    assert.equal(architectureReport.source.modelRevision, revision);
    assert.equal(architectureReport.source.modelHash, result.modelHash);
    assert.equal(architectureReport.generatedAt, generatedAt);
    assert.deepEqual(architectureReport.regulatoryReferences, []);

    const manifest = readJson("08_PROJECT_DOCUMENTATION/Project_Manifest.json");
    const revisionAndHash = readJson("08_PROJECT_DOCUMENTATION/Model_Revision_and_Hash.json");
    const register = readJson("08_PROJECT_DOCUMENTATION/Export_Register.json");
    const status = readJson("08_PROJECT_DOCUMENTATION/deliverables-status.json");

    for (const record of [manifest, revisionAndHash, register]) {
      assert.equal(record.revision, revision);
      assert.equal(record.modelRevision, revision);
      assert.equal(record.modelHash, result.modelHash);
    }
    assert.equal(manifest.generatedAt, generatedAt);
    assert.equal(register.generatedAt, generatedAt);
    assert.equal(manifest.status, "UNVERIFIED");
    assert.equal(register.status, "UNVERIFIED");
    assert.equal(status.status, "UNVERIFIED");

    // Regression: generated artifacts and the architecture report use the canonical revision.
    assert.equal(architectureReport.revision, revision);
    assert.equal(architectureReport.source.modelRevision, revision);
    assert.equal(architectureReport.source.modelHash, result.modelHash);
    for (const entry of register.entries.filter(item => item.status === "UNVERIFIED")) {
      assert.match(entry.hash, /^[a-f0-9]{64}$/);
      assert.equal(entry.revision, revision, `UNVERIFIED artifact revision mismatch: ${entry.path}`);
    }
    const canonicalEntry = register.entries.find(
      item => item.path === "08_PROJECT_DOCUMENTATION/Canonical_Model.json"
    );
    assert.equal(canonicalEntry.status, "UNVERIFIED");
    assert.equal(canonicalEntry.hash, result.modelHash);
    assert.equal(canonicalEntry.revision, revision);

    const missingByPath = new Map(
      register.entries.filter(item => item.status === "NOT_GENERATED").map(item => [item.path, item])
    );
    assert.deepEqual(
      [...missingByPath.keys()].sort(),
      MISSING_DELIVERABLES.map(item => item.path).sort()
    );
    for (const expected of MISSING_DELIVERABLES) {
      const entry = missingByPath.get(expected.path);
      assert.ok(entry, `missing register entry: ${expected.path}`);
      assert.equal(entry.status, "NOT_GENERATED");
      assert.equal(entry.discipline, expected.discipline);
      assert.equal(entry.format, expected.format);
      assert.equal(entry.hash, null);
      assert.equal(entry.revision, revision);
      assert.equal(entry.reason, expected.reason);
    }
    for (const name of SITE_PLANNING_PDFS) {
      assert.ok(missingByPath.has(`07_LAND_DEVELOPMENT_AND_PLANNING/${name}`), `missing site-planning entry: ${name}`);
    }
    for (const discipline of ["structural", "plumbing", "electrical", "mechanical"]) {
      assert.ok([...missingByPath.values()].some(item => item.discipline === discipline), `missing ${discipline} NOT_GENERATED entry`);
    }

    const pdfTextAt = path => {
      const raw = readEntry(path).toString("latin1");
      const chunks = [...raw.matchAll(/\(([^()]*)\) Tj/g)].map(m => m[1]
        .replace(/\\\(/g, "(")
        .replace(/\\\)/g, ")")
        .replace(/\\\\/g, "\\"));
      return { raw, text: chunks.join(" ") };
    };
    const pdfText = name => pdfTextAt(`08_PROJECT_DOCUMENTATION/${name}`);

    const architecturalPdf = pdfTextAt("01_ARCHITECTURAL_PDF/architectural-floor-plan.pdf");
    assert.ok(architecturalPdf.raw.startsWith("%PDF-1.4"));
    assert.ok(architecturalPdf.text.includes(`REV: ${revision}`),
      "architectural PDF title block revision must match the canonical model");
    assert.ok(architecturalPdf.text.includes(`DATE: ${generatedAt}`),
      "architectural PDF title block date must match the package generation timestamp");

    const unverified = pdfText("Unverified_and_Missing_Information.pdf");
    assert.ok(unverified.raw.startsWith("%PDF-1.4"));
    assert.ok(unverified.text.includes(`Report ID: ${result.documentationReportIds[0]}`));
    assert.ok(unverified.text.includes(`Report Revision: ${revision}`));
    assert.ok(unverified.text.includes(`Canonical model revision: ${revision}`));
    assert.ok(unverified.text.includes(`Canonical model SHA-256: ${result.modelHash}`));
    for (const expected of MISSING_DELIVERABLES) {
      assert.ok(unverified.text.includes(expected.path), `missing-info PDF missing path: ${expected.path}`);
      assert.ok(unverified.text.includes(expected.reason), `missing-info PDF missing reason for: ${expected.path}`);
      assert.ok(unverified.text.includes(`NOT_GENERATED: ${expected.path} [${expected.discipline}/${expected.format}]`),
        `missing-info PDF missing NOT_GENERATED line for: ${expected.path}`);
    }
    for (const name of SITE_PLANNING_PDFS) {
      assert.ok(unverified.text.includes(`07_LAND_DEVELOPMENT_AND_PLANNING/${name}`), `missing-info PDF missing site-planning filename: ${name}`);
    }

    const provenance = pdfText("Engineering_References_and_Provenance.pdf");
    assert.ok(provenance.raw.startsWith("%PDF-1.4"));
    assert.ok(provenance.text.includes(`Report ID: ${result.documentationReportIds[1]}`));
    assert.ok(provenance.text.includes(`Report Revision: ${revision}`));
    assert.ok(provenance.text.includes(`Canonical model revision used for all generated artifacts: ${revision}`));
    assert.ok(provenance.text.includes(`Canonical model SHA-256 used for all generated artifacts: ${result.modelHash}`));
    assert.ok(provenance.text.includes("No regulatory references are asserted: no source, edition, provision, legal effect or provenance record was resolved for this package."));

    const checksumLines = readEntry("checksums.sha256").toString().trim().split("\n");
    for (const line of checksumLines) {
      const [hash, ...parts] = line.split("  ");
      const name = parts.join("  ");
      if (!name || name === "checksums.sha256") continue;
      assert.ok(listing.includes(name), `checksum entry not in ZIP: ${name}`);
      assert.equal(hash, sha256(readEntry(name)), `invalid checksum: ${name}`);
    }
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
