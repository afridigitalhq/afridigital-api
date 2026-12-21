export function createAfriCADProfessionalServices() {
  const professionals = new Map();
  const assignments = new Map();
  return Object.freeze({
    register(input = {}) {
      if (!input.id || !input.name || !input.profession || !input.registrationBody || !input.registrationNumber) throw new Error("PROFESSIONAL_FIELDS_REQUIRED");
      if (professionals.has(input.id)) throw new Error("DUPLICATE_PROFESSIONAL_ID");
      const record = { ...structuredClone(input), verificationStatus: "PENDING", verifiedAt: null, verifiedBy: null };
      professionals.set(input.id, record);
      return structuredClone(record);
    },
    verify(id, decision = {}) {
      const person = professionals.get(id);
      if (!person) throw new Error("PROFESSIONAL_NOT_FOUND");
      if (!decision.reviewer || !decision.evidenceReference) throw new Error("VERIFICATION_EVIDENCE_REQUIRED");
      if (!["VERIFIED", "REJECTED", "REQUIRES_REVIEW"].includes(decision.status)) throw new Error("INVALID_VERIFICATION_STATUS");
      person.verificationStatus = decision.status;
      person.verifiedAt = new Date().toISOString();
      person.verifiedBy = decision.reviewer;
      person.verificationEvidenceReference = decision.evidenceReference;
      return structuredClone(person);
    },
    assign(input = {}) {
      const person = professionals.get(input.professionalId);
      if (!person) throw new Error("PROFESSIONAL_NOT_FOUND");
      if (person.verificationStatus !== "VERIFIED") throw new Error("PROFESSIONAL_NOT_VERIFIED");
      if (!input.id || !input.projectId || !input.scope || !Array.isArray(person.authorisedScopes) || !person.authorisedScopes.includes(input.scope)) throw new Error("ASSIGNMENT_SCOPE_NOT_AUTHORISED");
      if (assignments.has(input.id)) throw new Error("DUPLICATE_ASSIGNMENT_ID");
      const assignment = { id: input.id, projectId: input.projectId, professionalId: input.professionalId, scope: input.scope, status: "ASSIGNED", assignedAt: new Date().toISOString() };
      assignments.set(input.id, assignment);
      return structuredClone(assignment);
    },
    recordReview(id, review = {}) {
      const assignment = assignments.get(id);
      if (!assignment) throw new Error("ASSIGNMENT_NOT_FOUND");
      if (!review.reviewer || !review.outcome || !review.evidenceReference) throw new Error("REVIEW_EVIDENCE_REQUIRED");
      assignment.review = structuredClone(review);
      assignment.status = "REVIEW_RECORDED";
      return structuredClone(assignment);
    },
    getProfessional(id) { const value = professionals.get(id); return value ? structuredClone(value) : null; }
  });
}
