import { createHash } from "node:crypto";
import { FACADES } from "./AfriCADDrawingRegister.js";
import { assertAfriCADDrawingDocumentShape, computeAfriCADModelHash } from "./AfriCADRevisionIntegrity.js";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const fail = (code) => { throw new Error(code); };
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const deepFreeze = (value) => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
};
// Match ZIP/staging serialization (UTF-8 for strings) so hashes of JSON/CSV
// artifacts with non-ASCII characters (e.g. degree or superscript symbols)
// remain identical across register creation and ZIP validation.
const asBuffer = (value) => {
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === "string") return Buffer.from(value, "utf8");
  return null;
};

export const ARCHITECTURAL_PACKAGE_PDF_PATH = "01_ARCHITECTURAL_PDF/architectural-package.pdf";
export const ARCHITECTURAL_PACKAGE_REGISTER_PATH = "08_PROJECT_DOCUMENTATION/Architectural_Package_Register.json";
export const ARCHITECTURAL_SCHEDULES_JSON_PATH = "08_PROJECT_DOCUMENTATION/Architectural_Schedules.json";
export const ARCHITECTURAL_SCHEDULES_CSV_PATH = "01_ARCHITECTURAL_PDF/architectural-schedules.csv";
export const ARCHITECTURAL_SCHEDULES_PDF_PATH = "01_ARCHITECTURAL_PDF/architectural-schedules.pdf";

export const ARCHITECTURAL_PACKAGE_REPRESENTATIONS = Object.freeze(["2D_RAW", "2D_FINISHED", "3D"]);
export const ARCHITECTURAL_PACKAGE_VIEW_TYPES = Object.freeze(["FLOOR_PLAN", "ELEVATION", "SECTION"]);
export const ARCHITECTURAL_SCHEDULE_IDS = Object.freeze([
  "externalWalls", "internalWalls", "doors", "windows",
  "partitions", "rooms", "storeys", "components"
]);

export const ARCHITECTURAL_STATIC_UNSUPPORTED = Object.freeze([
  Object.freeze({
    key: "PDF:ROOF_PLAN",
    representation: null,
    viewType: "ROOF_PLAN",
    viewId: "roof",
    status: "NOT_GENERATED",
    reason: "No roof-plan PDF sheet is generated; roof plans are supplied as 2D Raw/Finished and 3D SVG in 02_CAD_DRAWINGS."
  }),
  Object.freeze({
    key: "MESH:3D_INTERCHANGE",
    representation: "3D",
    viewType: "MESH_INTERCHANGE",
    viewId: "building",
    status: "NOT_GENERATED",
    reason: "GLB, GLTF, STL and OBJ 3D mesh interchange files are not generated; 3D geometry is supplied as canonical JSON."
  })
]);

// Representation grouping follows the established elevation package contract
// (2D_RAW, then 2D_FINISHED, then 3D). Within each representation, floor plans
// precede the four ordered facades, followed by supported 2D sections. Every
// view occupies exactly one PDF page; 3D is limited to the four elevations.
export function architecturalSheetOrder({
  storeyIds = [],
  sectionIds = [],
  facadeNames = FACADES
} = {}) {
  const keys = [];
  for (const representation of ARCHITECTURAL_PACKAGE_REPRESENTATIONS) {
    if (representation !== "3D") {
      for (const storeyId of storeyIds) keys.push(`${representation}:FLOOR_PLAN:${storeyId}`);
    }
    for (const facade of facadeNames) keys.push(`${representation}:ELEVATION:${facade}`);
    if (representation !== "3D") {
      for (const sectionId of sectionIds) keys.push(`${representation}:SECTION:${sectionId}`);
    }
  }
  return Object.freeze(keys);
}

