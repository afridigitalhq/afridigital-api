import { createHash } from "node:crypto";

const sha256 = value => createHash("sha256").update(value).digest("hex");

export const FACADES = Object.freeze(["FRONT", "REAR", "LEFT", "RIGHT"]);
export const ELEVATION_REPRESENTATIONS = Object.freeze(["2D_RAW", "2D_FINISHED", "3D"]);
export const ELEVATION_SHEET_ORDER = Object.freeze(
  ELEVATION_REPRESENTATIONS.flatMap(representation =>
    FACADES.map(facade => `${representation}:${facade}`)
  )
);

export const SECTION_REPRESENTATIONS = Object.freeze(["2D_RAW", "2D_FINISHED"]);

export function sectionSheetOrder(sectionIds = []) {
  return Object.freeze(
    SECTION_REPRESENTATIONS.flatMap(representation =>
      sectionIds.map(sectionId => `${representation}:${sectionId}`)
    )
  );
}

export const defaultSectionSvgPath = (sectionId, representation) =>
  `02_CAD_DRAWINGS/section-${sectionId}-2D-${representation === "2D_RAW" ? "raw" : "finished"}.svg`;


const fail = code => { throw new Error(code); };
const deepFreeze = value => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
};
const basename = path => String(path).split("/").pop();

export const defaultElevationSvgPath = (facade, representation) =>
  `02_CAD_DRAWINGS/elevation-${facade}-2D-${representation === "2D_RAW" ? "raw" : "finished"}.svg`;

export function createAfriCADDrawingRegister({
  drawingDocument,
  elevationPackage,
  scale = 100,
  units = "mm",
  elevationPdfPath = "01_ARCHITECTURAL_PDF/elevation-sheets.pdf",
  svgPathFor = defaultElevationSvgPath,
  svgHashes = {},
  generatedAt = new Date().toISOString()
} = {}) {
  if (!drawingDocument || drawingDocument.schema !== "AfriCADDrawingDocument" ||
      drawingDocument.schemaVersion !== 1 || drawingDocument.units !== units) {
    fail("AFRICAD_DRAWING_REGISTER_DOCUMENT_INVALID");
  }
  if (!Number.isFinite(scale) || scale <= 0) fail("AFRICAD_DRAWING_REGISTER_SCALE_INVALID");
  const elevations = drawingDocument.elevations;
  if (!elevations || !Array.isArray(elevations.facades) || elevations.facades.length !== 4) {
    fail("AFRICAD_DRAWING_REGISTER_GEOMETRY_UNAVAILABLE");
  }
  const revision = String(drawingDocument.revision);
  const modelHash = drawingDocument.modelHash;
  if (elevations.revision !== revision || elevations.modelHash !== modelHash) {
    fail("AFRICAD_DRAWING_REGISTER_REVISION_MISMATCH");
  }
  if (!elevationPackage || elevationPackage.pageCount !== 12 ||
      !Array.isArray(elevationPackage.order) ||
      elevationPackage.order.join(",") !== ELEVATION_SHEET_ORDER.join(",") ||
      !Array.isArray(elevationPackage.pages) || elevationPackage.pages.length !== 12 ||
      elevationPackage.revision !== revision || elevationPackage.modelHash !== modelHash) {
    fail("AFRICAD_DRAWING_REGISTER_PACKAGE_ORDER_INVALID");
  }
  if (!Buffer.isBuffer(elevationPackage.buffer) || !elevationPackage.buffer.length) {
    fail("AFRICAD_DRAWING_REGISTER_PACKAGE_INVALID");
  }

  const byFacade = new Map(elevations.facades.map(record => [record.facade, record]));
  for (const facade of FACADES) {
    const record = byFacade.get(facade);
    if (!record || record.revision !== revision || record.modelHash !== modelHash ||
        record.status !== "UNVERIFIED" ||
        record.storeys.some(storey => storey.revision !== revision || storey.modelHash !== modelHash)) {
      fail("AFRICAD_DRAWING_REGISTER_REVISION_MISMATCH");
    }
  }

  const elevationPdfHash = sha256(elevationPackage.buffer);
  const sheets = elevationPackage.pages.map((page, index) => {
    const expectedKey = ELEVATION_SHEET_ORDER[index];
    if (`${page.representation}:${page.facade}` !== expectedKey ||
        page.index !== index + 1 || page.page !== undefined && page.page !== index + 1 ||
        page.revision !== revision || page.modelHash !== modelHash ||
        page.status !== "UNVERIFIED" || page.scale !== undefined && page.scale !== scale) {
      fail("AFRICAD_DRAWING_REGISTER_PACKAGE_ORDER_INVALID");
    }
    const record = byFacade.get(page.facade);
    const notes = [
      ...record.unmodeled,
      ...record.storeys.flatMap(storey => storey.unmodeled),
      ...record.roof.unmodeled
    ];
    const is2D = page.representation !== "3D";
    const svgPath = is2D ? svgPathFor(page.facade, page.representation) : null;
    return Object.freeze({
      sheet: index + 1,
      page: index + 1,
      facade: page.facade,
      side: record.side,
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
      compassDirection: record.compassDirection,
      unmodeledCount: page.unmodeledCount,
      unmodeledNotes: Object.freeze(notes),
      artifactPath: elevationPdfPath,
      pdfPage: index + 1,
      pdfHash: elevationPdfHash,
      svgPath,
      svgHash: is2D ? svgHashes[`${page.representation}:${page.facade}`] ?? null : null
    });
  });

  return deepFreeze({
    schemaVersion: 1,
    packageType: "AFRICAD_DRAWING_REGISTER",
    generatedAt,
    projectId: drawingDocument.projectName ?? null,
    status: "UNVERIFIED",
    revision,
    modelRevision: revision,
    modelHash,
    scale,
    scaleLabel: `1:${scale}`,
    units,
    facadeOrder: FACADES,
    representationOrder: ELEVATION_REPRESENTATIONS,
    sheetCount: sheets.length,
    order: ELEVATION_SHEET_ORDER,
    sheets,
    elevationPdfPath,
    elevationPdfHash,
    elevationPdfBytes: elevationPackage.buffer.length,
    unmodeled: elevations.unmodeled,
    limitations: [
      "Elevation sheets are UNVERIFIED canonical projections; statutory approval and professional certification are not established.",
      "Unmodeled spans, missing openings, foundation, substructure, structural framing, finishes, roof overhangs and MEP items are recorded per sheet rather than fabricated."
    ],
    artifactPaths: Object.freeze([
      elevationPdfPath,
      ...sheets.map(sheet => sheet.svgPath).filter(Boolean)
    ])
  });
}

export const drawingRegisterArtifactPaths = register => {
  if (!register || !Array.isArray(register.artifactPaths)) fail("AFRICAD_DRAWING_REGISTER_INVALID");
  return Object.freeze(register.artifactPaths.map(basename));
};

export default createAfriCADDrawingRegister;
