export function createAfriCADProjectEvidenceRegistry() {
  const entries = new Map();
  return Object.freeze({
    register(input = {}) {
      if (!input.id || !input.projectId || !input.type || !input.source) throw new Error("EVIDENCE_REQUIRED_FIELDS_MISSING");
      if (entries.has(input.id)) throw new Error("DUPLICATE_EVIDENCE_ID");
      const entry = Object.freeze({
        ...structuredClone(input),
        confidence: Number.isFinite(input.confidence) ? Math.max(0, Math.min(1, input.confidence)) : null,
        verificationStatus: input.verificationStatus || "UNVERIFIED",
        recordedAt: input.recordedAt || new Date().toISOString()
      });
      entries.set(entry.id, entry);
      return entry;
    },
    get(id) { return entries.get(id) || null; },
    list(projectId) { return [...entries.values()].filter(item => !projectId || item.projectId === projectId); }
  });
}
