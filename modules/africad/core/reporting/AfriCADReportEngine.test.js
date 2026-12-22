import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCADReportEngine } from "./AfriCADReportEngine.js";
import { createAfriCADReport } from "./AfriCADReportSchema.js";

const model = (jurisdiction) => createAfriCADBuildingModel({
  project: { id: "report-test", name: "Report Test", ...(jurisdiction ? { jurisdiction } : {}) },
  site: { width: 30000, depth: 30000 },
  building: { width: 12000, depth: 10000 },
  storeys: [{
    id: "ground",
    height: 3000,
    rooms: [{ id: "living", name: "Living Room", x: 0, y: 0, width: 5000, depth: 4000 }]
  }]
});

test("generates deterministic architectural room schedules from canonical dimensions", () => {
  const report = createAfriCADReportEngine().generate({
    model: model(),
    buildingType: "bungalow",
    discipline: "architecture",
    generatedAt: "2026-12-13T12:00:00.000Z"
  });
  assert.equal(report.sections[0].results[0].buildingType, "bungalow");
  assert.equal(report.sections[0].results[0].storeyCount, 1);
  assert.equal(report.sections[0].results[0].roomCount, 1);
  assert.equal(report.sections[0].results[0].totalRoomFloorAreaM2, 20);
  assert.equal(report.status, "UNVERIFIED");
});

function partitionModel(type, height) {
  return createAfriCADBuildingModel({
    project: { id: "partition-report-test", name: "Partition Report Test" },
    site: { width: 30000, depth: 30000 },
    building: { width: 12000, depth: 10000 },
    storeys: [{
      id: "ground", height: 3000, livingDiningArrangement: type, clearPassageWidthMm: 1200,
      rooms: [
        { id: "living", name: "Living Room", type: "livingRoom", x: 0, y: 0, width: 5000, depth: 4000 },
        { id: "dining", name: "Dining Room", type: "diningRoom", x: 5000, y: 0, width: 4000, depth: 4000 }
      ],
      partitions: [{
        id: "living-dining-partition", type, roomA: "living", roomB: "dining",
        start: { x: 5000, y: 0 }, end: { x: 5000, y: 2800 },
        thickness: 150, height, material: "rendered block"
      }]
    }]
  });
}

test("reports half-wall and decorative partition quantities without market pricing", () => {
  for (const [type, height, faceArea, volume] of [
    ["HALF_WALL_DEMARCATION", 1100, 3.08, 0.462],
    ["DECORATIVE_PARTITION", 2200, 6.16, 0.924]
  ]) {
    const report = createAfriCADReportEngine().generate({
      model: partitionModel(type, height), discipline: "architecture",
      generatedAt: "2026-12-13T12:00:00.000Z"
    });
    const result = report.sections[0].results[0];
    const storey = result.storeys[0];
    const [quantity] = storey.partitionQuantities;
    assert.equal(storey.livingDiningArrangement, type);
    assert.equal(storey.clearPassageWidthMm, 1200);
    assert.equal(quantity.type, type);
    assert.equal(quantity.material, "rendered block");
    assert.equal(quantity.lengthMm, 2800);
    assert.equal(quantity.thicknessMm, 150);
    assert.equal(quantity.heightMm, height);
    assert.equal(quantity.singleFaceAreaM2, faceArea);
    assert.equal(quantity.bothFacesAreaM2, faceArea * 2);
    assert.equal(quantity.volumeM3, volume);
    assert.equal(storey.partitionQuantityTotals.partitionCount, 1);
    assert.equal(result.partitionQuantityTotals.totalVolumeM3, volume);
    assert.ok(report.sections[0].assumptions.some(item => item.includes("market prices")));
  }
});

test("reports zero partition quantities for the default open-plan arrangement", () => {
  const report = createAfriCADReportEngine().generate({
    model: model(), discipline: "architecture",
    generatedAt: "2026-12-13T12:00:00.000Z"
  });
  const result = report.sections[0].results[0];
  assert.equal(result.storeys[0].livingDiningArrangement, "OPEN_PLAN");
  assert.deepEqual(result.storeys[0].partitionQuantities, []);
  assert.equal(result.partitionQuantityTotals.partitionCount, 0);
  assert.equal(result.partitionQuantityTotals.totalVolumeM3, 0);
});

