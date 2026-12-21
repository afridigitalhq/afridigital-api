import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADProjectContractService } from "./AfriCADProjectContractService.js";
import { createAfriCADProfessionalServices } from "../../marketplace/professionals/AfriCADProfessionalServices.js";
import { createAfriCADAuthoritySupportService } from "../approval-support/AfriCADAuthoritySupportService.js";
import { createAfriCADProjectEvidenceRegistry } from "../evidence/AfriCADProjectEvidenceRegistry.js";
import { createAfriCADReconstructionServices } from "../reconstruction/AfriCADReconstructionServices.js";

test("contract enforces lifecycle and records revision-linked delivery", () => {
  const service = createAfriCADProjectContractService();
  service.create({ id: "c1", projectId: "p1", clientId: "client1", scope: ["architectural-review"], milestones: [{ id: "m1", title: "Review" }] });
  assert.throws(() => service.transition("c1", "COMPLETED"), /INVALID_CONTRACT_TRANSITION/);
  service.transition("c1", "PROPOSED");
  service.transition("c1", "ACCEPTED");
  service.transition("c1", "IN_PROGRESS");
  service.updateMilestone("c1", "m1", "COMPLETED");
  service.recordDelivery("c1", { id: "a1", uri: "artifact://report.pdf", revision: "1" });
  assert.equal(service.get("c1").deliverables.length, 1);
});
test("professional assignment requires verified registration and authorised scope", () => {
  const service = createAfriCADProfessionalServices();
  service.register({ id: "pro1", name: "Test Professional", profession: "architect", registrationBody: "ARCON", registrationNumber: "TEST-1", authorisedScopes: ["architectural-review"] });
  assert.throws(() => service.assign({ id: "a1", projectId: "p1", professionalId: "pro1", scope: "architectural-review" }), /PROFESSIONAL_NOT_VERIFIED/);
  service.verify("pro1", { status: "VERIFIED", reviewer: "reviewer1", evidenceReference: "verification-record-1" });
  assert.equal(service.assign({ id: "a1", projectId: "p1", professionalId: "pro1", scope: "architectural-review" }).status, "ASSIGNED");
});
test("authority comments create trackable corrections without granting approval", () => {
  const service = createAfriCADAuthoritySupportService();
  service.createChecklist({ id: "s1", projectId: "p1", jurisdiction: { state: "Oyo" }, requirements: [{ id: "r1", description: "Site plan" }] });
  service.recordAuthorityComment("s1", { id: "comment1", text: "Clarify site boundary" });
  service.updateCorrection("s1", "comment1", "RESOLVED", "response-1");
  assert.equal(service.get("s1").authorityDecision, "NOT_SUBMITTED");
  assert.equal(service.get("s1").corrections[0].status, "RESOLVED");
});
test("reconstruction preparation preserves source evidence and refuses unknown references", () => {
  const evidenceRegistry = createAfriCADProjectEvidenceRegistry();
  evidenceRegistry.register({ id: "e1", projectId: "p1", type: "survey", source: "survey.pdf" });
  const service = createAfriCADReconstructionServices({ evidenceRegistry });
  assert.equal(service.prepareSiteReconstruction({ projectId: "p1", sourceEvidenceIds: ["e1"] }).reconstructionStatus, "NOT_PERFORMED");
  assert.throws(() => service.prepareDrawingReconstruction({ projectId: "p1", sourceEvidenceIds: ["missing"] }), /RECONSTRUCTION_EVIDENCE_NOT_FOUND/);
});
