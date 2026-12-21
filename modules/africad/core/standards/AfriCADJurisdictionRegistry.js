const fail = code => { throw new Error(code); };
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const normalize = value => String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");

const NATIONAL_SOURCES = [
  { title: "National Building Code — IEA policy record", url: "https://www.iea.org/policies/8518-national-building-code" },
  { title: "National Building Energy Efficiency Code — Federal Ministry of Housing and Urban Development", url: "https://fmhud.gov.ng/themes/front_end_themes_01/images/download/15100511246229.pdf" }
];

const STATE_DATA = [
  ["AB", "Abia"], ["AD", "Adamawa", [{ title: "Adamawa State building permit guidelines", url: "https://asupda.adamawastate.gov.ng/wp-content/uploads/Guideline-for-Application-of-Building-Permit-1.pdf" }]],
  ["AK", "Akwa Ibom"], ["AN", "Anambra", [{ title: "Anambra State physical planning permit portal", url: "https://smart.anambrastate.gov.ng/services/ansppb-physical-planning" }]],
  ["BA", "Bauchi"], ["BY", "Bayelsa"], ["BE", "Benue", [{ title: "Benue State Urban Development Board building permit guidelines", url: "https://udb.benuestate.gov.ng/benue-state-guideline-for-obtaining-building-permits/" }]],
  ["BO", "Borno"], ["CR", "Cross River"], ["DE", "Delta"], ["EB", "Ebonyi"], ["ED", "Edo"],
  ["EK", "Ekiti", [{ title: "Ekiti State 2025 building permit guidelines", url: "https://ekitistate.gov.ng/wp-content/uploads/saber/New/Application_Process_and_Guidelines_for_Obtaining_Building_Permit_2025.pdf" }]],
  ["EN", "Enugu"], ["GO", "Gombe"], ["IM", "Imo"], ["JI", "Jigawa"], ["KD", "Kaduna"],
  ["KN", "Kano", [{ title: "Kano State building permit guidelines", url: "https://kanostate.gov.ng/wp-content/uploads/2022/12/Guidelines-for-building-permit.pdf" }]],
  ["KT", "Katsina"], ["KE", "Kebbi"], ["KO", "Kogi"], ["KW", "Kwara", [{ title: "Kwara State building permit process", url: "https://kwarastate.gov.ng/online_services/register-my-property/" }]],
  ["LA", "Lagos", [
    { title: "Lagos State Ministry of Physical Planning FAQ", url: "https://www.mppud-opp.com/index.php?page=faq" },
    { title: "Lagos State Building Control Agency FAQ", url: "https://lasbca.lagosstate.gov.ng/faq/" }
  ]],
  ["NA", "Nasarawa"], ["NI", "Niger", [{ title: "Niger State building permit guidelines", url: "https://nsudb.nigerstate.gov.ng/guidelines-for-application-and-obtaining-building/" }]],
  ["OG", "Ogun", [{ title: "Ogun State Ministry of Physical Planning and Urban Development", url: "https://ogunstate.gov.ng/ministry_department_agencies" }]],
  ["ON", "Ondo"], ["OS", "Osun"], ["OY", "Oyo", [{ title: "Oyo State online building permit portal", url: "https://lands.oyostate.gov.ng/building-permit.html" }]],
  ["PL", "Plateau"], ["RI", "Rivers", [{ title: "Rivers State Ministry of Information — planning authority announcement", url: "https://moic.rv.gov.ng/government-special-announcement-18/" }]],
  ["SO", "Sokoto"], ["TA", "Taraba"], ["YO", "Yobe"], ["ZA", "Zamfara"],
  ["FC", "Federal Capital Territory", ["FCT", "Abuja"]]
];

