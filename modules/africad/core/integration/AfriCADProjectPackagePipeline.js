import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createAfriCADBuildingSpecification } from "../specification/AfriCADBuildingSpecification.js";
import { createAfriCADDesignVariantEngine } from "../variants/AfriCADDesignVariantEngine.js";
import { createAfriCADVariantModelAdapter } from "./AfriCADVariantModelAdapter.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCAD2DSvgRenderer } from "../rendering/AfriCAD2DSvgRenderer.js";
import { createAfriCADRoofPlanSvgRenderer } from "../rendering/AfriCADRoofPlanSvgRenderer.js";
import { createAfriCADRoof3DSvgRenderer } from "../rendering/AfriCADRoof3DSvgRenderer.js";
import { createAfriCADElevationSvgRenderer } from "../rendering/AfriCADElevationSvgRenderer.js";
import { createAfriCADDrawingRegister, defaultElevationSvgPath } from "../drawing/AfriCADDrawingRegister.js";
import { createAfriCADSectionSvgRenderer } from "../rendering/AfriCADSectionSvgRenderer.js";
import { createAfriCADSectionPdfExporter } from "../export/AfriCADSectionPdfExporter.js";
import { createAfriCADSectionDrawingRegister, defaultSectionSvgPath, SECTION_DRAWING_REGISTER_PATH } from "../drawing/AfriCADSectionDrawingRegister.js";
import { createAfriCADRoofDrawingRegister, ROOF_DRAWING_REGISTER_PATH } from "../drawing/AfriCADRoofDrawingRegister.js";
import {
  createAfriCADRoof3DDrawingRegister,
  ROOF_3D_DRAWING_ID,
  ROOF_3D_REGISTER_PATH,
  ROOF_3D_SVG_PATH
} from "../drawing/AfriCADRoof3DDrawingRegister.js";
import { createAfriCADArchitecturalPdfExporter } from "../export/AfriCADArchitecturalPdfExporter.js";
import { createAfriCADElevationPdfExporter } from "../export/AfriCADElevationPdfExporter.js";
import { createAfriCADArchitecturalSchedules } from "../drawing/AfriCADArchitecturalSchedules.js";
import { createAfriCADArchitecturalScheduleArtifacts } from "../export/AfriCADArchitecturalSchedulesExporter.js";
import {
  ARCHITECTURAL_PACKAGE_PDF_PATH,
  ARCHITECTURAL_PACKAGE_REGISTER_PATH,
  ARCHITECTURAL_SCHEDULES_CSV_PATH,
  ARCHITECTURAL_SCHEDULES_JSON_PATH,
  ARCHITECTURAL_SCHEDULES_PDF_PATH,
  createArchitecturalPackageRegister
} from "../drawing/AfriCADArchitecturalPackageRegister.js";
import { exportAfriCADToDxf } from "../export/AfriCADDxfExporter.js";
import { createAfriCADReportEngine } from "../reporting/AfriCADReportEngine.js";
import { createAfriCADReport } from "../reporting/AfriCADReportSchema.js";
import { exportAfriCADReportToPdf } from "../export/AfriCADReportPdfExporter.js";
import { exportAfriCADReportToCsv } from "../export/AfriCADReportCsvExporter.js";
import { exportAfriCADReportToXlsx } from "../export/AfriCADReportXlsxExporter.js";
import { createAfriCADProjectZipExporter, MISSING_DELIVERABLES } from "../export/AfriCADProjectZipExporter.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");

const defaultInput = () => ({
  project: {
    id: "AfriCAD-First-Test-House",
    name: "AfriCAD-First-Test-House"
  },
  jurisdiction: {
    country: "NG",
    state: "Oyo",
    localAuthority: ""
  },
  buildingType: "bungalow",
  site: {
    width: 30000,
    depth: 20000
  },
  building: {
    width: 15000,
    depth: 12000,
    origin: { x: 3000, y: 3000 },
    orientation: 0
  },
  entrance: {
    side: "north",
    offsetMm: 2000,
    widthMm: 1200
  },
  preferences: {
    strategy: "balanced",
    variantCount: 4,
    seed: 1001,
    budgetProfile: "standard"
  },
  livingDiningArrangement: "OPEN_PLAN",
  clearPassageWidthMm: 1200
});

