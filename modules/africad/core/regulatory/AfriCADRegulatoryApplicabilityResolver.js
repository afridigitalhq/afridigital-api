const fail = code => { throw new Error(code); };
const normalize = value => String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
const LEVEL_FIELDS = Object.freeze({
  state: "state",
  federalTerritory: "federalTerritory",
  localAuthority: "localAuthority",
  estate: "estate",
  planningZone: "planningZone",
  specialPlanningArea: "specialPlanningArea"
});
const SCOPE_LEVELS = Object.freeze(["country", ...Object.keys(LEVEL_FIELDS)]);

function validOffsetTimestamp(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) &&
    /(Z|[+-]\d{2}:\d{2})$/.test(value);
}

function matchesProfile(profile, field, value) {
  const expected = normalize(value);
  return !!expected && [profile[field], profile.name, ...(profile.aliases ?? [])]
    .some(candidate => normalize(candidate) === expected);
}

function evaluateLegalEffect(source, edition, assessedAt, scopeLevel) {
  const reasons = [];
  const verificationStatus = source.verificationStatus ?? "UNVERIFIED";
  const editionStatus = edition.status ?? "UNKNOWN";
  const legal = source.metadata?.legalApplicability;

  const legalScopeVerified = legal?.status === "VERIFIED" &&
    typeof legal.legalBasis === "string" && !!legal.legalBasis.trim() &&
    (scopeLevel === "country"
      ? legal.scope === "NATIONWIDE" && legal.jurisdictionId === "NG"
      : legal.scope === "JURISDICTION" &&
        legal.jurisdictionId === source.jurisdictionId);

  let legalEffectStatus = "UNVERIFIED";

  if (["WITHDRAWN", "SUPERSEDED", "DISPUTED"].includes(verificationStatus)) {
    legalEffectStatus = "NOT_IN_FORCE";
    reasons.push(`SOURCE_${verificationStatus}`);
  } else if (verificationStatus !== "LEGAL_STATUS_VERIFIED") {
    reasons.push("SOURCE_LEGAL_STATUS_NOT_VERIFIED");
  } else if (["WITHDRAWN", "SUPERSEDED"].includes(editionStatus)) {
    legalEffectStatus = "NOT_IN_FORCE";
    reasons.push(`EDITION_${editionStatus}`);
  } else if (["IN_FORCE", "PARTIALLY_IN_FORCE"].includes(editionStatus)) {
    if (!legalScopeVerified) {
      reasons.push("LEGAL_APPLICABILITY_SCOPE_UNVERIFIED");
    } else {
      const at = Date.parse(assessedAt);
      const from = edition.effectiveFrom == null ? null : Date.parse(edition.effectiveFrom);
      const to = edition.effectiveTo == null ? null : Date.parse(edition.effectiveTo);
      if ((from !== null && (!Number.isFinite(from) || at < from)) ||
          (to !== null && (!Number.isFinite(to) || at > to))) {
        legalEffectStatus = "NOT_IN_FORCE";
        reasons.push("EDITION_OUTSIDE_EFFECTIVE_DATE_RANGE");
      } else {
        legalEffectStatus = editionStatus;
      }
    }
  } else {
    reasons.push(`EDITION_STATUS_${editionStatus}`);
  }

  const legalBasis = verificationStatus === "LEGAL_STATUS_VERIFIED" &&
    legalScopeVerified ? legal.legalBasis.trim() : null;

  return Object.freeze({
    legalEffectStatus,
    legalBasis,
    sourceVerificationStatus: verificationStatus,
    editionStatus,
    reviewRequired: !["IN_FORCE", "PARTIALLY_IN_FORCE"].includes(legalEffectStatus),
    reasonCodes: Object.freeze(reasons)
  });
}

