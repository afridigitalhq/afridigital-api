import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADRegulatoryRegistry } from "./AfriCADRegulatoryRegistry.js";

const source = () => ({
  id: "NG-OY-TEST",
  title: "Example Planning Instrument",
  sourceType: "LEGISLATION",
  jurisdictionId: "NG-OY",
  issuer: "Example Authority",
  sourceUrl: "https://example.gov.ng/law",
  verificationStatus: "SOURCE_IDENTIFIED",
  versions: [{
    id: "ED-2026",
    edition: "2026 edition",
    status: "PUBLISHED",
    publicationDate: "2026-01-01",
    provisions: [{
      id: "P-001",
      reference: "Section 4(1)",
      title: "Development permission"
    }]
  }]
});

test("registers and retrieves a regulatory source and edition", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [source()] });
  assert.equal(registry.get("NG-OY-TEST").versions[0].id, "ED-2026");
  assert.equal(registry.getVersion("NG-OY-TEST", "ED-2026").provisions[0].reference, "Section 4(1)");
});

test("rejects duplicate sources, editions and provisions", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [source()] });
  assert.throws(() => registry.register(source()), /AFRICAD_REGULATORY_SOURCE_DUPLICATE/);
  assert.throws(() => registry.registerVersion("NG-OY-TEST", {
    id: "ED-2026", edition: "Duplicate"
  }), /AFRICAD_REGULATORY_EDITION_DUPLICATE/);
  assert.throws(() => registry.registerProvision("NG-OY-TEST", "ED-2026", {
    id: "P-001", reference: "Section 4", title: "Duplicate"
  }), /AFRICAD_REGULATORY_PROVISION_DUPLICATE/);
});

test("preserves old editions when a new edition is registered", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [source()] });
  registry.registerVersion("NG-OY-TEST", {
    id: "ED-2027",
    edition: "2027 edition",
    status: "PUBLISHED"
  });
  assert.ok(registry.getVersion("NG-OY-TEST", "ED-2026"));
  assert.ok(registry.getVersion("NG-OY-TEST", "ED-2027"));
});

test("creates immutable historical snapshots", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [source()] });
  const snapshot = registry.snapshot("NG-OY-TEST", "ED-2026");
  assert.ok(Object.isFrozen(snapshot));
  assert.ok(Object.isFrozen(snapshot.source.versions[0].provisions));
  assert.throws(() => { snapshot.source.title = "Changed"; }, TypeError);
  registry.registerVersion("NG-OY-TEST", {
    id: "ED-2027", edition: "2027 edition"
  });
  assert.equal(snapshot.source.versions.length, 1);
});

test("returns defensive copies instead of mutable registry records", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [source()] });
  const retrieved = registry.get("NG-OY-TEST");
  retrieved.title = "Tampered";
  retrieved.versions[0].provisions[0].title = "Tampered";
  assert.equal(registry.get("NG-OY-TEST").title, "Example Planning Instrument");
  assert.equal(registry.get("NG-OY-TEST").versions[0].provisions[0].title, "Development permission");
});

test("rejects invalid source types, URLs and missing editions", () => {
  assert.throws(() => createAfriCADRegulatoryRegistry({
    sources: [{ ...source(), sourceType: "UNKNOWN" }]
  }), /AFRICAD_REGULATORY_SOURCE_TYPE_INVALID/);
  assert.throws(() => createAfriCADRegulatoryRegistry({
    sources: [{ ...source(), sourceUrl: "javascript:alert(1)" }]
  }), /AFRICAD_REGULATORY_SOURCE_URL_INVALID/);
  const registry = createAfriCADRegulatoryRegistry();
  assert.throws(() => registry.registerVersion("MISSING", {
    id: "ED-1", edition: "Edition 1"
  }), /AFRICAD_REGULATORY_SOURCE_NOT_FOUND/);
});

test("registers additional provisions against a specific edition", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [source()] });
  registry.registerProvision("NG-OY-TEST", "ED-2026", {
    id: "P-002",
    reference: "Section 5",
    title: "Inspection"
  });
  assert.equal(registry.getVersion("NG-OY-TEST", "ED-2026").provisions.length, 2);
});
