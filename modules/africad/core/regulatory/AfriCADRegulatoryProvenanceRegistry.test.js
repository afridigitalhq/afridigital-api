import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADRegulatoryRegistry } from "./AfriCADRegulatoryRegistry.js";
import {
  createAfriCADRegulatoryProvenanceRegistry
} from "./AfriCADRegulatoryProvenanceRegistry.js";

function fixture() {
  const regulatoryRegistry = createAfriCADRegulatoryRegistry({
    sources: [{
      id: "NG-OY-TEST",
      title: "Synthetic Oyo planning instrument",
      sourceType: "LEGISLATION",
      jurisdictionId: "NG-OY",
      issuer: "Synthetic authority",
      versions: [{
        id: "ED-2026",
        edition: "2026 edition",
        status: "PUBLISHED"
      }]
    }]
  });

  return {
    regulatoryRegistry,
    provenance: createAfriCADRegulatoryProvenanceRegistry({ regulatoryRegistry })
  };
}

const evidence = overrides => ({
  id: "EV-001",
  sourceId: "NG-OY-TEST",
  editionId: "ED-2026",
  evidenceType: "OFFICIAL_PUBLICATION",
  description: "Synthetic publication evidence for registry testing.",
  recordedAt: "2026-12-17T10:00:00.000Z",
  recordedBy: "test-reviewer",
  sourceUrl: "https://example.gov.ng/publication",
  contentHash: "a".repeat(64),
  verificationMethod: "Manual comparison with supplied publication",
  conclusion: "SUPPORTS_AUTHENTICITY",
  ...overrides
});

test("registers provenance evidence against an existing source edition", () => {
  const { provenance } = fixture();
  const result = provenance.register(evidence());

  assert.equal(result.id, "EV-001");
  assert.equal(result.sourceId, "NG-OY-TEST");
  assert.equal(result.editionId, "ED-2026");
  assert.equal(provenance.get("EV-001").contentHash, "a".repeat(64));
});

test("rejects evidence referencing an unknown regulatory source or edition", () => {
  const { provenance } = fixture();

  assert.throws(
    () => provenance.register(evidence({ sourceId: "MISSING" })),
    /AFRICAD_REGULATORY_EVIDENCE_SOURCE_NOT_FOUND/
  );

  assert.throws(
    () => provenance.register(evidence({ editionId: "MISSING" })),
    /AFRICAD_REGULATORY_EVIDENCE_EDITION_NOT_FOUND/
  );
});

test("rejects duplicate evidence identifiers without overwriting history", () => {
  const { provenance } = fixture();
  provenance.register(evidence());

  assert.throws(
    () => provenance.register(evidence({ description: "Replacement attempt" })),
    /AFRICAD_REGULATORY_EVIDENCE_DUPLICATE/
  );

  assert.equal(
    provenance.get("EV-001").description,
    "Synthetic publication evidence for registry testing."
  );
});

test("validates evidence type, conclusion, timestamp, URL and content hash", () => {
  const { provenance } = fixture();

  for (const [overrides, code] of [
    [{ evidenceType: "UNKNOWN" }, "AFRICAD_REGULATORY_EVIDENCE_TYPE_INVALID"],
    [{ conclusion: "AUTO_VERIFIED" }, "AFRICAD_REGULATORY_EVIDENCE_CONCLUSION_INVALID"],
    [{ recordedAt: "not-a-date" }, "AFRICAD_REGULATORY_EVIDENCE_TIMESTAMP_INVALID"],
    [{ sourceUrl: "javascript:alert(1)" }, "AFRICAD_REGULATORY_EVIDENCE_URL_INVALID"],
    [{ contentHash: "not-a-hash" }, "AFRICAD_REGULATORY_EVIDENCE_HASH_INVALID"]
  ]) {
    assert.throws(() => provenance.register(evidence(overrides)), new RegExp(code));
  }
});

test("supports filtering evidence by source, edition and evidence type", () => {
  const { provenance } = fixture();
  provenance.register(evidence());
  provenance.register(evidence({
    id: "EV-002",
    evidenceType: "GAZETTE_RECORD",
    contentHash: "b".repeat(64)
  }));

  assert.equal(provenance.list({ sourceId: "NG-OY-TEST" }).length, 2);
  assert.equal(provenance.list({ editionId: "ED-2026" }).length, 2);
  assert.equal(provenance.list({ evidenceType: "GAZETTE_RECORD" }).length, 1);
});

test("returns defensive copies and immutable historical snapshots", () => {
  const { provenance } = fixture();
  provenance.register(evidence());

  const retrieved = provenance.get("EV-001");
  retrieved.description = "Tampered";
  assert.notEqual(provenance.get("EV-001").description, "Tampered");

  const snapshot = provenance.snapshot("NG-OY-TEST", "ED-2026");
  assert.ok(Object.isFrozen(snapshot));
  assert.ok(Object.isFrozen(snapshot.evidence));
  assert.ok(Object.isFrozen(snapshot.evidence[0]));

  assert.throws(() => {
    snapshot.evidence[0].description = "Tampered";
  }, TypeError);
});

test("does not automatically change source legal verification status", () => {
  const { regulatoryRegistry, provenance } = fixture();

  provenance.register(evidence({
    conclusion: "SUPPORTS_LEGAL_STATUS",
    evidenceType: "LEGAL_STATUS_RECORD"
  }));

  assert.equal(
    regulatoryRegistry.get("NG-OY-TEST").verificationStatus,
    "UNVERIFIED"
  );
});

test("rejects malformed evidence relationships and metadata", () => {
  const { provenance } = fixture();

  assert.throws(
    () => provenance.register(evidence({ relatedEvidenceIds: ["EV-002", "EV-002"] })),
    /AFRICAD_REGULATORY_EVIDENCE_RELATIONSHIPS_INVALID/
  );

  assert.throws(
    () => provenance.register(evidence({ metadata: [] })),
    /AFRICAD_REGULATORY_EVIDENCE_METADATA_INVALID/
  );
});