const DEFAULT_PROFILES = [
  {
    id: "NG",
    level: "country",
    country: "NG",
    name: "Nigeria National Baseline",
    aliases: ["Nigeria", "Federal Republic of Nigeria"],
    parentId: null,
    rules: {},
    metadata: {
      profileVersion: "1.0.0",
      status: "BASELINE_REQUIRES_LEGAL_REVIEW",
      sources: NATIONAL_SOURCES,
      effectiveDate: null,
      verifiedAt: null,
      note: "National code applicability depends on adoption and applicable state or territory legislation."
    }
  },
  ...STATE_DATA.map(([code, state, sourcesOrAliases]) => {
    const sources = Array.isArray(sourcesOrAliases) &&
      sourcesOrAliases.every(item => isObject(item) && typeof item.url === "string")
      ? sourcesOrAliases : [];
    const aliases = Array.isArray(sourcesOrAliases) &&
      sourcesOrAliases.every(item => typeof item === "string")
      ? sourcesOrAliases : [];

    return {
      id: `NG-${code}`,
      level: code === "FC" ? "federalTerritory" : "state",
      country: "NG",
      ...(code === "FC" ? { federalTerritory: state } : { state }),
      name: state,
      aliases: [state, ...(state === "Federal Capital Territory" ? [] : [`${state} State`]), ...aliases],
      parentId: "NG",
      rules: {},
      metadata: {
        profileVersion: "1.0.0",
        status: sources.length ? "SOURCE_IDENTIFIED_REVIEW_REQUIRED" : "PROFILE_SCAFFOLD_ONLY",
        sources,
        effectiveDate: null,
        verifiedAt: null,
        note: sources.length
          ? "Official or government-hosted planning material located; technical rules and current legal effect still require review."
          : "State profile registered; official technical standards and permit requirements still require research."
      }
    };
  })
];

function clone(value) {
  if (Array.isArray(value)) return value.map(clone);
  if (isObject(value)) return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, clone(item)])
  );
  return value;
}

function validateProfile(profile) {
  if (!isObject(profile) || typeof profile.id !== "string" || !profile.id.trim()) {
    fail("AFRICAD_JURISDICTION_PROFILE_INVALID");
  }
  const levels = ["country", "state", "federalTerritory", "localAuthority", "estate", "planningZone", "specialPlanningArea"];
  if (!levels.includes(profile.level)) fail("AFRICAD_JURISDICTION_LEVEL_INVALID");
  if (typeof profile.country !== "string" || !profile.country.trim()) fail("AFRICAD_JURISDICTION_COUNTRY_REQUIRED");
  if (!isObject(profile.rules ?? {})) fail("AFRICAD_JURISDICTION_RULES_INVALID");
  if (!isObject(profile.metadata ?? {})) fail("AFRICAD_JURISDICTION_METADATA_INVALID");
  if (profile.metadata?.profileVersion !== undefined &&
      (typeof profile.metadata.profileVersion !== "string" || !profile.metadata.profileVersion.trim())) {
    fail("AFRICAD_JURISDICTION_PROFILE_VERSION_INVALID");
  }
  const requiredFields = {
    state: "state",
    federalTerritory: "federalTerritory",
    localAuthority: "localAuthority",
    estate: "estate",
    planningZone: "planningZone",
    specialPlanningArea: "specialPlanningArea"
  };
  const field = requiredFields[profile.level];
  if (field && !String(profile[field] ?? "").trim()) {
    fail(`AFRICAD_JURISDICTION_${field.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase()}_REQUIRED`);
  }
}

