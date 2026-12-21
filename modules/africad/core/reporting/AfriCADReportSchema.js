import { isAfriCADReportStatus } from "./AfriCADReportStatus.js";

const fail = code => { throw new Error(code); };
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const clone = value => structuredClone(value);
const deepFreeze = value => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
};
const DISCIPLINES = Object.freeze([
  "architecture", "structural", "plumbing", "electrical",
  "mechanical", "object-library", "integrated"
]);

function validateTimestamp(value, errorCode) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value)) ||
      !/(Z|[+-]\d{2}:\d{2})$/.test(value)) fail(errorCode);
}

function validateRegulatoryReferences(references, sectionIds) {
  if (!Array.isArray(references)) fail("AFRICAD_REPORT_REGULATORY_REFERENCES_INVALID");
  const ids = new Set();

  for (const reference of references) {
    if (!isObject(reference) ||
        typeof reference.referenceId !== "string" || !reference.referenceId.trim() ||
        !isObject(reference.source) ||
        !isObject(reference.edition) ||
        !isObject(reference.provision) ||
        !isObject(reference.applicability)) {
      fail("AFRICAD_REPORT_REGULATORY_REFERENCE_INVALID");
    }
    if (ids.has(reference.referenceId)) {
      fail("AFRICAD_REPORT_REGULATORY_REFERENCE_DUPLICATE");
    }
    ids.add(reference.referenceId);

    if (reference.sectionId != null) {
      if (typeof reference.sectionId !== "string" ||
          !sectionIds.has(reference.sectionId)) {
        fail("AFRICAD_REPORT_REGULATORY_SECTION_NOT_FOUND");
      }
    }
    if (reference.requirementId != null &&
        (typeof reference.requirementId !== "string" || !reference.requirementId.trim())) {
      fail("AFRICAD_REPORT_REGULATORY_REQUIREMENT_ID_INVALID");
    }

    for (const [key, fields] of [
      ["source", ["id", "title", "sourceType", "jurisdictionId", "issuer", "verificationStatus"]],
      ["edition", ["id", "edition"]],
      ["provision", ["id", "reference", "title"]]
    ]) {
      for (const field of fields) {
        if (typeof reference[key][field] !== "string" || !reference[key][field].trim()) {
          fail("AFRICAD_REPORT_REGULATORY_SNAPSHOT_INVALID");
        }
      }
    }
    const provenance = reference.provenance;
    const validEvidenceTypes = [
      "OFFICIAL_PUBLICATION", "ISSUING_AUTHORITY_CONFIRMATION", "GAZETTE_RECORD",
      "LEGAL_STATUS_RECORD", "RETRIEVAL_RECORD", "TECHNICAL_REVIEW", "OTHER"
    ];
    const validConclusions = [
      "SUPPORTS_AUTHENTICITY", "SUPPORTS_LEGAL_STATUS",
      "SUPPORTS_TECHNICAL_VALIDITY", "CONTRADICTS", "INCONCLUSIVE"
    ];
    if (!isObject(provenance) ||
        provenance.schemaVersion !== 1 ||
        provenance.sourceId !== reference.source.id ||
        provenance.editionId !== reference.edition.id ||
        !["MISSING", "INCOMPLETE", "CONTRADICTORY", "EVIDENCE_RECORDED"].includes(provenance.status) ||
        typeof provenance.reviewRequired !== "boolean" ||
        !Array.isArray(provenance.evidence)) {
      fail("AFRICAD_REPORT_REGULATORY_PROVENANCE_INVALID");
    }
    const evidenceIds = new Set();
    for (const evidence of provenance.evidence) {
      if (!isObject(evidence) ||
          typeof evidence.id !== "string" || !evidence.id.trim() ||
          evidenceIds.has(evidence.id) ||
          evidence.sourceId !== provenance.sourceId ||
          evidence.editionId !== provenance.editionId ||
          !validEvidenceTypes.includes(evidence.evidenceType) ||
          typeof evidence.description !== "string" || !evidence.description.trim() ||
          typeof evidence.recordedBy !== "string" || !evidence.recordedBy.trim() ||
          typeof evidence.recordedAt !== "string" ||
          !Number.isFinite(Date.parse(evidence.recordedAt)) ||
          (evidence.conclusion != null && !validConclusions.includes(evidence.conclusion)) ||
          (evidence.contentHash != null &&
            (typeof evidence.contentHash !== "string" || !/^[a-f0-9]{64}$/.test(evidence.contentHash))) ||
          (evidence.sourceUrl != null &&
            (typeof evidence.sourceUrl !== "string" || !(evidence.sourceUrl.startsWith("https://") || evidence.sourceUrl.startsWith("http://"))))) {
        fail("AFRICAD_REPORT_REGULATORY_PROVENANCE_EVIDENCE_INVALID");
      }
      evidenceIds.add(evidence.id);
    }
    const hasContradiction = provenance.evidence.some(item => item.conclusion === "CONTRADICTS");
    const hasIncompleteEvidence = provenance.evidence.some(item =>
      !item.conclusion || item.conclusion === "INCONCLUSIVE"
    );
    const expectedProvenanceStatus = provenance.evidence.length === 0
      ? "MISSING"
      : hasContradiction
        ? "CONTRADICTORY"
        : hasIncompleteEvidence
          ? "INCOMPLETE"
          : "EVIDENCE_RECORDED";
    if (provenance.status !== expectedProvenanceStatus ||
        provenance.reviewRequired !== ["MISSING", "INCOMPLETE", "CONTRADICTORY"].includes(expectedProvenanceStatus)) {
      fail("AFRICAD_REPORT_REGULATORY_PROVENANCE_STATUS_INCONSISTENT");
    }

    const applicability = reference.applicability;
    if (applicability.status !== "JURISDICTION_MATCHED" ||
        applicability.jurisdictionMatch !== "MATCHED" ||
        typeof applicability.projectJurisdictionId !== "string" || !applicability.projectJurisdictionId.trim() ||
        typeof applicability.sourceJurisdictionId !== "string" || !applicability.sourceJurisdictionId.trim() ||
        !["country", "state", "federalTerritory", "localAuthority", "estate", "planningZone", "specialPlanningArea"].includes(applicability.scopeLevel) ||
        typeof applicability.jurisdictionMatchBasis !== "string" || !applicability.jurisdictionMatchBasis.trim() ||
        !(applicability.legalBasis === null ||
          (typeof applicability.legalBasis === "string" && !!applicability.legalBasis.trim())) ||
        !["IN_FORCE", "PARTIALLY_IN_FORCE", "NOT_IN_FORCE", "UNVERIFIED", "UNKNOWN"].includes(applicability.legalEffectStatus) ||
        typeof applicability.reviewRequired !== "boolean" ||
        !Array.isArray(applicability.reasonCodes) ||
        typeof applicability.sourceVerificationStatus !== "string" ||
        typeof applicability.editionStatus !== "string") {
      fail("AFRICAD_REPORT_REGULATORY_APPLICABILITY_INVALID");
    }
    if (
      reference.source.jurisdictionId !== applicability.sourceJurisdictionId ||
      (reference.source.verificationStatus ?? "UNVERIFIED") !==
        applicability.sourceVerificationStatus ||
      (reference.edition.status ?? "UNKNOWN") !== applicability.editionStatus
    ) {
      fail("AFRICAD_REPORT_REGULATORY_SNAPSHOT_APPLICABILITY_MISMATCH");
    }

    const inForce = ["IN_FORCE", "PARTIALLY_IN_FORCE"].includes(
      applicability.legalEffectStatus
    );
    const validSourceStatuses = [
      "UNVERIFIED", "SOURCE_IDENTIFIED", "AUTHENTICITY_VERIFIED",
      "LEGAL_STATUS_VERIFIED", "TECHNICAL_REVIEWED", "WITHDRAWN",
      "SUPERSEDED", "DISPUTED"
    ];
    const validEditionStatuses = [
      "DRAFT", "PUBLISHED", "IN_FORCE", "PARTIALLY_IN_FORCE",
      "SUPERSEDED", "WITHDRAWN", "UNKNOWN"
    ];

    if (
      !validSourceStatuses.includes(applicability.sourceVerificationStatus) ||
      !validEditionStatuses.includes(applicability.editionStatus) ||
      applicability.reasonCodes.some(
        code => typeof code !== "string" || !code.trim()
      ) ||
      new Set(applicability.reasonCodes).size !== applicability.reasonCodes.length ||
      (applicability.legalBasis !== null &&
        applicability.sourceVerificationStatus !== "LEGAL_STATUS_VERIFIED") ||
      applicability.reviewRequired === inForce ||
      (inForce && (
        applicability.editionStatus !== applicability.legalEffectStatus ||
        applicability.sourceVerificationStatus !== "LEGAL_STATUS_VERIFIED" ||
        !applicability.legalBasis ||
        applicability.reasonCodes.length !== 0
      )) ||
      (!inForce && applicability.reasonCodes.length === 0)
    ) {
      fail("AFRICAD_REPORT_REGULATORY_LEGAL_EFFECT_INCONSISTENT");
    }

    validateTimestamp(
      applicability.assessedAt,
      "AFRICAD_REPORT_REGULATORY_APPLICABILITY_TIMESTAMP_INVALID"
    );
    validateTimestamp(reference.capturedAt, "AFRICAD_REPORT_REGULATORY_CAPTURED_AT_INVALID");
  }
}