test("accepts explicit calculation and validation results without inventing them", () => {
  const report = createAfriCADReportEngine().generate({
    model: model(),
    discipline: "structural",
    generatedAt: "2026-12-13T12:00:00.000Z",
    calculationResults: [{
      id: "beam-check",
      title: "Beam calculation",
      status: "CALCULATED",
      results: [{ memberId: "B1", utilization: 0.72 }]
    }],
    validationResults: [{
      id: "design-check",
      title: "Design verification",
      status: "UNVERIFIED",
      warnings: ["Independent engineering review required."]
    }]
  });
  assert.equal(report.sections.length, 2);
  assert.equal(report.sections[0].results[0].utilization, 0.72);
  assert.equal(report.sections[1].status, "UNVERIFIED");
});

test("rejects invalid report status and duplicate section identifiers", () => {
  const base = {
    id: "r1", projectId: "p1", discipline: "architecture",
    revision: "1", generatedAt: "2026-12-13T12:00:00.000Z",
    status: "INVALID", sections: []
  };
  assert.throws(() => createAfriCADReport(base), /AFRICAD_REPORT_STATUS_INVALID/);
  assert.throws(() => createAfriCADReport({
    ...base, status: "UNVERIFIED",
    sections: [
      { id: "same", title: "A", status: "CALCULATED" },
      { id: "same", title: "B", status: "CALCULATED" }
    ]
  }), /AFRICAD_REPORT_SECTION_DUPLICATE/);
});


test("resolves only the selected Nigerian state profile in report snapshots", () => {
  for (const [state, expectedId] of [["Oyo", "NG-OY"], ["Lagos", "NG-LA"], ["Enugu", "NG-EN"]]) {
    const report = createAfriCADReportEngine().generate({
      model: model({ country: "NG", state }),
      discipline: "architecture",
      generatedAt: "2026-12-13T12:00:00.000Z"
    });
    const snapshot = report.standards.jurisdiction;
    assert.deepEqual(snapshot.appliedProfiles.map(profile => profile.id), ["NG", expectedId]);
    assert.ok(snapshot.warnings.some(warning => typeof warning === "object" && warning.profileId === expectedId && warning.code === "AFRICAD_STANDARDS_PROFILE_NOT_VERIFIED"));
  }
});

test("keeps the national baseline when no state is selected", () => {
  const report = createAfriCADReportEngine().generate({
    model: model(),
    discipline: "architecture",
    generatedAt: "2026-12-13T12:00:00.000Z"
  });
  assert.deepEqual(report.standards.jurisdiction.appliedProfiles.map(profile => profile.id), ["NG"]);
  assert.equal(report.standards.jurisdiction.state, null);
});

test("reports missing local authority profiles without inventing rules", () => {
  const report = createAfriCADReportEngine().generate({
    model: model({ country: "NG", state: "Oyo", localAuthority: "Ibadan North" }),
    discipline: "architecture",
    generatedAt: "2026-12-13T12:00:00.000Z"
  });
  const snapshot = report.standards.jurisdiction;
  assert.deepEqual(snapshot.appliedProfiles.map(profile => profile.id), ["NG", "NG-OY"]);
  assert.ok(snapshot.warnings.includes("AFRICAD_STANDARDS_LOCAL_AUTHORITY_PROFILE_NOT_FOUND"));
  assert.deepEqual(snapshot.rules, {});
});

import { createAfriCADRegulatoryRegistry } from "../regulatory/AfriCADRegulatoryRegistry.js";
import { createAfriCADRegulatoryProvenanceRegistry } from "../regulatory/AfriCADRegulatoryProvenanceRegistry.js";

const regulatorySource = () => ({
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
      title: "Development permission",
      requirementId: "PLANNING-PERMISSION"
    }]
  }]
});

