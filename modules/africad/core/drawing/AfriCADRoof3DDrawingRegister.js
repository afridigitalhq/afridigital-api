import { createHash } from "node:crypto";
import { AFRICAD_ROOF_3D_PROJECTION, AFRICAD_ROOF_3D_TYPES } from "../rendering/AfriCADRoof3DSvgRenderer.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const fail = code => { throw new Error(code); };
const deepFreeze = value => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
};

export const ROOF_3D_DRAWING_ID = "roof-3d";
export const ROOF_3D_REPRESENTATION = "3D";
export const ROOF_3D_SVG_PATH = "02_CAD_DRAWINGS/roof-plan-3d.svg";
export const ROOF_3D_REGISTER_PATH = "08_PROJECT_DOCUMENTATION/Roof_3D_Drawing_Register.json";

export function createAfriCADRoof3DDrawingRegister({
  drawingDocument,
  svg3d,
  units = "mm",
  generatedAt = new Date().toISOString()
} = {}) {
  if (!drawingDocument || drawingDocument.schema !== "AfriCADDrawingDocument" ||
      drawingDocument.schemaVersion !== 1 || drawingDocument.units !== units ||
      !drawingDocument.site || !Array.isArray(drawingDocument.building?.footprint)) {
    fail("AFRICAD_ROOF_3D_REGISTER_DOCUMENT_INVALID");
  }
  if (typeof drawingDocument.revision !== "string" || !drawingDocument.revision.trim()) {
    fail("AFRICAD_ROOF_3D_REGISTER_REVISION_INVALID");
  }
  if (typeof drawingDocument.modelHash !== "string" || !/^[a-f0-9]{64}$/.test(drawingDocument.modelHash)) {
    fail("AFRICAD_ROOF_3D_REGISTER_MODEL_HASH_INVALID");
  }
  const roof = drawingDocument.roof;
  if (!roof || !AFRICAD_ROOF_3D_TYPES.includes(roof.type) ||
      !Array.isArray(roof.faces) || roof.faces.length === 0) {
    fail("AFRICAD_ROOF_3D_REGISTER_GEOMETRY_UNAVAILABLE");
  }

  const revision = drawingDocument.revision;
  const modelHash = drawingDocument.modelHash;
  if (typeof svg3d !== "string" || !svg3d.startsWith("<svg ") ||
      !svg3d.includes(`data-drawing="${ROOF_3D_DRAWING_ID}"`) ||
      !svg3d.includes(`data-mode="3d"`) ||
      !svg3d.includes(`data-representation="${ROOF_3D_REPRESENTATION}"`) ||
      !svg3d.includes(`data-projection="${AFRICAD_ROOF_3D_PROJECTION.id}"`) ||
      !svg3d.includes(`data-units="${units}"`) ||
      !svg3d.includes(`data-revision="${revision}"`) ||
      !svg3d.includes(`data-model-hash="${modelHash}"`) ||
      !svg3d.includes(`data-face-count="${roof.faces.length}"`) ||
      (svg3d.match(/<polygon\b/g) ?? []).length !== roof.faces.length) {
    fail("AFRICAD_ROOF_3D_REGISTER_SVG_MISMATCH");
  }
  const bytes = Buffer.from(svg3d);
  const drawing = Object.freeze({
    id: ROOF_3D_DRAWING_ID,
    drawingId: ROOF_3D_DRAWING_ID,
    mode: "3d",
    representation: ROOF_3D_REPRESENTATION,
    drawingKind: "ROOF_3D_SVG",
    svgPath: ROOF_3D_SVG_PATH,
    svgHash: sha256(bytes),
    svgBytes: bytes.length,
    revision,
    modelRevision: revision,
    modelHash,
    status: "UNVERIFIED",
    verificationStatus: "UNVERIFIED",
    units,
    projection: AFRICAD_ROOF_3D_PROJECTION.id,
    faceCount: roof.faces.length
  });

  return deepFreeze({
    schemaVersion: 1,
    packageType: "AFRICAD_ROOF_3D_DRAWING_REGISTER",
    generatedAt,
    id: ROOF_3D_DRAWING_ID,
    drawingId: ROOF_3D_DRAWING_ID,
    projectId: drawingDocument.projectName ?? null,
    status: "UNVERIFIED",
    revision,
    modelRevision: revision,
    modelHash,
    roofType: roof.type,
    roofPitch: roof.pitch ?? null,
    roofFaceCount: roof.faces.length,
    projection: AFRICAD_ROOF_3D_PROJECTION.id,
    units,
    drawingCount: 1,
    order: Object.freeze([ROOF_3D_DRAWING_ID]),
    drawings: Object.freeze([drawing]),
    limitations: [
      "The 3D roof SVG is an UNVERIFIED canonical axonometric projection; statutory approval and professional certification are not established.",
      "Roof overhangs, structural framing, drainage details and construction details are not modelled in this drawing."
    ],
    artifactPaths: Object.freeze([ROOF_3D_SVG_PATH])
  });
}

export default createAfriCADRoof3DDrawingRegister;
