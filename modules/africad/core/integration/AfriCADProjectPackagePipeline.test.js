import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createAfriCADProjectPackagePipeline } from "./AfriCADProjectPackagePipeline.js";
import { MISSING_DELIVERABLES } from "../export/AfriCADProjectZipExporter.js";
import { ELEVATION_SHEET_ORDER } from "../drawing/AfriCADDrawingRegister.js";
import { ROOF_DRAWING_REGISTER_PATH } from "../drawing/AfriCADRoofDrawingRegister.js";
import {
  ARCHITECTURAL_PACKAGE_PDF_PATH,
  ARCHITECTURAL_PACKAGE_REGISTER_PATH,
  ARCHITECTURAL_SCHEDULE_IDS,
  ARCHITECTURAL_SCHEDULES_CSV_PATH,
  ARCHITECTURAL_SCHEDULES_JSON_PATH,
  ARCHITECTURAL_SCHEDULES_PDF_PATH,
  architecturalSheetOrder
} from "../drawing/AfriCADArchitecturalPackageRegister.js";
import {
  SECTION_DRAWING_REGISTER_PATH,
  SECTION_PDF_PATH,
  sectionSheetOrder
} from "../drawing/AfriCADSectionDrawingRegister.js";
import {
  ROOF_3D_DRAWING_ID,
  ROOF_3D_REGISTER_PATH,
  ROOF_3D_REPRESENTATION,
  ROOF_3D_SVG_PATH
} from "../drawing/AfriCADRoof3DDrawingRegister.js";
import { createAfriCADElevationPdfExporter } from "../export/AfriCADElevationPdfExporter.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCADRoofPlanSvgRenderer } from "../rendering/AfriCADRoofPlanSvgRenderer.js";
import {
  AFRICAD_ROOF_3D_PROJECTION,
  createAfriCADRoof3DSvgRenderer
} from "../rendering/AfriCADRoof3DSvgRenderer.js";

