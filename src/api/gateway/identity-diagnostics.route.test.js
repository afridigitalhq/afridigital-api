import test from "node:test";
import assert from "node:assert/strict";
import identityDiagnosticsRoute from "./identity-diagnostics.route.js";

const secret = "d".repeat(64);

function setup({ runtime, configuredSecret = secret, getIdentityRuntime } = {}) {
  const handlers = new Map();
  const app = {
    get(path, handler) {
      handlers.set(path, handler);
    }
  };
  identityDiagnosticsRoute(app, {
    getIdentityRuntime: getIdentityRuntime || (() => runtime),
    getDiagnosticsSecret: () => configuredSecret
  });
  return handlers;
}

async function invoke(handler, suppliedSecret = secret) {
  const response = {
    statusCode: null,
    payload: null,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; }
  };
  await handler({
    headers: { "x-afri-diagnostics-secret": suppliedSecret },
    get(name) { return this.headers[name.toLowerCase()]; }
  }, response);
  return response;
}

test("hides diagnostic endpoint when secret is invalid without accessing identity runtime", async () => {
  let accessed = false;
  const handlers = setup({
    getIdentityRuntime() {
      accessed = true;
      throw new Error("must not be called");
    }
  });
  const response = await invoke(
    handlers.get("/api/identity/internal-admin-diagnostic"),
    "wrong-secret"
  );
  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.payload, { error: "NOT_FOUND" });
  assert.equal(accessed, false);
});

test("returns safe production admin diagnostics without password material", async () => {
  const passwordHash = "scrypt$16384$8$1$" + "a".repeat(32) + "$" + "b".repeat(128);
  const runtime = {
    repository: {
      pool: { async query() { return { rows: [{ database_name: "afridigital_core" }] }; } },
      async findUserByEmail(email) {
        assert.equal(email, "afridigitalhq@gmail.com");
        return { userId: "PRIVATE-ID", status: "ACTIVE", passwordHash };
      },
      async listUserRoles(userId) {
        assert.equal(userId, "PRIVATE-ID");
        return ["AFRIAI_DIAGNOSTICS_ADMIN"];
      }
    }
  };
  const handlers = setup({ runtime });
  const response = await invoke(
    handlers.get("/api/identity/internal-admin-diagnostic")
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.payload, {
    databaseName: "afridigital_core",
    adminExists: true,
    accountStatus: "ACTIVE",
    diagnosticsAdminRole: true,
    expectedScryptFormat: true
  });
  assert.equal(response.headers["Cache-Control"], "no-store");
  assert.equal(JSON.stringify(response.payload).includes(passwordHash), false);
  assert.equal(JSON.stringify(response.payload).includes("PRIVATE-ID"), false);
});

test("reports a missing administrator without exposing internal identifiers", async () => {
  const runtime = {
    repository: {
      pool: { async query() { return { rows: [{ database_name: "other_database" }] }; } },
      async findUserByEmail() { return null; },
      async listUserRoles() { throw new Error("must not be called"); }
    }
  };
  const handlers = setup({ runtime });
  const response = await invoke(
    handlers.get("/api/identity/internal-admin-diagnostic")
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.payload, {
    databaseName: "other_database",
    adminExists: false,
    accountStatus: "MISSING",
    diagnosticsAdminRole: false,
    expectedScryptFormat: false
  });
});

test("rejects a configured diagnostic secret shorter than 43 characters", async () => {
  let accessed = false;
  const handlers = setup({
    configuredSecret: "short",
    getIdentityRuntime() {
      accessed = true;
      return {};
    }
  });
  const response = await invoke(
    handlers.get("/api/identity/internal-admin-diagnostic"),
    "short"
  );
  assert.equal(response.statusCode, 404);
  assert.equal(accessed, false);
});
