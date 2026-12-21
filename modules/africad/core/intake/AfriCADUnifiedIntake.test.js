import test from "node:test";
import assert from "node:assert/strict";
import { classifyAfriCADWorkflow, validateAfriCADCoordinates } from "./AfriCADProjectIntakeService.js";
import { createAfriCADProjectEvidenceRegistry } from "../evidence/AfriCADProjectEvidenceRegistry.js";
import { createAfriCADProjectAssessmentService } from "../assessment/AfriCADProjectAssessmentService.js";

test("classifies new design and third-party analysis inputs", () => {
  assert.equal(classifyAfriCADWorkflow({ site: {} }).workflow, "NEW_DESIGN");
  assert.equal(classifyAfriCADWorkflow({ drawings: ["plan.dxf"] }).workflow, "EXISTING_ANALYSIS");
  assert.equal(classifyAfriCADWorkflow({ site: {}, drawings: ["plan.dxf"] }).workflow, "NEEDS_CLASSIFICATION");
});
test("validates geographic boundary coordinates without treating them as building dimensions", () => {
  assert.equal(validateAfriCADCoordinates([
    { latitude: 7.3, longitude: 3.8 }, { latitude: 7.3, longitude: 3.81 },
    { latitude: 7.31, longitude: 3.81 }, { latitude: 7.31, longitude: 3.8 }
  ]).valid, true);
  assert.equal(validateAfriCADCoordinates([{ latitude: 200, longitude: 3 }]).valid, false);
});
test("records immutable evidence and reports missing discipline evidence", () => {
  const registry = createAfriCADProjectEvidenceRegistry();
  const item = registry.register({ id: "e1", projectId: "p1", type: "architectural-drawing", source: "plan.dxf" });
  assert.equal(Object.isFrozen(item), true);
  const result = createAfriCADProjectAssessmentService().assess({
    evidence: registry.list("p1"),
    requiredByDiscipline: { architecture: ["architectural-drawing"], structural: ["structural-calculation"] }
  });
  assert.equal(result.disciplineReadiness.architecture.status, "MISSING");
  assert.equal(result.disciplineReadiness.structural.status, "MISSING");
  assert.equal(result.automaticApproval, false);
});
