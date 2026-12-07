import test from "node:test";
import assert from "node:assert/strict";
import { createAfriDebugRepairApprovalQueue } from "./AfriDebugRepairApprovalQueue.js";

test("queue rejects a returned audit record with a mismatched event", () => {
  const records = new Map();
  const artifactStorage = {
    get(type, id) { return records.get(`${type}:${id}`) ?? null; },
    save(type, id, value) { records.set(`${type}:${id}`, structuredClone(value)); }
  };
  const history = [];
  const ledger = {
    record(event) {
      const entry = { ledgerId: `LEDGER-${history.length + 1}`, hash: `HASH-${history.length + 1}`, event: { ...event } };
      history.push(entry);
      return event.type === "HUMAN_APPROVAL_GRANTED"
        ? { ...entry, event: { ...entry.event, type: "HUMAN_APPROVAL_REJECTED" } }
        : entry;
    },
    verify() { return { verified: true }; },
    history() { return history; }
  };
  const queue = createAfriDebugRepairApprovalQueue({ artifactStorage, ledger });
  const approvalId = "APPROVAL-AUDIT-MISMATCH";
  const submitted = queue.submit({ approvalId, planId: "PLAN-1", incidentId: "INCIDENT-1", patchId: "PATCH-1", action: "repair" });
  assert.equal(submitted.approvalId, approvalId);
  const result = queue.approve(approvalId, "reviewer-1");
  assert.equal(result.success, false);
  assert.equal(result.reason, "APPROVAL_AUDIT_CONFIRMATION_FAILED");
  assert.equal(queue.get(approvalId).status, "PENDING");
  assert.equal(queue.get(approvalId).approved, false);
});
