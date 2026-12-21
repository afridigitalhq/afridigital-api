import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCADReportEngine } from "./AfriCADReportEngine.js";
import { createAfriCADThirdPartyReportService } from "./AfriCADThirdPartyReportService.js";
import { createAfriCADProjectEvidenceRegistry } from "../evidence/AfriCADProjectEvidenceRegistry.js";
import { createAfriCADProjectAssessmentService } from "../assessment/AfriCADProjectAssessmentService.js";
import { createAfriCADReportManifest } from "../export/AfriCADReportManifest.js";

test("canonical building to evidence-backed report and export manifest", () => {
  const model = createAfriCADBuildingModel({
    project: { id: "bungalow-001", name: "Three Bedroom Bungalow", jurisdiction: { country: "NG", state: "Oyo" } },
    site: { width: 30000, depth: 20000 },
    building: { width: 15000, depth: 12000, origin: { x: 3000, y: 3000 } },
    storeys: [{
      id: "ground", name: "Ground Floor", elevation: 0, height: 3000,
      rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 5000, depth: 4000 }],
      walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 }, thickness: 150 }],
      openings: [{ id: "door-1", type: "door", wallId: "wall-1", offset: 500, width: 900, height: 2100 }]
    }],
    roof: { type: "gable", pitch: 25 }
  });

  const evidenceRegistry = createAfriCADProjectEvidenceRegistry();
  evidenceRegistry.register({
    id: "architectural-source-1", projectId: model.project.id,
    type: "architectural-drawing", source: "third-party-plan.dxf",
    verificationStatus: "VERIFIED", confidence: 1
  });
  const evidence = evidenceRegistry.list(model.project.id);
  const assessment = createAfriCADProjectAssessmentService().assess({
    evidence,
    requiredByDiscipline: {
      architecture: ["architectural-drawing"],
      structural: ["structural-calculation"]
    }
  });
  const report = createAfriCADThirdPartyReportService({
    reportEngine: createAfriCADReportEngine()
  }).generate({
    model, discipline: "architecture", revision: "1",
    generatedAt: "2026-12-17T12:00:00.000Z",
    evidence, assessment
  });

  assert.equal(report.projectId, model.project.id);
  assert.equal(report.status, "UNVERIFIED");
  assert.ok(report.sections.some(section => section.id === "third-party-evidence-readiness"));
  assert.ok(report.sections.some(section => section.id === "discipline-readiness"));

  const manifest = createAfriCADReportManifest({
    projectId: model.project.id,
    revision: "1",
    artifacts: [{
      id: "architecture-report",
      type: "engineering-report",
      format: "PDF",
      uri: "reports/bungalow-001-architecture.pdf"
    }]
  });
  assert.equal(manifest.projectId, model.project.id);
  assert.equal(manifest.artifacts[0].format, "PDF");
  assert.equal(assessment.disciplineReadiness.structural.status, "MISSING");
});
