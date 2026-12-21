export function createAfriCADReconstructionServices({ evidenceRegistry } = {}) {
  if (!evidenceRegistry || typeof evidenceRegistry.list !== "function") throw new Error("EVIDENCE_REGISTRY_REQUIRED");
  function prepare(input = {}) {
    if (!input.projectId || !input.sourceEvidenceIds?.length) throw new Error("RECONSTRUCTION_SOURCE_EVIDENCE_REQUIRED");
    const available = evidenceRegistry.list(input.projectId);
    const sources = input.sourceEvidenceIds.map(id => available.find(item => item.id === id));
    if (sources.some(item => !item)) throw new Error("RECONSTRUCTION_EVIDENCE_NOT_FOUND");
    return Object.freeze({
      projectId: input.projectId,
      sourceEvidenceIds: [...input.sourceEvidenceIds],
      sourceCount: sources.length,
      reconstructionStatus: "NOT_PERFORMED",
      reviewStatus: "REQUIRES_REVIEW",
      limitations: ["Source evidence must be interpreted and validated before model changes.", "Reconstruction must not overwrite the canonical project model."]
    });
  }
  return Object.freeze({
    prepareDrawingReconstruction: prepare,
    prepareSiteReconstruction: prepare,
    prepareModelEvidenceMapping: prepare
  });
}
