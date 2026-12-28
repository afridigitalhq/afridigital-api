import { createHash } from "node:crypto";

const SHA256_RE = /^[a-f0-9]{64}$/;
const fail = code => { throw new Error(code); };
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

export const AFRICAD_STRUCTURAL_CATEGORY = "STRUCTURAL";

// Structural engineering dimensions are derived only from geometry that already
// exists in the canonical model/geometry producers. Each entry declares the
// geometry scope, allowed source-geometry reference path and whether the value
// must be strictly positive (floor elevations may legitimately be zero).
export const AFRICAD_STRUCTURAL_KIND_RULES = Object.freeze({
  STRUCTURAL_FOOTPRINT_WIDTH: Object.freeze({
    scope: "building", elementType: "building", positive: true,
    sourceRef: /^model\/geometry(3d|2d)\/building\/footprint$/
  }),
  STRUCTURAL_FOOTPRINT_DEPTH: Object.freeze({
    scope: "building", elementType: "building", positive: true,
    sourceRef: /^model\/geometry(3d|2d)\/building\/footprint$/
  }),
  STRUCTURAL_OVERALL_HEIGHT: Object.freeze({
    scope: "building", elementType: "building", positive: true,
    sourceRef: /^model\/geometry3d\/topElevation$|^model\/geometry2d\/storeys$/
  }),
  STRUCTURAL_FLOOR_ELEVATION: Object.freeze({
    scope: "storey", elementType: "storey", positive: false,
    sourceRef: /^model\/geometry3d\/storeys\/[^/]+\/floor$|^model\/geometry2d\/storeys\/[^/]+\/elevation$/
  }),
  STRUCTURAL_FLOOR_TO_FLOOR: Object.freeze({
    scope: "storey", elementType: "storey", positive: true,
    sourceRef: /^model\/geometry3d\/storeys\/[^/]+\/ceiling$|^model\/geometry2d\/storeys\/[^/]+\/height$/
  }),
  STRUCTURAL_FLOOR_SPAN_X: Object.freeze({
    scope: "floor", elementType: "floor", positive: true,
    sourceRef: /^model\/geometry3d\/storeys\/[^/]+\/floor$|^model\/geometry2d\/building\/footprint$/
  }),
  STRUCTURAL_FLOOR_SPAN_Y: Object.freeze({
    scope: "floor", elementType: "floor", positive: true,
    sourceRef: /^model\/geometry3d\/storeys\/[^/]+\/floor$|^model\/geometry2d\/building\/footprint$/
  }),
  STRUCTURAL_WALL_LENGTH: Object.freeze({
    scope: "wall", elementType: "wall", positive: true,
    sourceRef: /^model\/geometry(3d|2d)\/storeys\/[^/]+\/walls\/[^/]+(?:\/solids)?$/
  }),
  STRUCTURAL_WALL_THICKNESS: Object.freeze({
    scope: "wall", elementType: "wall", positive: true,
    sourceRef: /^model\/geometry(3d|2d)\/storeys\/[^/]+\/walls\/[^/]+(?:\/solids)?$/
  }),
  STRUCTURAL_WALL_HEIGHT: Object.freeze({
    scope: "wall", elementType: "wall", positive: true,
    sourceRef: /^model\/geometry(3d|2d)\/storeys\/[^/]+\/walls\/[^/]+(?:\/solids)?$/
  }),
  STRUCTURAL_WALL_PIER_WIDTH: Object.freeze({
    scope: "wallPier", elementType: "wallPier", positive: true, geometry3dOnly: true,
    sourceRef: /^model\/geometry3d\/storeys\/[^/]+\/walls\/[^/]+\/solids\/\d+$/
  })
});

export const AFRICAD_NO_3D_STRUCTURAL_GEOMETRY_NOTE =
  "3D structural geometry was not supplied; full-height wall pier widths between openings are not generated.";

export const AFRICAD_STRUCTURAL_UNMODELED = Object.freeze([
  "Foundations, footings, ground beams and substructure are not modelled; no foundation dimensions are generated.",
  "Columns, beams, opening lintels and heads, slab thickness, structural grid lines and reinforcement are not modelled; no beam, column, lintel, slab-thickness or grid dimensions are generated.",
  "Walls are represented by modelled wall solids only; load-bearing designation, structural material grades and design capacities are not modelled. Structural wall dimensions describe actual model geometry, not a certified structural design."
]);

// Scalar canonical dimension kinds shown as visible raw technical annotations
// by both the 2D SVG renderer and the architectural PDF exporter. Every other
// canonical record remains exposed as raw metadata (SVG attributes / PDF
// comments) without being visibly annotated; partition heights are labelled in
// both raw and finished presentation from their canonical records.
export const AFRICAD_RAW_ANNOTATION_SCALAR_KINDS = Object.freeze([
  "STOREY_HEIGHT", "STOREY_ELEVATION", "WALL_HEIGHT",
  "OPENING_HEIGHT", "OPENING_SILL_HEIGHT", "OPENING_HEAD_HEIGHT",
  "ROOM_CEILING_HEIGHT", "ROOM_AREA", "CLEAR_PASSAGE_WIDTH"
]);

