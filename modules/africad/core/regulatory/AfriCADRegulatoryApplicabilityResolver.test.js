import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADJurisdictionRegistry } from "../standards/AfriCADJurisdictionRegistry.js";
import { createAfriCADRegulatoryApplicabilityResolver } from "./AfriCADRegulatoryApplicabilityResolver.js";

const timestamp = "2026-12-17T12:00:00.000Z";

const source = (jurisdictionId, overrides = {}) => ({
  id: "TEST-SOURCE",
  title: "Test regulatory instrument",
  sourceType: "LEGISLATION",
  jurisdictionId,
  issuer: "Test Authority",
  verificationStatus: "SOURCE_IDENTIFIED",
  ...overrides
});

function setup() {
  const jurisdictionRegistry = createAfriCADJurisdictionRegistry();
  const resolver = createAfriCADRegulatoryApplicabilityResolver({ jurisdictionRegistry });
  return { jurisdictionRegistry, resolver };
}

test("matches a state source geographically without claiming legal effect", () => {
  const { resolver } = setup();
  const result = resolver.resolve({
    projectJurisdiction: { country: "NG", state: "Oyo" },
    source: source("NG-OY"),
    edition: { id: "ED-1", edition: "2026", status: "PUBLISHED" },
    assessedAt: timestamp
  });

  assert.equal(result.jurisdictionMatch, "MATCHED");
  assert.equal(result.legalEffectStatus, "UNVERIFIED");
  assert.equal(result.sourceJurisdictionId, "NG-OY");
  assert.equal(result.editionStatus, "PUBLISHED");
});

test("rejects a state source belonging to another Nigerian state", () => {
  const { resolver } = setup();
  assert.throws(() => resolver.resolve({
    projectJurisdiction: { country: "NG", state: "Oyo" },
    source: source("NG-LA"),
    edition: { id: "ED-1", edition: "2026", status: "PUBLISHED" },
    assessedAt: timestamp
  }), /AFRICAD_REGULATORY_STATE_MISMATCH/);
});

test("rejects a source from another country", () => {
  const { jurisdictionRegistry, resolver } = setup();
  jurisdictionRegistry.register({
    id: "GH",
    level: "country",
    country: "GH",
    name: "Ghana",
    rules: {}
  });
  assert.throws(() => resolver.resolve({
    projectJurisdiction: { country: "NG", state: "Oyo" },
    source: source("GH"),
    edition: { id: "ED-1", edition: "2026", status: "PUBLISHED" },
    assessedAt: timestamp
  }), /AFRICAD_REGULATORY_COUNTRY_MISMATCH/);
});

test("matches FCT sources through the federal territory hierarchy", () => {
  const { resolver } = setup();
  const result = resolver.resolve({
    projectJurisdiction: { country: "NG", federalTerritory: "FCT" },
    source: source("NG-FC"),
    edition: { id: "ED-1", edition: "2026", status: "PUBLISHED" },
    assessedAt: timestamp
  });
  assert.equal(result.jurisdictionMatch, "MATCHED");
  assert.equal(result.sourceJurisdictionId, "NG-FC");
  assert.equal(result.scopeLevel, "federalTerritory");
});

test("matches a local authority only within its registered state", () => {
  const { jurisdictionRegistry, resolver } = setup();
  jurisdictionRegistry.register({
    id: "NG-OY-IB",
    level: "localAuthority",
    country: "NG",
    state: "Oyo",
    localAuthority: "Ibadan North",
    parentId: "NG-OY",
    name: "Ibadan North"
  });

  const result = resolver.resolve({
    projectJurisdiction: {
      country: "NG",
      state: "Oyo",
      localAuthority: "Ibadan North"
    },
    source: source("NG-OY-IB"),
    edition: { id: "ED-1", edition: "2026", status: "PUBLISHED" },
    assessedAt: timestamp
  });
  assert.equal(result.jurisdictionMatch, "MATCHED");

  assert.throws(() => resolver.resolve({
    projectJurisdiction: {
      country: "NG",
      state: "Lagos",
      localAuthority: "Ibadan North"
    },
    source: source("NG-OY-IB"),
    edition: { id: "ED-1", edition: "2026", status: "PUBLISHED" },
    assessedAt: timestamp
  }), /AFRICAD_REGULATORY_STATE_MISMATCH/);
});

