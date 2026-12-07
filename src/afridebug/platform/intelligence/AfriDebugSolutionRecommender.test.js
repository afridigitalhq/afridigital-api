import test from "node:test";
import assert from "node:assert/strict";
import Recommender from "./AfriDebugSolutionRecommender.js";

test("recommender rejects unverified cases even when supplied directly", () => {
  const result = Recommender.recommend([
    { issue: "database timeout", resolution: "Restart service", similarity: 0.99, verified: false }
  ]);
  assert.equal(result.found, false);
  assert.equal(result.confidence, "NONE");
  assert.equal(result.recommendation, null);
});

test("weak verified similarity cannot produce high confidence", () => {
  const result = Recommender.recommend([
    { issue: "database timeout", resolution: "Inspect pool", similarity: 0.45, verified: true }
  ]);
  assert.equal(result.found, true);
  assert.equal(result.confidence, "LOW");
  assert.equal(result.recommendation.verified, true);
});

test("recommender preserves verified case provenance", () => {
  const result = Recommender.recommend([
    { id: "CASE-TEST-1", issue: "database timeout", resolution: "Restore pool", similarity: 0.95, verified: true }
  ]);
  assert.equal(result.found, true);
  assert.equal(result.recommendation.id, "CASE-TEST-1");
  assert.equal(result.recommendation.verified, true);
});
