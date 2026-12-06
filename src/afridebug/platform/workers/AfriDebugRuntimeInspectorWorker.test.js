import test from "node:test";
import assert from "node:assert/strict";
import AfriDebugRuntimeInspectorWorker from "./AfriDebugRuntimeInspectorWorker.js";

test("runtime inspector reports actual worker metadata without claiming target inspection", () => {
  const result = AfriDebugRuntimeInspectorWorker.execute({ investigationId: "test-id" });
  assert.equal(result.investigationId, "test-id");
  assert.equal(result.status, "RUNTIME_INSPECTION_COMPLETED");
  assert.equal(result.runtime.node, process.version);
  assert.equal(result.runtime.platform, process.platform);
  assert.equal(result.runtime.architecture, process.arch);
  assert.equal(result.runtime.targetRuntimeInspected, false);
  assert.equal(result.runtime.executionEnvironment,
    process.env.RENDER ? "render" : "node_process");
});
