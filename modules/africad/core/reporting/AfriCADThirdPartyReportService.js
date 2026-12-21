export function createAfriCADThirdPartyReportService({ reportEngine } = {}) {
  if (!reportEngine || typeof reportEngine.generate !== "function") throw new Error("REPORT_ENGINE_REQUIRED");
  return Object.freeze({
    generate({ model, discipline, evidence = [], assessment, ...options } = {}) {
      if (!model || !discipline) throw new Error("MODEL_AND_DISCIPLINE_REQUIRED");
      const evidenceSection = {
        id: "third-party-evidence-readiness",
        title: "Third-party design evidence and limitations",
        status: "UNVERIFIED",
        results: evidence.map(item => ({ evidenceId: item.id, type: item.type, verificationStatus: item.verificationStatus || "UNVERIFIED", source: item.source })),
        warnings: ["Automated analysis is not professional certification or statutory approval."]
      };
      const readinessSection = {
        id: "discipline-readiness",
        title: "Discipline readiness",
        status: "UNVERIFIED",
        results: Object.entries(assessment?.disciplineReadiness || {}).map(([discipline, readiness]) => ({ discipline, ...readiness })),
        warnings: ["Missing or unverified evidence must be resolved before discipline-specific conclusions."]
      };
      return reportEngine.generate({
        model, discipline, ...options,
        additionalSections: [...(options.additionalSections || []), evidenceSection, readinessSection]
      });
    }
  });
}
