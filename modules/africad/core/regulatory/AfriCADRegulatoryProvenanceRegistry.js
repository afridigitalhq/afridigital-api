const fail = code => { throw new Error(code); };
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const clone = value => structuredClone(value);
const freeze = value => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) freeze(item);
  }
  return value;
};

export const AFRICAD_REGULATORY_EVIDENCE_TYPES = Object.freeze([
  "OFFICIAL_PUBLICATION",
  "ISSUING_AUTHORITY_CONFIRMATION",
  "GAZETTE_RECORD",
  "LEGAL_STATUS_RECORD",
  "RETRIEVAL_RECORD",
  "TECHNICAL_REVIEW",
  "OTHER"
]);

export const AFRICAD_REGULATORY_EVIDENCE_CONCLUSIONS = Object.freeze([
  "SUPPORTS_AUTHENTICITY",
  "SUPPORTS_LEGAL_STATUS",
  "SUPPORTS_TECHNICAL_VALIDITY",
  "CONTRADICTS",
  "INCONCLUSIVE"
]);

function requiredString(value, code) {
  if (typeof value !== "string" || !value.trim()) fail(code);
}

function validateEvidence(evidence) {
  if (!isObject(evidence)) fail("AFRICAD_REGULATORY_EVIDENCE_INVALID");

  for (const [key, code] of [
    ["id", "AFRICAD_REGULATORY_EVIDENCE_ID_REQUIRED"],
    ["sourceId", "AFRICAD_REGULATORY_EVIDENCE_SOURCE_REQUIRED"],
    ["editionId", "AFRICAD_REGULATORY_EVIDENCE_EDITION_REQUIRED"],
    ["evidenceType", "AFRICAD_REGULATORY_EVIDENCE_TYPE_REQUIRED"],
    ["description", "AFRICAD_REGULATORY_EVIDENCE_DESCRIPTION_REQUIRED"],
    ["recordedAt", "AFRICAD_REGULATORY_EVIDENCE_TIMESTAMP_REQUIRED"],
    ["recordedBy", "AFRICAD_REGULATORY_EVIDENCE_RECORDED_BY_REQUIRED"]
  ]) requiredString(evidence[key], code);

  if (!AFRICAD_REGULATORY_EVIDENCE_TYPES.includes(evidence.evidenceType)) {
    fail("AFRICAD_REGULATORY_EVIDENCE_TYPE_INVALID");
  }

  if (!Number.isFinite(Date.parse(evidence.recordedAt))) {
    fail("AFRICAD_REGULATORY_EVIDENCE_TIMESTAMP_INVALID");
  }

  if (evidence.conclusion != null &&
      !AFRICAD_REGULATORY_EVIDENCE_CONCLUSIONS.includes(evidence.conclusion)) {
    fail("AFRICAD_REGULATORY_EVIDENCE_CONCLUSION_INVALID");
  }

  for (const key of ["sourceUrl", "publicationReference", "verificationMethod", "reviewerId"]) {
    if (evidence[key] != null) requiredString(evidence[key], `AFRICAD_REGULATORY_EVIDENCE_${key.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase()}_INVALID`);
  }

  if (evidence.sourceUrl != null) {
    try {
      const url = new URL(evidence.sourceUrl);
      if (!["http:", "https:"].includes(url.protocol)) throw new Error();
    } catch {
      fail("AFRICAD_REGULATORY_EVIDENCE_URL_INVALID");
    }
  }

  if (evidence.contentHash != null &&
      (typeof evidence.contentHash !== "string" ||
       !/^[a-f0-9]{64}$/.test(evidence.contentHash))) {
    fail("AFRICAD_REGULATORY_EVIDENCE_HASH_INVALID");
  }

  if (evidence.relatedEvidenceIds !== undefined &&
      (!Array.isArray(evidence.relatedEvidenceIds) ||
       evidence.relatedEvidenceIds.some(id => typeof id !== "string" || !id.trim()) ||
       new Set(evidence.relatedEvidenceIds).size !== evidence.relatedEvidenceIds.length)) {
    fail("AFRICAD_REGULATORY_EVIDENCE_RELATIONSHIPS_INVALID");
  }

  if (evidence.metadata !== undefined && !isObject(evidence.metadata)) {
    fail("AFRICAD_REGULATORY_EVIDENCE_METADATA_INVALID");
  }
}

export function createAfriCADRegulatoryProvenanceRegistry({ regulatoryRegistry } = {}) {
  if (!regulatoryRegistry ||
      typeof regulatoryRegistry.get !== "function" ||
      typeof regulatoryRegistry.getVersion !== "function") {
    fail("AFRICAD_REGULATORY_PROVENANCE_SOURCE_REGISTRY_REQUIRED");
  }

  const records = new Map();

  function register(evidence) {
    validateEvidence(evidence);

    if (records.has(evidence.id)) {
      fail("AFRICAD_REGULATORY_EVIDENCE_DUPLICATE");
    }

    if (!regulatoryRegistry.get(evidence.sourceId)) {
      fail("AFRICAD_REGULATORY_EVIDENCE_SOURCE_NOT_FOUND");
    }

    if (!regulatoryRegistry.getVersion(evidence.sourceId, evidence.editionId)) {
      fail("AFRICAD_REGULATORY_EVIDENCE_EDITION_NOT_FOUND");
    }

    const record = {
      ...clone(evidence),
      relatedEvidenceIds: clone(evidence.relatedEvidenceIds ?? []),
      metadata: clone(evidence.metadata ?? {})
    };

    records.set(record.id, record);
    return clone(record);
  }

  function get(id) {
    const record = records.get(id);
    return record ? clone(record) : null;
  }

  function list({ sourceId, editionId, evidenceType } = {}) {
    return [...records.values()]
      .filter(record => sourceId == null || record.sourceId === sourceId)
      .filter(record => editionId == null || record.editionId === editionId)
      .filter(record => evidenceType == null || record.evidenceType === evidenceType)
      .map(clone);
  }

  function snapshot(sourceId, editionId) {
    if (!regulatoryRegistry.get(sourceId)) {
      fail("AFRICAD_REGULATORY_EVIDENCE_SOURCE_NOT_FOUND");
    }
    if (!regulatoryRegistry.getVersion(sourceId, editionId)) {
      fail("AFRICAD_REGULATORY_EVIDENCE_EDITION_NOT_FOUND");
    }

    return freeze(clone({
      schemaVersion: 1,
      sourceId,
      editionId,
      evidence: list({ sourceId, editionId })
    }));
  }

  return Object.freeze({ register, get, list, snapshot });
}

export default createAfriCADRegulatoryProvenanceRegistry;
