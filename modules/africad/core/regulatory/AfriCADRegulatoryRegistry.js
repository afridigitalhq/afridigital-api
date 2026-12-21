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

export const AFRICAD_REGULATORY_SOURCE_TYPES = Object.freeze([
  "LEGISLATION", "REGULATION", "BUILDING_CODE", "TECHNICAL_STANDARD",
  "PLANNING_SCHEME", "GUIDELINE", "TECHNICAL_MANUAL", "OFFICIAL_DATASET"
]);

export const AFRICAD_REGULATORY_VERIFICATION_STATUSES = Object.freeze([
  "UNVERIFIED", "SOURCE_IDENTIFIED", "AUTHENTICITY_VERIFIED",
  "LEGAL_STATUS_VERIFIED", "TECHNICAL_REVIEWED", "WITHDRAWN",
  "SUPERSEDED", "DISPUTED"
]);

export const AFRICAD_REGULATORY_EDITION_STATUSES = Object.freeze([
  "DRAFT", "PUBLISHED", "IN_FORCE", "PARTIALLY_IN_FORCE",
  "SUPERSEDED", "WITHDRAWN", "UNKNOWN"
]);

function requiredString(value, code) {
  if (typeof value !== "string" || !value.trim()) fail(code);
}

function validateSource(source) {
  if (!isObject(source)) fail("AFRICAD_REGULATORY_SOURCE_INVALID");
  requiredString(source.id, "AFRICAD_REGULATORY_SOURCE_ID_REQUIRED");
  requiredString(source.title, "AFRICAD_REGULATORY_SOURCE_TITLE_REQUIRED");
  requiredString(source.jurisdictionId, "AFRICAD_REGULATORY_JURISDICTION_REQUIRED");
  requiredString(source.issuer, "AFRICAD_REGULATORY_ISSUER_REQUIRED");

  if (!AFRICAD_REGULATORY_SOURCE_TYPES.includes(source.sourceType)) {
    fail("AFRICAD_REGULATORY_SOURCE_TYPE_INVALID");
  }
  if (source.sourceUrl != null) {
    try {
      const url = new URL(source.sourceUrl);
      if (!["http:", "https:"].includes(url.protocol)) throw new Error();
    } catch {
      fail("AFRICAD_REGULATORY_SOURCE_URL_INVALID");
    }
  }
  if (source.verificationStatus !== undefined &&
      !AFRICAD_REGULATORY_VERIFICATION_STATUSES.includes(source.verificationStatus)) {
    fail("AFRICAD_REGULATORY_VERIFICATION_STATUS_INVALID");
  }
  if (source.metadata !== undefined && !isObject(source.metadata)) {
    fail("AFRICAD_REGULATORY_METADATA_INVALID");
  }
}

function validateVersion(version) {
  if (!isObject(version)) fail("AFRICAD_REGULATORY_EDITION_INVALID");
  requiredString(version.id, "AFRICAD_REGULATORY_EDITION_ID_REQUIRED");
  requiredString(version.edition, "AFRICAD_REGULATORY_EDITION_LABEL_REQUIRED");

  if (version.status !== undefined &&
      !AFRICAD_REGULATORY_EDITION_STATUSES.includes(version.status)) {
    fail("AFRICAD_REGULATORY_EDITION_STATUS_INVALID");
  }

  for (const key of ["publicationDate", "effectiveFrom", "effectiveTo"]) {
    if (version[key] != null &&
        (typeof version[key] !== "string" || !Number.isFinite(Date.parse(version[key])))) {
      fail("AFRICAD_REGULATORY_EDITION_DATE_INVALID");
    }
  }
  if (version.effectiveFrom && version.effectiveTo &&
      Date.parse(version.effectiveTo) < Date.parse(version.effectiveFrom)) {
    fail("AFRICAD_REGULATORY_EDITION_PERIOD_INVALID");
  }
  if (version.provisions !== undefined && !Array.isArray(version.provisions)) {
    fail("AFRICAD_REGULATORY_PROVISIONS_INVALID");
  }
}

