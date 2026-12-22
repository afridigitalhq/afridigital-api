import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createAfriCADBuildingSpecification } from "../specification/AfriCADBuildingSpecification.js";
import { createAfriCADDesignVariantEngine } from "../variants/AfriCADDesignVariantEngine.js";
import { createAfriCADVariantModelAdapter } from "./AfriCADVariantModelAdapter.js";
import { createAfriCAD2DGeometryEngine } from "../geometry/AfriCAD2DGeometryEngine.js";
import { createAfriCAD3DGeometryEngine } from "../geometry/AfriCAD3DGeometryEngine.js";
import { createAfriCAD2DSvgRenderer } from "../rendering/AfriCAD2DSvgRenderer.js";
import { createAfriCADArchitecturalPdfExporter } from "../export/AfriCADArchitecturalPdfExporter.js";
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

      const adapted = adapter.convert(specification, selectedVariant);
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

      const finishedSvg = svgRenderer.render({
        model: canonicalModel,
        geometry: geometry2D,
        mode: "finished"
      });
      const rawSvg = svgRenderer.render({
        model: canonicalModel,
        geometry: geometry2D,
        mode: "raw"
      });

      const architecturalDrawing = architecturalPdfExporter.export({
        model: canonicalModel,
        geometry: geometry2D,
        pageSize: "A3",
        orientation: "landscape",
        scale: 100,
        mode: "finished",
        revision: modelRevision,
        generatedAt,
        titleBlock: canonicalModel.titleBlock ?? {}
      });

      const dxf = exportAfriCADToDxf({ model: canonicalModel, geometry: geometry2D });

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
          "Engineering_References_and_Provenance.pdf": await readFile(provenancePdfPath)
        };

        const drawings = {
          "floor-plan-finished.svg": finishedSvg,
          "floor-plan-raw.svg": rawSvg,
          "floor-plan.dxf": dxf,
          "architectural-floor-plan.pdf": await readFile(drawingPdfPath)
        };

        const reports = {
          "architecture-report.pdf": await readFile(reportPdfPath),
          "architecture-report.csv": exportAfriCADReportToCsv(report),
          "architecture-report.xlsx": await readFile(reportXlsxPath),
          "architecture-report.json": JSON.stringify(report, null, 2)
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
          outstanding: [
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
