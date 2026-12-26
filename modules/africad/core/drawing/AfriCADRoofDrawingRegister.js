import { createHash } from "node:crypto";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const fail = code => { throw new Error(code); };
const deepFreeze = value => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
};

export const ROOF_DRAWING_REGISTER_PATH = "08_PROJECT_DOCUMENTATION/Roof_Drawing_Register.json";
export const ROOF_DRAWING_MODES = Object.freeze(["raw", "finished"]);
export const ROOF_DRAWING_SVG_PATHS = Object.freeze({
  raw: "02_CAD_DRAWINGS/roof-plan-raw.svg",
  finished: "02_CAD_DRAWINGS/roof-plan-finished.svg"
});

const representationFor = mode => mode === "raw" ? "2D_RAW" : "2D_FINISHED";

export function createAfriCADRoofDrawingRegister({
  drawingDocument,
  rawSvg,
  finishedSvg,
  units = "mm",
  generatedAt = new Date().toISOString()
} = {}) {
  if (!drawingDocument || drawingDocument.schema !== "AfriCADDrawingDocument" ||
      drawingDocument.schemaVersion !== 1 || drawingDocument.units !== units ||
      !drawingDocument.site || !Array.isArray(drawingDocument.building?.footprint)) {
    fail("AFRICAD_ROOF_DRAWING_REGISTER_DOCUMENT_INVALID");
  }
  if (typeof drawingDocument.revision !== "string" || !drawingDocument.revision.trim()) {
    fail("AFRICAD_ROOF_DRAWING_REGISTER_REVISION_INVALID");
  }
  if (typeof drawingDocument.modelHash !== "string" || !/^[a-f0-9]{64}$/.test(drawingDocument.modelHash)) {
    fail("AFRICAD_ROOF_DRAWING_REGISTER_MODEL_HASH_INVALID");
  }
  const roof = drawingDocument.roof;
  if (!roof || typeof roof.type !== "string" || !roof.type.trim() ||
      !Array.isArray(roof.faces) || roof.faces.length === 0) {
    fail("AFRICAD_ROOF_DRAWING_REGISTER_GEOMETRY_UNAVAILABLE");
  }

  const revision = drawingDocument.revision;
  const modelHash = drawingDocument.modelHash;
  const drawings = ROOF_DRAWING_MODES.map(mode => {
    const svg = mode === "raw" ? rawSvg : finishedSvg;
    if (typeof svg !== "string" || !svg.startsWith("<svg ") ||
        !svg.includes('data-drawing="roof-plan"') ||
        !svg.includes(`data-mode="${mode}"`) ||
        !svg.includes(`data-revision="${revision}"`) ||
        !svg.includes(`data-model-hash="${modelHash}"`) ||
        (mode === "raw") !== svg.includes('data-layer="A-DIMS"')) {
      fail("AFRICAD_ROOF_DRAWING_REGISTER_SVG_MISMATCH");
    }
    const bytes = Buffer.from(svg);
    return Object.freeze({
      mode,
      representation: representationFor(mode),
      drawingKind: "ROOF_PLAN_SVG",
      svgPath: ROOF_DRAWING_SVG_PATHS[mode],
      svgHash: sha256(bytes),
      svgBytes: bytes.length,
      revision,
      modelRevision: revision,
      modelHash,
      status: "UNVERIFIED",
      verificationStatus: "UNVERIFIED",
      units,
      dimensionsLayer: mode === "raw" ? "A-DIMS" : null
    });
  });

  return deepFreeze({
    schemaVersion: 1,
    packageType: "AFRICAD_ROOF_DRAWING_REGISTER",
    generatedAt,
    projectId: drawingDocument.projectName ?? null,
    status: "UNVERIFIED",
    revision,
    modelRevision: revision,
    modelHash,
    roofType: roof.type,
    roofPitch: roof.pitch ?? null,
    roofFaceCount: roof.faces.length,
    units,
    drawingCount: drawings.length,
    order: ROOF_DRAWING_MODES,
    drawings,
    limitations: [
      "Roof plan SVGs are UNVERIFIED canonical 2D projections; statutory approval and professional certification are not established.",
      "Roof overhangs, structural framing, drainage details and construction details are not modelled in these drawings."
    ],
    artifactPaths: Object.freeze(drawings.map(item => item.svgPath))
  });
}

export default createAfriCADRoofDrawingRegister;
