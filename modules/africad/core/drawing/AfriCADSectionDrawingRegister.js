import { createHash } from "node:crypto";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const fail = (code) => { throw new Error(code); };
const deepFreeze = (value) => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
};

export const SECTION_DRAWING_REPRESENTATIONS = Object.freeze(["2D_RAW", "2D_FINISHED"]);
export const SECTION_DRAWING_REGISTER_PATH = "08_PROJECT_DOCUMENTATION/Section_Drawing_Register.json";
export const SECTION_PDF_PATH = "01_ARCHITECTURAL_PDF/section-sheets.pdf";

export const defaultSectionSvgPath = (sectionId, representation) =>
  `02_CAD_DRAWINGS/section-${sectionId}-2D-${representation === "2D_RAW" ? "raw" : "finished"}.svg`;

export function sectionSheetOrder(sectionIds = []) {
  return Object.freeze(
    SECTION_DRAWING_REPRESENTATIONS.flatMap((representation) =>
      sectionIds.map((sectionId) => `${representation}:${sectionId}`)
    )
  );
}

export function createAfriCADSectionDrawingRegister({
  drawingDocument,
  sectionPackage,
  scale = 100,
  units = "mm",
  sectionPdfPath = SECTION_PDF_PATH,
  svgPathFor = defaultSectionSvgPath,
  svgHashes = {},
  generatedAt = new Date().toISOString()
} = {}) {
  if (!drawingDocument || drawingDocument.schema !== "AfriCADDrawingDocument" || drawingDocument.schemaVersion !== 1) {
    fail("AFRICAD_SECTION_REGISTER_DOCUMENT_INVALID");
  }
  if (!Number.isFinite(scale) || scale <= 0) fail("AFRICAD_SECTION_REGISTER_SCALE_INVALID");
  const sections = drawingDocument.sections?.sections;
  if (!Array.isArray(sections)) fail("AFRICAD_SECTION_REGISTER_GEOMETRY_UNAVAILABLE");
  const revision = String(drawingDocument.revision);
  const modelHash = drawingDocument.modelHash;
  if (drawingDocument.sections?.revision !== revision || (drawingDocument.sections?.modelHash && drawingDocument.sections.modelHash !== modelHash)) {
    fail("AFRICAD_SECTION_REGISTER_REVISION_MISMATCH");
  }
  const sectionIds = sections.map((s) => s.id);
  const expectedOrder = sectionSheetOrder(sectionIds);
  if (!sectionPackage || !Buffer.isBuffer(sectionPackage.buffer) || !sectionPackage.buffer.length) {
    fail("AFRICAD_SECTION_REGISTER_PACKAGE_INVALID");
  }
  if (sectionPackage.revision !== revision || sectionPackage.modelHash !== modelHash ||
      sectionPackage.pageCount !== expectedOrder.length ||
      !Array.isArray(sectionPackage.pages) || sectionPackage.pages.length !== expectedOrder.length ||
      !Array.isArray(sectionPackage.order) || sectionPackage.order.join(",") !== expectedOrder.join(",")) {
    fail("AFRICAD_SECTION_REGISTER_PACKAGE_ORDER_INVALID");
  }

  const byId = new Map(sections.map((s) => [s.id, s]));
  const sectionPdfHash = sha256(sectionPackage.buffer);
  const sheets = sectionPackage.pages.map((page, index) => {
    const expectedKey = expectedOrder[index];
    if (`${page.representation}:${page.sectionId}` !== expectedKey ||
        page.index !== index + 1 || page.revision !== revision || page.modelHash !== modelHash ||
        page.status !== "UNVERIFIED") {
      fail("AFRICAD_SECTION_REGISTER_PACKAGE_ORDER_INVALID");
    }
    const record = byId.get(page.sectionId);
    if (!record || record.revision !== revision || (record.modelHash && record.modelHash !== modelHash) || record.status !== "UNVERIFIED") {
      fail("AFRICAD_SECTION_REGISTER_REVISION_MISMATCH");
    }
    const svgPath = svgPathFor(page.sectionId, page.representation);
    return Object.freeze({
      sheet: index + 1,
      page: index + 1,
      sectionId: page.sectionId,
      sectionName: record.name,
      storeyId: record.storeyId,
      storeyName: record.storeyName,
      direction: record.viewDirection,
      representation: page.representation,
      mode: page.mode,
      title: page.title,
      scale,
      scaleLabel: `1:${scale}`,
      units,
      modelRevision: revision,
      revision,
      modelHash,
      status: "UNVERIFIED",
      verificationStatus: "UNVERIFIED",
      unmodeledCount: page.unmodeledCount,
      unmodeledNotes: Object.freeze([...(record.unmodeled || [])]),
      artifactPath: sectionPdfPath,
      pdfPage: index + 1,
      pdfHash: sectionPdfHash,
      svgPath,
      svgHash: svgHashes[`${page.representation}:${page.sectionId}`] ?? null
    });
  });

  return deepFreeze({
    schemaVersion: 1,
    packageType: "AFRICAD_SECTION_DRAWING_REGISTER",
    generatedAt,
    projectId: drawingDocument.projectName ?? null,
    status: "UNVERIFIED",
    revision,
    modelRevision: revision,
    modelHash,
    scale,
    scaleLabel: `1:${scale}`,
    units,
    sectionOrder: Object.freeze([...sectionIds]),
    representationOrder: SECTION_DRAWING_REPRESENTATIONS,
    sheetCount: sheets.length,
    order: expectedOrder,
    sheets,
    sectionPdfPath,
    sectionPdfHash,
    sectionPdfBytes: sectionPackage.buffer.length,
    unmodeled: drawingDocument.sections?.unmodeled ?? [],
    limitations: [
      "Section sheets are UNVERIFIED canonical projections; statutory approval and professional certification are not established.",
      "Only modeled wall/opening/partition/floor/roof intersections are shown; unmodeled items are recorded rather than fabricated."
    ],
    artifactPaths: Object.freeze([sectionPdfPath, ...sheets.map((sheet) => sheet.svgPath)])
  });
}

export default createAfriCADSectionDrawingRegister;
