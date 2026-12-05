import test from "node:test";
import assert from "node:assert/strict";
import runcrateTestRoute from "./runcrate-test.route.js";
import { OLLAMA_DIAGNOSTICS_ROLE } from "./ollama-diagnostics-auth.js";

const token = "a".repeat(40);

function responseHarness() {
  let finish;
  const done = new Promise(resolve => { finish = resolve; });
  return {
    statusCode: 200,
    body: null,
    headers: {},
    done,
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    json(body) { this.body = body; finish(); return this; }
  };
}

function runtimeFor(roles = [], verified = true) {
  const sessionService = {
    async authenticate(value) {
      return value === token ? { userId: "AUTHENTICATED-USER" } : null;
    },
    async verifyPrincipal() {
      return verified ? { userId: "USER-1", roles: [...roles] } : null;
    }
  };
  return { sessionService };
}

function setup(getIdentityRuntime, generationGateway, timeoutMs) {
  const routes = new Map();
  runcrateTestRoute({
    get(path, ...handlers) { routes.set(path, handlers); }
  }, { getIdentityRuntime, generationGateway, timeoutMs });
  return routes.get("/api/afriai/runcrate-test");
}

async function invoke(stack, headers = { authorization: "Bearer " + token }) {
  const res = responseHarness();
  const req = { headers };
  const next = () => {
    Promise.resolve(stack[1](req, res)).catch(() => {
      if (!res.body) res.status(500).json({ error: "TEST_HANDLER_ERROR" });
    });
  };
  Promise.resolve(stack[0](req, res, next)).catch(() => {
    if (!res.body) res.status(500).json({ error: "TEST_MIDDLEWARE_ERROR" });
  });
  await res.done;
  return res;
}

test("Runcrate diagnostic fails closed when identity runtime is unavailable", async () => {
  let calls = 0;
  const stack = setup(
    () => { throw new Error("NOT_INITIALIZED"); },
    { async generate() { calls++; return { ok: true, content: "unexpected" }; } }
  );
  const res = await invoke(stack);
  assert.equal(res.statusCode, 503);
  assert.equal(calls, 0);
});

test("Runcrate diagnostic rejects missing authentication", async () => {
  const runtime = runtimeFor([OLLAMA_DIAGNOSTICS_ROLE]);
  let calls = 0;
  const stack = setup(
    () => runtime,
    { async generate() { calls++; return { ok: true, content: "unexpected" }; } }
  );
  const res = await invoke(stack, {});
  assert.equal(res.statusCode, 401);
  assert.equal(calls, 0);
});

test("ordinary users cannot trigger Runcrate inference", async () => {
  const runtime = runtimeFor(["USER", "AGENT_APPROVER"]);
  let calls = 0;
  const stack = setup(
    () => runtime,
    { async generate() { calls++; return { ok: true, content: "unexpected" }; } }
  );
  const res = await invoke(stack);
  assert.equal(res.statusCode, 403);
  assert.equal(calls, 0);
});

test("authorized diagnostic explicitly selects Runcrate through the shared gateway", async () => {
  const runtime = runtimeFor([OLLAMA_DIAGNOSTICS_ROLE]);
  let received;
  const stack = setup(
    () => runtime,
    { async generate(request) {
      received = request;
      return {
        ok: true,
        provider: "runcrate",
        model: "test-model",
        content: "AfriCommerce helps businesses trade online."
      };
    } }
  );
  const res = await invoke(stack);
  assert.equal(res.statusCode, 200);
  assert.equal(received.provider, "runcrate");
  assert.equal(received.profile, "conversation");
  assert.equal(received.prompt, "Explain AfriCommerce in one sentence.");
  assert.equal(received.options.maxOutputTokens, 512);
  assert.equal(res.body.provider, "runcrate");
  assert.equal(res.body.status, "SUCCESS");
  assert.equal(res.body.model, "test-model");
  assert.match(res.body.result, /AfriCommerce/);
  assert.equal(res.headers["Cache-Control"], "no-store");
});

test("Runcrate diagnostic bounds returned content", async () => {
  const runtime = runtimeFor([OLLAMA_DIAGNOSTICS_ROLE]);
  const stack = setup(
    () => runtime,
    { async generate() {
      return { ok: true, model: "test-model", content: "x".repeat(2500) };
    } }
  );
  const res = await invoke(stack);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.result.length, 2000);
});

test("Runcrate failures never expose internal exception messages", async () => {
  const runtime = runtimeFor([OLLAMA_DIAGNOSTICS_ROLE]);
  const stack = setup(
    () => runtime,
    { async generate() { throw new Error("private upstream credential detail"); } }
  );
  const res = await invoke(stack);
  assert.equal(res.statusCode, 502);
  assert.equal(res.body.error, "RUNCRATE_DIAGNOSTIC_FAILED");
  assert.equal(JSON.stringify(res.body).includes("private upstream"), false);
});

test("Runcrate diagnostic exposes only allowlisted provider error codes", async () => {
  const runtime = runtimeFor([OLLAMA_DIAGNOSTICS_ROLE]);
  const safeCodes = [
    "AFRI_RUNCRATE_API_KEY_MISSING",
    "AFRI_RUNCRATE_AUTH_FAILED",
    "AFRI_RUNCRATE_PROMPT_TOO_LARGE",
    "AFRI_RUNCRATE_RATE_LIMITED",
    "AFRI_RUNCRATE_OVERLOADED",
    "AFRI_RUNCRATE_UPSTREAM_ERROR",
    "AFRI_RUNCRATE_TIMEOUT",
    "AFRI_RUNCRATE_REQUEST_FAILED",
    "AFRI_RUNCRATE_NO_CHOICES",
    "AFRI_RUNCRATE_MISSING_MESSAGE",
    "AFRI_RUNCRATE_MISSING_CONTENT",
    "AFRI_RUNCRATE_INVALID_CONTENT",
    "AFRI_RUNCRATE_EMPTY_CONTENT",
    "AFRI_RUNCRATE_FINISHED_WITHOUT_TEXT"
  ];

  for (const code of safeCodes) {
    const stack = setup(
      () => runtime,
      { async generate() { throw new Error(code); } }
    );
    const res = await invoke(stack);
    assert.equal(res.statusCode, 502, code);
    assert.equal(res.body.error, code, code);
  }
});

test("Runcrate diagnostic enforces its execution timeout", async () => {
  const runtime = runtimeFor([OLLAMA_DIAGNOSTICS_ROLE]);
  const stack = setup(
    () => runtime,
    { generate() { return new Promise(() => {}); } },
    5
  );
  const res = await invoke(stack);
  assert.equal(res.statusCode, 504);
  assert.equal(res.body.error, "RUNCRATE_DIAGNOSTIC_TIMEOUT");
});

test("Runcrate diagnostic rejects empty gateway responses", async () => {
  const runtime = runtimeFor([OLLAMA_DIAGNOSTICS_ROLE]);
  const stack = setup(
    () => runtime,
    { async generate() { return { ok: true, content: "   " }; } }
  );
  const res = await invoke(stack);
  assert.equal(res.statusCode, 502);
  assert.equal(res.body.status, "EMPTY_RESPONSE");
});
