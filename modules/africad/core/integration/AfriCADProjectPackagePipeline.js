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
import { exportAfriCADReportToPdf } from "../export/AfriCADReportPdfExporter.js";
import { exportAfriCADReportToCsv } from "../export/AfriCADReportCsvExporter.js";
import { exportAfriCADReportToXlsx } from "../export/AfriCADReportXlsxExporter.js";
import { createAfriCADProjectZipExporter } from "../export/AfriCADProjectZipExporter.js";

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

      const geometry2D = geometry2DEngine.generate(model);
      const geometry3D = geometry3DEngine.generate(model);

      const finishedSvg = svgRenderer.render({
        model,
        geometry: geometry2D,
        mode: "finished"
      });
      const rawSvg = svgRenderer.render({
        model,
        geometry: geometry2D,
        mode: "raw"
      });

      const architecturalDrawing = architecturalPdfExporter.export({
        model,
        geometry: geometry2D,
        pageSize: "A3",
        orientation: "landscape",
        scale: 100,
        mode: "finished"
      });

      const dxf = exportAfriCADToDxf({ model, geometry: geometry2D });

      const report = reportEngine.generate({
        model,
        discipline: "architecture",
        revision,
        generatedAt,
        status: "UNVERIFIED",
        source: {
          packagePipeline: "AfriCADProjectPackagePipeline",
          variantId: selectedVariant.variantId,
          variantSeed: selectedVariant.seed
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
          model,
          geometry2D,
          geometry3D,
          drawings,
          reports,
          outstanding: [
            "Architectural drawing title block currently uses a hard-coded revision value; verify it against the report revision.",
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
          variantId: selectedVariant.variantId,
          variantSeed: selectedVariant.seed,
          variantCount: variants.length,
          livingDiningArrangement: model.storeys[0].livingDiningArrangement,
          storeyCount: model.storeys.length,
          roomCount: model.storeys.reduce(
            (total, storey) => total + (storey.rooms?.length ?? 0), 0
          ),
          reportId: report.id,
          reportRevision: report.revision
        };
      } finally {
        await rm(workspace, { recursive: true, force: true });
      }
    }
  };
}
