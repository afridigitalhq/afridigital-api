import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createAfriCADProjectZipExporter } from "./AfriCADProjectZipExporter.js";

const execFileAsync = promisify(execFile);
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

test("creates the contract ZIP with eight folders, consistent hashes and an explicit register", async () => {
  const directory = await mkdtemp(join(tmpdir(), "africad-zip-test-"));
  const outputPath = join(directory, "project.zip");
  const model = {
    project: { id: "AfriCAD-First-Test-House", name: "AfriCAD-First-Test-House", jurisdiction: { country: "NG", state: "Oyo" } },
    revision: "1",
    storeys: [{
      rooms: [
        { type: "masterBedroom" },
        { type: "bedroom" },
        { type: "bedroom" },
        { type: "livingRoom" },
        { type: "diningRoom" },
        { type: "kitchen" },
        { type: "bathroom" },
        { type: "bathroom" },
        { type: "guestWc" },
        { type: "circulation" },
        { type: "veranda" }
      ]
    }]
  };
  const canonicalModelJson = JSON.stringify(model);
  const modelHash = sha256(canonicalModelJson);
  const generatedAt = "2026-12-20T00:00:00.000Z";

  try {
    const result = await createAfriCADProjectZipExporter().export({
      outputPath,
      model,
      canonicalModelJson,
      modelRevision: "1",
      modelHash,
      generatedAt,
      geometry2D: { schemaVersion: "test-2d" },
      geometry3D: { schemaVersion: "test-3d" },
      drawings: {
        "floor-plan-finished.svg": "<svg></svg>",
        "floor-plan.dxf": "0\nSECTION\n",
        "architectural-floor-plan.pdf": "%PDF-1.4\n%%EOF\n"
      },
      reports: {
        "architecture-report.pdf": "%PDF-1.4\n%%EOF\n",
        "architecture-report.json": { status: "UNVERIFIED" }
      },
      documentation: {
        "Unverified_and_Missing_Information.pdf": "%PDF-1.4\nunverified\n%%EOF\n",
        "Engineering_References_and_Provenance.pdf": "%PDF-1.4\nprovenance\n%%EOF\n"
      },
      variantEvidence: {
        schemaVersion: 1,
        selectedVariantId: "variant-1",
        variants: [
          { variantId: "variant-1", rank: 1 },
          { variantId: "variant-2", rank: 2 },
          { variantId: "variant-3", rank: 3 },
          { variantId: "variant-4", rank: 4 }
        ]
      }
    });

    assert.equal(result.bedroomCount, 3);
    assert.equal(result.spaceCount, 11);
    assert.equal(result.status, "UNVERIFIED");
    assert.equal(result.modelRevision, "1");
    assert.equal(result.modelHash, modelHash);

    await execFileAsync("unzip", ["-t", outputPath]);
    const listingText = (await execFileAsync("unzip", ["-Z1", outputPath])).stdout.toString();
    const listing = listingText.split("\n").filter(Boolean);

    for (const folder of FOLDERS) {
      assert.ok(listing.some(path => path.startsWith(`${folder}/`)), `missing folder: ${folder}`);
    }
    for (const path of [
      "01_ARCHITECTURAL_PDF/architectural-floor-plan.pdf",
      "01_ARCHITECTURAL_PDF/architecture-report.pdf",
      "01_ARCHITECTURAL_PDF/architecture-report.json",
      "02_CAD_DRAWINGS/floor-plan-finished.svg",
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

    const missingPaths = [
      ...SITE_PLANNING_PDFS.map(name => `07_LAND_DEVELOPMENT_AND_PLANNING/${name}`),
      "03_STRUCTURAL_PDF_AND_CAD/Structural_Design_and_Calculations.pdf",
      "04_PLUMBING_AND_DRAINAGE/Plumbing_and_Drainage_Design_Report.pdf",
      "05_ELECTRICAL/Electrical_Design_Report.pdf",
      "06_MECHANICAL/Mechanical_Design_Report.pdf"
    ];
    for (const path of missingPaths) {
      assert.ok(!listing.includes(path), `placeholder deliverable present: ${path}`);
    }

    const readEntry = async name => (await execFileAsync("unzip", ["-p", outputPath, name])).stdout;
    const manifest = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Project_Manifest.json")).toString());
    const revisionAndHash = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Model_Revision_and_Hash.json")).toString());
    const register = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Export_Register.json")).toString());
    const status = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/deliverables-status.json")).toString());
    const modelEntry = await readEntry("08_PROJECT_DOCUMENTATION/Canonical_Model.json");

    assert.equal(modelEntry.toString(), canonicalModelJson);
    assert.equal(sha256(modelEntry), modelHash);
    assert.equal(manifest.status, "UNVERIFIED");
    assert.equal(manifest.revision, "1");
    assert.equal(manifest.modelRevision, "1");
    assert.equal(manifest.modelHash, modelHash);
    assert.equal(revisionAndHash.modelRevision, "1");
    assert.equal(revisionAndHash.modelHash, modelHash);
    assert.equal(status.status, "UNVERIFIED");
    assert.equal(register.revision, "1");
    assert.equal(register.modelRevision, "1");
    assert.equal(register.modelHash, modelHash);
    assert.equal(register.status, "UNVERIFIED");

    const canonicalEntry = register.entries.find(item => item.path === "08_PROJECT_DOCUMENTATION/Canonical_Model.json");
    assert.equal(canonicalEntry.status, "UNVERIFIED");
    assert.equal(canonicalEntry.discipline, "integrated");
    assert.equal(canonicalEntry.format, "JSON");
    assert.equal(canonicalEntry.revision, "1");
    assert.equal(canonicalEntry.hash, modelHash);

    for (const entry of register.entries.filter(item => item.status === "UNVERIFIED")) {
      assert.match(entry.hash, /^[a-f0-9]{64}$/);
      assert.equal(entry.revision, "1");
    }

    for (const name of SITE_PLANNING_PDFS) {
      const entry = register.entries.find(
        item => item.path === `07_LAND_DEVELOPMENT_AND_PLANNING/${name}`
      );
      assert.ok(entry, `missing register entry: ${name}`);
      assert.equal(entry.status, "NOT_GENERATED");
      assert.equal(entry.discipline, "site-planning");
      assert.equal(entry.format, "PDF");
      assert.equal(entry.hash, null);
      assert.ok(entry.reason.length > 0);
    }
    for (const discipline of ["structural", "plumbing", "electrical", "mechanical"]) {
      assert.ok(register.entries.some(item => item.discipline === discipline &&
        item.status === "NOT_GENERATED" && item.hash === null), `missing ${discipline} NOT_GENERATED entry`);
    }

    const checksumLines = (await readEntry("checksums.sha256")).toString().trim().split("\n");
    assert.ok(checksumLines.some(line => line.endsWith("  Canonical_Model.json") ||
      line.endsWith("  08_PROJECT_DOCUMENTATION/Canonical_Model.json")));
    for (const line of checksumLines) {
      const [hash, ...parts] = line.split("  ");
      const name = parts.join("  ");
      if (!name || name === "checksums.sha256") continue;
      assert.ok(listing.includes(name), `checksum entry not in ZIP: ${name}`);
      assert.equal(hash, sha256(await readEntry(name)), `invalid checksum: ${name}`);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects invalid inputs and a canonical model hash mismatch", async () => {
  const exporter = createAfriCADProjectZipExporter();
  await assert.rejects(
    exporter.export({ outputPath: "/tmp/invalid.txt", model: { storeys: [] } }),
    /OUTPUT_PATH_INVALID/
  );
  await assert.rejects(
    exporter.export({ outputPath: "/tmp/invalid.zip" }),
    /CANONICAL_MODEL_REQUIRED/
  );

  const model = { project: { id: "p" }, revision: "1", storeys: [] };
  const canonicalModelJson = JSON.stringify(model);
  await assert.rejects(
    exporter.export({
      outputPath: "/tmp/invalid.zip",
      model,
      canonicalModelJson,
      modelRevision: "1",
      modelHash: "0".repeat(64)
    }),
    /MODEL_HASH_MISMATCH/
  );
  await assert.rejects(
    exporter.export({
      outputPath: "/tmp/invalid.zip",
      model,
      canonicalModelJson,
      modelHash: sha256(canonicalModelJson)
    }),
    /MODEL_REVISION_REQUIRED/
  );
});
