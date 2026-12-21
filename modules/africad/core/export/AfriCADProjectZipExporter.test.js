import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createAfriCADProjectZipExporter } from "./AfriCADProjectZipExporter.js";

const execFileAsync = promisify(execFile);

test("creates a ZIP containing the canonical model, supplied artifacts and limitations", async () => {
  const directory = await mkdtemp(join(tmpdir(), "africad-zip-test-"));
  const outputPath = join(directory, "project.zip");
  const model = {
    project: { id: "AfriCAD-First-Test-House", name: "AfriCAD-First-Test-House", jurisdiction: "NG-OY" },
    revision: "1",
    storeys: [{
      rooms: [
        { type: "masterBedroom" },
        { type: "bedroom" },
        { type: "bedroom" },
        { type: "livingRoom" },
        { type: "diningRoom" },
        { type: "kitchen" },
        { type: "bathroom" },
        { type: "bathroom" },
        { type: "guestWc" },
        { type: "circulation" },
        { type: "veranda" }
      ]
    }]
  };

  try {
    const result = await createAfriCADProjectZipExporter().export({
      outputPath,
      model,
      geometry2D: { schemaVersion: "test-2d" },
      geometry3D: { schemaVersion: "test-3d" },
      drawings: { "floor-plan.svg": "<svg></svg>" },
      reports: { "sample-report.json": { status: "UNVERIFIED" } },
      variantEvidence: { schemaVersion: 1, selectedVariantId: "variant-1", variants: [{ variantId: "variant-1", rank: 1 }, { variantId: "variant-2", rank: 2 }, { variantId: "variant-3", rank: 3 }, { variantId: "variant-4", rank: 4 }] }
    });

    assert.equal(result.bedroomCount, 3);
    assert.equal(result.spaceCount, 11);
    assert.equal(result.status, "UNVERIFIED");

    await execFileAsync("unzip", ["-t", outputPath]);
    const manifest = await execFileAsync("unzip", ["-p", outputPath, "metadata/manifest.json"]);
    const status = await execFileAsync("unzip", ["-p", outputPath, "metadata/deliverables-status.json"]);
    const modelEntry = await execFileAsync("unzip", ["-p", outputPath, "model/canonical-building-model.json"]);
    const variantsEntry = await execFileAsync("unzip", ["-p", outputPath, "variants/design-variants.json"]);
    const checksums = await execFileAsync("unzip", ["-p", outputPath, "checksums.sha256"]);

    assert.equal(JSON.parse(manifest.stdout).bedroomCount, 3);
    assert.equal(JSON.parse(status.stdout).status, "UNVERIFIED");
    assert.equal(JSON.parse(modelEntry.stdout).storeys.length, 1);
    const variantEvidence = JSON.parse(variantsEntry.stdout);
    assert.equal(variantEvidence.selectedVariantId, "variant-1");
    assert.equal(variantEvidence.variants.length, 4);
    assert.deepEqual(variantEvidence.variants.map(item => item.rank), [1, 2, 3, 4]);
    assert.match(checksums.stdout, /design-variants\.json/);
    assert.match(checksums.stdout, /canonical-building-model\.json/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects a missing model and invalid output path", async () => {
  const exporter = createAfriCADProjectZipExporter();
  await assert.rejects(
    exporter.export({ outputPath: "/tmp/invalid.txt", model: { storeys: [] } }),
    /OUTPUT_PATH_INVALID/
  );
  await assert.rejects(
    exporter.export({ outputPath: "/tmp/invalid.zip" }),
    /CANONICAL_MODEL_REQUIRED/
  );
});