test("embeds exact immutable regulatory source, edition and provision snapshots", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [regulatorySource()] });
  const report = createAfriCADReportEngine({ regulatoryRegistry: registry }).generate({
    model: model({ country: "NG", state: "Oyo" }),
    discipline: "architecture",
    generatedAt: "2026-12-13T12:00:00.000Z",
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST",
      editionId: "ED-2026",
      provisionId: "P-001",
      sectionId: "architectural-room-schedule"
    }]
  });

  const [reference] = report.regulatoryReferences;
  assert.equal(reference.source.id, "NG-OY-TEST");
  assert.equal(reference.source.verificationStatus, "SOURCE_IDENTIFIED");
  assert.equal(reference.edition.id, "ED-2026");
  assert.equal(reference.edition.status, "PUBLISHED");
  assert.equal(reference.provision.reference, "Section 4(1)");
  assert.equal(reference.requirementId, "PLANNING-PERMISSION");
  assert.equal(reference.sectionId, "architectural-room-schedule");
  assert.equal(reference.capturedAt, report.generatedAt);
  assert.equal(reference.applicability.jurisdictionMatch, "MATCHED");
  assert.equal(reference.applicability.jurisdictionMatchBasis, "REGISTERED_STATE_ANCESTRY_MATCH");
  assert.equal(reference.applicability.legalBasis, null);
  assert.equal(reference.applicability.legalEffectStatus, "UNVERIFIED");
  assert.equal(reference.applicability.reviewRequired, true);
  assert.ok(Object.isFrozen(reference.applicability));
  assert.ok(Object.isFrozen(reference));
  assert.ok(Object.isFrozen(reference.source));
  assert.ok(Object.isFrozen(reference.provision));
  assert.throws(() => { reference.source.title = "Tampered"; }, TypeError);

  registry.registerVersion("NG-OY-TEST", {
    id: "ED-2027",
    edition: "2027 edition",
    status: "PUBLISHED"
  });
  assert.equal(report.regulatoryReferences[0].edition.id, "ED-2026");
});

test("rejects missing geographic provenance and malformed legal-basis evidence", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [regulatorySource()] });
  const report = createAfriCADReportEngine({ regulatoryRegistry: registry }).generate({
    model: model({ country: "NG", state: "Oyo" }),
    discipline: "architecture",
    generatedAt: "2026-12-13T12:00:00.000Z",
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST", editionId: "ED-2026", provisionId: "P-001"
    }]
  });

  assert.equal(report.regulatoryReferences[0].applicability.legalBasis, null);

  const missingProvenance = structuredClone(report);
  delete missingProvenance.regulatoryReferences[0].applicability.jurisdictionMatchBasis;
  assert.throws(() => createAfriCADReport(missingProvenance),
    /AFRICAD_REPORT_REGULATORY_APPLICABILITY_INVALID/);

  const malformedLegalBasis = structuredClone(report);
  malformedLegalBasis.regulatoryReferences[0].applicability.legalBasis = 42;
  assert.throws(() => createAfriCADReport(malformedLegalBasis),
    /AFRICAD_REPORT_REGULATORY_APPLICABILITY_INVALID/);
});

test("rejects contradictory regulatory legal-effect claims", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [regulatorySource()] });
  const report = createAfriCADReportEngine({ regulatoryRegistry: registry }).generate({
    model: model({ country: "NG", state: "Oyo" }),
    discipline: "architecture",
    generatedAt: "2026-12-13T12:00:00.000Z",
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST", editionId: "ED-2026", provisionId: "P-001"
    }]
  });

  const falseLegalBasis = structuredClone(report);
  falseLegalBasis.regulatoryReferences[0].applicability.legalBasis =
    "Unverified legal authority";
  assert.throws(
    () => createAfriCADReport(falseLegalBasis),
    /AFRICAD_REPORT_REGULATORY_LEGAL_EFFECT_INCONSISTENT/
  );

  const falseInForce = structuredClone(report);
  const applicability = falseInForce.regulatoryReferences[0].applicability;
  applicability.sourceVerificationStatus = "LEGAL_STATUS_VERIFIED";
  falseInForce.regulatoryReferences[0].source.verificationStatus =
    "LEGAL_STATUS_VERIFIED";
  applicability.legalBasis = "Verified legal authority";
  applicability.legalEffectStatus = "IN_FORCE";
  applicability.reviewRequired = false;
  applicability.reasonCodes = [];
  assert.throws(
    () => createAfriCADReport(falseInForce),
    /AFRICAD_REPORT_REGULATORY_LEGAL_EFFECT_INCONSISTENT/
  );

  const falseReviewState = structuredClone(report);
  falseReviewState.regulatoryReferences[0].applicability.reviewRequired = false;
  assert.throws(
    () => createAfriCADReport(falseReviewState),
    /AFRICAD_REPORT_REGULATORY_LEGAL_EFFECT_INCONSISTENT/
  );
});

