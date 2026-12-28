import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createAfriCADProjectZipExporter } from "./AfriCADProjectZipExporter.js";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import { createAfriCADDrawingRegister } from "../drawing/AfriCADDrawingRegister.js";
import { createAfriCADRoofDrawingRegister, ROOF_DRAWING_REGISTER_PATH } from "../drawing/AfriCADRoofDrawingRegister.js";
import {
  createAfriCADRoof3DDrawingRegister,
  ROOF_3D_DRAWING_ID,
  ROOF_3D_REGISTER_PATH,
  ROOF_3D_REPRESENTATION,
  ROOF_3D_SVG_PATH
} from "../drawing/AfriCADRoof3DDrawingRegister.js";
import { createAfriCADElevationSvgRenderer } from "../rendering/AfriCADElevationSvgRenderer.js";
import { createAfriCADRoofPlanSvgRenderer } from "../rendering/AfriCADRoofPlanSvgRenderer.js";
import {
  AFRICAD_ROOF_3D_PROJECTION,
  createAfriCADRoof3DSvgRenderer
} from "../rendering/AfriCADRoof3DSvgRenderer.js";
import { createAfriCADElevationPdfExporter } from "./AfriCADElevationPdfExporter.js";
import { createAfriCADSectionSvgRenderer } from "../rendering/AfriCADSectionSvgRenderer.js";
import { createAfriCADSectionPdfExporter } from "./AfriCADSectionPdfExporter.js";
import { createAfriCADSectionDrawingRegister, SECTION_DRAWING_REGISTER_PATH, SECTION_PDF_PATH } from "../drawing/AfriCADSectionDrawingRegister.js";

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

