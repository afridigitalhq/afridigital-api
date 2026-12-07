import test from "node:test";
import assert from "node:assert/strict";
import MemoryService from "./AfriDebugKnowledgeMemoryService.js";
import CaseMemory from "./AfriDebugCaseMemory.js";
import Store from "./AfriDebugKnowledgeStore.js";
import Persistence from "./AfriDebugKnowledgePersistence.js";
function withoutPersistenceWrites(run) {
  const originalSave = Persistence.save;
  Persistence.save = () => ({ saved: 0 });
  try { return run(); } finally { Persistence.save = originalSave; }
}


test("reinforce refuses caller-supplied verification", () => {
  const result = MemoryService.reinforce({
    issue: "database timeout",
    resolution: "Restart service",
    verified: true
  });
  assert.deepEqual(result, {
    stored: false,
    reason: "VERIFICATION_NOT_IMPLEMENTED"
  });
});

test("case memory never trusts caller-supplied verified status", () => {
  const record = CaseMemory.store({ issue: "test issue", verified: true });
  assert.equal(record.verified, false);
});

test("persisted historical cases are exposed as unverified", () => {
  assert.equal(Store.list().every(record => record.verified === false), true);
});


test("remember cannot promote caller-supplied verified status", () => {
  withoutPersistenceWrites(() => {
    const record = MemoryService.remember({ issue: "caller promotion test", verified: true });
    assert.equal(record.verified, false);
  });
});

test("knowledge store save and update cannot promote verification", async () => {
  withoutPersistenceWrites(() => {
    const saved = Store.save({ issue: "store promotion test", verified: true });
    assert.equal(saved.verified, false);
    const updated = Store.update(saved.id, { verified: true });
    assert.equal(updated.verified, false);
  });
});