export function createAfriCADReport(input = {}) {
  if (!isObject(input)) fail("AFRICAD_REPORT_INPUT_INVALID");
  for (const key of ["id", "projectId", "revision", "generatedAt"]) {
    if (typeof input[key] !== "string" || !input[key].trim()) {
      const field = key.replace(/[A-Z]/g, letter => "_" + letter).toUpperCase();
      fail("AFRICAD_REPORT_" + field + "_REQUIRED");
    }
  }
  validateTimestamp(input.generatedAt, "AFRICAD_REPORT_GENERATED_AT_INVALID");
  if (!DISCIPLINES.includes(input.discipline)) fail("AFRICAD_REPORT_DISCIPLINE_INVALID");
  if (!isAfriCADReportStatus(input.status)) fail("AFRICAD_REPORT_STATUS_INVALID");
  if (!Array.isArray(input.sections)) fail("AFRICAD_REPORT_SECTIONS_INVALID");
  if (!isObject(input.source ?? {})) fail("AFRICAD_REPORT_SOURCE_INVALID");
  if (!isObject(input.standards ?? {})) fail("AFRICAD_REPORT_STANDARDS_INVALID");

  if (input.status === "APPROVED") {
    const approval = input.approval;
    if (!isObject(approval) ||
        typeof approval.reviewer !== "string" || !approval.reviewer.trim() ||
        typeof approval.authority !== "string" || !approval.authority.trim() ||
        typeof approval.approvedAt !== "string" ||
        !Number.isFinite(Date.parse(approval.approvedAt)) ||
        !/(Z|[+-]\d{2}:\d{2})$/.test(approval.approvedAt)) {
      fail("AFRICAD_REPORT_APPROVAL_METADATA_REQUIRED");
    }
  }

  const ids = new Set();
  const sections = input.sections.map(section => {
    if (!isObject(section) || typeof section.id !== "string" || !section.id.trim() ||
        typeof section.title !== "string" || !section.title.trim()) {
      fail("AFRICAD_REPORT_SECTION_INVALID");
    }
    if (ids.has(section.id)) fail("AFRICAD_REPORT_SECTION_DUPLICATE");
    ids.add(section.id);
    if (!isAfriCADReportStatus(section.status)) fail("AFRICAD_REPORT_SECTION_STATUS_INVALID");
    for (const key of ["results", "assumptions", "warnings", "issues"]) {
      if (section[key] !== undefined && !Array.isArray(section[key])) {
        fail("AFRICAD_REPORT_SECTION_COLLECTION_INVALID");
      }
    }
    return {
      id: section.id,
      title: section.title,
      status: section.status,
      results: clone(section.results ?? []),
      assumptions: clone(section.assumptions ?? []),
      warnings: clone(section.warnings ?? []),
      issues: clone(section.issues ?? [])
    };
  });

  const regulatoryReferences = input.regulatoryReferences ?? [];
  validateRegulatoryReferences(regulatoryReferences, ids);

  return deepFreeze({
    schemaVersion: 1,
    id: input.id,
    projectId: input.projectId,
    discipline: input.discipline,
    revision: input.revision,
    generatedAt: input.generatedAt,
    status: input.status,
    approval: input.approval == null ? null : clone(input.approval),
    source: clone(input.source ?? {}),
    standards: clone(input.standards ?? {}),
    sections,
    regulatoryReferences: clone(regulatoryReferences)
  });
}

export const AFRICAD_REPORT_DISCIPLINES = DISCIPLINES;
