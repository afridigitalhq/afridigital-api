import ArtifactStorage from "../storage/AfriDebugArtifactStorage.js";


const MAX_UPSTREAM_RESULTS = 50;
const MAX_UPSTREAM_EVIDENCE_CHARS = 24000;
const MAX_UPSTREAM_STRING_CHARS = 2000;
const MAX_UPSTREAM_DEPTH = 6;
const SENSITIVE_EVIDENCE_KEY = /(?:api[_-]?key|secret|token|password|authorization)/i;
const PRIORITY_EVIDENCE_KEYS = new Set([
  "status", "error", "code", "message", "sourceAgentId", "reason", "type"
]);

function sanitizeUpstreamEvidence(value, budget = { remaining: MAX_UPSTREAM_EVIDENCE_CHARS }) {

  function visit(item, depth, key = "") {
    if (SENSITIVE_EVIDENCE_KEY.test(key)) return "[REDACTED]";
    if (budget.remaining <= 0) return "[TRUNCATED]";
    if (depth > MAX_UPSTREAM_DEPTH) return "[MAX_DEPTH]";

    if (typeof item === "string") {
      const redacted = item
        .replace(/(["']?)(api[_-]?key|secret|token|password|authorization)\1(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|`[^`]*`|[^\s,;}\]]+)/gi, '$1$2$1$3"[REDACTED]"')
        .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]");
      const result = redacted.slice(0, Math.min(MAX_UPSTREAM_STRING_CHARS, budget.remaining));
      budget.remaining -= result.length;
      return result.length < redacted.length ? result + "[TRUNCATED]" : result;
    }

    if (item === null || typeof item === "boolean" || typeof item === "number") {
      const result = String(item);
      budget.remaining -= result.length;
      return item;
    }

    if (Array.isArray(item)) {
      const output = [];
      for (const entry of item.slice(0, 50)) {
        if (budget.remaining <= 0) break;
        output.push(visit(entry, depth + 1));
      }
      if (item.length > output.length) output.push("[TRUNCATED]");
      return output;
    }

    if (typeof item === "object") {
      const output = {};
      const entries = Object.entries(item)
        .slice(0, 100)
        .sort(([a], [b]) =>
          Number(PRIORITY_EVIDENCE_KEYS.has(b)) - Number(PRIORITY_EVIDENCE_KEYS.has(a))
        );
      for (const [name, entry] of entries) {
        if (budget.remaining <= 0) break;
        output[name.slice(0, 100)] = visit(entry, depth + 1, name);
      }
      if (Object.keys(item).length > Object.keys(output).length) {
        output._truncated = true;
      }
      return output;
    }

    return String(item);
  }

  try {
    return visit(value, 0);
  } catch {
    return "[UNSERIALIZABLE_EVIDENCE]";
  }
}

export const createAfriDebugEvidenceReportWorker = (artifactStorage = ArtifactStorage) => ({

  execute(input = {}) {

    const intake = input.intake || {};
    const graph = input.graph || {};
    const runtime = input.runtime || {};
    const logs = input.logs || {};
    const knowledge = input.knowledge || {};
    const upstreamEvidenceBudget = { remaining: MAX_UPSTREAM_EVIDENCE_CHARS };
    const acquisition = input.acquisition
      ? sanitizeUpstreamEvidence(input.acquisition, upstreamEvidenceBudget)
      : null;
    const rawDependencyResults = Array.isArray(input.dependencyResults)
      ? input.dependencyResults
      : [];
    const retainedDependencyResultCount = Math.min(rawDependencyResults.length, MAX_UPSTREAM_RESULTS);
    const dependencyResults = rawDependencyResults
      .slice(0, MAX_UPSTREAM_RESULTS)
      .map(item => sanitizeUpstreamEvidence(item, upstreamEvidenceBudget));
    if (rawDependencyResults.length > MAX_UPSTREAM_RESULTS) {
      dependencyResults.push("[TRUNCATED: UPSTREAM RESULT LIMIT]");
    }
    const runtimeObservations = input.runtimeObservations
      ? sanitizeUpstreamEvidence(input.runtimeObservations, upstreamEvidenceBudget)
      : null;

    const findings = [];

    if (input.repositoryAnalysisStatus === "NOT_PERFORMED") {
      findings.push({
        area: "repository_analysis",
        status: "NOT_PERFORMED",
        detail: input.repositoryAnalysisReason || "Repository analysis did not run because repository acquisition or intake failed"
      });
    }

    if (intake.status === "INTAKE_FAILED" || acquisition?.status === "ACQUISITION_FAILED") {
      findings.push({
        area: "repository_intake",
        status: "FAILED",
        error: intake.error || acquisition?.error || "REPOSITORY_INTAKE_FAILED",
        acquisition
      });
    }

    if (intake.status === "INTAKE_COMPLETED") {
      findings.push({
        area: "repository",
        status: "CONFIRMED",
        detail: "Repository intake completed",
        repository: intake.repository || null
      });
    }

    if (graph.status === "GRAPH_COMPLETED") {
      findings.push({
        area: "dependency_graph",
        status: "CONFIRMED",
        detail: "Dependency graph completed",
        files: graph.files ?? 0,
        imports: graph.imports ?? 0,
        localImports: graph.localImports ?? 0,
        externalImports: graph.externalImports ?? 0,
        externalDependencies: graph.externalDependencies || []
      });
    }

    if (runtime.status) {
      findings.push({
        area: "runtime",
        status: runtime.status,
        runtime: runtime.runtime || null,
        checks: runtime.checks || []
      });
    }

    if (logs.status) {
      findings.push({
        area: "logs",
        status: logs.status,
        errors: logs.errors || [],
        warnings: logs.warnings || [],
        stack: logs.stack || null
      });
    }

    if (dependencyResults.length) {
      findings.push({
        area: "upstream_dependencies",
        status: "UNVERIFIED_UPSTREAM",
        provenance: "UPSTREAM_AGENT_RESULTS",
        resultCount: retainedDependencyResultCount,
        sourceAgentIds: [...new Set(
          dependencyResults
            .slice(0, retainedDependencyResultCount)
            .map(item => item && typeof item === "object" ? item.sourceAgentId : null)
            .filter(value => typeof value === "string")
        )],
        results: dependencyResults
      });
    }

    if (runtimeObservations) {
      findings.push({
        area: "upstream_runtime_observations",
        status: "SUPPLIED_UNVERIFIED",
        provenance: "CALLER_SUPPLIED_RUNTIME_OBSERVATIONS",
        observations: runtimeObservations
      });
    }

    const hasKnowledgeEvidence = Boolean(
      input.knowledge &&
      (
        typeof input.knowledge.status === "string" ||
        Array.isArray(input.knowledge.matches) ||
        typeof input.knowledge.confidence === "string"
      )
    );

    if (input.repositoryAnalysisStatus === "NOT_PERFORMED" && !hasKnowledgeEvidence) {
      findings.push({
        area: "knowledge",
        status: "NOT_PERFORMED",
        matches: [],
        confidence: "NONE"
      });
    } else {
      findings.push({
        area: "knowledge",
        status: knowledge.status || "SEARCH_COMPLETED",
        matches: knowledge.matches || [],
        confidence: knowledge.confidence || "NONE"
      });
    }

    if (input.diagnosis) {
      findings.push({
        area: "diagnosis",
        status: input.diagnosis.status || "AVAILABLE",
        diagnosis: input.diagnosis.diagnosis || null,
        rootCause: input.diagnosis.rootCause || null,
        affectedComponents: input.diagnosis.affectedComponents || [],
        failurePath: input.diagnosis.failurePath || [],
        impact: input.diagnosis.impact || null,
        recommendedFix: input.diagnosis.recommendedFix || null,
        confidence: input.diagnosis.confidence || null,
        evidenceReferences: input.diagnosis.evidenceReferences || []
      });
    }

    if (input.patch) {
      findings.push({
        area: "patch",
        status: input.patch.status || "AVAILABLE",
        patch: input.patch
      });
    }

    if (input.verification) {
      findings.push({
        area: "verification",
        status: input.verification.status || "AVAILABLE",
        verification: input.verification
      });
    }

    const report = {
      id:`REPORT-${Date.now()}`,
      investigationId: input.investigationId || null,
      findings,
      evidence: {
        intake,
        acquisition,
        repositoryAnalysisStatus: input.repositoryAnalysisStatus || "NOT_RECORDED",
        repositoryAnalysisReason: input.repositoryAnalysisReason || null,
        graph,
        runtime,
        logs,
        knowledge,
        upstreamDependencyResults: dependencyResults,
        suppliedRuntimeObservations: runtimeObservations,
        diagnosis: input.diagnosis || null,
        patch: input.patch || null,
        verification: input.verification || null
      },
      format:"AfriDebug Evidence Report",
      status:"EVIDENCE_REPORT_READY",
      generatedAt:Date.now()
    };

    artifactStorage.save(
      "reports",
      report.id,
      report
    );

    return report;
  }

});

const AfriDebugEvidenceReportWorker = createAfriDebugEvidenceReportWorker();

export default AfriDebugEvidenceReportWorker;
