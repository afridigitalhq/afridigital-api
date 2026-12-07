import test from "node:test";
import assert from "node:assert/strict";
import { createAfriDebugExecutionGate } from "./AfriDebugExecutionGate.js";

function fixture(approval, auditOptions = {}) {
  const calls = [];
  const saved = [];
  const events = [];
  const auditRecord = approval ? {
    ledgerId: approval.approvalAuditLedgerId,
    hash: approval.approvalAuditHash,
    event: {
      type: "HUMAN_APPROVAL_GRANTED",
      approvalId: approval.approvalId
    }
  } : null;

  const queue = {
    get: () => approval ? { ...approval } : null,
    list: () => approval ? [{ ...approval }] : []
  };

  const bridge = {
    execute(input) {
      calls.push(input);
      return { status: "completed", executionId: "EXEC-1" };
    }
  };

  const ledger = {
    record: event => events.push(event),
    verify: () => ({ verified: auditOptions.verified !== false }),
    history: () => auditOptions.missingAudit ? [] : (auditRecord ? [auditRecord] : [])
  };

  const gate = createAfriDebugExecutionGate({
    queue,
    bridge,
    ledger,
    artifactStorage: { save: (...args) => saved.push(args) }
  });

  return { gate, calls, saved, events };
}

const approved = {
  approvalId: "APPROVAL-1",
  planId: "PATCH-1",
  patchId: "PATCH-1",
  incidentId: "INV-1",
  action: "repair",
  subjectType: "repair",
  approvalRequired: true,
  status: "APPROVED",
  approved: true,
  approvalAuditLedgerId: "LEDGER-1",
  approvalAuditHash: "SHA256-1"
};

const validInput = {
  approvalId: "APPROVAL-1",
  planId: "PATCH-1",
  patchId: "PATCH-1",
  incidentId: "INV-1"
};

test("execution gate blocks missing approvals", () => {
  const f = fixture(null);
  const result = f.gate.execute(validInput);

  assert.notEqual(result.status, "executed");
  assert.equal(f.calls.length, 0);
});

test("execution gate requires both approved status and approved flag", () => {
  for (const approval of [
    { ...approved, approved: false },
    { ...approved, approved: undefined },
    { ...approved, status: "PENDING", approved: true }
  ]) {
    const f = fixture(approval);
    f.gate.execute(validInput);
    assert.equal(f.calls.length, 0);
  }
});

test("execution gate rejects plan, incident, and patch scope mismatches", () => {
  const inputs = [
    { ...validInput, planId: "PATCH-OTHER" },
    { ...validInput, incidentId: "INV-OTHER" },
    { ...validInput, patchId: "PATCH-OTHER" }
  ];

  for (const input of inputs) {
    const f = fixture(approved);
    f.gate.execute(input);
    assert.equal(f.calls.length, 0);
  }
});

test("execution gate requires complete execution scope", () => {
  for (const input of [
    { ...validInput, incidentId: undefined },
    { ...validInput, planId: undefined },
    { ...validInput, approvalId: undefined }
  ]) {
    const f = fixture(approved);
    f.gate.execute(input);
    assert.equal(f.calls.length, 0);
  }
});

test("execution gate rejects non-repair and non-required approvals", () => {
  for (const approval of [
    { ...approved, action: "inspect" },
    { ...approved, subjectType: "other" },
    { ...approved, approvalRequired: false }
  ]) {
    const f = fixture(approval);
    f.gate.execute(validInput);
    assert.equal(f.calls.length, 0);
  }
});

test("execution gate rejects missing or unverifiable approval audit evidence", () => {
  for (const options of [
    { missingAudit: true },
    { verified: false }
  ]) {
    const f = fixture(approved, options);
    f.gate.execute(validInput);
    assert.equal(f.calls.length, 0);
  }
});

test("execution gate delegates only an exact audited repair approval", () => {
  const f = fixture(approved);
  const result = f.gate.execute(validInput);

  assert.equal(result.status, "executed");
  assert.equal(f.calls.length, 1);
  assert.equal(f.saved.length, 1);
  assert.equal(f.events.length, 1);
});
