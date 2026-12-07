import test from "node:test";
import assert from "node:assert/strict";
import { createAfriDebugRepairApprovalQueue } from "./AfriDebugRepairApprovalQueue.js";

function fixture() {
  const records = new Map();
  const events = [];
  const auditRecords = [];
  const state = { failSaves: false, failAuditType: null };

  const storage = {
    get(type, id) {
      return records.get(`${type}/${id}`) ?? null;
    },
    save(type, id, value) {
      if (state.failSaves) throw new Error("simulated storage failure");
      records.set(`${type}/${id}`, structuredClone(value));
      return value;
    }
  };

  const ledger = {
    record(event) {
      if (state.failAuditType === event.type) {
        throw new Error("simulated audit failure");
      }
      events.push(event);
      const record = {
        ledgerId: `LEDGER-${auditRecords.length + 1}`,
        hash: `SHA256-${auditRecords.length + 1}`,
        event
      };
      auditRecords.push(record);
      return record;
    },
    verify() {
      return { verified: true, records: auditRecords.length };
    },
    history() {
      return auditRecords;
    }
  };

  return {
    records,
    events,
    state,
    create: () => createAfriDebugRepairApprovalQueue({
      artifactStorage: storage,
      ledger
    })
  };
}

test("queue restores pending and approved approvals after restart", () => {
  const f = fixture();
  const first = f.create();
  const pending = first.submit({ planId: "PATCH-1", incidentId: "INV-1" });
  assert.equal(first.approve(pending.approvalId).success, true);

  const restarted = f.create();
  assert.equal(restarted.get(pending.approvalId).status, "APPROVED");
  assert.equal(restarted.get(pending.approvalId).approved, true);
  assert.equal(restarted.list().length, 1);
});

test("queue restores a pending approval and allows one decision", () => {
  const f = fixture();
  const first = f.create();
  const pending = first.submit({ planId: "PATCH-2", incidentId: "INV-2" });

  const restarted = f.create();
  const result = restarted.reject(pending.approvalId, "reviewer-1");

  assert.equal(result.success, true);
  assert.equal(result.request.status, "REJECTED");
  assert.equal(result.request.approved, false);
});

test("queue rejects duplicate and conflicting final decisions", () => {
  const f = fixture();
  const queue = f.create();
  const pending = queue.submit({ planId: "PATCH-3", incidentId: "INV-3" });

  assert.equal(queue.approve(pending.approvalId).success, true);
  assert.deepEqual(queue.reject(pending.approvalId), {
    success: false,
    reason: "APPROVAL_ALREADY_FINALIZED"
  });
  assert.equal(f.events.filter(x => x.type === "HUMAN_APPROVAL_GRANTED").length, 1);
  assert.equal(f.events.filter(x => x.type === "HUMAN_APPROVAL_REJECTED").length, 0);
});

test("queue rejects duplicate approval IDs and unknown approvals", () => {
  const queue = fixture().create();
  const pending = queue.submit({
    approvalId: "APPROVAL-EXACT",
    planId: "P",
    incidentId: "I"
  });

  assert.equal(
    queue.submit({ approvalId: pending.approvalId }).reason,
    "APPROVAL_ID_ALREADY_EXISTS"
  );
  assert.equal(queue.approve("missing").reason, "APPROVAL_NOT_FOUND");
});

test("queue records exactly one audit event for each successful transition", () => {
  const f = fixture();
  const queue = f.create();
  const pending = queue.submit({ planId: "PATCH-4", incidentId: "INV-4" });

  queue.approve(pending.approvalId);
  queue.reject(pending.approvalId);

  assert.deepEqual(f.events.map(x => x.type), [
    "HUMAN_APPROVAL_REQUESTED",
    "HUMAN_APPROVAL_GRANTED"
  ]);
});

test("audit failure leaves the approval pending", () => {
  const f = fixture();
  const queue = f.create();
  const pending = queue.submit({ planId: "PATCH-5", incidentId: "INV-5" });

  f.state.failAuditType = "HUMAN_APPROVAL_GRANTED";
  const result = queue.approve(pending.approvalId);

  assert.equal(result.success, false);
  assert.equal(result.reason, "APPROVAL_AUDIT_FAILED");
  assert.equal(queue.get(pending.approvalId).status, "PENDING");
});

test("persistence failure does not approve in memory or after restart", () => {
  const f = fixture();
  const queue = f.create();
  const pending = queue.submit({ planId: "PATCH-6", incidentId: "INV-6" });

  f.state.failSaves = true;
  const result = queue.approve(pending.approvalId);

  assert.equal(result.success, false);
  assert.equal(result.reason, "APPROVAL_PERSISTENCE_FAILED");
  assert.equal(queue.get(pending.approvalId).status, "PENDING");

  f.state.failSaves = false;
  const restarted = f.create();
  assert.equal(restarted.get(pending.approvalId).status, "PENDING");
});

test("health reports actual snapshot restoration state", () => {
  const f = fixture();
  assert.equal(f.create().health().restoredFromSnapshot, false);

  const queue = f.create();
  queue.submit({ planId: "PATCH-7", incidentId: "INV-7" });
  assert.equal(f.create().health().restoredFromSnapshot, true);
});
