import test from "node:test";
import assert from "node:assert/strict";
import internalCommandPlanRoute from "./internal-command-plan.route.js";

function setup(getRuntime) {
  const handlers = new Map();
  const app = {
    post(path, ...middleware) {
      handlers.set(`POST ${path}`, middleware);
    }
  };
  internalCommandPlanRoute(app, { getRuntime });
  return handlers;
}

function responseHarness() {
  let finish;
  const done = new Promise(resolve => { finish = resolve; });
  return {
    statusCode: 200,
    body: null,
    done,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; finish(); return this; }
  };
}

async function invoke(handlers, req) {
  const stack = handlers.get("POST /api/a2a/internal/command/plan");
  assert.ok(stack, "planning route was not registered");
  const res = responseHarness();
  await stack[1](req, res, () => stack[2](req, res));
  await res.done;
  return res;
}

const token = "a".repeat(40);

function runtimeFor({ principal = { userId: "USER-1" }, plan } = {}) {
  const calls = {};
  const runtime = {
    sessionService: {
      async authenticate(value) {
        calls.token = value;
        return { userId: "SESSION-USER" };
      },
      async verifyPrincipal(value) {
        calls.verified = value;
        return principal;
      }
    },
    authority: {
      async request() { calls.approvalRequested = true; }
    },
    commandRuntime: {
      async plan(objective) {
        calls.objective = objective;
        return plan || {
          service: "AfriAICommand",
          status: "PREVIEW",
          planningMode: "AI_STRUCTURED",
          executionStarted: false,
          requiresApprovalBeforeDelegation: true,
          steps: []
        };
      },
      async executeApproved() {
        calls.executionStarted = true;
        throw new Error("SHOULD_NOT_EXECUTE");
      }
    }
  };
  return { runtime, calls };
}

test("planning route fails closed when approval runtime is unavailable", async () => {
  const handlers = setup(() => {
    throw new Error("NOT_INITIALIZED");
  });
  const res = await invoke(handlers, { headers: {}, body: {} });
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error.code, "AFRI_AGENT_APPROVAL_RUNTIME_NOT_INITIALIZED");
});

test("planning route requires bearer authentication", async () => {
  const { runtime } = runtimeFor();
  const handlers = setup(() => runtime);
  const res = await invoke(handlers, {
    headers: { authorization: "Basic invalid" },
    body: { objective: "Plan an engineering task" }
  });
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error.code, "AFRI_IDENTITY_AUTHENTICATION_REQUIRED");
});

test("planning route invokes only commandRuntime.plan", async () => {
  const { runtime, calls } = runtimeFor();
  const handlers = setup(() => runtime);
  const res = await invoke(handlers, {
    headers: { authorization: `Bearer ${token}` },
    body: { objective: "  Plan an engineering task  " }
  });
  assert.equal(res.statusCode, 200);
  assert.equal(calls.token, token);
  assert.equal(calls.objective, "Plan an engineering task");
  assert.equal(res.body.planningOnly, true);
  assert.equal(res.body.plan.planningMode, "AI_STRUCTURED");
  assert.equal(calls.approvalRequested, undefined);
  assert.equal(calls.executionStarted, undefined);
});

test("planning route rejects invalid objectives without invoking planner", async () => {
  const { runtime, calls } = runtimeFor();
  const handlers = setup(() => runtime);
  const res = await invoke(handlers, {
    headers: { authorization: `Bearer ${token}` },
    body: { objective: " " }
  });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error.code, "AFRIAICOMMAND_OBJECTIVE_INVALID");
  assert.equal(calls.objective, undefined);
});

test("planning route rejects objectives exceeding the input limit", async () => {
  const { runtime, calls } = runtimeFor();
  const handlers = setup(() => runtime);
  const res = await invoke(handlers, {
    headers: { authorization: `Bearer ${token}` },
    body: { objective: "x".repeat(2001) }
  });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error.code, "AFRIAICOMMAND_OBJECTIVE_INVALID");
  assert.equal(calls.objective, undefined);
});

test("planning route rejects an invalid verified principal", async () => {
  const { runtime, calls } = runtimeFor({ principal: null });
  const handlers = setup(() => runtime);
  const res = await invoke(handlers, {
    headers: { authorization: `Bearer ${token}` },
    body: { objective: "Plan an engineering task" }
  });
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error.code, "AFRI_IDENTITY_PRINCIPAL_INVALID");
  assert.equal(calls.objective, undefined);
});