export function architecturalUnsupportedViews({ storeyIds = [], sectionIds = [] } = {}) {
  return Object.freeze([
    ...storeyIds.map(storeyId => Object.freeze({
      key: `3D:FLOOR_PLAN:${storeyId}`,
      representation: "3D",
      viewType: "FLOOR_PLAN",
      viewId: storeyId,
      status: "NOT_GENERATED",
      reason: "3D floor-plan sheets are not modelled or generated; floor plans are supplied in 2D Raw and 2D Finished only."
    })),
    ...sectionIds.map(sectionId => Object.freeze({
      key: `3D:SECTION:${sectionId}`,
      representation: "3D",
      viewType: "SECTION",
      viewId: sectionId,
      status: "NOT_GENERATED",
      reason: "3D section sheets are not generated; sections are supplied in 2D Raw and 2D Finished only. No 3D section geometry is fabricated."
    })),
    ...ARCHITECTURAL_STATIC_UNSUPPORTED
  ]);
}

export function collectArchitecturalUnmodeledNotes(drawingDocument) {
  const notes = [];
  const add = value => {
    if (typeof value === "string" && value.trim() && !notes.includes(value)) notes.push(value);
  };
  for (const note of drawingDocument?.elevations?.unmodeled ?? []) add(note);
  for (const facade of drawingDocument?.elevations?.facades ?? []) {
    for (const note of facade.unmodeled ?? []) add(note);
    for (const storey of facade.storeys ?? []) for (const note of storey.unmodeled ?? []) add(note);
    for (const note of facade.roof?.unmodeled ?? []) add(note);
  }
  for (const note of drawingDocument?.sections?.unmodeled ?? []) add(note);
  for (const section of drawingDocument?.sections?.sections ?? []) {
    for (const note of section.unmodeled ?? []) add(note);
  }
  for (const note of drawingDocument?.dimensionProvenance?.unmodeled ?? []) add(note);
  return Object.freeze(notes);
}

export function validateArchitecturalSchedules(schedules, {
  revision,
  modelHash,
  code = "AFRICAD_ARCHITECTURAL_SCHEDULES_REVISION_MISMATCH"
} = {}) {
  if (!isObject(schedules) || schedules.status !== "UNVERIFIED" ||
      schedules.revision !== revision || schedules.modelRevision !== revision ||
      schedules.modelHash !== modelHash || !isObject(schedules.schedules)) {
    fail(code);
  }
  for (const id of ARCHITECTURAL_SCHEDULE_IDS) {
    const schedule = schedules.schedules[id];
    if (!isObject(schedule) || schedule.id !== id || schedule.status !== "UNVERIFIED" ||
        schedule.revision !== revision || schedule.modelHash !== modelHash ||
        !Array.isArray(schedule.rows) || schedule.rowCount !== schedule.rows.length ||
        !isObject(schedule.units) || !isObject(schedule.totals)) {
      fail(code);
    }
    for (const row of schedule.rows) {
      if (!isObject(row) || typeof row.elementRef !== "string" || !row.elementRef ||
          typeof row.id !== "string" || !row.id ||
          row.revision !== revision || row.modelHash !== modelHash ||
          row.status !== "UNVERIFIED" || !isObject(row.dimensions)) {
        fail(code);
      }
    }
  }
  return schedules;
}

