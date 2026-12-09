import test from "node:test";
import assert from "node:assert/strict";
import { createAfriDebugEvidenceReportWorker } from "./AfriDebugEvidenceReportWorker.js";

function createWorker() {
  const saved = [];
  const worker = createAfriDebugEvidenceReportWorker({
    save(type, id, report) { saved.push({ type, id, report }); }
  });
  return { worker, saved };
}

test("acquisition failure report preserves upstream evidence and marks analysis not performed", () => {
  const { worker, saved } = createWorker();
  const dependencyResults = [{ sourceAgentId: "AGENT-A", status: "FAILED" }];
  const runtimeObservations = { errors: ["service unavailable"] };
  const report = worker.execute({
    investigationId: "INV-ACQUISITION-FAILURE",
    acquisition: { status: "ACQUISITION_FAILED", error: "REMOTE_REPOSITORY_UNAVAILABLE" },
    dependencyResults,
    runtimeObservations,
    repositoryAnalysisStatus: "NOT_PERFORMED",
    repositoryAnalysisReason: "Repository acquisition failed"
  });
  assert.equal(report.evidence.repositoryAnalysisStatus, "NOT_PERFORMED");
  assert.equal(report.evidence.acquisition.status, "ACQUISITION_FAILED");
  assert.deepEqual(report.evidence.upstreamDependencyResults, dependencyResults);
  assert.deepEqual(report.evidence.suppliedRuntimeObservations, runtimeObservations);
  assert.equal(report.findings.find(x => x.area === "repository_intake")?.status, "FAILED");
  assert.equal(report.findings.find(x => x.area === "repository_analysis")?.status, "NOT_PERFORMED");
  assert.equal(report.findings.find(x => x.area === "knowledge")?.status, "NOT_PERFORMED");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].type, "reports");
  assert.equal(saved[0].id, report.id);
});

test("intake failure report preserves acquisition and does not claim knowledge search completed", () => {
  const { worker } = createWorker();
  const acquisition = { status: "ACQUISITION_COMPLETED", acquired: true };
  const intake = { status: "INTAKE_FAILED", error: "REPOSITORY_PATH_INVALID" };
  const report = worker.execute({
    investigationId: "INV-INTAKE-FAILURE",
    acquisition,
    intake,
    repositoryAnalysisStatus: "NOT_PERFORMED",
    repositoryAnalysisReason: "Repository intake failed"
  });
  assert.deepEqual(report.evidence.acquisition, acquisition);
  assert.deepEqual(report.evidence.intake, intake);
  assert.equal(report.findings.find(x => x.area === "repository_intake")?.error, intake.error);
  assert.equal(report.findings.find(x => x.area === "repository_analysis")?.detail, "Repository intake failed");
  assert.equal(report.findings.find(x => x.area === "knowledge")?.status, "NOT_PERFORMED");
});

test("empty knowledge placeholder does not claim a search was completed after intake failure", () => {
  const { worker } = createWorker();
  const report = worker.execute({
    intake: { status: "INTAKE_FAILED", error: "REPOSITORY_PATH_INVALID" },
    repositoryAnalysisStatus: "NOT_PERFORMED",
    knowledge: {}
  });
  assert.equal(report.findings.find(x => x.area === "knowledge")?.status, "NOT_PERFORMED");
});

test("completed knowledge evidence retains its actual status", () => {
  const { worker } = createWorker();
  const report = worker.execute({
    knowledge: { status: "SEARCH_COMPLETED", matches: [], confidence: "LOW" }
  });
  assert.equal(report.findings.find(x => x.area === "knowledge")?.status, "SEARCH_COMPLETED");
});