test("matches an estate through its actual registered parent", () => {
  const { jurisdictionRegistry, resolver } = setup();
  jurisdictionRegistry.register({
    id: "NG-OY-EST",
    level: "estate",
    country: "NG",
    state: "Oyo",
    estate: "Example Estate",
    parentId: "NG-OY",
    name: "Example Estate"
  });

  const result = resolver.resolve({
    projectJurisdiction: {
      country: "NG",
      state: "Oyo",
      estate: "Example Estate"
    },
    source: source("NG-OY-EST"),
    edition: { id: "ED-1", edition: "2026", status: "PUBLISHED" },
    assessedAt: timestamp
  });
  assert.equal(result.jurisdictionMatch, "MATCHED");
});

test("matches a planning zone beneath its registered local authority", () => {
  const { jurisdictionRegistry, resolver } = setup();
  jurisdictionRegistry.register({
    id: "NG-OY-IB",
    level: "localAuthority",
    country: "NG",
    state: "Oyo",
    localAuthority: "Ibadan",
    parentId: "NG-OY",
    name: "Ibadan"
  });
  jurisdictionRegistry.register({
    id: "NG-OY-IB-Z1",
    level: "planningZone",
    country: "NG",
    state: "Oyo",
    localAuthority: "Ibadan",
    planningZone: "Zone 1",
    parentId: "NG-OY-IB",
    name: "Ibadan Zone 1"
  });

  const result = resolver.resolve({
    projectJurisdiction: {
      country: "NG",
      state: "Oyo",
      localAuthority: "Ibadan",
      planningZone: "Zone 1"
    },
    source: source("NG-OY-IB-Z1"),
    edition: { id: "ED-1", edition: "2026", status: "PUBLISHED" },
    assessedAt: timestamp
  });
  assert.equal(result.jurisdictionMatch, "MATCHED");
  assert.equal(result.scopeLevel, "planningZone");
});

test("resolves an estate and planning zone on separate registered branches", () => {
  const { jurisdictionRegistry, resolver } = setup();
  jurisdictionRegistry.register({
    id: "NG-OY-EST-BRANCH", level: "estate", country: "NG",
    state: "Oyo", estate: "Example Estate", parentId: "NG-OY",
    name: "Example Estate"
  });
  jurisdictionRegistry.register({
    id: "NG-OY-IB-BRANCH", level: "localAuthority", country: "NG",
    state: "Oyo", localAuthority: "Ibadan North", parentId: "NG-OY",
    name: "Ibadan North"
  });
  jurisdictionRegistry.register({
    id: "NG-OY-IB-ZONE-BRANCH", level: "planningZone", country: "NG",
    state: "Oyo", localAuthority: "Ibadan North",
    planningZone: "Zone Alpha", parentId: "NG-OY-IB-BRANCH",
    name: "Ibadan North Zone Alpha"
  });

  const result = resolver.resolve({
    projectJurisdiction: {
      country: "NG", state: "Oyo", estate: "Example Estate",
      localAuthority: "Ibadan North", planningZone: "Zone Alpha"
    },
    source: source("NG-OY-EST-BRANCH"),
    edition: { id: "ED-1", edition: "2026", status: "PUBLISHED" },
    assessedAt: timestamp
  });
  assert.equal(result.jurisdictionMatch, "MATCHED");
  assert.equal(result.sourceJurisdictionId, "NG-OY-EST-BRANCH");
  assert.equal(result.scopeLevel, "estate");
});

