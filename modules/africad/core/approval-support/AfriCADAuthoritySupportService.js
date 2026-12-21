export function createAfriCADAuthoritySupportService() {
  const submissions = new Map();
  return Object.freeze({
    createChecklist(input = {}) {
      if (!input.id || !input.projectId || !input.jurisdiction || !Array.isArray(input.requirements)) throw new Error("AUTHORITY_CHECKLIST_FIELDS_REQUIRED");
      if (submissions.has(input.id)) throw new Error("DUPLICATE_SUBMISSION_ID");
      const record = { id: input.id, projectId: input.projectId, jurisdiction: structuredClone(input.jurisdiction), authority: input.authority || null, requirements: input.requirements.map(item => ({ id: item.id, description: item.description, status: "UNVERIFIED", evidenceReference: null })), comments: [], corrections: [], authorityDecision: "NOT_SUBMITTED" };
      if (record.requirements.some(item => !item.id || !item.description)) throw new Error("CHECKLIST_REQUIREMENT_INVALID");
      submissions.set(record.id, record);
      return structuredClone(record);
    },
    updateRequirement(id, requirementId, status, evidenceReference = null) {
      const record = submissions.get(id);
      if (!record) throw new Error("SUBMISSION_NOT_FOUND");
      const item = record.requirements.find(value => value.id === requirementId);
      if (!item) throw new Error("REQUIREMENT_NOT_FOUND");
      if (!["UNVERIFIED", "SATISFIED", "MISSING", "NOT_APPLICABLE", "REQUIRES_REVIEW"].includes(status)) throw new Error("INVALID_REQUIREMENT_STATUS");
      item.status = status;
      item.evidenceReference = evidenceReference;
      return structuredClone(record);
    },
    recordAuthorityComment(id, comment = {}) {
      const record = submissions.get(id);
      if (!record) throw new Error("SUBMISSION_NOT_FOUND");
      if (!comment.id || !comment.text) throw new Error("AUTHORITY_COMMENT_REQUIRED");
      record.comments.push({ ...structuredClone(comment), recordedAt: new Date().toISOString() });
      record.corrections.push({ id: comment.id, description: comment.text, status: "OPEN", responseReference: null });
      return structuredClone(record);
    },
    updateCorrection(id, correctionId, status, responseReference = null) {
      const record = submissions.get(id);
      if (!record) throw new Error("SUBMISSION_NOT_FOUND");
      const correction = record.corrections.find(item => item.id === correctionId);
      if (!correction) throw new Error("CORRECTION_NOT_FOUND");
      if (!["OPEN", "IN_PROGRESS", "RESOLVED", "NOT_ACCEPTED"].includes(status)) throw new Error("INVALID_CORRECTION_STATUS");
      correction.status = status;
      correction.responseReference = responseReference;
      return structuredClone(record);
    },
    get(id) { const value = submissions.get(id); return value ? structuredClone(value) : null; }
  });
}