test("rejects regulatory snapshots that contradict applicability provenance", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [regulatorySource()] });
  const report = createAfriCADReportEngine({ regulatoryRegistry: registry }).generate({
    model: model({ country: "NG", state: "Oyo" }),
    discipline: "architecture",
    generatedAt: "2026-12-13T12:00:00.000Z",
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST", editionId: "ED-2026", provisionId: "P-001"
    }]
  });

  for (const mutate of [
    copy => { copy.regulatoryReferences[0].source.jurisdictionId = "NG-LA"; },
    copy => { copy.regulatoryReferences[0].source.verificationStatus = "LEGAL_STATUS_VERIFIED"; },
    copy => { copy.regulatoryReferences[0].edition.status = "IN_FORCE"; }
  ]) {
    const inconsistent = structuredClone(report);
    mutate(inconsistent);
    assert.throws(
      () => createAfriCADReport(inconsistent),
      /AFRICAD_REPORT_REGULATORY_SNAPSHOT_APPLICABILITY_MISMATCH/
    );
  }
});

test("rejects regulatory references when no registry is configured", () => {
  assert.throws(() => createAfriCADReportEngine().generate({
    model: model(),
    discipline: "structural",
    generatedAt: "2026-12-13T12:00:00.000Z",
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST", editionId: "ED-2026", provisionId: "P-001"
    }]
  }), /AFRICAD_REPORT_REGULATORY_REGISTRY_REQUIRED/);
});

test("rejects missing regulatory source, edition and provision", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [regulatorySource()] });
  const engine = createAfriCADReportEngine({ regulatoryRegistry: registry });
  const base = {
    model: model(),
    discipline: "structural",
    generatedAt: "2026-12-13T12:00:00.000Z"
  };

  assert.throws(() => engine.generate({
    ...base,
    regulatoryReferences: [{
      sourceId: "MISSING", editionId: "ED-2026", provisionId: "P-001"
    }]
  }), /AFRICAD_REPORT_REGULATORY_SOURCE_NOT_FOUND/);

  assert.throws(() => engine.generate({
    ...base,
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST", editionId: "MISSING", provisionId: "P-001"
    }]
  }), /AFRICAD_REPORT_REGULATORY_EDITION_NOT_FOUND/);

  assert.throws(() => engine.generate({
    ...base,
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST", editionId: "ED-2026", provisionId: "MISSING"
    }]
  }), /AFRICAD_REPORT_REGULATORY_PROVISION_NOT_FOUND/);
});

test("rejects invalid section and conflicting requirement links", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [regulatorySource()] });
  const engine = createAfriCADReportEngine({ regulatoryRegistry: registry });
  const base = {
    model: model(),
    discipline: "structural",
    generatedAt: "2026-12-13T12:00:00.000Z"
  };

  assert.throws(() => engine.generate({
    ...base,
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST", editionId: "ED-2026", provisionId: "P-001",
      sectionId: "not-a-report-section"
    }]
  }), /AFRICAD_REPORT_REGULATORY_SECTION_NOT_FOUND/);

  assert.throws(() => engine.generate({
    ...base,
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST", editionId: "ED-2026", provisionId: "P-001",
      requirementId: "DIFFERENT-REQUIREMENT"
    }]
  }), /AFRICAD_REPORT_REGULATORY_REQUIREMENT_MISMATCH/);
});


test("captures immutable edition-specific provenance without upgrading legal status", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [regulatorySource()] });
  const provenance = createAfriCADRegulatoryProvenanceRegistry({ regulatoryRegistry: registry });
  provenance.register({
    id: "EVIDENCE-001",
    sourceId: "NG-OY-TEST",
    editionId: "ED-2026",
    evidenceType: "OFFICIAL_PUBLICATION",
    description: "Synthetic publication evidence for testing.",
    recordedAt: "2026-12-13T10:00:00.000Z",
    recordedBy: "test-reviewer",
    conclusion: "SUPPORTS_AUTHENTICITY",
    contentHash: "a".repeat(64)
  });
  const report = createAfriCADReportEngine({
    regulatoryRegistry: registry,
    regulatoryProvenanceRegistry: provenance
  }).generate({
    model: model({ country: "NG", state: "Oyo" }),
    discipline: "architecture",
    generatedAt: "2026-12-13T12:00:00.000Z",
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST", editionId: "ED-2026", provisionId: "P-001"
    }]
  });
  const reference = report.regulatoryReferences[0];
  assert.equal(reference.provenance.status, "EVIDENCE_RECORDED");
  assert.equal(reference.provenance.reviewRequired, false);
  assert.equal(reference.provenance.evidence[0].id, "EVIDENCE-001");
  assert.equal(reference.source.verificationStatus, "SOURCE_IDENTIFIED");
  assert.equal(reference.applicability.legalEffectStatus, "UNVERIFIED");
  assert.ok(Object.isFrozen(reference.provenance));
  assert.ok(Object.isFrozen(reference.provenance.evidence[0]));
});