test("resolves a special planning area directly beneath a state alongside a local authority", () => {
  const { jurisdictionRegistry, resolver } = setup();
  jurisdictionRegistry.register({
    id: "NG-OY-IB-BRANCH-2", level: "localAuthority", country: "NG",
    state: "Oyo", localAuthority: "Ibadan North", parentId: "NG-OY",
    name: "Ibadan North"
  });
  jurisdictionRegistry.register({
    id: "NG-OY-SPA-BRANCH", level: "specialPlanningArea", country: "NG",
    state: "Oyo", specialPlanningArea: "Special Development Area",
    parentId: "NG-OY", name: "Special Development Area"
  });

  const result = resolver.resolve({
    projectJurisdiction: {
      country: "NG", state: "Oyo", localAuthority: "Ibadan North",
      specialPlanningArea: "Special Development Area"
    },
    source: source("NG-OY-SPA-BRANCH"),
    edition: { id: "ED-1", edition: "2026", status: "PUBLISHED" },
    assessedAt: timestamp
  });
  assert.equal(result.jurisdictionMatch, "MATCHED");
  assert.equal(result.sourceJurisdictionId, "NG-OY-SPA-BRANCH");
  assert.equal(result.scopeLevel, "specialPlanningArea");
});

test("requires verified nationwide legal scope for a country-level source", () => {
  const { resolver } = setup();
  const unverified = resolver.resolve({
    projectJurisdiction: { country: "NG", state: "Oyo" },
    source: source("NG", {
      verificationStatus: "LEGAL_STATUS_VERIFIED",
      metadata: {}
    }),
    edition: { id: "ED-1", edition: "2026", status: "IN_FORCE" },
    assessedAt: timestamp
  });
  assert.equal(unverified.jurisdictionMatch, "MATCHED");
  assert.equal(unverified.legalEffectStatus, "UNVERIFIED");
  assert.ok(unverified.reasonCodes.includes("LEGAL_APPLICABILITY_SCOPE_UNVERIFIED"));

  const result = resolver.resolve({
    projectJurisdiction: { country: "NG", state: "Oyo" },
    source: source("NG", {
      verificationStatus: "LEGAL_STATUS_VERIFIED",
      metadata: {
        legalApplicability: {
          status: "VERIFIED",
          scope: "NATIONWIDE",
          jurisdictionId: "NG",
          legalBasis: "Verified nationwide enabling instrument"
        }
      }
    }),
    edition: { id: "ED-1", edition: "2026", status: "IN_FORCE" },
    assessedAt: timestamp
  });
  assert.equal(result.jurisdictionMatch, "MATCHED");
  assert.equal(result.jurisdictionMatchBasis, "REGISTERED_COUNTRY_ANCESTRY_MATCH");
  assert.equal(result.legalBasis, "Verified nationwide enabling instrument");
  assert.equal(result.legalEffectStatus, "IN_FORCE");
});

test("requires exact jurisdiction-scoped legal evidence for subnational instruments", () => {
  const { resolver } = setup();
  const resolve = metadata => resolver.resolve({
    projectJurisdiction: { country: "NG", state: "Oyo" },
    source: source("NG-OY", {
      verificationStatus: "LEGAL_STATUS_VERIFIED",
      metadata: { legalApplicability: metadata }
    }),
    edition: { id: "ED-1", edition: "2026", status: "IN_FORCE" },
    assessedAt: timestamp
  });

  const valid = resolve({
    status: "VERIFIED",
    scope: "JURISDICTION",
    jurisdictionId: "NG-OY",
    legalBasis: "Verified Oyo State legal authority"
  });
  assert.equal(valid.legalEffectStatus, "IN_FORCE");
  assert.equal(valid.legalBasis, "Verified Oyo State legal authority");
  assert.equal(valid.reviewRequired, false);

  for (const invalid of [
    {
      status: "VERIFIED",
      scope: "JURISDICTION",
      jurisdictionId: "NG-LA",
      legalBasis: "Mismatched Lagos legal authority"
    },
    {
      status: "VERIFIED",
      scope: "NATIONWIDE",
      jurisdictionId: "NG",
      legalBasis: "Incorrect nationwide declaration"
    }
  ]) {
    const result = resolve(invalid);
    assert.equal(result.jurisdictionMatch, "MATCHED");
    assert.equal(result.legalEffectStatus, "UNVERIFIED");
    assert.equal(result.legalBasis, null);
    assert.equal(result.reviewRequired, true);
    assert.ok(result.reasonCodes.includes("LEGAL_APPLICABILITY_SCOPE_UNVERIFIED"));
  }
});

