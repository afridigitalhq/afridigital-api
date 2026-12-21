const fail = code => { throw new Error(code); };
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const deepFreeze = value => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
};
const FORMATS = Object.freeze(["PDF", "XLSX", "CSV", "DXF", "SVG", "GLB", "GLTF", "AFRICAD_NATIVE"]);

function validTimestamp(value) {
  return typeof value === "string" &&
    Number.isFinite(Date.parse(value)) &&
    /(Z|[+-]\d{2}:\d{2})$/.test(value);
}

export function createAfriCADReportManifest(input = {}) {
  if (!isObject(input) || typeof input.projectId !== "string" || !input.projectId.trim()) {
    fail("AFRICAD_MANIFEST_PROJECT_REQUIRED");
  }
  if (typeof input.revision !== "string" || !input.revision.trim()) {
    fail("AFRICAD_MANIFEST_REVISION_REQUIRED");
  }
  if (!Array.isArray(input.artifacts)) fail("AFRICAD_MANIFEST_ARTIFACTS_INVALID");
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  if (!validTimestamp(generatedAt)) fail("AFRICAD_MANIFEST_GENERATED_AT_INVALID");
  if (!isObject(input.source ?? {})) fail("AFRICAD_MANIFEST_SOURCE_INVALID");
  if (!isObject(input.standards ?? {})) fail("AFRICAD_MANIFEST_STANDARDS_INVALID");

  const ids = new Set();
  const artifacts = input.artifacts.map(artifact => {
    if (!isObject(artifact) || typeof artifact.id !== "string" || !artifact.id.trim()) {
      fail("AFRICAD_MANIFEST_ARTIFACT_INVALID");
    }
    if (ids.has(artifact.id)) fail("AFRICAD_MANIFEST_ARTIFACT_DUPLICATE");
    ids.add(artifact.id);
    if (!FORMATS.includes(artifact.format)) fail("AFRICAD_MANIFEST_FORMAT_INVALID");
    if (typeof artifact.type !== "string" || !artifact.type.trim()) {
      fail("AFRICAD_MANIFEST_ARTIFACT_TYPE_REQUIRED");
    }
    if (typeof artifact.uri !== "string" || !artifact.uri.trim()) {
      fail("AFRICAD_MANIFEST_ARTIFACT_URI_REQUIRED");
    }
    return structuredClone(artifact);
  });

  return deepFreeze({
    schemaVersion: 1,
    projectId: input.projectId,
    revision: input.revision,
    generatedAt,
    source: structuredClone(input.source ?? {}),
    standards: structuredClone(input.standards ?? {}),
    artifacts
  });
}
export const AFRICAD_EXPORT_FORMATS = FORMATS;