export function createAfriCADJurisdictionRegistry({ profiles = DEFAULT_PROFILES } = {}) {
  if (!Array.isArray(profiles)) fail("AFRICAD_JURISDICTION_PROFILES_INVALID");

  const registry = new Map();

  function register(profile) {
    validateProfile(profile);
    if (registry.has(profile.id)) fail("AFRICAD_JURISDICTION_PROFILE_DUPLICATE");

    const normalized = {
      ...clone(profile),
      aliases: [...new Set([profile.name, ...(profile.aliases ?? [])].filter(Boolean))],
      rules: clone(profile.rules ?? {}),
      metadata: {
        profileVersion: "1.0.0",
        status: "PROFILE_SCAFFOLD_ONLY",
        source: null,
        effectiveDate: null,
        verifiedAt: null,
        ...clone(profile.metadata ?? {})
      }
    };

    if (normalized.level === "country") {
      if (normalized.parentId) fail("AFRICAD_JURISDICTION_COUNTRY_PARENT_INVALID");
    } else {
      if (!normalized.parentId || !registry.has(normalized.parentId)) {
        fail("AFRICAD_JURISDICTION_PARENT_NOT_FOUND");
      }
      const parent = registry.get(normalized.parentId);
      if (normalize(parent.country) !== normalize(normalized.country)) {
        fail("AFRICAD_JURISDICTION_PARENT_COUNTRY_MISMATCH");
      }
      const allowedParents = {
        state: ["country"],
        federalTerritory: ["country"],
        localAuthority: ["state", "federalTerritory"],
        estate: ["state", "federalTerritory", "localAuthority"],
        planningZone: ["state", "federalTerritory", "localAuthority", "estate"],
        specialPlanningArea: ["state", "federalTerritory", "localAuthority", "estate", "planningZone"]
      };
      if (!allowedParents[normalized.level]?.includes(parent.level)) {
        fail("AFRICAD_JURISDICTION_PARENT_LEVEL_INVALID");
      }
      const parentState = parent.level === "state" ? parent.state : parent.state;
      if (parentState && normalized.state && normalize(parentState) !== normalize(normalized.state)) {
        fail("AFRICAD_JURISDICTION_PARENT_STATE_MISMATCH");
      }
      if (parent.level === "state" && normalized.level !== "state" &&
          normalized.state && normalize(parent.state) !== normalize(normalized.state)) {
        fail("AFRICAD_JURISDICTION_PARENT_STATE_MISMATCH");
      }
      if (parent.level === "localAuthority" &&
          normalized.localAuthority && normalize(parent.localAuthority) !== normalize(normalized.localAuthority)) {
        fail("AFRICAD_JURISDICTION_PARENT_LOCAL_AUTHORITY_MISMATCH");
      }
    }

    registry.set(normalized.id, Object.freeze(normalized));
    return clone(normalized);
  }

  for (const profile of profiles) register(profile);

  function get(id) {
    const profile = registry.get(id);
    return profile ? clone(profile) : null;
  }

  function findByParent(level, parentId, value, field) {
    const key = normalize(value);
    if (!key || !parentId) return null;
    return [...registry.values()].find(profile =>
      profile.level === level &&
      profile.parentId === parentId &&
      [profile[field], ...profile.aliases].some(alias => normalize(alias) === key)
    ) ?? null;
  }

  function findState(country, state) {
    const countryProfile = registry.get(country);
    if (!countryProfile || countryProfile.level !== "country") return null;
    const key = normalize(state);
    return [...registry.values()].find(profile =>
      profile.level === "state" &&
      profile.parentId === countryProfile.id &&
      normalize(profile.country) === normalize(country) &&
      [profile.state, ...profile.aliases].some(alias => normalize(alias) === key)
    ) ?? null;
  }

  function findFederalTerritory(country, territory) {
    const countryProfile = registry.get(country);
    if (!countryProfile || countryProfile.level !== "country") return null;
    const key = normalize(territory);
    return [...registry.values()].find(profile =>
      profile.level === "federalTerritory" &&
      profile.parentId === countryProfile.id &&
      normalize(profile.country) === normalize(country) &&
      [profile.federalTerritory, ...profile.aliases].some(alias => normalize(alias) === key)
    ) ?? null;
  }

  function findLocalAuthority(country, state, localAuthority, parentId) {
    const parent = parentId
      ? registry.get(parentId)
      : (findState(country, state) ?? findFederalTerritory(country, state));
    if (!parent || !["state", "federalTerritory"].includes(parent.level)) return null;
    return findByParent("localAuthority", parent.id, localAuthority, "localAuthority");
  }

  function findEstate(country, state, localAuthority, estate, parentId) {
    let parent = parentId ? registry.get(parentId) : null;
    if (!parent) {
      parent = localAuthority
        ? findLocalAuthority(country, state, localAuthority)
        : (findState(country, state) ?? findFederalTerritory(country, state));
    }
    if (!parent || !["state", "federalTerritory", "localAuthority"].includes(parent.level)) return null;
    return findByParent("estate", parent.id, estate, "estate");
  }

  function findPlanningZone(parentId, planningZone) {
    return findByParent("planningZone", parentId, planningZone, "planningZone");
  }

  function findSpecialPlanningArea(parentId, specialPlanningArea) {
    return findByParent("specialPlanningArea", parentId, specialPlanningArea, "specialPlanningArea");
  }

  return Object.freeze({
    register,
    get,
    list: () => [...registry.values()].map(clone),
    findState,
    findFederalTerritory,
    findLocalAuthority,
    findEstate,
    findPlanningZone,
    findSpecialPlanningArea
  });
}

export const AFRICAD_DEFAULT_JURISDICTION_PROFILES = Object.freeze(
  DEFAULT_PROFILES.map(profile => Object.freeze(clone(profile)))
);

export default createAfriCADJurisdictionRegistry;
