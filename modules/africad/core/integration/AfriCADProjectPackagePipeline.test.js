import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createAfriCADProjectPackagePipeline } from "./AfriCADProjectPackagePipeline.js";

test("generates an Oyo three-bedroom project package from the canonical design pipeline", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "africad-package-test-"));
  const outputPath = join(workspace, "AfriCAD-First-Test-House.zip");

  try {
    const result = await createAfriCADProjectPackagePipeline().generate({
      outputPath,
      generatedAt: "2026-12-20T00:00:00.000Z"
    });

    assert.equal(result.status, "UNVERIFIED");
    assert.equal(result.variantCount, 4);
    assert.equal(result.roomCount, 11);
    assert.equal(result.livingDiningArrangement, "OPEN_PLAN");

    const listing = execFileSync("unzip", ["-Z1", outputPath], {
      encoding: "utf8"
    });

    for (const entry of [
      "model/canonical-building-model.json",
      "geometry/2d-geometry.json",
      "geometry/3d-geometry.json",
      "drawings/floor-plan-finished.svg",
      "drawings/floor-plan-raw.svg",
      "drawings/floor-plan.dxf",
      "drawings/architectural-floor-plan.pdf",
      "reports/architecture-report.pdf",
      "reports/architecture-report.csv",
      "reports/architecture-report.xlsx",
      "reports/architecture-report.json",
      "metadata/deliverables-status.json",
      "metadata/manifest.json",
      "README.txt",
      "checksums.sha256"
    ]) {
      assert.ok(listing.split("\n").includes(entry), `missing package entry: ${entry}`);
    }

    execFileSync("unzip", ["-t", outputPath], { stdio: "pipe" });

    const modelText = execFileSync("unzip", ["-p", outputPath, "model/canonical-building-model.json"], {
      encoding: "utf8"
    });
    const model = JSON.parse(modelText);
    assert.equal(model.project.jurisdiction.state, "Oyo");
    assert.equal(model.storeys.reduce((sum, storey) => sum + storey.rooms.length, 0), 11);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
