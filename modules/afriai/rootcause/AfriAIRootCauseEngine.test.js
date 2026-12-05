import test from "node:test";
import assert from "node:assert/strict";
import { createAfriAIRootCauseEngine } from "./AfriAIRootCauseEngine.js";

test("RootCause uses the shared debugging profile and JSON response mode", async () => {
  let request;
  const engine = createAfriAIRootCauseEngine({
    generationGateway: {
      async generate(value) {
        request = value;
        return {
          provider: "runcrate",
          content: JSON.stringify({
            rootCause: "Missing environment variable",
            confidence: "HIGH",
            riskLevel: "MEDIUM",
            recommendedAction: "Configure the required variable"
          })
        };
      }
    }
  });

  const evidence = { service: "api", error: "Startup failed" };
  const result = await engine.analyze(evidence);

  assert.equal(request.profile, "debugging");
  assert.equal(request.options.responseFormat, "json");
  assert.equal(result.evidence, evidence);
  assert.equal(result.analysis.rootCause, "Missing environment variable");
  assert.equal(result.analysis.confidence, "HIGH");
  assert.equal(result.status, "ROOT_CAUSE_ANALYZED");
});

test("RootCause returns manual-review analysis when gateway generation fails", async () => {
  const engine = createAfriAIRootCauseEngine({
    generationGateway: {
      async generate() { throw new Error("private diagnostic"); }
    }
  });

  const result = await engine.analyze({ error: "Unknown" });
  assert.equal(result.analysis.confidence, "LOW");
  assert.equal(result.analysis.riskLevel, "UNKNOWN");
  assert.equal(result.analysis.recommendedAction, "Review evidence manually");
});

test("RootCause safely handles malformed JSON content", async () => {
  const engine = createAfriAIRootCauseEngine({
    generationGateway: {
      async generate() { return { content: "not valid JSON" }; }
    }
  });

  const result = await engine.analyze({});
  assert.equal(result.analysis.rootCause, "Unable to parse structured diagnosis");
  assert.equal(result.analysis.confidence, "LOW");
});
