import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADRegulatoryMonitor } from "./AfriCADRegulatoryMonitor.js";

function fixture() {
  let currentTime = "2026-12-16T12:00:00.000Z";
  let content = "official document version one";
  let shouldFail = false;

  const monitor = createAfriCADRegulatoryMonitor({
    sources: [{ id: "OYO-PLANNING", url: "https://example.gov.ng/planning", intervalMs: 3600000 }],
    clock: () => new Date(currentTime),
    checkSource: async () => {
      if (shouldFail) throw new Error("SOURCE_UNAVAILABLE");
      return { content, statusCode: 200, etag: "test-etag" };
    }
  });

  return {
    monitor,
    setContent(value) { content = value; },
    setFailure(value) { shouldFail = value; },
    setTime(value) { currentTime = value; }
  };
}

test("first successful check establishes baseline without change alert", async () => {
  const { monitor } = fixture();
  const result = await monitor.check("OYO-PLANNING");

  assert.equal(result.source.lastCheckStatus, "BASELINE_ESTABLISHED");
  assert.equal(result.reviewRequired, false);
  assert.equal(result.event.type, "BASELINE_ESTABLISHED");
  assert.equal(monitor.listEvents().length, 1);
});

test("changed content creates a review event", async () => {
  const { monitor, setContent } = fixture();
  await monitor.check("OYO-PLANNING");
  setContent("official document amended");

  const result = await monitor.check("OYO-PLANNING");

  assert.equal(result.source.lastCheckStatus, "CHANGE_DETECTED");
  assert.equal(result.reviewRequired, true);
  assert.equal(result.event.type, "CONTENT_CHANGED");
  assert.notEqual(result.event.details.previousHash, result.event.details.contentHash);
});

test("unchanged content does not create a change alert", async () => {
  const { monitor } = fixture();
  await monitor.check("OYO-PLANNING");
  const result = await monitor.check("OYO-PLANNING");

  assert.equal(result.source.lastCheckStatus, "UNCHANGED");
  assert.equal(result.reviewRequired, false);
  assert.equal(monitor.listEvents({ type: "CONTENT_CHANGED" }).length, 0);
});

test("failed source checks are recorded without losing the previous hash", async () => {
  const { monitor, setFailure } = fixture();
  await monitor.check("OYO-PLANNING");
  const previousHash = monitor.get("OYO-PLANNING").contentHash;
  setFailure(true);

  const result = await monitor.check("OYO-PLANNING");

  assert.equal(result.source.lastCheckStatus, "CHECK_FAILED");
  assert.equal(result.reviewRequired, true);
  assert.equal(result.source.contentHash, previousHash);
  assert.equal(result.event.type, "SOURCE_CHECK_FAILED");
});

test("monitor schedules sources and identifies due checks", async () => {
  const { monitor, setTime } = fixture();

  assert.equal(monitor.listDue().length, 1);
  await monitor.check("OYO-PLANNING");
  assert.equal(monitor.listDue().length, 0);

  setTime("2026-12-16T13:00:00.000Z");
  assert.equal(monitor.listDue().length, 1);
});

test("human review is auditable and does not alter source verification status", async () => {
  const { monitor, setContent } = fixture();
  await monitor.check("OYO-PLANNING");
  setContent("changed official document");
  const change = await monitor.check("OYO-PLANNING");
  const before = monitor.get("OYO-PLANNING");

  const review = monitor.recordReview({
    eventId: change.event.id,
    decision: "NEEDS_MORE_EVIDENCE",
    reviewerId: "reviewer-001",
    notes: "Confirm the issuing authority and commencement date."
  });

  assert.equal(review.type, "HUMAN_REVIEW_RECORDED");
  assert.equal(review.details.reviewedEventId, change.event.id);
  assert.deepEqual(monitor.get("OYO-PLANNING"), before);
});

test("binds human reviews to exact content hashes and rejects stale evidence", async () => {
  const { monitor, setContent } = fixture();
  await monitor.check("OYO-PLANNING");
  setContent("official document version two");
  const changed = await monitor.check("OYO-PLANNING");

  assert.equal(changed.event.details.sourceUrl, "https://example.gov.ng/planning");
  assert.match(changed.event.details.contentHash, /^[a-f0-9]{64}$/);

  const review = monitor.recordReview({
    eventId: changed.event.id,
    decision: "APPROVED",
    reviewerId: "reviewer-001",
    notes: "Reviewed this exact document version."
  });

  assert.equal(review.details.reviewedContentHash, changed.event.details.contentHash);
  assert.equal(review.details.sourceUrl, changed.event.details.sourceUrl);
  assert.equal(review.details.sourceCheckedAt, changed.event.details.checkedAt);

  setContent("official document version three");
  await monitor.check("OYO-PLANNING");

  assert.throws(
    () => monitor.recordReview({
      eventId: changed.event.id,
      decision: "APPROVED",
      reviewerId: "reviewer-001"
    }),
    /AFRICAD_REGULATORY_REVIEW_EVIDENCE_STALE/
  );
});

test("does not allow failed checks to be reviewed as verified content", async () => {
  const { monitor, setFailure } = fixture();
  setFailure(true);
  const failed = await monitor.check("OYO-PLANNING");

  assert.equal(failed.event.type, "SOURCE_CHECK_FAILED");
  assert.throws(
    () => monitor.recordReview({
      eventId: failed.event.id,
      decision: "APPROVED",
      reviewerId: "reviewer-001"
    }),
    /AFRICAD_REGULATORY_REVIEW_EVIDENCE_UNAVAILABLE/
  );
});

test("invalid source URLs and review decisions are rejected", () => {
  assert.throws(() => createAfriCADRegulatoryMonitor({
    sources: [{ id: "bad", url: "file:///etc/passwd" }],
    checkSource: async () => ({ content: "" })
  }), /AFRICAD_REGULATORY_MONITOR_URL_INVALID/);

  const { monitor } = fixture();
  assert.throws(() => monitor.recordReview({
    eventId: "missing",
    decision: "AUTO_APPROVE",
    reviewerId: "reviewer-001"
  }), /AFRICAD_REGULATORY_REVIEW_DECISION_INVALID/);
});
