const fail = code => { throw new Error(code); };
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

function mergeRules(profiles) {
  const rules = {};
  const ruleSources = {};
  const conflicts = [];

  for (const profile of profiles) {
    for (const [key, value] of Object.entries(profile.rules ?? {})) {
      if (Object.hasOwn(rules, key)) {
        conflicts.push({
          rule: key,
          previousProfileId: ruleSources[key].profileId,
          overridingProfileId: profile.id
        });
      }
      rules[key] = structuredClone(value);
      ruleSources[key] = {
        profileId: profile.id,
        profileName: profile.name,
        level: profile.level,
        version: profile.metadata?.profileVersion ?? "1.0.0",
        metadata: structuredClone(profile.metadata)
      };
    }
  }
  return { rules, ruleSources, conflicts };
}

export function createAfriCADStandardsResolver({ registry } = {}) {
  if (!registry || typeof registry.get !== "function" ||
      typeof registry.findState !== "function") {
    fail("AFRICAD_STANDARDS_REGISTRY_REQUIRED");
  }

  function resolve(location = {}) {
    if (!isObject(location)) fail("AFRICAD_STANDARDS_LOCATION_INVALID");

    const country = String(location.country ?? "NG").trim().toUpperCase();
    const state = String(location.state ?? "").trim();
    const federalTerritory = String(location.federalTerritory ?? "").trim();
    const localAuthority = String(location.localAuthority ?? "").trim();
    const estate = String(location.estate ?? "").trim();
    const planningZone = String(location.planningZone ?? "").trim();
    const specialPlanningArea = String(location.specialPlanningArea ?? "").trim();

    if (state && federalTerritory) fail("AFRICAD_STANDARDS_MULTIPLE_PRIMARY_JURISDICTIONS");

    const baseline = registry.get(country);
    if (!baseline || baseline.level !== "country") {
      fail("AFRICAD_STANDARDS_COUNTRY_PROFILE_NOT_FOUND");
    }

    const profiles = [baseline];
    const warnings = [];
    const primary = state
      ? registry.findState(country, state)
      : federalTerritory
        ? registry.findFederalTerritory?.(country, federalTerritory)
        : null;

    if (state && !primary) warnings.push("AFRICAD_STANDARDS_STATE_PROFILE_NOT_FOUND");
    if (federalTerritory && !primary) warnings.push("AFRICAD_STANDARDS_FEDERAL_TERRITORY_PROFILE_NOT_FOUND");
    if (primary) profiles.push(primary);

    const requested = [
      ["localAuthority", localAuthority, "findLocalAuthority", "AFRICAD_STANDARDS_LOCAL_AUTHORITY_PROFILE_NOT_FOUND"],
      ["estate", estate, "findEstate", "AFRICAD_STANDARDS_ESTATE_PROFILE_NOT_FOUND"],
      ["planningZone", planningZone, "findPlanningZone", "AFRICAD_STANDARDS_PLANNING_ZONE_PROFILE_NOT_FOUND"],
      ["specialPlanningArea", specialPlanningArea, "findSpecialPlanningArea", "AFRICAD_STANDARDS_SPECIAL_PLANNING_AREA_PROFILE_NOT_FOUND"]
    ];

    for (const [level, value, method, missingCode] of requested) {
      if (!value) continue;
      const parent = profiles.at(-1);
      if (!parent || typeof registry[method] !== "function") {
        warnings.push(missingCode);
        continue;
      }

      let child;
      if (level === "localAuthority") {
        child = registry.findLocalAuthority(
          country, state || federalTerritory, value, parent.id
        );
      } else if (level === "estate") {
        child = registry.findEstate(
          country, state || federalTerritory, localAuthority, value, parent.id
        );
      } else {
        child = registry[method](parent.id, value);
      }

      if (!child) {
        warnings.push(missingCode);
      } else if (child.parentId !== parent.id || child.level !== level) {
        warnings.push(`AFRICAD_STANDARDS_${level.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase()}_PARENT_MISMATCH`);
      } else {
        profiles.push(child);
      }
    }

    const { rules, ruleSources, conflicts } = mergeRules(profiles);
    for (const profile of profiles) {
      if (profile.metadata?.status !== "VERIFIED") {
        warnings.push({
          code: "AFRICAD_STANDARDS_PROFILE_NOT_VERIFIED",
          profileId: profile.id,
          status: profile.metadata?.status ?? "UNKNOWN"
        });
      }
    }

    return Object.freeze({
      country,
      state: state || null,
      federalTerritory: federalTerritory || null,
      localAuthority: localAuthority || null,
      estate: estate || null,
      planningZone: planningZone || null,
      specialPlanningArea: specialPlanningArea || null,
      appliedProfiles: profiles.map(profile => ({
        id: profile.id,
        name: profile.name,
        level: profile.level,
        parentId: profile.parentId ?? null,
        version: profile.metadata?.profileVersion ?? "1.0.0",
        metadata: structuredClone(profile.metadata)
      })),
      rules,
      ruleSources,
      conflicts,
      warnings
    });
  }

  return Object.freeze({ resolve });
}

export default createAfriCADStandardsResolver;