function validateRegisterShape(register, {
  modelRevision,
  modelHash,
  expectedOrder,
  pdfBuffer,
  scheduleArtifacts,
  code,
  model = null
}) {
  const revisionsMatch = isObject(register) &&
    register.schemaVersion === 1 &&
    register.packageType === "AFRICAD_ARCHITECTURAL_PACKAGE_REGISTER" &&
    register.status === "UNVERIFIED" &&
    register.revision === modelRevision &&
    register.modelRevision === modelRevision &&
    register.modelHash === modelHash &&
    register.units === "mm" &&
    register.scaleLabel === `1:${register.scale}` &&
    Number.isFinite(register.scale) && register.scale > 0 &&
    register.pdfPath === ARCHITECTURAL_PACKAGE_PDF_PATH &&
    Buffer.isBuffer(pdfBuffer) && pdfBuffer.length > 0 &&
    register.pdfHash === sha256(pdfBuffer) &&
    register.pdfBytes === pdfBuffer.length &&
    register.pageCount === expectedOrder.length &&
    register.sheetCount === expectedOrder.length &&
    Array.isArray(register.order) &&
    register.order.join(",") === expectedOrder.join(",") &&
    Array.isArray(register.pages) &&
    register.pages.length === expectedOrder.length &&
    Array.isArray(register.unmodeled) && register.unmodeled.length > 0 &&
    Array.isArray(register.unsupported) && register.unsupported.length > 0 &&
    isObject(register.provenance) &&
    register.provenance.revision === modelRevision &&
    register.provenance.modelHash === modelHash &&
    register.provenance.canonicalModelHash === modelHash;
  if (!revisionsMatch) fail(code);
  if (model !== null && computeAfriCADModelHash(model, modelRevision) !== modelHash) fail(code);

  for (const [index, key] of expectedOrder.entries()) {
    const page = register.pages[index];
    const [representation, viewType, viewId] = key.split(":");
    if (!isObject(page) ||
        page.sheet !== index + 1 || page.page !== index + 1 || page.index !== index + 1 ||
        page.key !== key || page.representation !== representation ||
        page.viewType !== viewType || page.viewId !== viewId ||
        page.revision !== modelRevision || page.modelRevision !== modelRevision ||
        page.modelHash !== modelHash || page.status !== "UNVERIFIED" ||
        page.verificationStatus !== "UNVERIFIED" ||
        page.pdfHash !== register.pdfHash || page.artifactPath !== register.pdfPath ||
        page.scale !== register.scale || page.scaleLabel !== register.scaleLabel ||
        page.units !== register.units || typeof page.title !== "string" || !page.title) {
      fail(code);
    }
    const mode = representation === "2D_RAW" ? "raw" : representation === "2D_FINISHED" ? "finished" : null;
    if (page.mode !== mode || (representation === "3D" && page.viewType !== "ELEVATION")) fail(code);
  }
  for (const entry of register.unsupported) {
    if (!isObject(entry) || entry.status !== "NOT_GENERATED" ||
        typeof entry.key !== "string" || !entry.key ||
        typeof entry.reason !== "string" || !entry.reason) fail(code);
  }
  for (const [field, buffer] of Object.entries(scheduleArtifacts)) {
    if (!Buffer.isBuffer(buffer) || register[field] !== sha256(buffer)) fail(code);
  }
  if (!isObject(register.scheduleCounts)) fail(code);
  for (const id of ARCHITECTURAL_SCHEDULE_IDS) {
    if (!Number.isInteger(register.scheduleCounts[id])) fail(code);
  }
  return register;
}