test("binds every registered elevation sheet to the canonical revision/hash and rejects mismatches", async () => {
  const directory = await mkdtemp(join(tmpdir(), "africad-zip-register-"));
  const outputPath = join(directory, "elevation-package.zip");
  const canonicalModel = createAfriCADBuildingModel({
    project: { id: "zip-register", name: "ZIP Register House", jurisdiction: { country: "NG", state: "Oyo" } },
    site: { width: 30000, depth: 25000 },
    building: { width: 12000, depth: 9000, origin: { x: 3000, y: 3000 }, orientation: 0 },
    storeys: [{
      id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
      rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500 }],
      walls: [
        { id: "perimeter-north", start: { x: 0, y: 0 }, end: { x: 12000, y: 0 }, thickness: 200, height: 3000 },
        { id: "perimeter-south", start: { x: 0, y: 9000 }, end: { x: 12000, y: 9000 }, thickness: 200, height: 3000 },
        { id: "perimeter-west", start: { x: 0, y: 0 }, end: { x: 0, y: 9000 }, thickness: 200, height: 3000 },
        { id: "perimeter-east", start: { x: 12000, y: 0 }, end: { x: 12000, y: 9000 }, thickness: 200, height: 3000 }
      ],
      openings: []
    }],
    roof: { type: "flat" }
  });
  const modelRevision = "ZIP-EL-9";
  const canonical = { ...canonicalModel, revision: modelRevision };
  const canonicalModelJson = JSON.stringify(canonical);
  const modelHash = sha256(canonicalModelJson);
  const drawingDocument = createAfriCADDrawingDocument({
    model: canonical,
    geometry: createAfriCAD2DGeometryEngine().generate(canonical),
    geometry3D: createAfriCAD3DGeometryEngine().generate(canonical),
    revision: modelRevision,
    modelHash
  });
  const elevationPackage = createAfriCADElevationPdfExporter().export({ drawingDocument, scale: 100 });
  const svgRenderer = createAfriCADElevationSvgRenderer({ pixelsPerMetre: 10 });
  const svgs = ["FRONT", "REAR", "LEFT", "RIGHT"].flatMap(facade =>
    ["raw", "finished"].map(mode => ({
      key: `${mode === "raw" ? "2D_RAW" : "2D_FINISHED"}:${facade}`,
      file: `elevation-${facade}-2D-${mode}.svg`,
      value: svgRenderer.render({ drawingDocument, facade, mode })
    }))
  );
  const svgHashes = Object.fromEntries(svgs.map(item => [item.key, sha256(item.value)]));
  const drawingRegister = createAfriCADDrawingRegister({
    drawingDocument,
    elevationPackage,
    svgHashes,
    scale: 100,
    generatedAt: "2026-12-24T00:00:00.000Z"
  });
  const drawings = {
    "elevation-sheets.pdf": elevationPackage.buffer,
    ...Object.fromEntries(svgs.map(item => [item.file, item.value]))
  };
  const exporter = createAfriCADProjectZipExporter();
  const input = {
    outputPath,
    model: canonical,
    canonicalModelJson,
    modelRevision,
    modelHash,
    generatedAt: "2026-12-24T00:00:00.000Z",
    drawings,
    drawingRegister
  };

  try {
    const result = await exporter.export(input);
    assert.equal(result.manifest.drawingSheetCount, 12);
    assert.equal(result.manifest.drawingRegisterPath, "08_PROJECT_DOCUMENTATION/Drawing_Register.json");
    assert.equal(result.register.status, "UNVERIFIED");
    assert.equal(result.register.drawingSheetOrder.join(","), drawingRegister.order.join(","));
    await execFileAsync("unzip", ["-t", outputPath]);
    const readEntry = async name => (await execFileAsync("unzip", ["-p", outputPath, name])).stdout;
    const packagedRegister = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Drawing_Register.json")).toString());
    const packagedManifest = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Project_Manifest.json")).toString());
    const packagedExportRegister = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Export_Register.json")).toString());
    assert.equal(packagedRegister.modelRevision, modelRevision);
    assert.equal(packagedRegister.modelHash, modelHash);
    assert.equal(packagedManifest.drawingRegisterPath, "08_PROJECT_DOCUMENTATION/Drawing_Register.json");
    assert.ok(packagedManifest.artifacts.some(item => item.path === "08_PROJECT_DOCUMENTATION/Drawing_Register.json"));
    assert.ok(packagedExportRegister.entries.some(item => item.path === "08_PROJECT_DOCUMENTATION/Drawing_Register.json"));
    const pdfEntry = packagedExportRegister.entries.find(item => item.path === "01_ARCHITECTURAL_PDF/elevation-sheets.pdf");
    assert.equal(pdfEntry.sheetCount, 12);
    assert.equal(pdfEntry.sheets.length, 12);
    assert.deepEqual(pdfEntry.sheets.map(item => `${item.representation}:${item.facade}`), drawingRegister.order);
    for (const sheet of packagedRegister.sheets) {
      assert.equal(sheet.modelRevision, modelRevision);
      assert.equal(sheet.modelHash, modelHash);
      assert.equal(sheet.verificationStatus, "UNVERIFIED");
      if (sheet.svgPath) {
        const entry = packagedExportRegister.entries.find(item => item.path === sheet.svgPath);
        assert.equal(entry.facade, sheet.facade);
        assert.equal(entry.representation, sheet.representation);
        assert.equal(entry.sheet, sheet.sheet);
        assert.equal(entry.page, sheet.page);
        assert.equal(entry.modelHash, modelHash);
      }
    }

    await assert.rejects(
      exporter.export({ ...input, drawingRegister: { ...drawingRegister, modelRevision: "OTHER" } }),
      /AFRICAD_PROJECT_ZIP_DRAWING_REGISTER_MISMATCH/
    );
    await assert.rejects(
      exporter.export({ ...input, drawingRegister: { ...drawingRegister, modelHash: "0".repeat(64) } }),
      /AFRICAD_PROJECT_ZIP_DRAWING_REGISTER_MISMATCH/
    );
    await assert.rejects(
      exporter.export({ ...input, drawings: { ...drawings, "elevation-sheets.pdf": Buffer.from("%PDF-1.4\n%%EOF\n") } }),
      /AFRICAD_PROJECT_ZIP_DRAWING_REGISTER_MISMATCH/
    );
    await assert.rejects(
      exporter.export({
        ...input,
        drawings: { ...drawings, "elevation-FRONT-2D-raw.svg": "<svg>tampered</svg>" }
      }),
      /AFRICAD_PROJECT_ZIP_DRAWING_REGISTER_MISMATCH/
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("binds raw and finished roof SVGs in a separate roof drawing register without changing elevation hashes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "africad-zip-roof-"));
  const outputPath = join(directory, "roof-package.zip");
  const canonicalModel = createAfriCADBuildingModel({
    project: { id: "zip-roof", name: "ZIP Roof House", jurisdiction: { country: "NG", state: "Oyo" } },
    site: { width: 30000, depth: 25000 },
    building: { width: 12000, depth: 9000, origin: { x: 3000, y: 3000 }, orientation: 0 },
    storeys: [{
      id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
      rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500 }],
      walls: [
        { id: "perimeter-north", start: { x: 0, y: 0 }, end: { x: 12000, y: 0 }, thickness: 200, height: 3000 },
        { id: "perimeter-south", start: { x: 0, y: 9000 }, end: { x: 12000, y: 9000 }, thickness: 200, height: 3000 },
        { id: "perimeter-west", start: { x: 0, y: 0 }, end: { x: 0, y: 9000 }, thickness: 200, height: 3000 },
        { id: "perimeter-east", start: { x: 12000, y: 0 }, end: { x: 12000, y: 9000 }, thickness: 200, height: 3000 }
      ],
      openings: []
    }],
    roof: { type: "gable", pitch: 25 }
  });
  const modelRevision = "ZIP-ROOF-9";
  const canonical = { ...canonicalModel, revision: modelRevision };
  const canonicalModelJson = JSON.stringify(canonical);
  const modelHash = sha256(canonicalModelJson);
  const drawingDocument = createAfriCADDrawingDocument({
    model: canonical,
    geometry: createAfriCAD2DGeometryEngine().generate(canonical),
    geometry3D: createAfriCAD3DGeometryEngine().generate(canonical),
    revision: modelRevision,
    modelHash
  });
  const elevationPackage = createAfriCADElevationPdfExporter().export({ drawingDocument, scale: 100 });
  const elevationSvgRenderer = createAfriCADElevationSvgRenderer({ pixelsPerMetre: 10 });
  const svgs = ["FRONT", "REAR", "LEFT", "RIGHT"].flatMap(facade =>
    ["raw", "finished"].map(mode => ({
      key: `${mode === "raw" ? "2D_RAW" : "2D_FINISHED"}:${facade}`,
      file: `elevation-${facade}-2D-${mode}.svg`,
      value: elevationSvgRenderer.render({ drawingDocument, facade, mode })
    }))
  );
  const svgHashes = Object.fromEntries(svgs.map(item => [item.key, sha256(item.value)]));
  const drawingRegister = createAfriCADDrawingRegister({
    drawingDocument,
    elevationPackage,
    svgHashes,
    scale: 100,
    generatedAt: "2026-12-24T00:00:00.000Z"
  });
  const roofRenderer = createAfriCADRoofPlanSvgRenderer();
  const roofPlanRawSvg = roofRenderer.render({ drawingDocument, mode: "raw" });
  const roofPlanFinishedSvg = roofRenderer.render({ drawingDocument, mode: "finished" });
  const roofDrawingRegister = createAfriCADRoofDrawingRegister({
    drawingDocument,
    rawSvg: roofPlanRawSvg,
    finishedSvg: roofPlanFinishedSvg,
    generatedAt: "2026-12-24T00:00:00.000Z"
  });
  const drawings = {
    "roof-plan.svg": roofRenderer.render({ drawingDocument }),
    "roof-plan-raw.svg": roofPlanRawSvg,
    "roof-plan-finished.svg": roofPlanFinishedSvg,
    "elevation-sheets.pdf": elevationPackage.buffer,
    ...Object.fromEntries(svgs.map(item => [item.file, item.value]))
  };
  const exporter = createAfriCADProjectZipExporter();
  const input = {
    outputPath,
    model: canonical,
    canonicalModelJson,
    modelRevision,
    modelHash,
    generatedAt: "2026-12-24T00:00:00.000Z",
    drawings,
    drawingRegister,
    roofDrawingRegister
  };
  const roofPaths = [
    "02_CAD_DRAWINGS/roof-plan-raw.svg",
    "02_CAD_DRAWINGS/roof-plan-finished.svg"
  ];
  const elevationHashBefore = [
    drawingRegister.elevationPdfHash,
    ...drawingRegister.sheets.map(sheet => `${sheet.representation}:${sheet.facade}=${sheet.svgHash}`)
  ].join("|");

  try {
    const result = await exporter.export(input);
    assert.equal(result.manifest.roofDrawingRegisterPath, ROOF_DRAWING_REGISTER_PATH);
    assert.equal(result.manifest.roofPlanRawHash, roofDrawingRegister.drawings[0].svgHash);
    assert.equal(result.manifest.roofPlanFinishedHash, roofDrawingRegister.drawings[1].svgHash);
    await execFileAsync("unzip", ["-t", outputPath]);
    const readEntry = async name => (await execFileAsync("unzip", ["-p", outputPath, name])).stdout;
    const packagedRoofRegister = JSON.parse((await readEntry(ROOF_DRAWING_REGISTER_PATH)).toString());
    const packagedManifest = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Project_Manifest.json")).toString());
    const packagedExportRegister = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Export_Register.json")).toString());
    const packagedDrawingRegister = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Drawing_Register.json")).toString());
    const checksumLines = (await readEntry("checksums.sha256")).toString().trim().split("\n");
    const checksumMap = new Map(checksumLines.map(line => {
      const [hash, ...parts] = line.split("  ");
      return [parts.join("  "), hash];
    }));
    assert.deepEqual(packagedRoofRegister.artifactPaths, roofPaths);
    for (const [index, path] of roofPaths.entries()) {
      const bytes = await readEntry(path);
      const expected = roofDrawingRegister.drawings[index];
      assert.equal(bytes.toString(), index === 0 ? roofPlanRawSvg : roofPlanFinishedSvg);
      assert.equal(sha256(bytes), expected.svgHash);
      assert.equal(checksumMap.get(path), expected.svgHash);
      const exportEntry = packagedExportRegister.entries.find(item => item.path === path);
      assert.equal(exportEntry.hash, expected.svgHash);
      assert.equal(exportEntry.bytes, expected.svgBytes);
      assert.equal(exportEntry.drawingKind, "ROOF_PLAN_SVG");
      assert.equal(exportEntry.mode, expected.mode);
      assert.equal(exportEntry.representation, expected.representation);
      assert.ok(packagedManifest.artifacts.some(item => item.path === path && item.hash === expected.svgHash));
    }
    assert.equal(checksumMap.get(ROOF_DRAWING_REGISTER_PATH),
      sha256(await readEntry(ROOF_DRAWING_REGISTER_PATH)));
    assert.equal(packagedManifest.roofDrawingRegisterHash,
      sha256(await readEntry(ROOF_DRAWING_REGISTER_PATH)));
    assert.equal(packagedExportRegister.entries.find(item => item.path === ROOF_DRAWING_REGISTER_PATH).hash,
      sha256(await readEntry(ROOF_DRAWING_REGISTER_PATH)));
    assert.equal(packagedDrawingRegister.sheetCount, 12);
    assert.equal([
      packagedDrawingRegister.elevationPdfHash,
      ...packagedDrawingRegister.sheets.map(sheet => `${sheet.representation}:${sheet.facade}=${sheet.svgHash}`)
    ].join("|"), elevationHashBefore);

    await assert.rejects(
      exporter.export({
        ...input,
        drawings: { ...drawings, "roof-plan-raw.svg": "<svg>tampered</svg>" }
      }),
      /AFRICAD_PROJECT_ZIP_ROOF_DRAWING_REGISTER_MISMATCH/
    );
    await assert.rejects(
      exporter.export({
        ...input,
        drawings: { ...drawings, "roof-plan-finished.svg": roofPlanRawSvg }
      }),
      /AFRICAD_PROJECT_ZIP_ROOF_DRAWING_REGISTER_MISMATCH/
    );
    await assert.rejects(
      exporter.export({ ...input, roofDrawingRegister: { ...roofDrawingRegister, modelHash: "0".repeat(64) } }),
      /AFRICAD_PROJECT_ZIP_ROOF_DRAWING_REGISTER_MISMATCH/
    );
    await assert.rejects(
      exporter.export({ ...input, roofDrawingRegister: { ...roofDrawingRegister, revision: "OTHER" } }),
      /AFRICAD_PROJECT_ZIP_ROOF_DRAWING_REGISTER_MISMATCH/
    );
    await assert.rejects(
      exporter.export({
        ...input,
        roofDrawingRegister: {
          ...roofDrawingRegister,
          drawings: [{ ...roofDrawingRegister.drawings[0], svgHash: "0".repeat(64) }, roofDrawingRegister.drawings[1]]
        }
      }),
      /AFRICAD_PROJECT_ZIP_ROOF_DRAWING_REGISTER_MISMATCH/
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("binds 3D roof SVG in a separate 3D roof register without changing 2D roof or elevation hashes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "africad-zip-roof-3d-"));
  const outputPath = join(directory, "roof-3d-package.zip");
  const generatedAt = "2026-12-26T00:00:00.000Z";
  const canonicalModel = createAfriCADBuildingModel({
    project: { id: "zip-roof-3d", name: "ZIP Roof 3D House", jurisdiction: { country: "NG", state: "Oyo" } },
    site: { width: 30000, depth: 25000 },
    building: { width: 12000, depth: 9000, origin: { x: 3000, y: 3000 }, orientation: 0 },
    storeys: [{
      id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
      rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500 }],
      walls: [
        { id: "perimeter-north", start: { x: 0, y: 0 }, end: { x: 12000, y: 0 }, thickness: 200, height: 3000 },
        { id: "perimeter-south", start: { x: 0, y: 9000 }, end: { x: 12000, y: 9000 }, thickness: 200, height: 3000 },
        { id: "perimeter-west", start: { x: 0, y: 0 }, end: { x: 0, y: 9000 }, thickness: 200, height: 3000 },
        { id: "perimeter-east", start: { x: 12000, y: 0 }, end: { x: 12000, y: 9000 }, thickness: 200, height: 3000 }
      ],
      openings: []
    }],
    roof: { type: "gable", pitch: 25 }
  });
  const modelRevision = "ZIP-ROOF-3D-1";
  const canonical = { ...canonicalModel, revision: modelRevision };
  const canonicalModelJson = JSON.stringify(canonical);
  const modelHash = sha256(canonicalModelJson);
  const drawingDocument = createAfriCADDrawingDocument({
    model: canonical,
    geometry: createAfriCAD2DGeometryEngine().generate(canonical),
    geometry3D: createAfriCAD3DGeometryEngine().generate(canonical),
    revision: modelRevision,
    modelHash
  });
  const elevationPackage = createAfriCADElevationPdfExporter().export({ drawingDocument, scale: 100 });
  const elevationSvgRenderer = createAfriCADElevationSvgRenderer({ pixelsPerMetre: 10 });
  const svgs = ["FRONT", "REAR", "LEFT", "RIGHT"].flatMap(facade =>
    ["raw", "finished"].map(mode => ({
      key: `${mode === "raw" ? "2D_RAW" : "2D_FINISHED"}:${facade}`,
      file: `elevation-${facade}-2D-${mode}.svg`,
      value: elevationSvgRenderer.render({ drawingDocument, facade, mode })
    }))
  );
  const svgHashes = Object.fromEntries(svgs.map(item => [item.key, sha256(item.value)]));
  const drawingRegister = createAfriCADDrawingRegister({
    drawingDocument,
    elevationPackage,
    svgHashes,
    scale: 100,
    generatedAt
  });
  const roofRenderer = createAfriCADRoofPlanSvgRenderer();
  const roofPlanRawSvg = roofRenderer.render({ drawingDocument, mode: "raw" });
  const roofPlanFinishedSvg = roofRenderer.render({ drawingDocument, mode: "finished" });
  const roofDrawingRegister = createAfriCADRoofDrawingRegister({
    drawingDocument,
    rawSvg: roofPlanRawSvg,
    finishedSvg: roofPlanFinishedSvg,
    generatedAt
  });
  const roof3DSvg = createAfriCADRoof3DSvgRenderer().render({ drawingDocument });
  const roof3DDrawingRegister = createAfriCADRoof3DDrawingRegister({
    drawingDocument,
    svg3d: roof3DSvg,
    generatedAt
  });
  const drawings = {
    "roof-plan.svg": roofRenderer.render({ drawingDocument }),
    "roof-plan-raw.svg": roofPlanRawSvg,
    "roof-plan-finished.svg": roofPlanFinishedSvg,
    "roof-plan-3d.svg": roof3DSvg,
    "elevation-sheets.pdf": elevationPackage.buffer,
    ...Object.fromEntries(svgs.map(item => [item.file, item.value]))
  };
  const exporter = createAfriCADProjectZipExporter();
  const input = {
    outputPath,
    model: canonical,
    canonicalModelJson,
    modelRevision,
    modelHash,
    generatedAt,
    drawings,
    drawingRegister,
    roofDrawingRegister,
    roof3DDrawingRegister
  };
  const elevationHashBefore = [
    drawingRegister.elevationPdfHash,
    ...drawingRegister.sheets.map(sheet => `${sheet.representation}:${sheet.facade}=${sheet.svgHash}`)
  ].join("|");
  const roof2DHashBefore = [
    sha256(JSON.stringify(roofDrawingRegister, null, 2) + "\n"),
    ...roofDrawingRegister.drawings.map(item => `${item.mode}=${item.svgHash}`)
  ].join("|");

  try {
    const result = await exporter.export(input);
    const expected3DEntry = roof3DDrawingRegister.drawings[0];
    assert.equal(result.manifest.roof3DDrawingId, ROOF_3D_DRAWING_ID);
    assert.equal(result.manifest.roof3DDrawingRegisterPath, ROOF_3D_REGISTER_PATH);
    assert.equal(result.manifest.roof3DSvgPath, ROOF_3D_SVG_PATH);
    assert.equal(result.manifest.roof3DSvgHash, expected3DEntry.svgHash);
    assert.equal(result.manifest.roof3DSvgBytes, expected3DEntry.svgBytes);
    assert.equal(result.manifest.roof3DStatus, "UNVERIFIED");

    await execFileAsync("unzip", ["-t", outputPath]);
    const readEntry = async name => (await execFileAsync("unzip", ["-p", outputPath, name], { encoding: "buffer", maxBuffer: 10 * 1024 * 1024 })).stdout;
    const packaged3DRegisterBytes = await readEntry(ROOF_3D_REGISTER_PATH);
    const packaged3DRegisterHash = sha256(packaged3DRegisterBytes);
    const packaged3DRegister = JSON.parse(packaged3DRegisterBytes.toString());
    const packaged2DRegisterBytes = await readEntry(ROOF_DRAWING_REGISTER_PATH);
    const packaged2DRegister = JSON.parse(packaged2DRegisterBytes.toString());
    const packagedDrawingRegister = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Drawing_Register.json")).toString());
    const packagedManifest = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Project_Manifest.json")).toString());
    const packagedExportRegister = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Export_Register.json")).toString());
    const packagedStatus = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/deliverables-status.json")).toString());
    const readme = (await readEntry("README.txt")).toString();
    const checksumLines = (await readEntry("checksums.sha256")).toString().trim().split("\n");
    const checksumMap = new Map(checksumLines.map(line => {
      const [hash, ...parts] = line.split("  ");
      return [parts.join("  "), hash];
    }));

    assert.equal(packaged3DRegister.schemaVersion, 1);
    assert.equal(packaged3DRegister.packageType, "AFRICAD_ROOF_3D_DRAWING_REGISTER");
    assert.equal(packaged3DRegister.id, ROOF_3D_DRAWING_ID);
    assert.equal(packaged3DRegister.drawingId, ROOF_3D_DRAWING_ID);
    assert.equal(packaged3DRegister.status, "UNVERIFIED");
    assert.equal(packaged3DRegister.revision, modelRevision);
    assert.equal(packaged3DRegister.modelRevision, modelRevision);
    assert.equal(packaged3DRegister.modelHash, modelHash);
    assert.equal(packaged3DRegister.projection, AFRICAD_ROOF_3D_PROJECTION.id);
    assert.equal(packaged3DRegister.units, "mm");
    assert.equal(packaged3DRegister.drawingCount, 1);
    assert.deepEqual(packaged3DRegister.order, [ROOF_3D_DRAWING_ID]);
    assert.deepEqual(packaged3DRegister.artifactPaths, [ROOF_3D_SVG_PATH]);
    assert.deepEqual(packaged3DRegister.drawings, [expected3DEntry]);

    const svgBytes = await readEntry(ROOF_3D_SVG_PATH);
    assert.equal(svgBytes.toString(), roof3DSvg);
    assert.equal(sha256(svgBytes), expected3DEntry.svgHash);
    assert.equal(svgBytes.length, expected3DEntry.svgBytes);
    assert.equal(checksumMap.get(ROOF_3D_SVG_PATH), expected3DEntry.svgHash);
    assert.equal(checksumMap.get(ROOF_3D_REGISTER_PATH), packaged3DRegisterHash);

    const svgExportEntry = packagedExportRegister.entries.find(item => item.path === ROOF_3D_SVG_PATH);
    assert.equal(svgExportEntry.hash, expected3DEntry.svgHash);
    assert.equal(svgExportEntry.bytes, expected3DEntry.svgBytes);
    assert.equal(svgExportEntry.revision, modelRevision);
    assert.equal(svgExportEntry.status, "UNVERIFIED");
    assert.equal(svgExportEntry.verificationStatus, "UNVERIFIED");
    assert.equal(svgExportEntry.drawingKind, "ROOF_3D_SVG");
    assert.equal(svgExportEntry.id, ROOF_3D_DRAWING_ID);
    assert.equal(svgExportEntry.drawingId, ROOF_3D_DRAWING_ID);
    assert.equal(svgExportEntry.representation, ROOF_3D_REPRESENTATION);
    assert.equal(svgExportEntry.projection, expected3DEntry.projection);
    assert.equal(svgExportEntry.faceCount, expected3DEntry.faceCount);
    assert.equal(svgExportEntry.units, "mm");
    assert.equal(svgExportEntry.modelRevision, modelRevision);
    assert.equal(svgExportEntry.modelHash, modelHash);
    assert.equal(svgExportEntry.svgHash, expected3DEntry.svgHash);
    assert.equal(svgExportEntry.svgBytes, expected3DEntry.svgBytes);
    assert.equal(svgExportEntry.roof3DDrawingRegisterPath, ROOF_3D_REGISTER_PATH);

    assert.equal(packagedExportRegister.entries.find(item => item.path === ROOF_3D_REGISTER_PATH).hash,
      packaged3DRegisterHash);
    assert.ok(packagedManifest.artifacts.some(item => item.path === ROOF_3D_SVG_PATH && item.hash === expected3DEntry.svgHash));
    assert.ok(packagedManifest.artifacts.some(item => item.path === ROOF_3D_REGISTER_PATH && item.hash === packaged3DRegisterHash));

    for (const record of [packagedManifest, packagedExportRegister, packagedStatus]) {
      assert.equal(record.roof3DDrawingId, ROOF_3D_DRAWING_ID);
      assert.equal(record.roof3DDrawingRegisterPath, ROOF_3D_REGISTER_PATH);
      assert.equal(record.roof3DDrawingRegisterHash, packaged3DRegisterHash);
      assert.equal(record.roof3DSvgPath, ROOF_3D_SVG_PATH);
      assert.equal(record.roof3DSvgHash, expected3DEntry.svgHash);
      assert.equal(record.roof3DSvgBytes, expected3DEntry.svgBytes);
      assert.equal(record.roof3DStatus, "UNVERIFIED");
    }

    assert.ok(readme.includes(ROOF_3D_SVG_PATH));
    assert.ok(readme.includes(ROOF_3D_REGISTER_PATH));
    assert.ok(readme.includes(ROOF_3D_DRAWING_ID));

    // Verify 2D roof register (2 entries) and elevation register (12 sheets) are unchanged.
    assert.equal(packaged2DRegister.drawingCount, 2);
    assert.deepEqual(packaged2DRegister.order, ["raw", "finished"]);
    assert.equal([
      sha256(packaged2DRegisterBytes),
      ...packaged2DRegister.drawings.map(item => `${item.mode}=${item.svgHash}`)
    ].join("|"), roof2DHashBefore);
    assert.equal(packagedDrawingRegister.sheetCount, 12);
    assert.equal([
      packagedDrawingRegister.elevationPdfHash,
      ...packagedDrawingRegister.sheets.map(sheet => `${sheet.representation}:${sheet.facade}=${sheet.svgHash}`)
    ].join("|"), elevationHashBefore);

    const { "roof-plan-3d.svg": _omitted3d, ...drawingsWithout3d } = drawings;
    const rejectionCases = [
      { ...input, drawings: { ...drawings, "roof-plan-3d.svg": "<svg>tampered</svg>" } },
      { ...input, drawings: drawingsWithout3d },
      { ...input, roof3DDrawingRegister: { ...roof3DDrawingRegister, revision: "OTHER" } },
      { ...input, roof3DDrawingRegister: { ...roof3DDrawingRegister, modelRevision: "OTHER" } },
      { ...input, roof3DDrawingRegister: { ...roof3DDrawingRegister, modelHash: "0".repeat(64) } },
      { ...input, roof3DDrawingRegister: { ...roof3DDrawingRegister, packageType: "AFRICAD_ROOF_DRAWING_REGISTER" } },
      { ...input, roof3DDrawingRegister: { ...roof3DDrawingRegister, status: "VERIFIED" } },
      { ...input, roof3DDrawingRegister: { ...roof3DDrawingRegister, drawingCount: 2, drawings: [expected3DEntry, expected3DEntry] } },
      { ...input, roof3DDrawingRegister: { ...roof3DDrawingRegister, order: ["other"] } },
      { ...input, roof3DDrawingRegister: { ...roof3DDrawingRegister, artifactPaths: ["02_CAD_DRAWINGS/other.svg"] } },
      { ...input, roof3DDrawingRegister: { ...roof3DDrawingRegister, drawings: [{ ...expected3DEntry, svgHash: "0".repeat(64) }] } },
      { ...input, roof3DDrawingRegister: { ...roof3DDrawingRegister, drawings: [{ ...expected3DEntry, svgBytes: expected3DEntry.svgBytes + 1 }] } },
      { ...input, roof3DDrawingRegister: { ...roof3DDrawingRegister, drawings: [{ ...expected3DEntry, projection: "orthographic" }] } },
      { ...input, roof3DDrawingRegister: { ...roof3DDrawingRegister, drawings: [{ ...expected3DEntry, representation: "2D_FINISHED" }] } }
    ];
    for (const badInput of rejectionCases) {
      await assert.rejects(exporter.export(badInput), /AFRICAD_PROJECT_ZIP_ROOF_3D_DRAWING_REGISTER_MISMATCH/);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("binds section PDF/SVG/register into project package with revision/hash/path integrity and no elevation-order drift", async () => {
  const directory = await mkdtemp(join(tmpdir(), "africad-zip-section-"));
  const outputPath = join(directory, "section-package.zip");
  const generatedAt = "2026-12-27T00:00:00.000Z";
  const canonicalModel = createAfriCADBuildingModel({
    project: { id: "zip-sec", name: "ZIP Section House", jurisdiction: { country: "NG", state: "Oyo" } },
    site: { width: 30000, depth: 25000 },
    building: { width: 12000, depth: 9000, origin: { x: 3000, y: 3000 }, orientation: 0 },
    storeys: [{
      id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
      rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 6000, depth: 4500, type: "livingRoom" }],
      walls: [
        { id: "perimeter-north", start: { x: 0, y: 0 }, end: { x: 12000, y: 0 }, thickness: 200, height: 3000 },
        { id: "perimeter-south", start: { x: 0, y: 9000 }, end: { x: 12000, y: 9000 }, thickness: 200, height: 3000 },
        { id: "perimeter-west", start: { x: 0, y: 0 }, end: { x: 0, y: 9000 }, thickness: 200, height: 3000 },
        { id: "perimeter-east", start: { x: 12000, y: 0 }, end: { x: 12000, y: 9000 }, thickness: 200, height: 3000 }
      ],
      openings: [{ id: "front-window", type: "window", wallId: "perimeter-north", offset: 5000, width: 1800, height: 1200, sillHeight: 900 }],
      partitions: []
    }],
    sections: [{ id: "S-01", name: "Section A-A", storeyId: "ground", cut: { start: { x: 0, y: 4500 }, end: { x: 12000, y: 4500 } }, viewDirection: "LEFT" }],
    roof: { type: "flat" }
  });
  const modelRevision = "ZIP-SEC-1";
  const canonical = { ...canonicalModel, revision: modelRevision };
  const canonicalModelJson = JSON.stringify(canonical);
  const modelHash = sha256(canonicalModelJson);
  const drawingDocument = createAfriCADDrawingDocument({
    model: canonical,
    geometry: createAfriCAD2DGeometryEngine().generate(canonical),
    geometry3D: createAfriCAD3DGeometryEngine().generate(canonical),
    revision: modelRevision,
    modelHash
  });

  // Elevation baseline (must remain unchanged by section inclusion)
  const elevationPackage = createAfriCADElevationPdfExporter().export({ drawingDocument, scale: 100 });
  const elevationSvgRenderer = createAfriCADElevationSvgRenderer({ pixelsPerMetre: 10 });
  const elevationSvgs = ["FRONT", "REAR", "LEFT", "RIGHT"].flatMap(facade =>
    ["raw", "finished"].map(mode => ({
      key: `${mode === "raw" ? "2D_RAW" : "2D_FINISHED"}:${facade}`,
      file: `elevation-${facade}-2D-${mode}.svg`,
      value: elevationSvgRenderer.render({ drawingDocument, facade, mode })
    }))
  );
  const elevationSvgHashes = Object.fromEntries(elevationSvgs.map(item => [item.key, sha256(item.value)]));
  const drawingRegister = createAfriCADDrawingRegister({
    drawingDocument, elevationPackage, svgHashes: elevationSvgHashes, scale: 100, generatedAt
  });
  const elevationHashBefore = [
    drawingRegister.elevationPdfHash,
    ...drawingRegister.sheets.map(sheet => `${sheet.representation}:${sheet.facade}=${sheet.svgHash}`)
  ].join("|");

  // Section artifacts
  const sectionSvgRenderer = createAfriCADSectionSvgRenderer();
  const sectionRaw = sectionSvgRenderer.render({ drawingDocument, sectionId: "S-01", mode: "raw" });
  const sectionFinished = sectionSvgRenderer.render({ drawingDocument, sectionId: "S-01", mode: "finished" });
  // Section SVG is 400x400mm at 1:100 (MIN_SIZE 240 + 2*80 margins); A1 landscape has
  // an 809x520mm printable area, whereas A3 landscape (388x223mm) cannot fit it.
  const sectionPackage = await createAfriCADSectionPdfExporter().export({ drawingDocument, pageSize: "A1", orientation: "landscape", scale: 100, generatedAt });
  const sectionDrawingRegister = createAfriCADSectionDrawingRegister({
    drawingDocument,
    sectionPackage,
    scale: 100,
    generatedAt,
    svgHashes: {
      "2D_RAW:S-01": sha256(sectionRaw),
      "2D_FINISHED:S-01": sha256(sectionFinished)
    }
  });

  // Regression (AFRICAD_PROJECT_ZIP_SECTION_DRAWING_REGISTER_MISMATCH): section SVG renderers return strings;
  // exporter must accept string SVG values (like elevation/roof paths) and validate by SHA-256 bytes.
  assert.equal(typeof sectionRaw, "string");
  assert.equal(typeof sectionFinished, "string");

  const drawings = {
    "elevation-sheets.pdf": elevationPackage.buffer,
    ...Object.fromEntries(elevationSvgs.map(item => [item.file, item.value])),
    "section-sheets.pdf": sectionPackage.buffer,
    "section-S-01-2D-raw.svg": sectionRaw,
    "section-S-01-2D-finished.svg": sectionFinished
  };
  const exporter = createAfriCADProjectZipExporter();
  const input = {
    outputPath, model: canonical, canonicalModelJson, modelRevision, modelHash, generatedAt,
    drawings, drawingRegister, sectionDrawingRegister
  };

  try {
    const result = await exporter.export(input);
    assert.equal(result.manifest.sectionDrawingRegisterPath, SECTION_DRAWING_REGISTER_PATH);
    assert.equal(result.manifest.sectionPdfPath, SECTION_PDF_PATH);
    assert.equal(result.manifest.sectionPdfHash, sectionDrawingRegister.sectionPdfHash);
    assert.equal(result.manifest.sectionSheetCount, 2);
    await execFileAsync("unzip", ["-t", outputPath]);
    const readEntry = async (name) => (await execFileAsync("unzip", ["-p", outputPath, name], { encoding: "buffer", maxBuffer: 10 * 1024 * 1024 })).stdout;
    const packagedSectionRegister = JSON.parse((await readEntry(SECTION_DRAWING_REGISTER_PATH)).toString());
    const packagedExportRegister = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Export_Register.json")).toString());
    const packagedManifest = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Project_Manifest.json")).toString());
    const packagedDrawingRegister = JSON.parse((await readEntry("08_PROJECT_DOCUMENTATION/Drawing_Register.json")).toString());
    const readme = (await readEntry("README.txt")).toString();
    const checksumLines = (await readEntry("checksums.sha256")).toString().trim().split("\n");
    const checksumMap = new Map(checksumLines.map(line => { const [hash, ...parts] = line.split("  "); return [parts.join("  "), hash]; }));

    assert.equal(packagedSectionRegister.modelRevision, modelRevision);
    assert.equal(packagedSectionRegister.modelHash, modelHash);
    assert.equal(packagedSectionRegister.status, "UNVERIFIED");
    assert.deepEqual(packagedSectionRegister.order, ["2D_RAW:S-01", "2D_FINISHED:S-01"]);
    assert.equal(packagedSectionRegister.sectionPdfHash, sha256(await readEntry(SECTION_PDF_PATH)));
    assert.equal(checksumMap.get(SECTION_PDF_PATH), packagedSectionRegister.sectionPdfHash);
    assert.equal(checksumMap.get("02_CAD_DRAWINGS/section-S-01-2D-raw.svg"), sha256(sectionRaw));
    assert.equal(checksumMap.get("02_CAD_DRAWINGS/section-S-01-2D-finished.svg"), sha256(sectionFinished));

    const pdfEntry = packagedExportRegister.entries.find((e) => e.path === SECTION_PDF_PATH);
    assert.equal(pdfEntry.drawingKind, "SECTION_PDF_PACKAGE");
    assert.equal(pdfEntry.status, "UNVERIFIED");
    assert.equal(pdfEntry.hash, packagedSectionRegister.sectionPdfHash);
    assert.deepEqual(pdfEntry.sheetOrder, ["2D_RAW:S-01", "2D_FINISHED:S-01"]);
    const rawSvgEntry = packagedExportRegister.entries.find((e) => e.path === "02_CAD_DRAWINGS/section-S-01-2D-raw.svg");
    assert.equal(rawSvgEntry.drawingKind, "SECTION_SVG");
    assert.equal(rawSvgEntry.sectionId, "S-01");
    assert.equal(rawSvgEntry.representation, "2D_RAW");
    assert.equal(rawSvgEntry.hash, sha256(sectionRaw));
    assert.equal(rawSvgEntry.modelRevision, modelRevision);
    assert.equal(rawSvgEntry.modelHash, modelHash);

    assert.ok(readme.includes(SECTION_PDF_PATH));
    assert.ok(readme.includes(SECTION_DRAWING_REGISTER_PATH));
    assert.ok(packagedManifest.artifacts.some((a) => a.path === SECTION_DRAWING_REGISTER_PATH));

    // Elevation order/hashes unchanged by section inclusion
    assert.equal(packagedDrawingRegister.sheetCount, 12);
    assert.equal([
      packagedDrawingRegister.elevationPdfHash,
      ...packagedDrawingRegister.sheets.map(sheet => `${sheet.representation}:${sheet.facade}=${sheet.svgHash}`)
    ].join("|"), elevationHashBefore);

    // Mismatch rejections
    await assert.rejects(exporter.export({ ...input, drawings: { ...drawings, "section-sheets.pdf": Buffer.from("%PDF-1.4\nbad\n%%EOF\n") } }), /AFRICAD_PROJECT_ZIP_SECTION_DRAWING_REGISTER_MISMATCH/);
    await assert.rejects(exporter.export({ ...input, drawings: { ...drawings, "section-S-01-2D-raw.svg": "<svg>tampered</svg>" } }), /AFRICAD_PROJECT_ZIP_SECTION_DRAWING_REGISTER_MISMATCH/);
    await assert.rejects(exporter.export({ ...input, sectionDrawingRegister: { ...sectionDrawingRegister, modelHash: "0".repeat(64) } }), /AFRICAD_PROJECT_ZIP_SECTION_DRAWING_REGISTER_MISMATCH/);
    await assert.rejects(exporter.export({ ...input, sectionDrawingRegister: { ...sectionDrawingRegister, revision: "OTHER" } }), /AFRICAD_PROJECT_ZIP_SECTION_DRAWING_REGISTER_MISMATCH/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
