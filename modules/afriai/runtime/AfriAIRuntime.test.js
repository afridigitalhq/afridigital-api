import test from "node:test";
import assert from "node:assert/strict";
import {AfriAIRuntime} from "./AfriAIRuntime.js";

test("structured planning delegates provider selection to the shared planning profile", async () => {
  let received;
  const runtime = new AfriAIRuntime({
    generationGateway: {
      async generate(request) {
        received = request;
        return {
          ok: true,
          provider: "ollama",
          profile: "planning",
          content: '{"summary":"Build API","steps":[]}'
        };
      }
    }
  });

  const result = await runtime.generateStructuredPlan("Build an API");

  assert.deepEqual(received, {
    prompt: "Build an API",
    profile: "planning"
  });
  assert.deepEqual(result, {
    ok: true,
    provider: "ollama",
    content: '{"summary":"Build API","steps":[]}'
  });
});

test("structured planning maps an unregistered Ollama provider to the existing missing-provider code", async () => {
  const runtime = new AfriAIRuntime({
    generationGateway: {
      async generate() {
        throw new Error("AFRI_LLM_PROVIDER_NOT_REGISTERED");
      }
    }
  });

  assert.deepEqual(await runtime.generateStructuredPlan("Plan"), {
    ok: false,
    code: "AFRIAICOMMAND_OLLAMA_PROVIDER_MISSING"
  });
});

test("structured planning maps an unavailable Ollama provider to the existing unavailable code", async () => {
  const runtime = new AfriAIRuntime({
    generationGateway: {
      async generate() {
        throw new Error("AFRI_LLM_PROVIDER_UNAVAILABLE");
      }
    }
  });

  assert.deepEqual(await runtime.generateStructuredPlan("Plan"), {
    ok: false,
    code: "AFRIAICOMMAND_OLLAMA_UNAVAILABLE"
  });
});

test("structured planning rejects empty gateway content", async () => {
  const runtime = new AfriAIRuntime({
    generationGateway: {
      async generate() {
        return { ok: true, provider: "ollama", content: "  " };
      }
    }
  });

  assert.deepEqual(await runtime.generateStructuredPlan("Plan"), {
    ok: false,
    code: "AFRIAICOMMAND_OLLAMA_EMPTY_RESPONSE"
  });
});

test("structured planning sanitizes unexpected gateway failures", async () => {
  const runtime = new AfriAIRuntime({
    generationGateway: {
      async generate() {
        throw new Error("private provider diagnostic");
      }
    }
  });

  assert.deepEqual(await runtime.generateStructuredPlan("Plan"), {
    ok: false,
    code: "AFRIAICOMMAND_OLLAMA_GENERATION_FAILED"
  });
});


test("structured planning does not force Ollama when another provider is selected", async () => {
  let received;
  const runtime = new AfriAIRuntime({
    generationGateway: {
      async generate(request) {
        received = request;
        return {
          provider: "runcrate",
          content: '{"summary":"Build API","steps":[]}'
        };
      }
    }
  });

  const result = await runtime.generateStructuredPlan("Build an API");

  assert.deepEqual(received, {
    prompt: "Build an API",
    profile: "planning"
  });
  assert.equal(result.ok, true);
  assert.equal(result.provider, "runcrate");
});



test("structured planning forwards an explicit provider override", async () => {
  let received;
  const runtime = new AfriAIRuntime({
    generationGateway: {
      async generate(request) {
        received = request;
        return {
          provider: "runcrate",
          content: '{"summary":"Build API","steps":[]}'
        };
      }
    }
  });

  const result = await runtime.generateStructuredPlan("Build an API", {
    provider: "runcrate"
  });

  assert.deepEqual(received, {
    prompt: "Build an API",
    profile: "planning",
    provider: "runcrate"
  });
  assert.deepEqual(result, {
    ok: true,
    provider: "runcrate",
    content: '{"summary":"Build API","steps":[]}'
  });
});

test("structured planning reports provider-specific errors for an override", async () => {
  const runtime = new AfriAIRuntime({
    generationGateway: {
      async generate() {
        throw new Error("AFRI_LLM_PROVIDER_UNAVAILABLE");
      }
    }
  });

  assert.deepEqual(
    await runtime.generateStructuredPlan("Plan", { provider: "runcrate" }),
    { ok: false, code: "AFRIAICOMMAND_RUNCRATE_UNAVAILABLE" }
  );
});

test("AfriAI conversation uses shared gateway and records selected provider", async () => {
  const runtime = new AfriAIRuntime({
    generationGateway: {
      async generate(request) {
        assert.equal(request.profile, "conversation");
        assert.equal(Object.hasOwn(request, "provider"), false);
        return {
          provider: "runcrate",
          content: "AfriDigital is a digital ecosystem connecting products and opportunities."
        };
      }
    }
  });
  const result = await runtime.ask("What is AfriDigital platform?");
  assert.equal(result.provider, "runcrate");
  assert.equal(result.status, "READY");
  assert.ok(result.trace);
});

test("AfriAI conversation uses grounded knowledge when generation fails", async () => {
  const runtime = new AfriAIRuntime({
    generationGateway: { async generate() { throw new Error("private diagnostic"); } }
  });
  const result = await runtime.ask("What is AfriDigital platform?");
  assert.equal(result.provider, "knowledge");
  assert.equal(result.grounded, true);
  assert.equal(result.status, "READY");
});

test("AfriAI conversation rejects ungrounded generation and falls back to knowledge", async () => {
  const runtime = new AfriAIRuntime({
    generationGateway: {
      async generate() {
        return {
          provider: "runcrate",
          content: "AfriDigital currently supports a banking platform with real-time information."
        };
      }
    }
  });
  const result = await runtime.ask("What is AfriDigital platform?");
  assert.equal(result.provider, "knowledge");
  assert.equal(result.grounded, true);
});

test("AfriAI conversation returns safe status when neither provider can answer", async () => {
  const runtime = new AfriAIRuntime({
    generationGateway: { async generate() { throw new Error("private diagnostic"); } }
  });
  const parsed = JSON.parse(await runtime.ask("Explain photosynthesis."));
  assert.equal(parsed.provider, "runtime");
  assert.equal(parsed.status, "NO_PROVIDER_AVAILABLE");
});

test("raw LLM normalization uses the actual provider", async () => {
  const { default: normalizer } = await import("../response/AfriAIResponseNormalizer.js");
  const result = normalizer.normalize("Generated answer", { provider: "runcrate" });
  assert.equal(result.provider, "runcrate");
  assert.equal(result.reply, "Generated answer");
  assert.deepEqual(result.executionPath, ["LLMRawResponse", "ResponseNormalizer"]);
});