test("upstream report evidence is redacted and bounded before persistence", () => {
  const { worker, saved } = createWorker();
  const dependencyResults = [{
    sourceAgentId: "AGENT-A",
    token: "private-token-value",
    message: 'API_KEY="embedded-secret-value" Bearer abc.def.ghi'
  }];
  const runtimeObservations = {
    password: "private-password-value",
    nested: { authorization: "private-auth-value" }
  };

  const report = worker.execute({
    dependencyResults,
    runtimeObservations
  });

  const persisted = JSON.stringify(saved[0].report);
  for (const secret of [
    "private-token-value",
    "embedded-secret-value",
    "abc.def.ghi",
    "private-password-value",
    "private-auth-value"
  ]) {
    assert.ok(!persisted.includes(secret), `Sensitive value persisted: ${secret}`);
  }
  assert.equal(report.evidence.upstreamDependencyResults[0].token, "[REDACTED]");
  assert.equal(report.evidence.suppliedRuntimeObservations.password, "[REDACTED]");
});

test("upstream report evidence limits dependency result count", () => {
  const { worker } = createWorker();
  const dependencyResults = Array.from({ length: 60 }, (_, index) => ({
    sourceAgentId: `AGENT-${index}`
  }));
  const report = worker.execute({ dependencyResults });
  assert.equal(report.evidence.upstreamDependencyResults.length, 51);
  assert.equal(report.evidence.upstreamDependencyResults[50], "[TRUNCATED: UPSTREAM RESULT LIMIT]");
  assert.equal(report.findings.find(x => x.area === "upstream_dependencies")?.resultCount, 50);
});

test("upstream report evidence bounds oversized strings and nested structures", () => {
  const { worker } = createWorker();
  const report = worker.execute({
    runtimeObservations: {
      huge: "x".repeat(50000),
      nested: { a: { b: { c: { d: { e: { f: { g: "too-deep" } } } } } } }
    }
  });
  const evidence = JSON.stringify(report.evidence.suppliedRuntimeObservations);
  assert.ok(evidence.length < 30000);
  assert.ok(evidence.includes("[TRUNCATED]") || evidence.includes("[MAX_DEPTH]"));
});


test("shared upstream evidence budget truncates later dependency and runtime data", () => {
  const { worker } = createWorker();
  const report = worker.execute({
    acquisition: { payload: Array(8).fill("a".repeat(2000)) },
    dependencyResults: Array(8).fill("b".repeat(2000)),
    runtimeObservations: { detail: "runtime-after-budget" }
  });

  assert.equal(report.evidence.acquisition.payload.length, 8);
  assert.equal(report.evidence.upstreamDependencyResults.length, 8);
  assert.deepEqual(
    report.evidence.upstreamDependencyResults.slice(0, 4),
    Array(4).fill("b".repeat(2000))
  );
  assert.deepEqual(
    report.evidence.upstreamDependencyResults.slice(4),
    Array(4).fill("[TRUNCATED]")
  );
  assert.equal(report.evidence.suppliedRuntimeObservations, "[TRUNCATED]");
  assert.equal(
    report.findings.find(x => x.area === "upstream_dependencies")?.resultCount,
    8
  );
});

test("acquisition failure metadata survives an exhausted evidence budget", () => {
  const { worker } = createWorker();
  const report = worker.execute({
    acquisition: {
      payload: Array(13).fill("a".repeat(2000)),
      status: "ACQUISITION_FAILED",
      error: "REMOTE_REPOSITORY_UNAVAILABLE"
    },
    repositoryAnalysisStatus: "NOT_PERFORMED"
  });

  assert.equal(report.evidence.acquisition.status, "ACQUISITION_FAILED");
  assert.equal(report.evidence.acquisition.error, "REMOTE_REPOSITORY_UNAVAILABLE");
  assert.equal(
    report.findings.find(x => x.area === "repository_intake")?.status,
    "FAILED"
  );
});

test("acquisition evidence is redacted before findings and persistence", () => {
  const { worker, saved } = createWorker();
  const report = worker.execute({
    acquisition: {
      status: "ACQUISITION_FAILED",
      error: "REMOTE_REPOSITORY_UNAVAILABLE",
      apiKey: "acquisition-private-key"
    }
  });

  const persisted = JSON.stringify(saved[0].report);
  assert.ok(!persisted.includes("acquisition-private-key"));
  assert.equal(report.evidence.acquisition.apiKey, "[REDACTED]");
  assert.equal(
    report.findings.find(x => x.area === "repository_intake")?.acquisition.apiKey,
    "[REDACTED]"
  );
});
