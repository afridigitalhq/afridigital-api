const DISCIPLINES = ["architecture", "structural", "plumbing", "electrical", "mechanical", "object-library", "integrated"];
export function createAfriCADProjectAssessmentService() {
  return Object.freeze({
    assess({ evidence = [], requiredByDiscipline = {} } = {}) {
      const disciplineReadiness = Object.fromEntries(DISCIPLINES.map(discipline => {
        const required = requiredByDiscipline[discipline] || [];
        const present = required.filter(type => evidence.some(item => item.type === type && item.verificationStatus === "VERIFIED"));
        const missing = required.filter(type => !present.includes(type));
        const status = required.length === 0 ? "REQUIRES_REVIEW" : missing.length === 0 ? "AVAILABLE" : present.length ? "PARTIAL" : "MISSING";
        return [discipline, { status, verifiedEvidenceTypes: present, missingEvidenceTypes: missing }];
      }));
      return { disciplineReadiness, overallStatus: Object.values(disciplineReadiness).some(x => x.status === "MISSING" || x.status === "PARTIAL") ? "INCOMPLETE" : "REQUIRES_REVIEW", automaticApproval: false };
    }
  });
}
