import test from "node:test";
import assert from "node:assert/strict";
import { createOllamaBuilderAdapter } from "./OllamaBuilderAdapter.js";

function intelligenceStub() {
  return {
    analyze(input) {
      assert.equal(input.type, "UI");
      return {
        previousBuilds: ["mobile dashboard"],
        recommendations: ["responsive layout"]
      };
    }
  };
}

test("AfriBuild uses shared design gateway and preserves generated output contract", async () => {
  let request;
  const adapter = createOllamaBuilderAdapter({
    buildIntelligence: intelligenceStub(),
    generationGateway: {
      async generate(value) {
        request = value;
        return { provider: "runcrate", content: "Application structure and components" };
      }
    }
  });

  const result = await adapter.generate({
    type: "web_app",
    prompt: "Build a project dashboard"
  });

  assert.equal(request.profile, "design");
  assert.match(request.prompt, /Build a project dashboard/);
  assert.match(request.prompt, /Previous successful builds/);
  assert.equal(result.provider, "AfriDigital");
  assert.equal(result.engine, "AfriBuild");
  assert.equal(result.status, "GENERATED");
  assert.equal(result.output, "Application structure and components");
});

test("AfriBuild returns a sanitized failure when the shared gateway fails", async () => {
  const adapter = createOllamaBuilderAdapter({
    buildIntelligence: intelligenceStub(),
    generationGateway: {
      async generate() { throw new Error("private provider diagnostic"); }
    }
  });

  const result = await adapter.generate({ prompt: "Build an app" });
  assert.equal(result.provider, "ollama-builder");
  assert.equal(result.status, "FAILED");
  assert.equal(result.reason, "LLM_GENERATION_FAILED");
  assert.equal(JSON.stringify(result).includes("private provider diagnostic"), false);
});

test("AfriBuild rejects empty gateway content", async () => {
  const adapter = createOllamaBuilderAdapter({
    buildIntelligence: intelligenceStub(),
    generationGateway: {
      async generate() { return { content: "  " }; }
    }
  });

  const result = await adapter.generate({});
  assert.equal(result.status, "FAILED");
  assert.equal(result.reason, "LLM_EMPTY_RESPONSE");
});