function validateProvision(provision) {
  if (!isObject(provision)) fail("AFRICAD_REGULATORY_PROVISION_INVALID");
  requiredString(provision.id, "AFRICAD_REGULATORY_PROVISION_ID_REQUIRED");
  requiredString(provision.reference, "AFRICAD_REGULATORY_PROVISION_REFERENCE_REQUIRED");
  requiredString(provision.title, "AFRICAD_REGULATORY_PROVISION_TITLE_REQUIRED");

  if (provision.requirementId !== undefined &&
      (typeof provision.requirementId !== "string" || !provision.requirementId.trim())) {
    fail("AFRICAD_REGULATORY_REQUIREMENT_ID_INVALID");
  }
}

export function createAfriCADRegulatoryRegistry({ sources = [] } = {}) {
  if (!Array.isArray(sources)) fail("AFRICAD_REGULATORY_SOURCES_INVALID");

  const registry = new Map();

  function register(source) {
    validateSource(source);
    if (registry.has(source.id)) fail("AFRICAD_REGULATORY_SOURCE_DUPLICATE");

    const record = {
      ...clone(source),
      verificationStatus: source.verificationStatus ?? "UNVERIFIED",
      versions: []
    };

    for (const version of source.versions ?? []) {
      validateVersion(version);
      if (record.versions.some(item => item.id === version.id)) {
        fail("AFRICAD_REGULATORY_EDITION_DUPLICATE");
      }
      const provisions = version.provisions ?? [];
      const ids = new Set();
      for (const provision of provisions) {
        validateProvision(provision);
        if (ids.has(provision.id)) fail("AFRICAD_REGULATORY_PROVISION_DUPLICATE");
        ids.add(provision.id);
      }
      record.versions.push({ ...clone(version), provisions: clone(provisions) });
    }

    registry.set(record.id, record);
    return clone(record);
  }

  for (const source of sources) register(source);

  function get(id) {
    const record = registry.get(id);
    return record ? clone(record) : null;
  }

  function list() {
    return [...registry.values()].map(clone);
  }

  function registerVersion(sourceId, version) {
    const record = registry.get(sourceId);
    if (!record) fail("AFRICAD_REGULATORY_SOURCE_NOT_FOUND");
    validateVersion(version);
    if (record.versions.some(item => item.id === version.id)) {
      fail("AFRICAD_REGULATORY_EDITION_DUPLICATE");
    }

    const provisions = version.provisions ?? [];
    const ids = new Set();
    for (const provision of provisions) {
      validateProvision(provision);
      if (ids.has(provision.id)) fail("AFRICAD_REGULATORY_PROVISION_DUPLICATE");
      ids.add(provision.id);
    }

    record.versions.push({ ...clone(version), provisions: clone(provisions) });
    return clone(record.versions.at(-1));
  }

  function registerProvision(sourceId, versionId, provision) {
    const record = registry.get(sourceId);
    if (!record) fail("AFRICAD_REGULATORY_SOURCE_NOT_FOUND");
    const version = record.versions.find(item => item.id === versionId);
    if (!version) fail("AFRICAD_REGULATORY_EDITION_NOT_FOUND");

    validateProvision(provision);
    if (version.provisions.some(item => item.id === provision.id)) {
      fail("AFRICAD_REGULATORY_PROVISION_DUPLICATE");
    }

    version.provisions.push(clone(provision));
    return clone(provision);
  }

  function getVersion(sourceId, versionId) {
    const record = registry.get(sourceId);
    const version = record?.versions.find(item => item.id === versionId);
    return version ? clone(version) : null;
  }

  function snapshot(sourceId, versionId = null) {
    const record = registry.get(sourceId);
    if (!record) fail("AFRICAD_REGULATORY_SOURCE_NOT_FOUND");

    const selected = versionId == null
      ? record.versions
      : record.versions.filter(item => item.id === versionId);

    if (versionId != null && !selected.length) {
      fail("AFRICAD_REGULATORY_EDITION_NOT_FOUND");
    }

    return freeze(clone({
      schemaVersion: 1,
      source: {
        ...record,
        versions: selected
      }
    }));
  }

  return Object.freeze({
    register,
    get,
    list,
    registerVersion,
    registerProvision,
    getVersion,
    snapshot
  });
}

export default createAfriCADRegulatoryRegistry;
