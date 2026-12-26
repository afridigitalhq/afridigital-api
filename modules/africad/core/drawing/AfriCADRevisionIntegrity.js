import { createHash } from "node:crypto";

const SHA256_RE = /^[a-f0-9]{64}$/;
const fail = code => { throw new Error(code); };
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function normalizeAfriCADRevision(value, {
  code = "AFRICAD_DRAWING_REVISION_INVALID",
  fallback,
  allowFallback = false
} = {}) {
  // Missing => allow fallback (backward compat). Blank/non-string/invalid => reject.
  if (value === undefined || value === null) {
    if (allowFallback) return normalizeAfriCADRevision(fallback, { code });
    fail(code);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail(code);
    return String(value);
  }
  if (typeof value !== "string") fail(code);
  const trimmed = value.trim();
  if (!trimmed) fail(code);
  return trimmed;
}

export function computeAfriCADModelHash(model, revision, {
  revisionCode = "AFRICAD_DRAWING_REVISION_INVALID",
  modelCode = "AFRICAD_DRAWING_DOCUMENT_INPUT_INVALID"
} = {}) {
  if (!isObject(model)) fail(modelCode);
  const normalizedRevision = normalizeAfriCADRevision(revision, { code: revisionCode });
  // Canonical contract: hash the full model payload with revision normalized to the effective revision.
  return createHash("sha256").update(JSON.stringify({ ...model, revision: normalizedRevision })).digest("hex");
}

export function isAfriCADModelHash(value) {
  return typeof value === "string" && SHA256_RE.test(value);
}

export function assertAfriCADModelHash(value, {
  code = "AFRICAD_DRAWING_MODEL_HASH_INVALID"
} = {}) {
  if (!isAfriCADModelHash(value)) fail(code);
  return value;
}

export function assertAfriCADDrawingDocumentShape(drawingDocument, {
  code = "AFRICAD_DRAWING_DOCUMENT_INVALID",
  revisionCode = code,
  hashCode = code
} = {}) {
  if (!isObject(drawingDocument)) fail(code);
  const d = drawingDocument;
  if (d.schema !== "AfriCADDrawingDocument" || d.schemaVersion !== 1 || d.units !== "mm") fail(code);
  if (!isObject(d.site) || !isObject(d.building) || !Array.isArray(d.storeys)) fail(code);
  if (!Array.isArray(d.building.footprint) || !Array.isArray(d.building.dimensions)) fail(code);
  for (const storey of d.storeys) {
    if (!isObject(storey) || typeof storey.id !== "string" || !storey.id) fail(code);
    if (!Array.isArray(storey.rooms) || !Array.isArray(storey.wallPolygons) ||
        !Array.isArray(storey.partitions) || !Array.isArray(storey.openings) ||
        !Array.isArray(storey.dimensions) || !Array.isArray(storey.walls)) fail(code);
  }
  // revision must be a canonical non-empty string (no silent coercion of malformed stored values)
  if (typeof d.revision !== "string" || !d.revision.trim()) fail(revisionCode);
  const revision = d.revision.trim();
  if (d.revision !== revision) fail(revisionCode);
  assertAfriCADModelHash(d.modelHash, { code: hashCode });
  return { ...d, revision };
}

// Validates a supplied drawing document. When model is provided, the document must match
// the model+effective revision (no stale hash/revision, no relabeling). When model is absent,
// only shape/canonical fields are validated (document-only workflow).
export function resolveAfriCADDrawingDocument({
  drawingDocument,
  model = null,
  geometry = null,
  revision,
  // codes
  code = "AFRICAD_DRAWING_DOCUMENT_INVALID",
  revisionCode = code,
  hashCode = code,
  modelCode = "AFRICAD_DRAWING_DOCUMENT_INPUT_INVALID",
  requireModelForGeneration = true
} = {}) {
  if (drawingDocument !== undefined && drawingDocument !== null) {
    const doc = assertAfriCADDrawingDocumentShape(drawingDocument, { code, revisionCode, hashCode });

    const hasRevisionArg = revision !== undefined;
    const requestedRevision = hasRevisionArg
      ? normalizeAfriCADRevision(revision, { code: revisionCode })
      : null;

    // If caller explicitly requested a revision, doc must match it (no silent relabel).
    if (requestedRevision !== null && doc.revision !== requestedRevision) fail(revisionCode);

    if (model !== null && model !== undefined) {
      if (!isObject(model)) fail(modelCode);
      const effectiveRevision = requestedRevision ?? normalizeAfriCADRevision(model?.revision, { code: revisionCode, allowFallback: true, fallback: "1" });
      // If no explicit revision arg but model revision differs from doc revision, reject mismatch.
      if (doc.revision !== effectiveRevision) fail(revisionCode);
      const expectedHash = computeAfriCADModelHash(model, effectiveRevision, { revisionCode, modelCode });
      if (doc.modelHash !== expectedHash) fail(hashCode);
      return { drawingDocument: doc, revision: effectiveRevision, modelHash: doc.modelHash };
    }

    // Document-only path: no model to recompute hash. We already validated shape + canonical hash/revision format.
    // Also reject explicit revision arg mismatch handled above.
    return { drawingDocument: doc, revision: doc.revision, modelHash: doc.modelHash };
  }

  // No document supplied: generation path requires model+geometry; caller handles generation.
  if (requireModelForGeneration && (!isObject(model) || !isObject(geometry))) fail(modelCode);
  const effectiveRevision = normalizeAfriCADRevision(
    revision !== undefined ? revision : model?.revision,
    { code: revisionCode, allowFallback: true, fallback: "1" }
  );
  const modelHash = isObject(model)
    ? computeAfriCADModelHash(model, effectiveRevision, { revisionCode, modelCode })
    : null;
  return { drawingDocument: null, revision: effectiveRevision, modelHash };
}