const ELEVATION_SVG_PATHS = ["FRONT", "REAR", "LEFT", "RIGHT"].flatMap(facade =>
  ["raw", "finished"].map(mode => `02_CAD_DRAWINGS/elevation-${facade}-2D-${mode}.svg`)
);
const ELEVATION_PDF_PATH = "01_ARCHITECTURAL_PDF/elevation-sheets.pdf";
const DRAWING_REGISTER_PATH = "08_PROJECT_DOCUMENTATION/Drawing_Register.json";
const ROOF_DRAWING_PATHS = [
  "02_CAD_DRAWINGS/roof-plan-raw.svg",
  "02_CAD_DRAWINGS/roof-plan-finished.svg"
];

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
      ARCHITECTURAL_PACKAGE_PDF_PATH,
      ARCHITECTURAL_SCHEDULES_CSV_PATH,
      ARCHITECTURAL_SCHEDULES_PDF_PATH,
      SECTION_PDF_PATH,
      "01_ARCHITECTURAL_PDF/architecture-report.pdf",
      "01_ARCHITECTURAL_PDF/architecture-report.csv",
      "01_ARCHITECTURAL_PDF/architecture-report.xlsx",
      "01_ARCHITECTURAL_PDF/architecture-report.json",
      "02_CAD_DRAWINGS/floor-plan-finished.svg",
      "02_CAD_DRAWINGS/floor-plan-raw.svg",
      "02_CAD_DRAWINGS/roof-plan.svg",
      ...ROOF_DRAWING_PATHS,
      ROOF_3D_SVG_PATH,
      "02_CAD_DRAWINGS/floor-plan.dxf",
      ELEVATION_PDF_PATH,
      ...ELEVATION_SVG_PATHS,
      DRAWING_REGISTER_PATH,
      ROOF_DRAWING_REGISTER_PATH,
      ROOF_3D_REGISTER_PATH,
      SECTION_DRAWING_REGISTER_PATH,
      ARCHITECTURAL_PACKAGE_REGISTER_PATH,
      ARCHITECTURAL_SCHEDULES_JSON_PATH,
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

    const finishedSvg = readEntry("02_CAD_DRAWINGS/floor-plan-finished.svg").toString();
    const rawSvg = readEntry("02_CAD_DRAWINGS/floor-plan-raw.svg").toString();
    const architecturalDxf = readEntry("02_CAD_DRAWINGS/floor-plan.dxf").toString();
    const architecturalPdfBytes = readEntry("01_ARCHITECTURAL_PDF/architectural-floor-plan.pdf");
    assert.ok(finishedSvg.includes("Living Room"), "finished SVG must contain shared room geometry");
    assert.ok(rawSvg.includes("Living Room"), "raw SVG must contain shared room geometry");
    assert.match(architecturalDxf, /Living Room/);
    assert.match(architecturalDxf, /15\.00 m/);
    assert.match(architecturalDxf, /12\.00 m/);
    assert.ok(architecturalPdfBytes.toString("latin1").startsWith("%PDF-1.4"));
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

    // Stage 4: all 12 elevation sheets registered, ordered and bound to the canonical revision/hash.
    const drawingRegister = readJson(DRAWING_REGISTER_PATH);
    assert.equal(drawingRegister.status, "UNVERIFIED");
    assert.equal(drawingRegister.modelRevision, revision);
    assert.equal(drawingRegister.modelHash, result.modelHash);
    assert.equal(drawingRegister.sheetCount, 12);
    assert.equal(drawingRegister.scaleLabel, "1:100");
    assert.equal(drawingRegister.units, "mm");
    assert.deepEqual(drawingRegister.order, ELEVATION_SHEET_ORDER);
    assert.deepEqual(result.drawingSheetOrder, ELEVATION_SHEET_ORDER);
    assert.equal(result.drawingSheetCount, 12);
    assert.equal(result.drawingRegisterPath, DRAWING_REGISTER_PATH);
    assert.equal(result.elevationPdfHash, sha256(readEntry(ELEVATION_PDF_PATH)));
    assert.equal(drawingRegister.elevationPdfHash, result.elevationPdfHash);
    for (const record of [manifest, register, status]) {
      assert.equal(record.drawingSheetCount, 12);
      assert.deepEqual(record.drawingSheetOrder, ELEVATION_SHEET_ORDER);
      assert.equal(record.drawingRegisterPath, DRAWING_REGISTER_PATH);
      assert.equal(record.elevationPdfHash, result.elevationPdfHash);
      assert.equal(record.drawingStatus, "UNVERIFIED");
      assert.ok(Array.isArray(record.unmodeledNotes) && record.unmodeledNotes.length > 0);
    }
    for (const [index, sheet] of drawingRegister.sheets.entries()) {
      const [representation, facade] = ELEVATION_SHEET_ORDER[index].split(":");
      assert.equal(sheet.sheet, index + 1);
      assert.equal(sheet.page, index + 1);
      assert.equal(sheet.facade, facade);
      assert.equal(sheet.representation, representation);
      assert.equal(sheet.modelRevision, revision);
      assert.equal(sheet.modelHash, result.modelHash);
      assert.equal(sheet.status, "UNVERIFIED");
      assert.equal(sheet.verificationStatus, "UNVERIFIED");
      assert.equal(sheet.scale, 100);
      assert.equal(sheet.units, "mm");
      assert.ok(sheet.unmodeledNotes.length > 0);
      const entry = sheet.svgPath
        ? register.entries.find(item => item.path === sheet.svgPath) : null;
      if (sheet.svgPath) {
        assert.ok(listing.includes(sheet.svgPath), `missing elevation SVG: ${sheet.svgPath}`);
        const svg = readEntry(sheet.svgPath).toString();
        assert.ok(svg.includes(`data-revision="${revision}"`));
        assert.ok(svg.includes(`data-model-hash="${result.modelHash}"`));
        assert.equal(sha256(readEntry(sheet.svgPath)), sheet.svgHash);
        assert.ok(entry, `missing register entry for elevation SVG: ${sheet.svgPath}`);
        assert.equal(entry.facade, facade);
        assert.equal(entry.representation, representation);
        assert.equal(entry.sheet, index + 1);
        assert.equal(entry.page, index + 1);
        assert.equal(entry.modelRevision, revision);
        assert.equal(entry.modelHash, result.modelHash);
        assert.equal(entry.verificationStatus, "UNVERIFIED");
      } else {
        assert.equal(representation, "3D");
      }
    }
    const elevationPdfEntry = register.entries.find(item => item.path === ELEVATION_PDF_PATH);
    assert.equal(elevationPdfEntry.sheetCount, 12);
    assert.equal(elevationPdfEntry.hash, drawingRegister.elevationPdfHash);
    assert.deepEqual(
      elevationPdfEntry.sheets.map(item => `${item.representation}:${item.facade}`),
      ELEVATION_SHEET_ORDER
    );
    for (const item of manifest.artifacts) {
      const matching = register.entries.find(entry => entry.path === item.path);
      assert.ok(matching, `manifest artifact missing from export register: ${item.path}`);
      assert.equal(matching.hash, item.hash, `manifest/register hash mismatch: ${item.path}`);
      assert.equal(matching.bytes, item.bytes, `manifest/register byte mismatch: ${item.path}`);
    }
    const elevationPdfRaw = readEntry(ELEVATION_PDF_PATH).toString("binary");
    assert.match(elevationPdfRaw, /\/Count 12/);
    const markers = [...elevationPdfRaw.matchAll(/% SHEET=(\d+) FACADE=(\w+) SIDE=(\w+) REPRESENTATION=(\w+) REV=([^\s]+) HASH=([^\s]+)/g)];
    assert.equal(markers.length, 12);
    assert.deepEqual(markers.map(item => `${item[4]}:${item[2]}`), ELEVATION_SHEET_ORDER);
    for (const marker of markers) {
      assert.equal(marker[5], revision);
      assert.equal(marker[6], result.modelHash);
    }

    // Scope 6: canonical architectural package, section register and schedules all
    // derive from the same revision/modelHash and expose explicit sheet order.
    const expectedSectionOrder = sectionSheetOrder((model.sections ?? []).map(section => section.id));
    const expectedArchitecturalOrder = architecturalSheetOrder({
      storeyIds: model.storeys.map(storey => storey.id),
      sectionIds: (model.sections ?? []).map(section => section.id)
    });
    const sectionRegister = readJson(SECTION_DRAWING_REGISTER_PATH);
    assert.equal(sectionRegister.status, "UNVERIFIED");
    assert.equal(sectionRegister.modelRevision, revision);
    assert.equal(sectionRegister.modelHash, result.modelHash);
    assert.deepEqual(sectionRegister.order, expectedSectionOrder);
    assert.equal(sectionRegister.sectionPdfHash, sha256(readEntry(SECTION_PDF_PATH)));
    assert.equal(result.sectionSheetCount, expectedSectionOrder.length);

    const architecturalPackageRegister = readJson(ARCHITECTURAL_PACKAGE_REGISTER_PATH);
    assert.equal(architecturalPackageRegister.status, "UNVERIFIED");
    assert.equal(architecturalPackageRegister.modelRevision, revision);
    assert.equal(architecturalPackageRegister.modelHash, result.modelHash);
    assert.equal(architecturalPackageRegister.scaleLabel, "1:100");
    assert.equal(architecturalPackageRegister.units, "mm");
    assert.equal(architecturalPackageRegister.sheetCount, expectedArchitecturalOrder.length);
    assert.deepEqual(architecturalPackageRegister.order, expectedArchitecturalOrder);
    assert.deepEqual(result.architecturalSheetOrder, expectedArchitecturalOrder);
    assert.equal(result.architecturalSheetCount, expectedArchitecturalOrder.length);
    assert.equal(architecturalPackageRegister.pdfHash, sha256(readEntry(ARCHITECTURAL_PACKAGE_PDF_PATH)));
    assert.equal(architecturalPackageRegister.schedulesJsonHash, sha256(readEntry(ARCHITECTURAL_SCHEDULES_JSON_PATH)));
    assert.equal(architecturalPackageRegister.schedulesCsvHash, sha256(readEntry(ARCHITECTURAL_SCHEDULES_CSV_PATH)));
    assert.equal(architecturalPackageRegister.schedulesPdfHash, sha256(readEntry(ARCHITECTURAL_SCHEDULES_PDF_PATH)));
    assert.equal(architecturalPackageRegister.provenance.canonicalModelHash, result.modelHash);

    const schedules = readJson(ARCHITECTURAL_SCHEDULES_JSON_PATH);
    assert.equal(schedules.status, "UNVERIFIED");
    assert.equal(schedules.revision, revision);
    assert.equal(schedules.modelHash, result.modelHash);
    assert.deepEqual(Object.keys(schedules.schedules), [...ARCHITECTURAL_SCHEDULE_IDS]);
    for (const id of ARCHITECTURAL_SCHEDULE_IDS) {
      assert.equal(architecturalPackageRegister.scheduleCounts[id], schedules.schedules[id].rows.length);
      assert.ok(schedules.schedules[id].rows.every(row =>
        row.revision === revision && row.modelHash === result.modelHash && row.status === "UNVERIFIED"));
    }
    assert.ok(architecturalPackageRegister.unmodeled.length > 0);
    assert.ok(architecturalPackageRegister.unsupported.some(entry => entry.status === "NOT_GENERATED"));

    const architecturalPackagePdfRaw = readEntry(ARCHITECTURAL_PACKAGE_PDF_PATH).toString("latin1");
    assert.ok(architecturalPackagePdfRaw.startsWith("%PDF-1.4"));
    assert.equal(architecturalPackagePdfRaw.match(/\/Count (\d+)/)?.[1], String(expectedArchitecturalOrder.length));
    const packageMarkers = [...architecturalPackagePdfRaw.matchAll(
      /% SHEET=(\d+) VIEW_TYPE=(\w+) VIEW_ID=([^\s]+) REPRESENTATION=(\w+) REV=([^\s]+) HASH=([^\s]+)/g
    )];
    assert.deepEqual(
      packageMarkers.map(item => `${item[4]}:${item[2]}:${item[3]}`),
      expectedArchitecturalOrder
    );
    for (const marker of packageMarkers) {
      assert.equal(marker[5], revision);
      assert.equal(marker[6], result.modelHash);
    }
    const packagePdfText = [...architecturalPackagePdfRaw.matchAll(/\(([^()]*)\) Tj/g)]
      .map(match => match[1].replace(/\\\(/g, "(").replace(/\\\)/g, ")").replace(/\\\\/g, "\\"))
      .join(" ");
    assert.ok(packagePdfText.includes("SCALE 1:100"));
    assert.ok(packagePdfText.includes("DRAWING NO:"));
    assert.ok(packagePdfText.includes("LEGEND:"));
    assert.ok(packagePdfText.includes(`REV: ${revision}`));
    assert.ok(packagePdfText.includes(`MODEL HASH: ${result.modelHash}`));
    for (const record of [manifest, register, status]) {
      assert.equal(record.architecturalSheetCount, expectedArchitecturalOrder.length);
      assert.deepEqual(record.architecturalSheetOrder, expectedArchitecturalOrder);
      assert.equal(record.architecturalPackageHash, architecturalPackageRegister.pdfHash);
      assert.equal(record.sectionSheetCount, expectedSectionOrder.length);
      assert.deepEqual(record.sectionSheetOrder, expectedSectionOrder);
    }

    // Phase 2: legacy roof-plan.svg remains byte-identical to the default renderer invocation,
    // while the new raw/finished roof SVGs and their separate register bind exact bytes.
    const roofDrawingDocument = createAfriCADDrawingDocument({
      model,
      geometry: createAfriCAD2DGeometryEngine().generate(model),
      geometry3D: createAfriCAD3DGeometryEngine().generate(model),
      revision,
      modelHash: result.modelHash
    });
    const roofRenderer = createAfriCADRoofPlanSvgRenderer();
    const legacyRoofSvg = readEntry("02_CAD_DRAWINGS/roof-plan.svg").toString();
    assert.equal(legacyRoofSvg, roofRenderer.render({ drawingDocument: roofDrawingDocument }));
    assert.match(legacyRoofSvg, /data-mode="finished"/);
    assert.doesNotMatch(legacyRoofSvg, /data-layer="A-DIMS"/);
    const roofSvgs = Object.fromEntries(ROOF_DRAWING_PATHS.map(path =>
      [path.split("/").pop(), readEntry(path).toString()]));
    assert.equal(roofSvgs["roof-plan-raw.svg"],
      roofRenderer.render({ drawingDocument: roofDrawingDocument, mode: "raw" }));
    assert.equal(roofSvgs["roof-plan-finished.svg"],
      roofRenderer.render({ drawingDocument: roofDrawingDocument, mode: "finished" }));
    assert.match(roofSvgs["roof-plan-raw.svg"], /data-mode="raw"/);
    assert.match(roofSvgs["roof-plan-raw.svg"], /data-layer="A-DIMS"/);
    assert.match(roofSvgs["roof-plan-finished.svg"], /data-mode="finished"/);
    assert.doesNotMatch(roofSvgs["roof-plan-finished.svg"], /data-layer="A-DIMS"/);
    for (const svg of Object.values(roofSvgs)) {
      assert.ok(svg.includes(`data-revision="${revision}"`));
      assert.ok(svg.includes(`data-model-hash="${result.modelHash}"`));
    }

    const roofDrawingRegister = readJson(ROOF_DRAWING_REGISTER_PATH);
    assert.equal(roofDrawingRegister.schemaVersion, 1);
    assert.equal(roofDrawingRegister.packageType, "AFRICAD_ROOF_DRAWING_REGISTER");
    assert.equal(roofDrawingRegister.status, "UNVERIFIED");
    assert.equal(roofDrawingRegister.modelRevision, revision);
    assert.equal(roofDrawingRegister.modelHash, result.modelHash);
    assert.equal(roofDrawingRegister.drawingCount, 2);
    assert.deepEqual(roofDrawingRegister.order, ["raw", "finished"]);
    assert.deepEqual(roofDrawingRegister.artifactPaths, ROOF_DRAWING_PATHS);
    for (const [index, mode] of ["raw", "finished"].entries()) {
      const entry = roofDrawingRegister.drawings[index];
      const name = ROOF_DRAWING_PATHS[index].split("/").pop();
      const svgBytes = readEntry(ROOF_DRAWING_PATHS[index]);
      assert.equal(entry.mode, mode);
      assert.equal(entry.svgPath, ROOF_DRAWING_PATHS[index]);
      assert.equal(entry.svgHash, sha256(svgBytes));
      assert.equal(entry.svgBytes, svgBytes.length);
      assert.equal(entry.modelRevision, revision);
      assert.equal(entry.modelHash, result.modelHash);
      const exportEntry = register.entries.find(item => item.path === entry.svgPath);
      assert.equal(exportEntry.hash, entry.svgHash);
      assert.equal(exportEntry.bytes, entry.svgBytes);
      assert.equal(exportEntry.drawingKind, "ROOF_PLAN_SVG");
      assert.equal(exportEntry.mode, mode);
      assert.equal(exportEntry.representation, mode === "raw" ? "2D_RAW" : "2D_FINISHED");
      assert.equal(exportEntry.modelHash, result.modelHash);
      const manifestEntry = manifest.artifacts.find(item => item.path === entry.svgPath);
      assert.equal(manifestEntry.hash, entry.svgHash);
      assert.equal(manifestEntry.bytes, entry.svgBytes);
      assert.equal(roofSvgs[name].length, entry.svgBytes);
    }
    assert.equal(result.roofDrawingRegisterPath, ROOF_DRAWING_REGISTER_PATH);
    assert.equal(result.roofDrawingRegisterHash, sha256(readEntry(ROOF_DRAWING_REGISTER_PATH)));
    assert.equal(result.roofPlanRawHash, roofDrawingRegister.drawings[0].svgHash);
    assert.equal(result.roofPlanFinishedHash, roofDrawingRegister.drawings[1].svgHash);
    for (const record of [manifest, register, status]) {
      assert.equal(record.roofDrawingRegisterPath, ROOF_DRAWING_REGISTER_PATH);
      assert.equal(record.roofDrawingRegisterHash, sha256(readEntry(ROOF_DRAWING_REGISTER_PATH)));
      assert.equal(record.roofPlanRawPath, ROOF_DRAWING_PATHS[0]);
      assert.equal(record.roofPlanRawHash, roofDrawingRegister.drawings[0].svgHash);
      assert.equal(record.roofPlanFinishedPath, ROOF_DRAWING_PATHS[1]);
      assert.equal(record.roofPlanFinishedHash, roofDrawingRegister.drawings[1].svgHash);
      assert.equal(record.roofDrawingStatus, "UNVERIFIED");
    }
    assert.equal(register.entries.find(item => item.path === ROOF_DRAWING_REGISTER_PATH).hash,
      sha256(readEntry(ROOF_DRAWING_REGISTER_PATH)));
    assert.equal(drawingRegister.sheetCount, 12);
    assert.equal(drawingRegister.elevationPdfHash, sha256(readEntry(ELEVATION_PDF_PATH)));
    assert.equal(result.elevationPdfHash, drawingRegister.elevationPdfHash);

    // Phase 3A: canonical 3D roof SVG and separate 3D roof drawing register bind exact bytes
    // while preserving the two-entry 2D roof register and all 12 elevation sheets.
    assert.ok(!listing.some(path => path.toLowerCase().includes("roof") && path.toLowerCase().endsWith(".pdf")),
      "no roof PDF should be generated in Phase 3A");
    const expectedRoof3DSvg = createAfriCADRoof3DSvgRenderer().render({ drawingDocument: roofDrawingDocument });
    const roof3DSvgBytes = readEntry(ROOF_3D_SVG_PATH);
    const roof3DSvg = roof3DSvgBytes.toString();
    assert.equal(roof3DSvg, expectedRoof3DSvg);
    assert.ok(roof3DSvg.includes(`data-drawing="${ROOF_3D_DRAWING_ID}"`));
    assert.ok(roof3DSvg.includes('data-mode="3d"'));
    assert.ok(roof3DSvg.includes(`data-representation="${ROOF_3D_REPRESENTATION}"`));
    assert.ok(roof3DSvg.includes(`data-projection="${AFRICAD_ROOF_3D_PROJECTION.id}"`));
    assert.ok(roof3DSvg.includes('data-units="mm"'));
    assert.ok(roof3DSvg.includes(`data-revision="${revision}"`));
    assert.ok(roof3DSvg.includes(`data-model-hash="${result.modelHash}"`));
    assert.ok(roof3DSvg.includes(`data-face-count="${roofDrawingDocument.roof.faces.length}"`));

    const roof3DRegisterBytes = readEntry(ROOF_3D_REGISTER_PATH);
    const roof3DRegisterHash = sha256(roof3DRegisterBytes);
    const roof3DDrawingRegister = readJson(ROOF_3D_REGISTER_PATH);
    assert.equal(roof3DDrawingRegister.schemaVersion, 1);
    assert.equal(roof3DDrawingRegister.packageType, "AFRICAD_ROOF_3D_DRAWING_REGISTER");
    assert.equal(roof3DDrawingRegister.id, ROOF_3D_DRAWING_ID);
    assert.equal(roof3DDrawingRegister.drawingId, ROOF_3D_DRAWING_ID);
    assert.equal(roof3DDrawingRegister.status, "UNVERIFIED");
    assert.equal(roof3DDrawingRegister.revision, revision);
    assert.equal(roof3DDrawingRegister.modelRevision, revision);
    assert.equal(roof3DDrawingRegister.modelHash, result.modelHash);
    assert.equal(roof3DDrawingRegister.roofType, roofDrawingDocument.roof.type);
    assert.equal(roof3DDrawingRegister.roofPitch, roofDrawingDocument.roof.pitch ?? null);
    assert.equal(roof3DDrawingRegister.roofFaceCount, roofDrawingDocument.roof.faces.length);
    assert.equal(roof3DDrawingRegister.projection, AFRICAD_ROOF_3D_PROJECTION.id);
    assert.equal(roof3DDrawingRegister.units, "mm");
    assert.equal(roof3DDrawingRegister.drawingCount, 1);
    assert.deepEqual(roof3DDrawingRegister.order, [ROOF_3D_DRAWING_ID]);
    assert.deepEqual(roof3DDrawingRegister.artifactPaths, [ROOF_3D_SVG_PATH]);
    assert.equal(roof3DDrawingRegister.drawings.length, 1);

    const roof3DEntry = roof3DDrawingRegister.drawings[0];
    assert.equal(roof3DEntry.id, ROOF_3D_DRAWING_ID);
    assert.equal(roof3DEntry.drawingId, ROOF_3D_DRAWING_ID);
    assert.equal(roof3DEntry.mode, "3d");
    assert.equal(roof3DEntry.representation, ROOF_3D_REPRESENTATION);
    assert.equal(roof3DEntry.drawingKind, "ROOF_3D_SVG");
    assert.equal(roof3DEntry.svgPath, ROOF_3D_SVG_PATH);
    assert.equal(roof3DEntry.svgHash, sha256(roof3DSvgBytes));
    assert.equal(roof3DEntry.svgBytes, roof3DSvgBytes.length);
    assert.equal(roof3DEntry.revision, revision);
    assert.equal(roof3DEntry.modelRevision, revision);
    assert.equal(roof3DEntry.modelHash, result.modelHash);
    assert.equal(roof3DEntry.status, "UNVERIFIED");
    assert.equal(roof3DEntry.verificationStatus, "UNVERIFIED");
    assert.equal(roof3DEntry.units, "mm");
    assert.equal(roof3DEntry.projection, AFRICAD_ROOF_3D_PROJECTION.id);
    assert.equal(roof3DEntry.faceCount, roofDrawingDocument.roof.faces.length);

    assert.equal(result.roof3DDrawingId, ROOF_3D_DRAWING_ID);
    assert.equal(result.roof3DDrawingRegisterPath, ROOF_3D_REGISTER_PATH);
    assert.equal(result.roof3DDrawingRegisterHash, roof3DRegisterHash);
    assert.equal(result.roof3DSvgPath, ROOF_3D_SVG_PATH);
    assert.equal(result.roof3DSvgHash, roof3DEntry.svgHash);
    assert.equal(result.roof3DSvgBytes, roof3DEntry.svgBytes);

    for (const record of [manifest, register, status]) {
      assert.equal(record.roof3DDrawingId, ROOF_3D_DRAWING_ID);
      assert.equal(record.roof3DDrawingRegisterPath, ROOF_3D_REGISTER_PATH);
      assert.equal(record.roof3DDrawingRegisterHash, roof3DRegisterHash);
      assert.equal(record.roof3DSvgPath, ROOF_3D_SVG_PATH);
      assert.equal(record.roof3DSvgHash, roof3DEntry.svgHash);
      assert.equal(record.roof3DSvgBytes, roof3DEntry.svgBytes);
      assert.equal(record.roof3DStatus, "UNVERIFIED");
    }

    const roof3DSvgExportEntry = register.entries.find(item => item.path === ROOF_3D_SVG_PATH);
    assert.equal(roof3DSvgExportEntry.hash, roof3DEntry.svgHash);
    assert.equal(roof3DSvgExportEntry.bytes, roof3DEntry.svgBytes);
    assert.equal(roof3DSvgExportEntry.revision, revision);
    assert.equal(roof3DSvgExportEntry.status, "UNVERIFIED");
    assert.equal(roof3DSvgExportEntry.verificationStatus, "UNVERIFIED");
    assert.equal(roof3DSvgExportEntry.drawingKind, "ROOF_3D_SVG");
    assert.equal(roof3DSvgExportEntry.id, ROOF_3D_DRAWING_ID);
    assert.equal(roof3DSvgExportEntry.drawingId, ROOF_3D_DRAWING_ID);
    assert.equal(roof3DSvgExportEntry.representation, ROOF_3D_REPRESENTATION);
    assert.equal(roof3DSvgExportEntry.projection, AFRICAD_ROOF_3D_PROJECTION.id);
    assert.equal(roof3DSvgExportEntry.faceCount, roofDrawingDocument.roof.faces.length);
    assert.equal(roof3DSvgExportEntry.units, "mm");
    assert.equal(roof3DSvgExportEntry.modelRevision, revision);
    assert.equal(roof3DSvgExportEntry.modelHash, result.modelHash);
    assert.equal(roof3DSvgExportEntry.svgHash, roof3DEntry.svgHash);
    assert.equal(roof3DSvgExportEntry.svgBytes, roof3DEntry.svgBytes);
    assert.equal(roof3DSvgExportEntry.roof3DDrawingRegisterPath, ROOF_3D_REGISTER_PATH);

    const roof3DSvgManifestEntry = manifest.artifacts.find(item => item.path === ROOF_3D_SVG_PATH);
    assert.equal(roof3DSvgManifestEntry.hash, roof3DEntry.svgHash);
    assert.equal(roof3DSvgManifestEntry.bytes, roof3DEntry.svgBytes);

    const roof3DRegisterExportEntry = register.entries.find(item => item.path === ROOF_3D_REGISTER_PATH);
    assert.equal(roof3DRegisterExportEntry.hash, roof3DRegisterHash);
    assert.equal(roof3DRegisterExportEntry.bytes, roof3DRegisterBytes.length);
    assert.equal(roof3DRegisterExportEntry.status, "UNVERIFIED");
    const roof3DRegisterManifestEntry = manifest.artifacts.find(item => item.path === ROOF_3D_REGISTER_PATH);
    assert.equal(roof3DRegisterManifestEntry.hash, roof3DRegisterHash);
    assert.equal(roof3DRegisterManifestEntry.bytes, roof3DRegisterBytes.length);

    // 2D roof register and elevation register remain separate and intact.
    assert.notEqual(ROOF_3D_REGISTER_PATH, ROOF_DRAWING_REGISTER_PATH);
    assert.equal(roofDrawingRegister.drawingCount, 2);
    assert.deepEqual(roofDrawingRegister.order, ["raw", "finished"]);
    assert.equal(drawingRegister.sheetCount, 12);
    assert.deepEqual(drawingRegister.order, ELEVATION_SHEET_ORDER);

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
    const checksumPaths = new Set();
    for (const line of checksumLines) {
      const [hash, ...parts] = line.split("  ");
      const name = parts.join("  ");
      if (!name || name === "checksums.sha256") continue;
      checksumPaths.add(name);
      assert.ok(listing.includes(name), `checksum entry not in ZIP: ${name}`);
      assert.equal(hash, sha256(readEntry(name)), `invalid checksum: ${name}`);
    }
    assert.ok(checksumPaths.has(ROOF_3D_SVG_PATH), "checksums.sha256 missing 3D roof SVG");
    assert.ok(checksumPaths.has(ROOF_3D_REGISTER_PATH), "checksums.sha256 missing 3D roof register");
    assert.ok(checksumPaths.has(ROOF_DRAWING_REGISTER_PATH), "checksums.sha256 missing 2D roof register");
    assert.ok(checksumPaths.has(DRAWING_REGISTER_PATH), "checksums.sha256 missing elevation register");
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("rejects mixed-revision elevation PDF and SVG artifacts", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "africad-package-revision-"));
  const realExporter = createAfriCADElevationPdfExporter();
  try {
    await assert.rejects(
      createAfriCADProjectPackagePipeline({
        elevationPdfExporter: {
          export(options) {
            const result = realExporter.export(options);
            return { ...result, revision: "OTHER", modelHash: "0".repeat(64) };
          }
        }
      }).generate({ outputPath: join(workspace, "mixed-pdf.zip"), revision: "7" }),
      /AFRICAD_PROJECT_PACKAGE_MIXED_REVISION/
    );
    await assert.rejects(
      createAfriCADProjectPackagePipeline({
        elevationSvgRenderer: {
          render() { return '<svg data-drawing="elevation" data-revision="OTHER"/>'; }
        }
      }).generate({ outputPath: join(workspace, "mixed-svg.zip"), revision: "7" }),
      /AFRICAD_PROJECT_PACKAGE_MIXED_REVISION/
    );
    const realRoofRenderer = createAfriCADRoofPlanSvgRenderer();
    await assert.rejects(
      createAfriCADProjectPackagePipeline({
        roofPlanSvgRenderer: {
          render(options) {
            return options.mode === "raw"
              ? '<svg data-drawing="roof-plan" data-mode="raw" data-revision="OTHER"/>'
              : realRoofRenderer.render(options);
          }
        }
      }).generate({ outputPath: join(workspace, "mixed-roof.zip"), revision: "7" }),
      /AFRICAD_PROJECT_PACKAGE_MIXED_REVISION/
    );
    const realRoof3DRenderer = createAfriCADRoof3DSvgRenderer();
    await assert.rejects(
      createAfriCADProjectPackagePipeline({
        roof3DSvgRenderer: {
          render() {
            return `<svg data-drawing="${ROOF_3D_DRAWING_ID}" data-representation="${ROOF_3D_REPRESENTATION}" data-revision="OTHER"/>`;
          }
        }
      }).generate({ outputPath: join(workspace, "mixed-roof-3d-rev.zip"), revision: "7" }),
      /AFRICAD_PROJECT_PACKAGE_MIXED_REVISION/
    );
    await assert.rejects(
      createAfriCADProjectPackagePipeline({
        roof3DSvgRenderer: {
          render(options) {
            return realRoof3DRenderer.render(options)
              .replace(/data-model-hash="[a-f0-9]{64}"/, `data-model-hash="${"0".repeat(64)}"`);
          }
        }
      }).generate({ outputPath: join(workspace, "mixed-roof-3d-hash.zip"), revision: "7" }),
      /AFRICAD_PROJECT_PACKAGE_MIXED_REVISION/
    );
    await assert.rejects(
      createAfriCADProjectPackagePipeline({
        roof3DSvgRenderer: {
          render(options) {
            return realRoof3DRenderer.render(options).replace(/<polygon\b[^>]*\/>/, "");
          }
        }
      }).generate({ outputPath: join(workspace, "mismatched-roof-3d.zip"), revision: "7" }),
      /AFRICAD_ROOF_3D_REGISTER_SVG_MISMATCH/
    );
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("regression guard: emits the architectural partition schedule when architectural-room-schedule is present", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "africad-package-partitions-"));
  const outputPath = join(workspace, "partition-guard.zip");
  try {
    await createAfriCADProjectPackagePipeline().generate({
      outputPath,
      revision: "7",
      generatedAt: "2026-12-20T00:00:00.000Z"
    });
    const readEntry = name => execFileSync("unzip", ["-p", outputPath, name]);
    const report = JSON.parse(readEntry("01_ARCHITECTURAL_PDF/architecture-report.json").toString());
    const schedule = report.sections.find(section => section.id === "architectural-room-schedule");
    assert.ok(schedule, "canonical architecture report must contain architectural-room-schedule");
    const pdfText = readEntry("01_ARCHITECTURAL_PDF/architecture-report.pdf").toString("latin1");
    for (const result of schedule.results) {
      for (const storey of result.storeys) {
        assert.ok(pdfText.includes(`PARTITION QUANTITY SCHEDULE - ${storey.name ?? storey.id}`),
          `partition schedule missing for storey: ${storey.name ?? storey.id}`);
        assert.ok(pdfText.includes(`Arrangement: ${storey.livingDiningArrangement ?? "OPEN_PLAN"}`));
        for (const partition of storey.partitionQuantities ?? []) {
          assert.ok(pdfText.includes(`Partition ${partition.id}: ${partition.type}`),
            `partition quantity line missing: ${partition.id}`);
        }
      }
    }
    assert.ok(pdfText.includes("PROJECT PARTITION TOTALS"));
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