const isStructuralRecord = record =>
  isObject(record) && (
    record.category === AFRICAD_STRUCTURAL_CATEGORY ||
    (typeof record.kind === "string" && record.kind.startsWith("STRUCTURAL_"))
  );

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

function assertAfriCADStructuralRecord(record, storeyMap, geometrySource, code) {
  const rule = AFRICAD_STRUCTURAL_KIND_RULES[record.kind];
  const element = record.sourceElement;
  const sourceRef = record.sourceRef;
  if (!rule || record.category !== AFRICAD_STRUCTURAL_CATEGORY ||
      record.scalar !== true ||
      !Number.isFinite(record.valueMm) ||
      (rule.positive ? record.valueMm <= 0 : record.valueMm < 0) ||
      typeof sourceRef !== "string" || !rule.sourceRef.test(sourceRef) ||
      sourceRef.split("/")[1] !== geometrySource ||
      !isObject(element) || element.type !== rule.elementType ||
      typeof element.id !== "string" || !element.id) fail(code);
  if (rule.scope === "building") {
    if (element.id !== "building") fail(code);
    return;
  }
  const storeyId = element.storeyId;
  const storey = typeof storeyId === "string" ? storeyMap.get(storeyId) : null;
  if (!storey) fail(code);
  if (rule.scope === "storey" || rule.scope === "floor") {
    if (element.id !== storeyId) fail(code);
    // In 2D-only documents, the shared building footprint is the floor outline.
    if (sourceRef !== "model/geometry2d/building/footprint" &&
        !sourceRef.includes(`/storeys/${storeyId}/`)) fail(code);
    return;
  }
  const wallId = rule.scope === "wall" ? element.id : element.wallId;
  const wall = typeof wallId === "string"
    ? (storey.walls ?? []).find(item => item?.id === wallId)
    : null;
  if (typeof element.classification !== "string" ||
      element.classification !== wall?.classification ||
      !["INTERNAL", "EXTERNAL"].includes(element.classification)) fail(code);
  if (rule.scope === "wall") {
    if (!sourceRef.includes(`/storeys/${storeyId}/walls/${wallId}`)) fail(code);
    return;
  }
  // Full-height wall piers are slices of 3D wall solids between openings.
  if (typeof wallId !== "string" || !wallId ||
      !sourceRef.includes(`/storeys/${storeyId}/walls/${wallId}/solids/`) ||
      element.id !== `${wallId}:${sourceRef.slice(sourceRef.lastIndexOf("/solids/") + "/solids/".length)}`) fail(code);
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
  let structuralRecords = [];
  let geometrySource = null;
  if (d.dimensionRecords !== undefined) {
    if (!Array.isArray(d.dimensionRecords)) fail(code);
    for (const record of d.dimensionRecords) {
      if (!isObject(record) || typeof record.id !== "string" || !record.id ||
          typeof record.kind !== "string" || !record.kind ||
          typeof record.category !== "string" || !record.category ||
          !Number.isFinite(record.valueMm) || record.valueMm < 0 ||
          typeof record.unit !== "string" || !record.unit ||
          (record.kind === "ROOM_AREA" ? record.unit !== "mm2" : record.unit !== "mm") ||
          typeof record.label !== "string" || !record.label ||
          typeof record.sourceRef !== "string" || !record.sourceRef ||
          !isObject(record.sourceElement) || typeof record.sourceElement.id !== "string" ||
          !["INTERNAL", "EXTERNAL", "LEVEL"].includes(record.classification) ||
          record.revision !== d.revision || record.modelHash !== d.modelHash) fail(code);
    }
  }
  const storeyMap = new Map();
  for (const storey of d.storeys) {
    if (!isObject(storey) || typeof storey.id !== "string" || !storey.id || storeyMap.has(storey.id)) fail(code);
    storeyMap.set(storey.id, storey);
    if (!Array.isArray(storey.rooms) || !Array.isArray(storey.wallPolygons) ||
        !Array.isArray(storey.partitions) || !Array.isArray(storey.openings) ||
        !Array.isArray(storey.dimensions) || !Array.isArray(storey.walls)) fail(code);
  }
  if (d.dimensionRecords !== undefined) {
    structuralRecords = d.dimensionRecords.filter(isStructuralRecord);
    const geometrySources = new Set(structuralRecords.map(record => record.sourceRef.split("/")[1]));
    if (geometrySources.size > 1) fail(code);
    geometrySource = geometrySources.size ? [...geometrySources][0] : null;
    const structuralKeys = new Set();
    for (const record of d.dimensionRecords) {
      if (isStructuralRecord(record)) {
        assertAfriCADStructuralRecord(record, storeyMap, geometrySource, code);
        // One measured value per structural kind, geometry reference and storey.
        const key = `${record.kind}|${record.sourceRef}|${record.sourceElement.storeyId ?? ""}`;
        if (structuralKeys.has(key)) fail(code);
        structuralKeys.add(key);
      } else if (record.category === AFRICAD_STRUCTURAL_CATEGORY) {
        fail(code);
      }
    }
  }
  if (d.dimensionRecords !== undefined) {
    // Canonical records must stay in sync with the plan dimension arrays: no
    // fabricated plan dimensions and no dropped or duplicated records.
    const ids = new Set();
    const planById = new Map();
    for (const dimension of [
      ...d.building.dimensions,
      ...d.storeys.flatMap(storey => storey.dimensions)
    ]) {
      if (!isObject(dimension) || typeof dimension.id !== "string" || !dimension.id) fail(code);
      planById.set(dimension.id, dimension);
    }
    let scalarCount = 0;
    for (const record of d.dimensionRecords) {
      if (ids.has(record.id)) fail(code);
      ids.add(record.id);
      const plan = planById.get(record.id);
      if (record.scalar) {
        scalarCount += 1;
        if (plan) fail(code);
      } else {
        if (!plan || plan.kind !== record.kind) fail(code);
        planById.delete(record.id);
      }
    }
    if (planById.size || scalarCount === 0) fail(code);
    const provenance = d.dimensionProvenance;
    if (!isObject(provenance) || provenance.recordCount !== d.dimensionRecords.length ||
        provenance.units !== "mm" || provenance.revision !== d.revision ||
        provenance.modelHash !== d.modelHash ||
        !Array.isArray(provenance.categories) || !Array.isArray(provenance.kinds) ||
        provenance.categories.length !== new Set(d.dimensionRecords.map(record => record.category)).size ||
        provenance.kinds.length !== new Set(d.dimensionRecords.map(record => record.kind)).size) fail(code);
    if (structuralRecords.length) {
      const structural = provenance.structural;
      const categories = new Set(structuralRecords.map(record => record.category));
      const kinds = new Set(structuralRecords.map(record => record.kind));
      if (!isObject(structural) || structural.recordCount !== structuralRecords.length ||
          structural.geometrySource !== geometrySource ||
          !Array.isArray(structural.categories) ||
          structural.categories.length !== categories.size ||
          structural.categories.some(category => !categories.has(category)) ||
          !Array.isArray(structural.kinds) ||
          structural.kinds.length !== kinds.size ||
          structural.kinds.some(kind => !kinds.has(kind)) ||
          !Array.isArray(structural.unmodeled) || structural.unmodeled.length === 0 ||
          structural.unmodeled.some(note => typeof note !== "string" || !note.trim()) ||
          !Array.isArray(provenance.unmodeled) || provenance.unmodeled.length === 0 ||
          structural.unmodeled.some(note => !provenance.unmodeled.includes(note))) fail(code);
    } else if (provenance.structural !== undefined) {
      if (!isObject(provenance.structural) || provenance.structural.recordCount !== 0 ||
          provenance.structural.geometrySource !== null) fail(code);
    }
  }
  // revision must be a canonical non-empty string (no silent coercion of malformed stored values)
  if (typeof d.revision !== "string" || !d.revision.trim()) fail(revisionCode);
  const revision = d.revision.trim();
  if (d.revision !== revision) fail(revisionCode);
  assertAfriCADModelHash(d.modelHash, { code: hashCode });
  return { ...d, revision };
}