test("marks absent provenance as missing and requires review", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [regulatorySource()] });
  const report = createAfriCADReportEngine({ regulatoryRegistry: registry }).generate({
    model: model({ country: "NG", state: "Oyo" }),
    discipline: "architecture",
    generatedAt: "2026-12-13T12:00:00.000Z",
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST", editionId: "ED-2026", provisionId: "P-001"
    }]
  });
  assert.equal(report.regulatoryReferences[0].provenance.status, "MISSING");
  assert.equal(report.regulatoryReferences[0].provenance.reviewRequired, true);
  assert.deepEqual(report.regulatoryReferences[0].provenance.evidence, []);
});

test("flags contradictory provenance without changing legal applicability", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [regulatorySource()] });
  const provenance = createAfriCADRegulatoryProvenanceRegistry({ regulatoryRegistry: registry });
  provenance.register({
    id: "EVIDENCE-CONTRADICTION",
    sourceId: "NG-OY-TEST",
    editionId: "ED-2026",
    evidenceType: "LEGAL_STATUS_RECORD",
    description: "Synthetic contradictory evidence.",
    recordedAt: "2026-12-13T10:00:00.000Z",
    recordedBy: "test-reviewer",
    conclusion: "CONTRADICTS"
  });
  const report = createAfriCADReportEngine({
    regulatoryRegistry: registry,
    regulatoryProvenanceRegistry: provenance
  }).generate({
    model: model({ country: "NG", state: "Oyo" }),
    discipline: "architecture",
    generatedAt: "2026-12-13T12:00:00.000Z",
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST", editionId: "ED-2026", provisionId: "P-001"
    }]
  });
  const reference = report.regulatoryReferences[0];
  assert.equal(reference.provenance.status, "CONTRADICTORY");
  assert.equal(reference.provenance.reviewRequired, true);
  assert.equal(reference.applicability.legalEffectStatus, "UNVERIFIED");
  assert.equal(reference.source.verificationStatus, "SOURCE_IDENTIFIED");
});

test("rejects provenance evidence attached to a different source or edition", () => {
  const registry = createAfriCADRegulatoryRegistry({ sources: [regulatorySource()] });
  const report = createAfriCADReportEngine({ regulatoryRegistry: registry }).generate({
    model: model({ country: "NG", state: "Oyo" }),
    discipline: "architecture",
    generatedAt: "2026-12-13T12:00:00.000Z",
    regulatoryReferences: [{
      sourceId: "NG-OY-TEST", editionId: "ED-2026", provisionId: "P-001"
    }]
  });
  const altered = structuredClone(report);
  altered.regulatoryReferences[0].provenance.evidence.push({
    id: "FOREIGN-EVIDENCE",
    sourceId: "NG-LA-OTHER",
    editionId: "ED-2026",
    evidenceType: "OFFICIAL_PUBLICATION",
    description: "Evidence from a different jurisdictional source.",
    recordedAt: "2026-12-13T10:00:00.000Z",
    recordedBy: "test-reviewer",
    conclusion: "SUPPORTS_AUTHENTICITY"
  });
  altered.regulatoryReferences[0].provenance.status = "EVIDENCE_RECORDED";
  altered.regulatoryReferences[0].provenance.reviewRequired = false;
  assert.throws(
    () => createAfriCADReport(altered),
    /AFRICAD_REPORT_REGULATORY_PROVENANCE_EVIDENCE_INVALID/
  );
});

test("keeps reports without regulatory references backward-compatible", () => {
  const report = createAfriCADReportEngine().generate({
    model: model(),
    discipline: "structural",
    generatedAt: "2026-12-13T12:00:00.000Z"
  });
  assert.deepEqual(report.regulatoryReferences, []);
});
