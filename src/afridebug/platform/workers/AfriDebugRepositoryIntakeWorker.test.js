import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AfriDebugRepositoryIntakeWorker from "./AfriDebugRepositoryIntakeWorker.js";

test("intake rejects a missing repository path instead of using cwd", () => {
  const result = AfriDebugRepositoryIntakeWorker.execute({});
  assert.equal(result.status, "INTAKE_FAILED");
  assert.equal(result.error, "REPOSITORY_PATH_REQUIRED");
  assert.equal(result.repository.connected, false);
});

test("intake accepts an explicitly supplied repository directory", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "afridebug-intake-"));
  try {
    const result = AfriDebugRepositoryIntakeWorker.execute({
      repository: { name: "test-repository", path: directory }
    });
    assert.equal(result.status, "INTAKE_COMPLETED");
    assert.equal(result.repository.path, directory);
    assert.equal(result.repository.connected, true);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("intake rejects a non-directory repository path", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "afridebug-intake-"));
  const file = path.join(directory, "not-a-directory.txt");
  fs.writeFileSync(file, "test");
  try {
    const result = AfriDebugRepositoryIntakeWorker.execute({ path: file });
    assert.equal(result.status, "INTAKE_FAILED");
    assert.equal(result.error, "REPOSITORY_PATH_INVALID");
    assert.equal(result.repository.connected, false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