export function createArchitecturalPackageRegister({
  drawingDocument,
  packageResult,
  schedules,
  schedulesJson,
  schedulesCsv,
  schedulesPdf,
  model = null,
  elevationPackage = null,
  sectionPackage = null,
  architecturalDrawing = null,
  scale = 100,
  units = "mm",
  generatedAt = new Date().toISOString()
} = {}) {
  const code = "AFRICAD_ARCH_PACKAGE_REGISTER_INVALID";
  const doc = assertAfriCADDrawingDocumentShape(drawingDocument, { code });
  const revision = doc.revision;
  const modelHash = doc.modelHash;
  if (model !== null && computeAfriCADModelHash(model, revision) !== modelHash) {
    fail("AFRICAD_ARCH_PACKAGE_REGISTER_REVISION_MISMATCH");
  }
  if (!Number.isFinite(scale) || scale <= 0 || units !== "mm") {
    fail("AFRICAD_ARCH_PACKAGE_REGISTER_SCALE_INVALID");
  }
  const storeyOrder = doc.storeys.map(storey => storey.id);
  const sectionOrder = (doc.sections?.sections ?? []).map(section => section.id);
  const facadeOrder = [...FACADES];
  const expectedOrder = architecturalSheetOrder({ storeyIds: storeyOrder, sectionIds: sectionOrder, facadeNames: facadeOrder });
  const pdfBuffer = asBuffer(packageResult?.buffer);
  const jsonBuffer = asBuffer(schedulesJson);
  const csvBuffer = asBuffer(schedulesCsv);
  const pdfSchedulesBuffer = asBuffer(schedulesPdf);
  if (!pdfBuffer || !jsonBuffer || !csvBuffer || !pdfSchedulesBuffer) {
    fail("AFRICAD_ARCH_PACKAGE_REGISTER_ARTIFACT_MISMATCH");
  }
  validateArchitecturalSchedules(schedules, { revision, modelHash });
  const pdfHash = sha256(pdfBuffer);
  const pages = expectedOrder.map((key, index) => {
    const page = packageResult.pages?.[index];
    if (!isObject(page) || page.key !== key || page.sheet !== index + 1 ||
        page.page !== index + 1 || page.index !== index + 1 ||
        page.revision !== revision || page.modelRevision !== revision ||
        page.modelHash !== modelHash || page.units !== units ||
        page.verificationStatus !== "UNVERIFIED") {
      fail("AFRICAD_ARCH_PDF_PACKAGE_REGISTER_INVALID");
    }
    return Object.freeze({
      ...page,
      artifactPath: ARCHITECTURAL_PACKAGE_PDF_PATH,
      pdfHash
    });
  });

  const register = {
    schemaVersion: 1,
    packageType: "AFRICAD_ARCHITECTURAL_PACKAGE_REGISTER",
    generatedAt,
    projectId: doc.projectId ?? null,
    projectName: doc.projectName ?? null,
    status: "UNVERIFIED",
    revision,
    modelRevision: revision,
    modelHash,
    scale,
    scaleLabel: `1:${scale}`,
    units,
    representationOrder: ARCHITECTURAL_PACKAGE_REPRESENTATIONS,
    viewTypeOrder: ARCHITECTURAL_PACKAGE_VIEW_TYPES,
    facadeOrder,
    storeyOrder,
    sectionOrder,
    sheetCount: expectedOrder.length,
    pageCount: expectedOrder.length,
    order: expectedOrder,
    pages,
    pdfPath: ARCHITECTURAL_PACKAGE_PDF_PATH,
    pdfHash,
    pdfBytes: pdfBuffer.length,
    elevationPdfPath: elevationPackage ? "01_ARCHITECTURAL_PDF/elevation-sheets.pdf" : null,
    elevationPdfHash: elevationPackage ? sha256(asBuffer(elevationPackage.buffer) ?? "") : null,
    sectionPdfPath: sectionPackage ? "01_ARCHITECTURAL_PDF/section-sheets.pdf" : null,
    sectionPdfHash: sectionPackage ? sha256(asBuffer(sectionPackage.buffer) ?? "") : null,
    floorPlanPdfPath: architecturalDrawing ? "01_ARCHITECTURAL_PDF/architectural-floor-plan.pdf" : null,
    floorPlanPdfHash: architecturalDrawing ? sha256(asBuffer(architecturalDrawing.buffer) ?? "") : null,
    schedulesJsonPath: ARCHITECTURAL_SCHEDULES_JSON_PATH,
    schedulesJsonHash: sha256(jsonBuffer),
    schedulesCsvPath: ARCHITECTURAL_SCHEDULES_CSV_PATH,
    schedulesCsvHash: sha256(csvBuffer),
    schedulesPdfPath: ARCHITECTURAL_SCHEDULES_PDF_PATH,
    schedulesPdfHash: sha256(pdfSchedulesBuffer),
    scheduleCounts: Object.freeze(Object.fromEntries(
      ARCHITECTURAL_SCHEDULE_IDS.map(id => [id, schedules.schedules[id].rows.length])
    )),
    unmodeled: collectArchitecturalUnmodeledNotes(doc),
    unsupported: architecturalUnsupportedViews({ storeyIds: storeyOrder, sectionIds: sectionOrder }),
    provenance: Object.freeze({
      canonicalModelPath: "08_PROJECT_DOCUMENTATION/Canonical_Model.json",
      canonicalModelHash: modelHash,
      revision,
      modelHash,
      drawingDocumentRevision: doc.revision,
      drawingDocumentModelHash: doc.modelHash,
      dimensionRecordCount: doc.dimensionProvenance?.recordCount ?? null,
      dimensionRevision: doc.dimensionProvenance?.revision ?? revision,
      dimensionModelHash: doc.dimensionProvenance?.modelHash ?? modelHash,
      sourceExporters: [
        "AfriCADArchitecturalPdfExporter",
        "AfriCADElevationPdfExporter",
        "AfriCADSectionPdfExporter",
        "AfriCADArchitecturalSchedules"
      ]
    }),
    limitations: [
      "Every sheet and schedule in this register is UNVERIFIED canonical output; statutory approval and professional certification are not established.",
      "3D floor-plan and 3D section sheets are intentionally not generated; no 3D section geometry is fabricated.",
      "Unmodeled elevations, sections and canonical dimension notes are listed explicitly rather than inferred."
    ],
    artifactPaths: Object.freeze([
      ARCHITECTURAL_PACKAGE_PDF_PATH,
      ARCHITECTURAL_SCHEDULES_JSON_PATH,
      ARCHITECTURAL_SCHEDULES_CSV_PATH,
      ARCHITECTURAL_SCHEDULES_PDF_PATH,
      ARCHITECTURAL_PACKAGE_REGISTER_PATH
    ])
  };
  validateRegisterShape(register, {
    modelRevision: revision,
    modelHash,
    expectedOrder,
    pdfBuffer,
    scheduleArtifacts: {
      schedulesJsonHash: jsonBuffer,
      schedulesCsvHash: csvBuffer,
      schedulesPdfHash: pdfSchedulesBuffer
    },
    code,
    model
  });
  return deepFreeze(register);
}

