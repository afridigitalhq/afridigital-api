import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AfriDebugDependencyGraphWorker from "./AfriDebugDependencyGraphWorker.js";

test("dependency graph rejects a missing repository path instead of using cwd", () => {
  const result = AfriDebugDependencyGraphWorker.execute({});
  assert.equal(result.status, "GRAPH_FAILED");
  assert.equal(result.error, "REPOSITORY_PATH_REQUIRED_OR_INVALID");
});

test("dependency graph rejects a file supplied as repository root", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "afridebug-graph-"));
  const file = path.join(directory, "not-a-directory.txt");
  fs.writeFileSync(file, "test");
  try {
    const result = AfriDebugDependencyGraphWorker.execute({ path: file });
    assert.equal(result.status, "GRAPH_FAILED");
    assert.equal(result.error, "REPOSITORY_PATH_REQUIRED_OR_INVALID");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