export function createAfriCADRegulatoryApplicabilityResolver({ jurisdictionRegistry } = {}) {
  if (!jurisdictionRegistry ||
      typeof jurisdictionRegistry.get !== "function" ||
      typeof jurisdictionRegistry.list !== "function") {
    fail("AFRICAD_REGULATORY_JURISDICTION_REGISTRY_REQUIRED");
  }

  function resolve({ projectJurisdiction, source, edition, assessedAt } = {}) {
    if (!projectJurisdiction || typeof projectJurisdiction !== "object" ||
        Array.isArray(projectJurisdiction)) {
      fail("AFRICAD_REGULATORY_PROJECT_JURISDICTION_REQUIRED");
    }
    if (!source || typeof source.jurisdictionId !== "string") {
      fail("AFRICAD_REGULATORY_SOURCE_JURISDICTION_INVALID");
    }
    if (!edition || typeof edition !== "object") {
      fail("AFRICAD_REGULATORY_EDITION_REQUIRED");
    }
    if (!validOffsetTimestamp(assessedAt)) {
      fail("AFRICAD_REGULATORY_ASSESSED_AT_INVALID");
    }

    const country = String(projectJurisdiction.country ?? "").trim().toUpperCase();
    if (!country) fail("AFRICAD_REGULATORY_PROJECT_COUNTRY_REQUIRED");

    const countryProfile = jurisdictionRegistry.get(country);
    if (!countryProfile || countryProfile.level !== "country") {
      fail("AFRICAD_REGULATORY_PROJECT_COUNTRY_UNKNOWN");
    }

    const sourceProfile = jurisdictionRegistry.get(source.jurisdictionId);
    if (!sourceProfile) fail("AFRICAD_REGULATORY_SOURCE_JURISDICTION_UNKNOWN");
    if (String(sourceProfile.country ?? "").trim().toUpperCase() !== country) {
      fail("AFRICAD_REGULATORY_COUNTRY_MISMATCH");
    }

    if (projectJurisdiction.state && projectJurisdiction.federalTerritory) {
      fail("AFRICAD_REGULATORY_PROJECT_PRIMARY_JURISDICTION_AMBIGUOUS");
    }

    const profiles = jurisdictionRegistry.list();
    const supplied = Object.entries(LEVEL_FIELDS).filter(([field]) =>
      projectJurisdiction[field] != null &&
      String(projectJurisdiction[field]).trim()
    );

    function ancestryOf(profile) {
      const chain = [];
      const visited = new Set();
      let current = profile;

      while (current) {
        if (visited.has(current.id)) {
          fail("AFRICAD_REGULATORY_JURISDICTION_CYCLE");
        }
        visited.add(current.id);
        chain.unshift(current);

        if (!current.parentId) break;
        current = jurisdictionRegistry.get(current.parentId);
      }

      if (chain[0]?.level !== "country" || chain[0].id !== countryProfile.id) {
        fail("AFRICAD_REGULATORY_JURISDICTION_ANCESTRY_INVALID");
      }
      return chain;
    }

    const primaryField = projectJurisdiction.state ? "state" : "federalTerritory";
    const primaryValue = projectJurisdiction[primaryField];
    const primaryCandidates = profiles.filter(profile =>
      profile.level === primaryField &&
      matchesProfile(profile, primaryField, primaryValue)
    );

    if (primaryCandidates.length !== 1) {
      fail(primaryCandidates.length
        ? "AFRICAD_REGULATORY_PROJECT_PRIMARY_JURISDICTION_AMBIGUOUS"
        : primaryField === "state"
          ? "AFRICAD_REGULATORY_PROJECT_STATE_UNKNOWN"
          : "AFRICAD_REGULATORY_PROJECT_FEDERAL_TERRITORY_UNKNOWN");
    }

    const primaryProfile = primaryCandidates[0];
    const primaryPath = ancestryOf(primaryProfile);

    const resolvedProfiles = [countryProfile, primaryProfile];

    for (const [field, profileField] of supplied) {
      if (field === primaryField) continue;

      const candidates = profiles.filter(profile =>
        profile.level === field &&
        matchesProfile(profile, profileField, projectJurisdiction[field]) &&
        ancestryOf(profile).some(ancestor => ancestor.id === primaryProfile.id)
      );

      if (candidates.length > 1) {
        fail(`AFRICAD_REGULATORY_PROJECT_${field.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase()}_AMBIGUOUS`);
      }

      if (!candidates.length) {
        const sourcePath = ancestryOf(sourceProfile);
        if (sourcePath.some(profile =>
          profile.level === primaryField && profile.id !== primaryProfile.id
        )) {
          fail(primaryField === "state"
            ? "AFRICAD_REGULATORY_STATE_MISMATCH"
            : "AFRICAD_REGULATORY_FEDERAL_TERRITORY_MISMATCH");
        }

        fail(`AFRICAD_REGULATORY_PROJECT_${field.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase()}_UNKNOWN`);
      }

      resolvedProfiles.push(candidates[0]);
    }

    const sourcePath = ancestryOf(sourceProfile);
    const sourceIsAncestorOfProject = primaryPath.some(profile =>
      profile.id === sourceProfile.id
    );
    const sourceIsWithinProjectBranch = sourcePath.some(profile =>
      profile.id === primaryProfile.id
    );

    if (!sourceIsAncestorOfProject && !sourceIsWithinProjectBranch) {
      fail(primaryField === "state"
        ? "AFRICAD_REGULATORY_STATE_MISMATCH"
        : "AFRICAD_REGULATORY_FEDERAL_TERRITORY_MISMATCH");
    }

    const scopeLevel = sourceProfile.level;
    if (!SCOPE_LEVELS.includes(scopeLevel)) {
      fail("AFRICAD_REGULATORY_SOURCE_SCOPE_UNSUPPORTED");
    }

    const sourceMatchesProject = resolvedProfiles.some(profile =>
      profile.id === sourceProfile.id
    ) || resolvedProfiles.some(profile =>
      ancestryOf(profile).some(ancestor => ancestor.id === sourceProfile.id)
    );

    if (!sourceMatchesProject) {
      const mismatch = {
        state: "AFRICAD_REGULATORY_STATE_MISMATCH",
        federalTerritory: "AFRICAD_REGULATORY_FEDERAL_TERRITORY_MISMATCH",
        localAuthority: "AFRICAD_REGULATORY_LOCAL_AUTHORITY_MISMATCH",
        estate: "AFRICAD_REGULATORY_ESTATE_MISMATCH",
        planningZone: "AFRICAD_REGULATORY_PLANNING_ZONE_MISMATCH",
        specialPlanningArea: "AFRICAD_REGULATORY_SPECIAL_PLANNING_AREA_MISMATCH"
      };
      fail(mismatch[scopeLevel] ?? "AFRICAD_REGULATORY_JURISDICTION_MISMATCH");
    }

    const projectPath = resolvedProfiles
      .map(profile => ancestryOf(profile))
      .sort((a, b) => b.length - a.length)[0];
    const deepest = projectPath[projectPath.length - 1];

    const legal = evaluateLegalEffect(source, edition, assessedAt, scopeLevel);


    return Object.freeze({
      status: "JURISDICTION_MATCHED",
      jurisdictionMatch: "MATCHED",
      projectJurisdictionId: deepest.id,
      sourceJurisdictionId: sourceProfile.id,
      scopeLevel,
      jurisdictionPath: Object.freeze(projectPath.map(profile => profile.id)),
      jurisdictionMatchBasis: `REGISTERED_${scopeLevel.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase()}_ANCESTRY_MATCH`,
      assessedAt,
      ...legal
    });
  }

  return Object.freeze({ resolve });
}

export default createAfriCADRegulatoryApplicabilityResolver;