export function validateArchitecturalPackageRegister(register, {
  modelRevision,
  modelHash,
  drawings = {},
  documentation = {},
  reports = {},
  schedules = null,
  model = null,
  code = "AFRICAD_PROJECT_ZIP_ARCHITECTURAL_PACKAGE_REGISTER_MISMATCH"
} = {}) {
  const storeyOrder = Array.isArray(register?.storeyOrder) ? register.storeyOrder : [];
  const sectionOrder = Array.isArray(register?.sectionOrder) ? register.sectionOrder
    : (model?.sections ?? []).map(item => item.id);
  const facadeOrder = Array.isArray(register?.facadeOrder) ? register.facadeOrder : FACADES;
  if (facadeOrder.join(",") !== FACADES.join(",")) fail(code);
  const expectedOrder = architecturalSheetOrder({
    storeyIds: storeyOrder,
    sectionIds: sectionOrder,
    facadeNames: facadeOrder
  });
  if (model && Array.isArray(model.storeys) &&
      storeyOrder.join(",") !== model.storeys.map(storey => storey.id).join(",")) fail(code);
  if (model && sectionOrder.join(",") !== (model.sections ?? []).map(section => section.id).join(",")) fail(code);

  validateRegisterShape(register, {
    modelRevision,
    modelHash,
    expectedOrder,
    pdfBuffer: asBuffer(drawings["architectural-package.pdf"]),
    scheduleArtifacts: {
      schedulesJsonHash: asBuffer(documentation["Architectural_Schedules.json"]),
      schedulesCsvHash: asBuffer(reports["architectural-schedules.csv"]),
      schedulesPdfHash: asBuffer(reports["architectural-schedules.pdf"])
    },
    code,
    model
  });

  if (schedules !== null) {
    validateArchitecturalSchedules(schedules, { revision: modelRevision, modelHash, code });
    for (const id of ARCHITECTURAL_SCHEDULE_IDS) {
      if (register.scheduleCounts[id] !== schedules.schedules[id].rows.length) fail(code);
    }
  }
  return register;
}

export default createArchitecturalPackageRegister;