test("requires exact FCT jurisdiction evidence for federal-territory instruments", () => {
  const { resolver } = setup();
  const resolve = jurisdictionId => resolver.resolve({
    projectJurisdiction: { country: "NG", federalTerritory: "FCT" },
    source: source("NG-FC", {
      verificationStatus: "LEGAL_STATUS_VERIFIED",
      metadata: { legalApplicability: {
        status: "VERIFIED", scope: "JURISDICTION", jurisdictionId,
        legalBasis: "Verified FCT legal authority"
      } }
    }),
    edition: { id: "ED-1", edition: "2026", status: "IN_FORCE" },
    assessedAt: timestamp
  });

  assert.equal(resolve("NG-FC").legalEffectStatus, "IN_FORCE");
  const mismatch = resolve("NG-OY");
  assert.equal(mismatch.jurisdictionMatch, "MATCHED");
  assert.equal(mismatch.legalEffectStatus, "UNVERIFIED");
  assert.equal(mismatch.legalBasis, null);
});

test("requires exact local-authority evidence without cross-jurisdiction leakage", () => {
  const { jurisdictionRegistry, resolver } = setup();
  jurisdictionRegistry.register({
    id: "NG-OY-IB", level: "localAuthority", country: "NG",
    state: "Oyo", localAuthority: "Ibadan North",
    parentId: "NG-OY", name: "Ibadan North", rules: {}
  });

  const resolve = jurisdictionId => resolver.resolve({
    projectJurisdiction: {
      country: "NG", state: "Oyo", localAuthority: "Ibadan North"
    },
    source: source("NG-OY-IB", {
      verificationStatus: "LEGAL_STATUS_VERIFIED",
      metadata: { legalApplicability: {
        status: "VERIFIED", scope: "JURISDICTION", jurisdictionId,
        legalBasis: "Verified local planning authority"
      } }
    }),
    edition: { id: "ED-1", edition: "2026", status: "IN_FORCE" },
    assessedAt: timestamp
  });

  assert.equal(resolve("NG-OY-IB").legalEffectStatus, "IN_FORCE");
  const mismatch = resolve("NG-LA-IB");
  assert.equal(mismatch.jurisdictionMatch, "MATCHED");
  assert.equal(mismatch.legalEffectStatus, "UNVERIFIED");
  assert.equal(mismatch.legalBasis, null);
});

test("does not treat a published edition as legally in force", () => {
  const { resolver } = setup();
  const result = resolver.resolve({
    projectJurisdiction: { country: "NG", state: "Oyo" },
    source: source("NG-OY", { verificationStatus: "LEGAL_STATUS_VERIFIED" }),
    edition: { id: "ED-1", edition: "2026", status: "PUBLISHED" },
    assessedAt: timestamp
  });
  assert.equal(result.jurisdictionMatch, "MATCHED");
  assert.notEqual(result.legalEffectStatus, "IN_FORCE");
});

test("rejects editions outside their effective date range", () => {
  const { resolver } = setup();
  const result = resolver.resolve({
    projectJurisdiction: { country: "NG", state: "Oyo" },
    source: source("NG-OY", { verificationStatus: "LEGAL_STATUS_VERIFIED" }),
    edition: {
      id: "ED-1",
      edition: "2026",
      status: "IN_FORCE",
      effectiveFrom: "2027-01-01"
    },
    assessedAt: timestamp
  });
  assert.equal(result.jurisdictionMatch, "MATCHED");
  assert.notEqual(result.legalEffectStatus, "IN_FORCE");
});