export function createAfriCADProjectPackagePipeline({
  specificationFactory = createAfriCADBuildingSpecification,
  variantEngine = createAfriCADDesignVariantEngine(),
  adapter = createAfriCADVariantModelAdapter(),
  geometry2DEngine = createAfriCAD2DGeometryEngine(),
  geometry3DEngine = createAfriCAD3DGeometryEngine(),
  svgRenderer = createAfriCAD2DSvgRenderer(),
  roofPlanSvgRenderer = createAfriCADRoofPlanSvgRenderer(),
  roof3DSvgRenderer = createAfriCADRoof3DSvgRenderer(),
  elevationSvgRenderer = createAfriCADElevationSvgRenderer({ pixelsPerMetre: 10 }),
  elevationPdfExporter = createAfriCADElevationPdfExporter(),
  architecturalPdfExporter = createAfriCADArchitecturalPdfExporter(),
  reportEngine = createAfriCADReportEngine(),
  zipExporter = createAfriCADProjectZipExporter()
} = {}) {
  return {
    async generate({
      outputPath,
      specification: specificationOverrides = {},
      revision = "1",
      generatedAt = new Date().toISOString(),
      variantId = null
    } = {}) {
      if (typeof outputPath !== "string" || !outputPath.trim()) {
        throw new Error("AFRICAD_PROJECT_PACKAGE_OUTPUT_PATH_REQUIRED");
      }

      const specification = specificationFactory({
        ...defaultInput(),
        ...specificationOverrides,
        project: {
          ...defaultInput().project,
          ...(specificationOverrides.project ?? {})
        },
        jurisdiction: {
          ...defaultInput().jurisdiction,
          ...(specificationOverrides.jurisdiction ?? {})
        },
        site: {
          ...defaultInput().site,
          ...(specificationOverrides.site ?? {})
        },
        building: {
          ...defaultInput().building,
          ...(specificationOverrides.building ?? {})
        },
        entrance: {
          ...defaultInput().entrance,
          ...(specificationOverrides.entrance ?? {})
        },
        preferences: {
          ...defaultInput().preferences,
          ...(specificationOverrides.preferences ?? {})
        }
      });

      const variantResult = variantEngine.generate(specification);
      const variants = variantResult?.variants;
      if (!Array.isArray(variants) || variants.length === 0) {
        throw new Error("AFRICAD_PROJECT_PACKAGE_NO_VALID_VARIANTS");
      }

      const selectedVariant = variantId
        ? variants.find(item => item.variantId === variantId)
        : variants.find(item => item.rank === 1) ?? variants[0];

      if (!selectedVariant) {
        throw new Error("AFRICAD_PROJECT_PACKAGE_VARIANT_NOT_FOUND");
      }

      const buildingOriginX = specification.building.origin?.x ?? 0;
      const buildingOriginY = specification.building.origin?.y ?? 0;
      const buildingWidth = selectedVariant.building.width;
      const buildingDepth = selectedVariant.building.depth;
      const sectionCuts = [
        {
          id: "oyo-longitudinal-section",
          name: "Oyo Longitudinal Section",
          storeyId: "ground",
          cut: {
            start: { x: buildingOriginX, y: buildingOriginY + (buildingDepth / 2) },
            end: { x: buildingOriginX + buildingWidth, y: buildingOriginY + (buildingDepth / 2) }
          },
          viewDirection: "LEFT",
          provenance: { source: "AfriCADProjectPackagePipeline", note: "Default Oyo longitudinal section cut" }
        },
        {
          id: "oyo-transverse-section",
          name: "Oyo Transverse Section",
          storeyId: "ground",
          cut: {
            start: { x: buildingOriginX + (buildingWidth / 2), y: buildingOriginY },
            end: { x: buildingOriginX + (buildingWidth / 2), y: buildingOriginY + buildingDepth }
          },
          viewDirection: "LEFT",
          provenance: { source: "AfriCADProjectPackagePipeline", note: "Default Oyo transverse section cut" }
        }
      ];

      const adapted = adapter.convert(specification, selectedVariant, { sections: sectionCuts });
      const model = adapted.model;
      if (!model?.storeys?.length) {
        throw new Error("AFRICAD_PROJECT_PACKAGE_CANONICAL_MODEL_INVALID");
      }

      const modelRevision = String(revision);
      const canonicalModel = { ...model, revision: modelRevision };
      const canonicalModelJson = JSON.stringify(canonicalModel);
      const modelHash = sha256(canonicalModelJson);

      const geometry2D = geometry2DEngine.generate(canonicalModel);
      const geometry3D = geometry3DEngine.generate(canonicalModel);
      const drawingDocument = createAfriCADDrawingDocument({
        model: canonicalModel,
        geometry: geometry2D,
        geometry3D,
        revision: modelRevision,
        modelHash
      });

      const finishedSvg = svgRenderer.render({
        model: canonicalModel,
        geometry: geometry2D,
        drawingDocument,
        mode: "finished"
      });
      const rawSvg = svgRenderer.render({
        model: canonicalModel,
        geometry: geometry2D,
        drawingDocument,
        mode: "raw"
      });

      const roofPlanSvg = roofPlanSvgRenderer.render({ drawingDocument });
      const roofPlanRawSvg = roofPlanSvgRenderer.render({ drawingDocument, mode: "raw" });
      const roofPlanFinishedSvg = roofPlanSvgRenderer.render({ drawingDocument, mode: "finished" });
      if (!roofPlanRawSvg.includes(`data-revision="${modelRevision}"`) ||
          !roofPlanRawSvg.includes(`data-model-hash="${modelHash}"`) ||
          !roofPlanRawSvg.includes('data-mode="raw"') ||
          !roofPlanFinishedSvg.includes(`data-revision="${modelRevision}"`) ||
          !roofPlanFinishedSvg.includes(`data-model-hash="${modelHash}"`) ||
          !roofPlanFinishedSvg.includes('data-mode="finished"')) {
        throw new Error("AFRICAD_PROJECT_PACKAGE_MIXED_REVISION");
      }
      const roofDrawingRegister = createAfriCADRoofDrawingRegister({
        drawingDocument,
        rawSvg: roofPlanRawSvg,
        finishedSvg: roofPlanFinishedSvg,
        generatedAt
      });

      const roof3DSvg = roof3DSvgRenderer.render({ drawingDocument });
      if (!roof3DSvg.includes(`data-drawing="${ROOF_3D_DRAWING_ID}"`) ||
          !roof3DSvg.includes(`data-representation="3D"`) ||
          !roof3DSvg.includes(`data-revision="${modelRevision}"`) ||
          !roof3DSvg.includes(`data-model-hash="${modelHash}"`)) {
        throw new Error("AFRICAD_PROJECT_PACKAGE_MIXED_REVISION");
      }
      const roof3DDrawingRegister = createAfriCADRoof3DDrawingRegister({
        drawingDocument,
        svg3d: roof3DSvg,
        generatedAt
      });

      const elevationScale = 100;
      const facadeElevationSvgs = drawingDocument.elevations.facadeNames.flatMap(facade =>
        ["raw", "finished"].map(mode => ({
          facade,
          mode,
          representation: mode === "raw" ? "2D_RAW" : "2D_FINISHED",
          svg: elevationSvgRenderer.render({
            drawingDocument,
            facade,
            mode
          })
        }))
      );
      for (const item of facadeElevationSvgs) {
        if (!item.svg.includes(`data-revision="${modelRevision}"`) ||
            !item.svg.includes(`data-model-hash="${modelHash}"`)) {
          throw new Error("AFRICAD_PROJECT_PACKAGE_MIXED_REVISION");
        }
      }
      const elevationSvgHashes = Object.fromEntries(facadeElevationSvgs.map(item =>
        [`${item.representation}:${item.facade}`,
          createHash("sha256").update(item.svg).digest("hex")]
      ));
      const elevationPackage = elevationPdfExporter.export({
        drawingDocument,
        pageSize: "A3",
        orientation: "landscape",
        scale: elevationScale,
        generatedAt,
        titleBlock: canonicalModel.titleBlock ?? {}
      });
      if (elevationPackage.revision !== modelRevision ||
          elevationPackage.modelHash !== modelHash ||
          elevationPackage.pages.some(page =>
            page.revision !== modelRevision || page.modelHash !== modelHash)) {
        throw new Error("AFRICAD_PROJECT_PACKAGE_MIXED_REVISION");
      }
      const drawingRegister = createAfriCADDrawingRegister({
        drawingDocument,
        elevationPackage,
        scale: elevationScale,
        units: "mm",
        generatedAt,
        svgHashes: elevationSvgHashes
      });
      if (drawingRegister.elevationPdfPath !== "01_ARCHITECTURAL_PDF/elevation-sheets.pdf" ||
          facadeElevationSvgs.length !== 8) {
        throw new Error("AFRICAD_PROJECT_PACKAGE_ELEVATION_ORDER_INVALID");
      }

      const sectionSvgRenderer = createAfriCADSectionSvgRenderer();
      const sectionPdfExporter = createAfriCADSectionPdfExporter();
      const sectionDefs = drawingDocument.sections?.sections ?? [];
      const sectionSvgs = sectionDefs.flatMap((section) =>
        ["raw", "finished"].map((mode) => ({
          sectionId: section.id,
          mode,
          representation: mode === "raw" ? "2D_RAW" : "2D_FINISHED",
          svg: sectionSvgRenderer.render({ drawingDocument, sectionId: section.id, mode })
        }))
      );
      for (const item of sectionSvgs) {
        if (!item.svg.includes(`data-revision="${modelRevision}"`) || !item.svg.includes(`data-model-hash="${modelHash}"`)) {
          throw new Error("AFRICAD_PROJECT_PACKAGE_MIXED_REVISION");
        }
      }
      const sectionSvgHashes = Object.fromEntries(sectionSvgs.map((item) => [
        `${item.representation}:${item.sectionId}`,
        createHash("sha256").update(item.svg).digest("hex")
      ]));
      const sectionPackage = sectionDefs.length ? sectionPdfExporter.export({
        drawingDocument,
        pageSize: "A3",
        orientation: "landscape",
        scale: elevationScale,
        generatedAt,
        titleBlock: canonicalModel.titleBlock ?? {}
      }) : null;
      if (sectionPackage && (sectionPackage.revision !== modelRevision || sectionPackage.modelHash !== modelHash ||
          sectionPackage.pages.some((page) => page.revision !== modelRevision || page.modelHash !== modelHash))) {
        throw new Error("AFRICAD_PROJECT_PACKAGE_MIXED_REVISION");
      }
      const sectionDrawingRegister = sectionPackage ? createAfriCADSectionDrawingRegister({
        drawingDocument,
        sectionPackage,
        scale: elevationScale,
        units: "mm",
        generatedAt,
        svgHashes: sectionSvgHashes
      }) : null;

      const architecturalDrawing = architecturalPdfExporter.export({
        model: canonicalModel,
        geometry: geometry2D,
        drawingDocument,
        pageSize: "A3",
        orientation: "landscape",
        scale: 100,
        mode: "finished",
        revision: modelRevision,
        generatedAt,
        titleBlock: canonicalModel.titleBlock ?? {}
      });

      const architecturalPackage = architecturalPdfExporter.exportPackage({
        model: canonicalModel,
        geometry: geometry2D,
        geometry3D,
        drawingDocument,
        pageSize: "A3",
        orientation: "landscape",
        scale: 100,
        revision: modelRevision,
        modelHash,
        generatedAt,
        titleBlock: canonicalModel.titleBlock ?? {}
      });
      if (architecturalPackage.revision !== modelRevision ||
          architecturalPackage.modelHash !== modelHash ||
          architecturalPackage.order.join(",") !== architecturalPackage.pages.map(page => page.key).join(",") ||
          architecturalPackage.pages.some(page =>
            page.revision !== modelRevision || page.modelRevision !== modelRevision ||
            page.modelHash !== modelHash || page.verificationStatus !== "UNVERIFIED")) {
        throw new Error("AFRICAD_PROJECT_PACKAGE_MIXED_REVISION");
      }
      const schedules = createAfriCADArchitecturalSchedules({
        model: canonicalModel,
        drawingDocument,
        generatedAt
      });
      if (schedules.revision !== modelRevision || schedules.modelHash !== modelHash) {
        throw new Error("AFRICAD_PROJECT_PACKAGE_MIXED_REVISION");
      }
      const scheduleArtifacts = createAfriCADArchitecturalScheduleArtifacts(schedules, {
        revision: modelRevision,
        modelHash,
        generatedAt
      });
      let architecturalPackageRegister;
      try {
        architecturalPackageRegister = createArchitecturalPackageRegister({
          drawingDocument,
          packageResult: architecturalPackage,
          schedules,
          schedulesJson: scheduleArtifacts.json,
          schedulesCsv: scheduleArtifacts.csv,
          schedulesPdf: scheduleArtifacts.pdf,
          model: canonicalModel,
          elevationPackage,
          sectionPackage,
          architecturalDrawing,
          scale: 100,
          units: "mm",
          generatedAt
        });
      } catch (error) {
        if (String(error?.message).startsWith("AFRICAD_ARCH_PACKAGE_REGISTER_REVISION_MISMATCH")) {
          throw new Error("AFRICAD_PROJECT_PACKAGE_MIXED_REVISION");
        }
        throw error;
      }

      const dxf = exportAfriCADToDxf({ model: canonicalModel, geometry: geometry2D, drawingDocument });

      const report = reportEngine.generate({
        model: canonicalModel,
        buildingType: specification.buildingType,
        discipline: "architecture",
        revision: modelRevision,
        generatedAt,
        status: "UNVERIFIED",
        source: {
          packagePipeline: "AfriCADProjectPackagePipeline",
          variantId: selectedVariant.variantId,
          variantSeed: selectedVariant.seed,
          modelRevision,
          modelHash
        }
      });

      const workspace = await mkdtemp(join(tmpdir(), "africad-project-package-"));

      try {
        const drawingPdfPath = join(workspace, "architectural-floor-plan.pdf");
        const reportPdfPath = join(workspace, "architecture-report.pdf");
        const reportXlsxPath = join(workspace, "architecture-report.xlsx");

        await writeFile(drawingPdfPath, architecturalDrawing.buffer);
        await exportAfriCADReportToPdf(report, reportPdfPath);
        await exportAfriCADReportToXlsx(report, reportXlsxPath);

        const documentationSource = {
          packagePipeline: "AfriCADProjectPackagePipeline",
          modelRevision,
          modelHash,
          architectureReportId: report.id
        };
        const documentationStandards = report.standards ?? {};
        const missingDeliverableResults = MISSING_DELIVERABLES.map(item =>
          `NOT_GENERATED: ${item.path} [${item.discipline}/${item.format}] - ${item.reason}`
        );
        const sitePlanningMissing = MISSING_DELIVERABLES.filter(item => item.discipline === "site-planning");
        const disciplineMissing = MISSING_DELIVERABLES.filter(item => item.discipline !== "site-planning");

        const unverifiedAndMissingReport = createAfriCADReport({
          id: `${canonicalModel.project.id}-unverified-and-missing-information-${modelRevision}`,
          projectId: canonicalModel.project.id,
          discipline: "integrated",
          revision: modelRevision,
          generatedAt,
          status: "UNVERIFIED",
          source: documentationSource,
          standards: documentationStandards,
          regulatoryReferences: [],
          sections: [{
            id: "unverified-and-missing-information",
            title: "Unverified and missing information",
            status: "UNVERIFIED",
            results: [
              `Canonical model revision: ${modelRevision}`,
              `Canonical model SHA-256: ${modelHash}`,
              "Package status is UNVERIFIED; no statutory approval or professional certification is claimed.",
              `Missing structural/plumbing/drainage/electrical/mechanical deliverables (${disciplineMissing.length}): each is listed as NOT_GENERATED in Export_Register.json with its reason.`,
              `Missing site-planning PDF deliverables (${sitePlanningMissing.length}): each is listed as NOT_GENERATED in Export_Register.json with its reason.`,
              ...missingDeliverableResults,
              "3D geometry is supplied as JSON; no GLB, GLTF, STL or OBJ mesh interchange file is generated.",
              "Oyo State and local-authority requirements remain subject to verification by the relevant authority and qualified professionals."
            ],
            assumptions: [
              "Only artifacts recorded as UNVERIFIED in Export_Register.json were generated by this package pipeline.",
              "Absent discipline deliverables are recorded as NOT_GENERATED rather than supplied as placeholder files."
            ],
            warnings: [
              "Do not treat this concept-stage package as certified construction documentation."
            ],
            issues: []
          }]
        });

        const engineeringReferencesReport = createAfriCADReport({
          id: `${canonicalModel.project.id}-engineering-references-and-provenance-${modelRevision}`,
          projectId: canonicalModel.project.id,
          discipline: "integrated",
          revision: modelRevision,
          generatedAt,
          status: "UNVERIFIED",
          source: documentationSource,
          standards: documentationStandards,
          regulatoryReferences: [],
          sections: [{
            id: "engineering-references-and-provenance",
            title: "Engineering references and provenance",
            status: "UNVERIFIED",
            results: [
              "No regulatory references are asserted: no source, edition, provision, legal effect or provenance record was resolved for this package.",
              `Canonical model revision used for all generated artifacts: ${modelRevision}`,
              `Canonical model SHA-256 used for all generated artifacts: ${modelHash}`,
              `Jurisdiction snapshot: ${JSON.stringify(documentationStandards.jurisdiction ?? null)}`,
              "Artifact hashes and generation status are recorded in 08_PROJECT_DOCUMENTATION/Export_Register.json."
            ],
            assumptions: [
              "The jurisdiction snapshot is reproduced from the validated architecture report and is not a statement of legal applicability.",
              "Reference provenance requires separately verified official sources; none are fabricated here."
            ],
            warnings: [
              "No authority approval, code compliance or professional certification is established by this document."
            ],
            issues: []
          }]
        });

        const unverifiedPdfPath = join(workspace, "Unverified_and_Missing_Information.pdf");
        const provenancePdfPath = join(workspace, "Engineering_References_and_Provenance.pdf");
        await exportAfriCADReportToPdf(unverifiedAndMissingReport, unverifiedPdfPath);
        await exportAfriCADReportToPdf(engineeringReferencesReport, provenancePdfPath);

        const documentation = {
          "Unverified_and_Missing_Information.pdf": await readFile(unverifiedPdfPath),
          "Engineering_References_and_Provenance.pdf": await readFile(provenancePdfPath),
          [ARCHITECTURAL_SCHEDULES_JSON_PATH.split("/").pop()]: scheduleArtifacts.json
        };

        const drawings = {
          "floor-plan-finished.svg": finishedSvg,
          "floor-plan-raw.svg": rawSvg,
          "roof-plan.svg": roofPlanSvg,
          "roof-plan-raw.svg": roofPlanRawSvg,
          "roof-plan-finished.svg": roofPlanFinishedSvg,
          "roof-plan-3d.svg": roof3DSvg,
          "floor-plan.dxf": dxf,
          "architectural-floor-plan.pdf": await readFile(drawingPdfPath),
          [ARCHITECTURAL_PACKAGE_PDF_PATH.split("/").pop()]: architecturalPackage.buffer,
          "elevation-sheets.pdf": elevationPackage.buffer,
          ...Object.fromEntries(facadeElevationSvgs.map(item => [
            defaultElevationSvgPath(item.facade, item.representation).split("/").pop(),
            item.svg
          ])),
          ...(sectionPackage ? { "section-sheets.pdf": sectionPackage.buffer } : {}),
          ...Object.fromEntries(sectionSvgs.map((item) => [
            defaultSectionSvgPath(item.sectionId, item.representation).split("/").pop(),
            item.svg
          ]))
        };

        const reports = {
          "architecture-report.pdf": await readFile(reportPdfPath),
          "architecture-report.csv": exportAfriCADReportToCsv(report),
          "architecture-report.xlsx": await readFile(reportXlsxPath),
          "architecture-report.json": JSON.stringify(report, null, 2),
          [ARCHITECTURAL_SCHEDULES_CSV_PATH.split("/").pop()]: scheduleArtifacts.csv,
          [ARCHITECTURAL_SCHEDULES_PDF_PATH.split("/").pop()]: scheduleArtifacts.pdf
        };

        await mkdir(dirname(outputPath), { recursive: true });

        const result = await zipExporter.export({
          outputPath,
          model: canonicalModel,
          canonicalModelJson,
          modelRevision,
          modelHash,
          generatedAt,
          geometry2D,
          geometry3D,
          drawings,
          reports,
          documentation,
          drawingRegister,
          sectionDrawingRegister,
          roofDrawingRegister,
          roof3DDrawingRegister,
          architecturalPackageRegister,
          outstanding: [
            "3D floor-plan and 3D section sheets are not generated; 3D is limited to the four elevation sheets and no 3D section geometry is fabricated.",
            "3D geometry is included as JSON; a mesh interchange exporter is not yet available.",
            "Structural and MEP calculations and discipline-specific certified drawings are not generated by this package pipeline.",
            "Oyo local-authority requirements and approval remain subject to verification by the relevant authority and qualified professionals."
          ],
          variantEvidence: { ...variantResult, selectedVariantId: selectedVariant.variantId }
        });

        return {
          ...result,
          outputPath,
          status: "UNVERIFIED",
          modelRevision,
          modelHash,
          variantId: selectedVariant.variantId,
          variantSeed: selectedVariant.seed,
          variantCount: variants.length,
          livingDiningArrangement: canonicalModel.storeys[0].livingDiningArrangement,
          storeyCount: canonicalModel.storeys.length,
          roomCount: canonicalModel.storeys.reduce(
            (total, storey) => total + (storey.rooms?.length ?? 0), 0
          ),
          reportId: report.id,
          reportRevision: report.revision,
          drawingSheetCount: drawingRegister.sheetCount,
          drawingSheetOrder: drawingRegister.order,
          drawingRegisterPath: "08_PROJECT_DOCUMENTATION/Drawing_Register.json",
          elevationPdfHash: drawingRegister.elevationPdfHash,
          sectionDrawingRegisterPath: sectionDrawingRegister ? SECTION_DRAWING_REGISTER_PATH : null,
          sectionPdfHash: sectionDrawingRegister?.sectionPdfHash ?? null,
          sectionSheetCount: sectionDrawingRegister?.sheetCount ?? 0,
          roofDrawingRegisterPath: ROOF_DRAWING_REGISTER_PATH,
          roofDrawingRegisterHash: sha256(JSON.stringify(roofDrawingRegister, null, 2) + "\n"),
          roofPlanRawHash: roofDrawingRegister.drawings[0].svgHash,
          roofPlanFinishedHash: roofDrawingRegister.drawings[1].svgHash,
          roof3DDrawingId: ROOF_3D_DRAWING_ID,
          roof3DDrawingRegisterPath: ROOF_3D_REGISTER_PATH,
          roof3DDrawingRegisterHash: sha256(JSON.stringify(roof3DDrawingRegister, null, 2) + "\n"),
          roof3DSvgPath: ROOF_3D_SVG_PATH,
          roof3DSvgHash: roof3DDrawingRegister.drawings[0].svgHash,
          roof3DSvgBytes: roof3DDrawingRegister.drawings[0].svgBytes,
          architecturalPackagePath: ARCHITECTURAL_PACKAGE_PDF_PATH,
          architecturalPackageHash: architecturalPackageRegister.pdfHash,
          architecturalPackageRegisterPath: ARCHITECTURAL_PACKAGE_REGISTER_PATH,
          architecturalPackageRegisterHash: sha256(JSON.stringify(architecturalPackageRegister, null, 2) + "\n"),
          architecturalSheetCount: architecturalPackageRegister.sheetCount,
          architecturalSheetOrder: architecturalPackageRegister.order,
          architecturalScheduleIds: architecturalPackageRegister.scheduleCounts,
          documentationReportIds: [
            unverifiedAndMissingReport.id,
            engineeringReferencesReport.id
          ]
        };
      } finally {
        await rm(workspace, { recursive: true, force: true });
      }
    }
  };
}
