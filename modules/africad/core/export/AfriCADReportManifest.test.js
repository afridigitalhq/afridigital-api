import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADReportManifest } from "./AfriCADReportManifest.js";

test("creates a project export manifest with linked discipline artifacts", () => {
  const manifest = createAfriCADReportManifest({
    projectId: "project-1",
    revision: "A",
    artifacts: [
      { id: "architecture-report", type: "engineering-report", format: "PDF", uri: "reports/architecture.pdf" },
      { id: "floor-plan", type: "drawing", format: "DXF", uri: "drawings/floor-plan.dxf" }
    ]
  });
  assert.equal(manifest.artifacts.length, 2);
  assert.equal(manifest.schemaVersion, 1);
});

test("rejects duplicate artifacts and unsupported formats", () => {
  const base = { projectId: "p1", revision: "A" };
  assert.throws(() => createAfriCADReportManifest({
    ...base,
    artifacts: [
      { id: "same", type: "report", format: "PDF", uri: "a.pdf" },
      { id: "same", type: "report", format: "PDF", uri: "b.pdf" }
    ]
  }), /AFRICAD_MANIFEST_ARTIFACT_DUPLICATE/);
  assert.throws(() => createAfriCADReportManifest({
    ...base,
    artifacts: [{ id: "x", type: "report", format: "DOC", uri: "x.doc" }]
  }), /AFRICAD_MANIFEST_FORMAT_INVALID/);
});
