import test from "node:test";
import assert from "node:assert/strict";
import { createAfriAIInvestigator } from "./AfriAIInvestigator.js";

function dependencies({ supported = true } = {}) {
  const calls = { planned: 0, generated: null };
  return {
    calls,
    evidenceEnricher: {
      enrich(evidence) { return { ...evidence, enriched: true }; }
    },
    diagnosisContract: {
      create(value) { return value; },
      validate() { return { valid: true }; }
    },
    evidenceGuard: {
      evaluate(evidence, diagnosis) {
        return { supported, evidenceChecked: evidence.enriched === true };
      }
    },
    remediationPlanner: {
      plan(input) {
        calls.planned++;
        return { status: "PLANNED", input };
      }
    }
  };
}

test("Investigator uses shared debugging gateway inside resilience wrapper", async () => {
  const deps = dependencies();
  let resilienceTask;
  const engine = createAfriAIInvestigator({
    ...deps,
    generationGateway: {
      async generate(request) {
        deps.calls.generated = request;
        return { provider: "runcrate", content: "Observed root cause: missing configuration." };
      }
    },
    providerResilience: {
      async execute(task, handler) {
        resilienceTask = task;
        try {
          return { status: "PROVIDER_SUCCESS", result: await handler(task) };
        } catch (error) {
          return { status: "PROVIDER_UNAVAILABLE", error: error.message };
        }
      }
    }
  });

  const result = await engine.investigate({ service: "api" });
  assert.equal(deps.calls.generated.profile, "debugging");
  assert.equal(resilienceTask.enriched, true);
  assert.equal(result.analysis, "Observed root cause: missing configuration.");
  assert.equal(result.status, "ANALYZED");
  assert.equal(result.diagnosisValidation.valid, true);
  assert.equal(result.remediation.status, "PLANNED");
  assert.equal(deps.calls.planned, 1);
});

test("Investigator preserves pending state when gateway generation fails", async () => {
  const deps = dependencies({ supported: false });
  const engine = createAfriAIInvestigator({
    ...deps,
    generationGateway: {
      async generate() { throw new Error("private provider diagnostic"); }
    },
    providerResilience: {
      async execute(task, handler) {
        try {
          return { status: "PROVIDER_SUCCESS", result: await handler(task) };
        } catch (error) {
          return {
            status: "PROVIDER_UNAVAILABLE",
            error: error.message,
            recommendation: "Preserve evidence and retry provider connection"
          };
        }
      }
    }
  });

  const evidence = { service: "api", error: "startup failure" };
  const result = await engine.investigate(evidence);
  assert.equal(result.status, "PENDING");
  assert.match(result.analysis, /Evidence preserved/);
  assert.equal(result.diagnosis.severity, "HIGH");
  assert.equal(result.remediation.status, "REMEDIATION_BLOCKED");
  assert.equal(deps.calls.planned, 0);
});

test("Investigator blocks remediation when evidence guard rejects diagnosis", async () => {
  const deps = dependencies({ supported: false });
  const engine = createAfriAIInvestigator({
    ...deps,
    generationGateway: {
      async generate() { return { content: "Possible configuration issue." }; }
    },
    providerResilience: {
      async execute(task, handler) {
        return { status: "PROVIDER_SUCCESS", result: await handler(task) };
      }
    }
  });

  const result = await engine.investigate({ service: "api" });
  assert.equal(result.status, "ANALYZED");
  assert.equal(result.evidenceGuard.supported, false);
  assert.equal(result.remediation.status, "REMEDIATION_BLOCKED");
  assert.equal(result.remediation.remediation, null);
  assert.equal(deps.calls.planned, 0);
});

test("Investigator treats empty gateway content as provider failure", async () => {
  const deps = dependencies({ supported: false });
  const engine = createAfriAIInvestigator({
    ...deps,
    generationGateway: {
      async generate() { return { content: "   " }; }
    },
    providerResilience: {
      async execute(task, handler) {
        try {
          return { status: "PROVIDER_SUCCESS", result: await handler(task) };
        } catch (error) {
          return { status: "PROVIDER_UNAVAILABLE", error: error.message };
        }
      }
    }
  });

  const result = await engine.investigate({});
  assert.equal(result.status, "PENDING");
  assert.match(result.analysis, /Evidence preserved/);
});
