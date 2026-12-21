import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADJurisdictionRegistry } from "./AfriCADJurisdictionRegistry.js";
import { createAfriCADStandardsResolver } from "./AfriCADStandardsResolver.js";

test("registers Nigeria baseline and state profiles", () => {
  const registry = createAfriCADJurisdictionRegistry();
  assert.equal(registry.get("NG").level, "country");
  assert.equal(registry.findState("NG", "Rivers").id, "NG-RI");
  assert.equal(registry.findState("NG", "Lagos State").id, "NG-LA");
});

test("rejects duplicate profiles and missing parents", () => {
  const registry = createAfriCADJurisdictionRegistry();
  assert.throws(() => registry.register({ ...registry.get("NG") }),
    /AFRICAD_JURISDICTION_PROFILE_DUPLICATE/);
  assert.throws(() => registry.register({
    id: "NG-XX", level: "state", country: "NG", state: "Example",
    parentId: "MISSING"
  }), /AFRICAD_JURISDICTION_PARENT_NOT_FOUND/);
});

test("resolves national and state profiles automatically", () => {
  const registry = createAfriCADJurisdictionRegistry();
  const resolver = createAfriCADStandardsResolver({ registry });
  const result = resolver.resolve({ country: "NG", state: "Rivers" });
  assert.deepEqual(result.appliedProfiles.map(profile => profile.id), ["NG", "NG-RI"]);
  assert.ok(result.warnings.some(item =>
    typeof item === "object" && item.profileId === "NG-RI"
  ));
});

test("applies more specific rules over national rules and records provenance", () => {
  const registry = createAfriCADJurisdictionRegistry();
  registry.register({
    id: "NG-RI-PH",
    level: "localAuthority",
    country: "NG",
    state: "Rivers",
    localAuthority: "Port Harcourt",
    parentId: "NG-RI",
    name: "Port Harcourt",
    rules: { drawingScale: { floorPlan: 100 }, testRule: "local" },
    metadata: { status: "VERIFIED", source: "Test source", verifiedAt: "2026-12-13" }
  });

  const resolver = createAfriCADStandardsResolver({ registry });
  const result = resolver.resolve({
    country: "NG",
    state: "Rivers",
    localAuthority: "Port Harcourt"
  });

  assert.deepEqual(result.appliedProfiles.map(profile => profile.id), ["NG", "NG-RI", "NG-RI-PH"]);
  assert.equal(result.rules.testRule, "local");
  assert.equal(result.ruleSources.testRule.profileId, "NG-RI-PH");
});

test("reports rule overrides instead of silently hiding them", () => {
  const customRegistry = createAfriCADJurisdictionRegistry({
    profiles: [{
      id: "NG",
      level: "country",
      country: "NG",
      name: "Nigeria",
      rules: { testRule: "national" }
    }]
  });
  customRegistry.register({
    id: "NG-RI",
    level: "state",
    country: "NG",
    state: "Rivers",
    parentId: "NG",
    rules: { testRule: "state" }
  });

  const result = createAfriCADStandardsResolver({ registry: customRegistry })
    .resolve({ country: "NG", state: "Rivers" });

  assert.equal(result.rules.testRule, "state");
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].overridingProfileId, "NG-RI");
});

test("reports unknown state and local authority without inventing rules", () => {
  const resolver = createAfriCADStandardsResolver({
    registry: createAfriCADJurisdictionRegistry()
  });
  const result = resolver.resolve({
    country: "NG",
    state: "Example State",
    localAuthority: "Example Council"
  });

  assert.deepEqual(result.rules, {});
  assert.ok(result.warnings.includes("AFRICAD_STANDARDS_STATE_PROFILE_NOT_FOUND"));
  assert.ok(result.warnings.includes("AFRICAD_STANDARDS_LOCAL_AUTHORITY_PROFILE_NOT_FOUND"));
});

test("rejects unknown country profiles", () => {
  const resolver = createAfriCADStandardsResolver({
    registry: createAfriCADJurisdictionRegistry()
  });
  assert.throws(() => resolver.resolve({ country: "XX" }),
    /AFRICAD_STANDARDS_COUNTRY_PROFILE_NOT_FOUND/);
});


test("registers FCT as a federal territory rather than a state", () => {
  const registry = createAfriCADJurisdictionRegistry();
  assert.equal(registry.findState("NG", "Abuja"), null);
  assert.equal(registry.findFederalTerritory("NG", "FCT").id, "NG-FC");
});

test("resolves FCT and its registered local authority hierarchy", () => {
  const registry = createAfriCADJurisdictionRegistry();
  registry.register({
    id: "NG-FC-AMAC",
    level: "localAuthority",
    country: "NG",
    federalTerritory: "Federal Capital Territory",
    localAuthority: "Abuja Municipal Area Council",
    parentId: "NG-FC",
    name: "Abuja Municipal Area Council",
    rules: { testRule: "AMAC" }
  });
  const result = createAfriCADStandardsResolver({ registry }).resolve({
    country: "NG",
    federalTerritory: "FCT",
    localAuthority: "Abuja Municipal Area Council"
  });
  assert.deepEqual(result.appliedProfiles.map(item => item.id), ["NG", "NG-FC", "NG-FC-AMAC"]);
  assert.equal(result.rules.testRule, "AMAC");
});

test("rejects a local authority registered beneath the wrong state", () => {
  const registry = createAfriCADJurisdictionRegistry();
  assert.throws(() => registry.register({
    id: "NG-LA-WRONG",
    level: "localAuthority",
    country: "NG",
    state: "Oyo",
    localAuthority: "Invalid Council",
    parentId: "NG-LA",
    name: "Invalid Council"
  }), /AFRICAD_JURISDICTION_PARENT_STATE_MISMATCH/);
});

test("supports planning zones beneath a registered local authority", () => {
  const registry = createAfriCADJurisdictionRegistry();
  registry.register({
    id: "NG-OY-IB",
    level: "localAuthority",
    country: "NG",
    state: "Oyo",
    localAuthority: "Ibadan",
    parentId: "NG-OY",
    name: "Ibadan"
  });
  registry.register({
    id: "NG-OY-IB-Z1",
    level: "planningZone",
    country: "NG",
    state: "Oyo",
    localAuthority: "Ibadan",
    planningZone: "Zone 1",
    parentId: "NG-OY-IB",
    name: "Ibadan Zone 1",
    rules: { testRule: "zone" }
  });
  const result = createAfriCADStandardsResolver({ registry }).resolve({
    country: "NG",
    state: "Oyo",
    localAuthority: "Ibadan",
    planningZone: "Zone 1"
  });
  assert.equal(result.appliedProfiles.at(-1).id, "NG-OY-IB-Z1");
  assert.equal(result.rules.testRule, "zone");
});
