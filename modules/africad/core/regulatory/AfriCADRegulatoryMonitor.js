import { createHash } from "node:crypto";

const fail = code => { throw new Error(code); };
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const clone = value => structuredClone(value);
const freeze = value => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) freeze(item);
  }
  return value;
};

const REVIEW_DECISIONS = Object.freeze([
  "APPROVED", "REJECTED", "NEEDS_MORE_EVIDENCE"
]);

export function createAfriCADRegulatoryMonitor({
  sources = [],
  checkSource,
  clock = () => new Date()
} = {}) {
  if (!Array.isArray(sources)) fail("AFRICAD_REGULATORY_MONITOR_SOURCES_INVALID");
  if (typeof checkSource !== "function") fail("AFRICAD_REGULATORY_CHECKER_REQUIRED");
  if (typeof clock !== "function") fail("AFRICAD_REGULATORY_CLOCK_INVALID");

  const records = new Map();
  const events = [];
  const inFlight = new Map();
  let sequence = 0;

  function timestamp() {
    const value = clock();
    const date = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(date.getTime())) fail("AFRICAD_REGULATORY_CLOCK_INVALID");
    return date.toISOString();
  }

  function register(source) {
    if (!object(source)) fail("AFRICAD_REGULATORY_MONITOR_SOURCE_INVALID");
    if (typeof source.id !== "string" || !source.id.trim()) fail("AFRICAD_REGULATORY_MONITOR_SOURCE_ID_REQUIRED");
    if (typeof source.url !== "string") fail("AFRICAD_REGULATORY_MONITOR_URL_REQUIRED");

    let url;
    try {
      url = new URL(source.url);
      if (!["http:", "https:"].includes(url.protocol)) throw new Error();
    } catch {
      fail("AFRICAD_REGULATORY_MONITOR_URL_INVALID");
    }

    const intervalMs = source.intervalMs ?? 86400000;
    if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0) {
      fail("AFRICAD_REGULATORY_MONITOR_INTERVAL_INVALID");
    }
    if (records.has(source.id)) fail("AFRICAD_REGULATORY_MONITOR_SOURCE_DUPLICATE");

    const record = {
      id: source.id.trim(),
      url: url.href,
      intervalMs,
      enabled: source.enabled !== false,
      lastCheckedAt: null,
      nextCheckAt: null,
      contentHash: null,
      etag: null,
      lastModified: null,
      lastHttpStatus: null,
      lastCheckStatus: "NEVER_CHECKED",
      consecutiveFailures: 0
    };

    records.set(record.id, record);
    return clone(record);
  }

  function emit(type, sourceId, details = {}) {
    const event = {
      id: `AFRICAD-REG-MONITOR-${++sequence}`,
      type,
      sourceId,
      occurredAt: timestamp(),
      details: clone(details)
    };
    events.push(event);
    return clone(event);
  }

  async function check(sourceId) {
    const record = records.get(sourceId);
    if (!record) fail("AFRICAD_REGULATORY_MONITOR_SOURCE_NOT_FOUND");
    if (!record.enabled) fail("AFRICAD_REGULATORY_MONITOR_SOURCE_DISABLED");
    if (inFlight.has(sourceId)) return inFlight.get(sourceId);

    const operation = (async () => {
      const checkedAt = timestamp();

      try {
        const result = await checkSource({
          sourceId: record.id,
          url: record.url
        });

        if (!object(result) || typeof result.content !== "string") {
          fail("AFRICAD_REGULATORY_CHECK_RESULT_INVALID");
        }

        const statusCode = result.statusCode ?? 200;
        if (!Number.isInteger(statusCode) || statusCode < 200 || statusCode >= 300) {
          fail("AFRICAD_REGULATORY_SOURCE_HTTP_ERROR");
        }

        const contentHash = createHash("sha256").update(result.content, "utf8").digest("hex");
        const previousHash = record.contentHash;
        const changeDetected = previousHash !== null && previousHash !== contentHash;

        record.lastCheckedAt = checkedAt;
        record.nextCheckAt = new Date(Date.parse(checkedAt) + record.intervalMs).toISOString();
        record.contentHash = contentHash;
        record.etag = typeof result.etag === "string" ? result.etag : null;
        record.lastModified = typeof result.lastModified === "string" ? result.lastModified : null;
        record.lastHttpStatus = statusCode;
        record.lastCheckStatus = changeDetected ? "CHANGE_DETECTED" :
          previousHash === null ? "BASELINE_ESTABLISHED" : "UNCHANGED";
        record.consecutiveFailures = 0;

        const event = emit(
          changeDetected ? "CONTENT_CHANGED" :
            previousHash === null ? "BASELINE_ESTABLISHED" : "CONTENT_UNCHANGED",
          sourceId,
          {
            checkedAt,
            previousHash,
            contentHash,
            statusCode,
            sourceUrl: record.url,
            etag: record.etag,
            lastModified: record.lastModified,
            reviewRequired: changeDetected
          }
        );

        return freeze({
          source: clone(record),
          event,
          reviewRequired: changeDetected
        });
      } catch (error) {
        record.lastCheckedAt = checkedAt;
        record.nextCheckAt = new Date(Date.parse(checkedAt) + record.intervalMs).toISOString();
        record.lastCheckStatus = "CHECK_FAILED";
        record.lastHttpStatus = null;
        record.consecutiveFailures += 1;

        const event = emit("SOURCE_CHECK_FAILED", sourceId, {
          checkedAt,
          errorCode: typeof error?.message === "string"
            ? error.message.slice(0, 120)
            : "AFRICAD_REGULATORY_SOURCE_CHECK_FAILED"
        });

        return freeze({
          source: clone(record),
          event,
          reviewRequired: true
        });
      } finally {
        inFlight.delete(sourceId);
      }
    })();

    inFlight.set(sourceId, operation);
    return operation;
  }

  function recordReview({ eventId, decision, reviewerId, notes = "" } = {}) {
    if (typeof eventId !== "string" || !eventId.trim()) fail("AFRICAD_REGULATORY_REVIEW_EVENT_REQUIRED");
    if (!REVIEW_DECISIONS.includes(decision)) fail("AFRICAD_REGULATORY_REVIEW_DECISION_INVALID");
    if (typeof reviewerId !== "string" || !reviewerId.trim()) fail("AFRICAD_REGULATORY_REVIEWER_REQUIRED");
    if (typeof notes !== "string") fail("AFRICAD_REGULATORY_REVIEW_NOTES_INVALID");

    const target = events.find(event => event.id === eventId);
    if (!target) fail("AFRICAD_REGULATORY_REVIEW_EVENT_NOT_FOUND");

    const record = records.get(target.sourceId);
    const reviewedHash = target.details?.contentHash;
    if (
      !record ||
      typeof reviewedHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(reviewedHash)
    ) {
      fail("AFRICAD_REGULATORY_REVIEW_EVIDENCE_UNAVAILABLE");
    }
    if (record.contentHash !== reviewedHash) {
      fail("AFRICAD_REGULATORY_REVIEW_EVIDENCE_STALE");
    }

    return freeze(emit("HUMAN_REVIEW_RECORDED", target.sourceId, {
      reviewedEventId: eventId,
      reviewedContentHash: reviewedHash,
      sourceUrl: target.details.sourceUrl,
      sourceCheckedAt: target.details.checkedAt,
      decision,
      reviewerId: reviewerId.trim(),
      notes
    }));
  }

  function get(sourceId) {
    const record = records.get(sourceId);
    return record ? clone(record) : null;
  }

  function list() {
    return [...records.values()].map(clone);
  }

  function listDue(at = timestamp()) {
    const instant = Date.parse(at);
    if (!Number.isFinite(instant)) fail("AFRICAD_REGULATORY_MONITOR_DATE_INVALID");

    return [...records.values()]
      .filter(record => record.enabled &&
        (record.nextCheckAt === null || Date.parse(record.nextCheckAt) <= instant))
      .map(clone);
  }

  function listEvents({ sourceId, type } = {}) {
    return events
      .filter(event => sourceId == null || event.sourceId === sourceId)
      .filter(event => type == null || event.type === type)
      .map(clone);
  }

  for (const source of sources) register(source);

  return Object.freeze({
    register,
    check,
    get,
    list,
    listDue,
    listEvents,
    recordReview
  });
}

export default createAfriCADRegulatoryMonitor;