// Single canonical reader for all dimension consumers (Raw 2D SVG and Architectural PDF).
// Supplied legacy documents without the flat canonical collection fall back to the
// union of building and per-storey plan dimension arrays.
export function getAfriCADCanonicalDimensions(drawingDocument) {
  if (!isObject(drawingDocument)) fail("AFRICAD_DRAWING_DOCUMENT_INVALID");
  if (Array.isArray(drawingDocument.dimensionRecords)) return drawingDocument.dimensionRecords;
  if (!Array.isArray(drawingDocument.building?.dimensions) || !Array.isArray(drawingDocument.storeys)) {
    fail("AFRICAD_DRAWING_DOCUMENT_INVALID");
  }
  return [
    ...drawingDocument.building.dimensions,
    ...drawingDocument.storeys.flatMap(storey => isObject(storey) && Array.isArray(storey.dimensions) ? storey.dimensions : [])
  ];
}

// Structural dimensions are a validated view over the same canonical
// dimensionRecords collection (never a separate dimension system). Supplied
// legacy documents without structural records return an empty list.
export function getAfriCADStructuralDimensions(drawingDocument) {
  return getAfriCADCanonicalDimensions(drawingDocument).filter(isStructuralRecord);
}

export function getAfriCADArchitecturalDimensions(drawingDocument) {
  return getAfriCADCanonicalDimensions(drawingDocument).filter(record => !isStructuralRecord(record));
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
