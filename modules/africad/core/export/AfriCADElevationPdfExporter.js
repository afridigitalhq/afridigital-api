import { writeFile } from "node:fs/promises";
import { createAfriCADElevationSvgRenderer } from "../rendering/AfriCADElevationSvgRenderer.js";
import {
  createAfriCADSheetDrawingNumber,
  createAfriCADSheetLegend,
  createAfriCADTitleBlock
} from "../drawing/AfriCADTitleBlock.js";

const PT_PER_MM = 72 / 25.4;
const PAGE_SIZES = {
  A4: [297, 210],
  A3: [420, 297],
  A2: [594, 420],
  A1: [841, 594]
};
const REPRESENTATIONS = Object.freeze([
  { key: "2D_RAW", label: "2D Raw", mode: "raw" },
  { key: "2D_FINISHED", label: "2D Finished", mode: "finished" },
  { key: "3D", label: "3D", mode: null }
]);
const FACADES = Object.freeze(["FRONT", "REAR", "LEFT", "RIGHT"]);
const EPS = 1e-6;

const fail = code => { throw new Error(code); };
const finite = Number.isFinite;
const fmt = n => {
  if (!finite(n)) fail("AFRICAD_ELEVATION_PDF_COORDINATE_INVALID");
  return Number(n.toFixed(3)).toString();
};
const esc = value => String(value ?? "")
  .replace(/[^\x20-\x7E]/g, "?")
  .replace(/\\/g, "\\\\")
  .replace(/\(/g, "\\(")
  .replace(/\)/g, "\\)");
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? null;
const numAttr = (tag, name) => {
  const raw = attr(tag, name);
  if (raw === null || !finite(Number(raw))) fail("AFRICAD_ELEVATION_PDF_SVG_INVALID");
  return Number(raw);
};
const unescapeXml = value => String(value)
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&amp;/g, "&");

export function createAfriCADMultiPagePdf(pageWidth, pageHeight, streams) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${streams.map((_, i) => `${6 + i * 2} 0 R`).join(" ")}] /Count ${streams.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"
  ];
  for (const stream of streams) {
    const contentId = 5 + (objects.length - 4);
    objects.push(`<< /Length ${Buffer.byteLength(stream, "binary")} >>\nstream\n${stream}\nendstream`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(pageWidth)} ${fmt(pageHeight)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`);
  }

  let output = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(output, "binary"));
    output += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(output, "binary");
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    output += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output, "binary");
}

function validateSiteFrame(frame) {
  if (!frame || !frame.origin || !frame.axis || !frame.normal ||
      [frame.origin.x, frame.origin.y, frame.axis.x, frame.axis.y, frame.normal.x, frame.normal.y]
        .some(value => !finite(value))) {
    fail("AFRICAD_ELEVATION_PDF_SITE_FRAME_INVALID");
  }
  const { origin, axis, normal } = frame;
  if (Math.abs(Math.hypot(axis.x, axis.y) - 1) > EPS ||
      Math.abs(Math.hypot(normal.x, normal.y) - 1) > EPS ||
      Math.abs(axis.x * normal.x + axis.y * normal.y) > EPS) {
    fail("AFRICAD_ELEVATION_PDF_SITE_FRAME_INVALID");
  }
  return point => {
    if (!point || ![point.x, point.y, point.z].every(finite)) {
      fail("AFRICAD_ELEVATION_PDF_3D_GEOMETRY_INVALID");
    }
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    return {
      u: dx * axis.x + dy * axis.y,
      n: dx * normal.x + dy * normal.y,
      z: point.z
    };
  };
}

// Translate the exact Stage 2 SVG primitives into PDF vector commands using a
// uniform px-to-pt mapping (1 px = 1 paper mm at 1:scale), without recomputing
// any geometry.
function renderSvgToPdf(svgText, area) {
  const svgWidth = numAttr(svgText, "width");
  const svgHeight = numAttr(svgText, "height");
  if (svgWidth <= 0 || svgHeight <= 0) fail("AFRICAD_ELEVATION_PDF_SVG_INVALID");
  const svgWidthPt = svgWidth * PT_PER_MM;
  const svgHeightPt = svgHeight * PT_PER_MM;
  if (svgWidthPt > area.widthPt + 1e-3 || svgHeightPt > area.heightPt + 1e-3) {
    fail("AFRICAD_ELEVATION_PDF_SCALE_DOES_NOT_FIT");
  }
  const originX = area.leftPt + (area.widthPt - svgWidthPt) / 2;
  const originY = area.bottomPt + (area.heightPt - svgHeightPt) / 2;
  const sx = x => originX + x * PT_PER_MM;
  const sy = y => originY + (svgHeight - y) * PT_PER_MM;
  const commands = [];
  const line = (a, b) => commands.push(`${fmt(sx(a.x))} ${fmt(sy(a.y))} m ${fmt(sx(b.x))} ${fmt(sy(b.y))} l S`);
  const polyline = (points, close = false) => {
    if (!points.length) fail("AFRICAD_ELEVATION_PDF_SVG_INVALID");
    commands.push(`${fmt(sx(points[0].x))} ${fmt(sy(points[0].y))} m`);
    for (const point of points.slice(1)) {
      commands.push(`${fmt(sx(point.x))} ${fmt(sy(point.y))} l`);
    }
    if (close) commands.push("h");
    commands.push("S");
  };
  const text = (value, x, y, size, center = false) => {
    const xOffset = center ? value.length * size * 0.27 : 0;
    commands.push(`BT /F1 ${fmt(size)} Tf ${fmt(sx(x) - xOffset)} ${fmt(sy(y))} Td (${esc(value)}) Tj ET`);
  };

  for (const tag of svgText.match(/<rect\b[^>]*\/>/g) ?? []) {
    const x = numAttr(tag, "x"), y = numAttr(tag, "y");
    const w = numAttr(tag, "width"), h = numAttr(tag, "height");
    const layer = attr(tag, "data-layer") ?? "";
    const isChain = attr(tag, "data-chain-id") !== null;
    const isUnmodeled = attr(tag, "data-unmodeled-span") === "true";
    if (layer === "A-WALL") commands.push("0 G 0 g 0.5 w [] 0 d");
    else if (layer === "A-DOOR" || layer === "A-WINDOW") commands.push("0 G 1 g 0.6 w [] 0 d");
    else if (isUnmodeled) commands.push("0.86 0.15 0.15 RG 0.75 w [4 2] 0 d");
    else if (isChain) commands.push("0.06 0.46 0.49 RG 0.4 w [2 2] 0 d");
    else fail("AFRICAD_ELEVATION_PDF_SVG_INVALID");
    const paint = layer === "A-WALL" ? "f" :
      (layer === "A-DOOR" || layer === "A-WINDOW" ? "B" : "S");
    commands.push(`${fmt(sx(x))} ${fmt(sy(y + h))} ${fmt(w * PT_PER_MM)} ${fmt(h * PT_PER_MM)} re ${paint}`);
  }
  commands.push("[] 0 d 0 G 0 g");

  for (const tag of svgText.match(/<polyline\b[^>]*\/>/g) ?? []) {
    if (attr(tag, "id") !== "roof-profile") fail("AFRICAD_ELEVATION_PDF_SVG_INVALID");
    commands.push("0 G 0.9 w [] 0 d");
    polyline((attr(tag, "points") ?? "").trim().split(/\s+/).map(pair => {
      const [x, y] = pair.split(",").map(Number);
      if (!finite(x) || !finite(y)) fail("AFRICAD_ELEVATION_PDF_SVG_INVALID");
      return { x, y };
    }));
  }

  for (const tag of svgText.match(/<line\b[^>]*\/>/g) ?? []) {
    const a = { x: numAttr(tag, "x1"), y: numAttr(tag, "y1") };
    const b = { x: numAttr(tag, "x2"), y: numAttr(tag, "y2") };
    const group = attr(tag, "data-layer");
    if (attr(tag, "data-dimension-id") !== null || attr(tag, "data-level-id") !== null ||
        group === "A-DIMS" || group === "A-ANNOTATION") {
      commands.push("0.06 0.46 0.49 RG 0.45 w [] 0 d");
    } else if (attr(tag, "data-roof-face") !== null) {
      commands.push("0.58 0.77 0.98 RG 0.35 w [2 2] 0 d");
    } else if (attr(tag, "id") === "facade-normal-indicator") {
      commands.push("0 G 0.9 w [] 0 d");
    } else {
      commands.push("0 G 0.5 w [] 0 d");
    }
    line(a, b);
  }
  commands.push("[] 0 d 0.06 0.46 0.49 rg");

  for (const tag of svgText.match(/<text\b[^>]*>[^<]*<\/text>/g) ?? []) {
    const textId = attr(tag, "id") ?? "";
    if (textId.startsWith("elevation-")) continue;
    const value = unescapeXml(tag.match(/>([^<]*)<\/text>/)[1]);
    const isNote = textId.startsWith("unmodeled-note-");
    const size = isNote ? 4.2 : (attr(tag, "font-size") ? Number(attr(tag, "font-size")) * 0.55 : 5.5);
    const center = attr(tag, "text-anchor") === "middle";
    commands.push(isNote ? "0.72 0.08 0.08 rg" : "0.06 0.46 0.49 rg");
    text(value, numAttr(tag, "x"), numAttr(tag, "y"), size, center);
  }
  commands.push("0 G 0 g [] 0 d");
  return commands;
}

// 3D elevation view: oblique projection of actual canonical geometry3D solid
// vertices and roof faces along the selected facade's siteFrame. Wall thickness
// depth is displaced only as a view transform; no geometry is invented.
function render3DToPdf(facade, geometry3D, area, scale) {
  const toFrame = validateSiteFrame(facade.siteFrame);
  const depthScale = 0.25;
  const project = point => {
    const frame = toFrame(point);
    return {
      u: frame.u - frame.n * depthScale,
      z: frame.z + frame.n * depthScale * 0.5,
      n: frame.n,
      rawU: frame.u,
      rawZ: frame.z
    };
  };

  const solids = [];
  for (const [index, storey] of facade.storeys.entries()) {
    const source3D = geometry3D.storeys[index];
    if (!source3D || source3D.id !== storey.storeyId) {
      fail("AFRICAD_ELEVATION_PDF_3D_GEOMETRY_MISMATCH");
    }
    const facadeWallIds = new Set(storey.wallBands.map(band => band.wallId));
    for (const wall3D of source3D.walls) {
      if (!facadeWallIds.has(wall3D.id)) continue;
      for (const solid of wall3D.solids) {
        if (solid.wallId !== wall3D.id || !Array.isArray(solid.mesh?.vertices) ||
            solid.mesh.vertices.length !== 8) {
          fail("AFRICAD_ELEVATION_PDF_3D_GEOMETRY_INVALID");
        }
        const projected = solid.mesh.vertices.map(project);
        // facade.siteFrame is stored to 6 decimals, so rotated projections can
        // differ from canonical band bounds by a fraction of a millimetre.
        const frameTolerance = 0.1;
        const band = storey.wallBands.find(item =>
          item.wallId === wall3D.id &&
          Math.abs(item.uStart - Math.min(...projected.map(p => p.rawU))) <= frameTolerance &&
          Math.abs(item.uEnd - Math.max(...projected.map(p => p.rawU))) <= frameTolerance &&
          Math.abs(item.zBottom - Math.min(...projected.map(p => p.rawZ))) <= frameTolerance &&
          Math.abs(item.zTop - Math.max(...projected.map(p => p.rawZ))) <= frameTolerance
        );
        if (!band) fail("AFRICAD_ELEVATION_PDF_3D_GEOMETRY_MISMATCH");
        solids.push(projected);
      }
    }
  }
  if (!solids.length) fail("AFRICAD_ELEVATION_PDF_3D_GEOMETRY_MISMATCH");

  const roofFaces = (geometry3D.roof?.faces ?? []).map(face => face.map(project));
  if (!roofFaces.length) fail("AFRICAD_ELEVATION_PDF_3D_GEOMETRY_INVALID");
  const allPoints = [...solids.flat(), ...roofFaces.flat(), ...facade.roof.profile.map(p => ({ u: p.u, z: p.z }))];
  const minU = Math.min(...allPoints.map(p => p.u));
  const maxU = Math.max(...allPoints.map(p => p.u));
  const minZ = Math.min(...allPoints.map(p => p.z));
  const maxZ = Math.max(...allPoints.map(p => p.z));
  const widthPt = (maxU - minU) / scale * PT_PER_MM;
  const heightPt = (maxZ - minZ) / scale * PT_PER_MM;
  if (widthPt > area.widthPt + 1e-3 || heightPt > area.heightPt + 1e-3) {
    fail("AFRICAD_ELEVATION_PDF_SCALE_DOES_NOT_FIT");
  }
  const originX = area.leftPt + (area.widthPt - widthPt) / 2 - minU / scale * PT_PER_MM;
  const originY = area.bottomPt + (area.heightPt - heightPt) / 2 - minZ / scale * PT_PER_MM;
  const x = u => originX + u / scale * PT_PER_MM;
  const y = z => originY + z / scale * PT_PER_MM;

  const commands = [];
  const line = (a, b) => commands.push(`${fmt(x(a.u))} ${fmt(y(a.z))} m ${fmt(x(b.u))} ${fmt(y(b.z))} l S`);
  const polyline = (points, close = false) => {
    commands.push(`${fmt(x(points[0].u))} ${fmt(y(points[0].z))} m`);
    for (const point of points.slice(1)) commands.push(`${fmt(x(point.u))} ${fmt(y(point.z))} l`);
    if (close) commands.push("h");
    commands.push("S");
  };
  const cornerBox = (projected, depth) => projected.map(point => ({
    u: point.u + (point.n - depth) * depthScale,
    z: point.z - (point.n - depth) * depthScale * 0.5
  }));

  for (const projected of solids) {
    const nearN = Math.max(...projected.map(p => p.n));
    const farN = Math.min(...projected.map(p => p.n));
    const front = cornerBox(projected, nearN);
    const back = cornerBox(projected, farN);
    commands.push("0 G 0.85 g 0.7 w [] 0 d");
    polyline(front, true);
    commands.push("0.35 G 0.45 w [3 2] 0 d");
    polyline(back, true);
    commands.push("0.2 G 0.4 w [] 0 d");
    for (let i = 0; i < 4; i++) line(back[i], front[i]);
  }
  for (const face of roofFaces) {
    commands.push("0.15 0.30 0.60 RG 0.6 w [] 0 d");
    polyline(face, true);
  }
  commands.push("0 G 1.1 w [] 0 d");
  polyline(facade.roof.profile.map(point => ({ u: point.u, z: point.z })));
  commands.push("0 G 0 g [] 0 d");
  return commands;
}

export function createAfriCADElevationPdfExporter() {
  return {
    renderPackage({
      drawingDocument,
      pageSize = "A3",
      orientation = "landscape",
      scale = 100,
      generatedAt = new Date().toISOString(),
      titleBlock = drawingDocument?.titleBlock ?? {},
      clientName,
      expectedRevision,
      expectedModelHash
    } = {}) {
      if (!PAGE_SIZES[pageSize]) fail("AFRICAD_ELEVATION_PDF_PAGE_SIZE_UNSUPPORTED");
      if (!["landscape", "portrait"].includes(orientation)) fail("AFRICAD_ELEVATION_PDF_ORIENTATION_INVALID");
      if (!finite(scale) || scale <= 0) fail("AFRICAD_ELEVATION_PDF_SCALE_INVALID");
      const drawing = drawingDocument;
      if (!drawing || drawing.schema !== "AfriCADDrawingDocument" ||
          drawing.schemaVersion !== 1 || drawing.units !== "mm") {
        fail("AFRICAD_ELEVATION_PDF_DRAWING_DOCUMENT_INVALID");
      }
      const elevations = drawing.elevations;
      if (!elevations || !Array.isArray(elevations.facades) || elevations.facades.length !== 4) {
        fail("AFRICAD_ELEVATION_PDF_GEOMETRY_UNAVAILABLE");
      }
      const revision = String(drawing.revision);
      const modelHash = drawing.modelHash;
      if ((expectedRevision !== undefined && String(expectedRevision) !== revision) ||
          (expectedModelHash !== undefined && expectedModelHash !== modelHash) ||
          elevations.revision !== revision || elevations.modelHash !== modelHash) {
        fail("AFRICAD_ELEVATION_PDF_REVISION_MISMATCH");
      }
      const facades = FACADES.map(name => {
        const record = elevations.facades.find(item => item.facade === name);
        if (!record || record.revision !== revision || record.modelHash !== modelHash ||
            !Array.isArray(record.storeys) || !record.roof ||
            record.storeys.some(storey => storey.revision !== revision || storey.modelHash !== modelHash)) {
          fail("AFRICAD_ELEVATION_PDF_REVISION_MISMATCH");
        }
        return record;
      });
      if (!drawing.geometry3D) fail("AFRICAD_ELEVATION_PDF_3D_GEOMETRY_UNAVAILABLE");

      const [longSide, shortSide] = PAGE_SIZES[pageSize];
      const pageWidthMm = orientation === "landscape" ? longSide : shortSide;
      const pageHeightMm = orientation === "landscape" ? shortSide : longSide;
      const pageWidth = pageWidthMm * PT_PER_MM;
      const pageHeight = pageHeightMm * PT_PER_MM;
      const svgRenderer = createAfriCADElevationSvgRenderer({ pixelsPerMetre: 1000 / scale });
      const sheetTitleBlock = createAfriCADTitleBlock({
        model: {
          project: {
            id: drawing.projectId ?? titleBlock?.project?.number,
            name: drawing.projectName ?? titleBlock?.project?.name,
            clientName: clientName ?? titleBlock?.project?.clientName ?? titleBlock?.clientName
          }
        },
        titleBlock,
        revision,
        generatedAt,
        scale: `1:${scale}`,
        units: "mm"
      });
      const streams = [];
      const pages = [];

      for (const representation of REPRESENTATIONS) {
        for (const record of facades) {
          const index = pages.length + 1;
          const notes = [
            ...record.unmodeled,
            ...record.storeys.flatMap(storey => storey.unmodeled),
            ...record.roof.unmodeled
          ];
          const unmodeledCount = notes.length + record.storeys.reduce(
            (sum, storey) => sum + (storey.unmodeledSpans?.length ?? 0), 0
          );
          const displayedNotes = notes.slice(0, 6);
          const notesBlockMm = displayedNotes.length ? 6 + displayedNotes.length * 4.2 : 0;
          const area = {
            leftPt: 16 * PT_PER_MM,
            bottomPt: 54 * PT_PER_MM,
            widthPt: (pageWidthMm - 32) * PT_PER_MM,
            heightPt: (pageHeightMm - 64 - notesBlockMm) * PT_PER_MM
          };
          const commands = [
            `% SHEET=${index} FACADE=${record.facade} SIDE=${record.side} REPRESENTATION=${representation.key} REV=${revision} HASH=${modelHash}`
          ];
          const title = `${record.facade} ELEVATION - ${representation.label}`;
          commands.push("0.6 w");
          commands.push(`${fmt(12 * PT_PER_MM)} ${fmt(10 * PT_PER_MM)} ${fmt((pageWidthMm - 24) * PT_PER_MM)} ${fmt(38 * PT_PER_MM)} re S`);
          commands.push(`${fmt(12 * PT_PER_MM)} ${fmt(32 * PT_PER_MM)} m ${fmt((pageWidthMm - 12) * PT_PER_MM)} ${fmt(32 * PT_PER_MM)} l S`);
          const pageText = (value, xMm, yMm, size = 7, bold = false) =>
            commands.push(`BT /${bold ? "F2" : "F1"} ${fmt(size)} Tf ${fmt(xMm * PT_PER_MM)} ${fmt(yMm * PT_PER_MM)} Td (${esc(value)}) Tj ET`);
          const drawingNumber = createAfriCADSheetDrawingNumber({
            drawingNumber: sheetTitleBlock.drawing.number,
            projectNumber: sheetTitleBlock.project.number,
            sheet: index
          });
          const storeyScope = record.storeys.length
            ? `ALL (${record.storeys.map(storey => storey.name || storey.storeyId).join(", ")})`
            : "NONE";
          pageText(title, 16, 40, 11, true);
          pageText(`FACADE: ${record.facade} | SIDE: ${record.side} | REPRESENTATION: ${representation.label} | COMPASS: ${record.compassDirection ?? "UNVERIFIED"}`, 16, 35, 7);
          pageText(`STOREYS: ${storeyScope} | SCALE 1:${scale} | UNITS: mm | REV: ${revision} | MODEL HASH: ${modelHash}`, 16, 26, 6.5, true);
          pageText(`STATUS: ${record.status} | UNMODELED ITEMS: ${unmodeledCount} | PAGE ${index} OF 12 | ${generatedAt}`, 16, 20, 6);
          pageText(`${sheetTitleBlock.project.name} | CLIENT: ${sheetTitleBlock.project.clientName} | CANONICAL ELEVATION PACKAGE`, 16, 14, 6);
          pageText(`DRAWING NO: ${drawingNumber}`, pageWidthMm - 105, 14, 5.5);
          pageText(createAfriCADSheetLegend({ viewType: "ELEVATION", mode: representation.mode, representation: representation.key }), 16, 11.5, 4.5);

          if (representation.mode) {
            const svgText = svgRenderer.render({
              drawingDocument: drawing,
              facade: record.facade,
              mode: representation.mode
            });
            commands.push(...renderSvgToPdf(svgText, area));
          } else {
            commands.push(...render3DToPdf(record, drawing.geometry3D, area, scale));
          }

          if (displayedNotes.length) {
            pageText(`UNMODELED / UNVERIFIED NOTES (${notes.length} of ${unmodeledCount} items shown):`, 16, pageHeightMm - 10, 5.5, true);
            displayedNotes.forEach((note, i) => {
              pageText(`- ${note.slice(0, 140)}`, 16, pageHeightMm - 14.2 - i * 4.2, 5);
            });
          }
          streams.push(commands.join("\n"));
          pages.push(Object.freeze({
            index,
            facade: record.facade,
            side: record.side,
            representation: representation.key,
            title,
            mode: representation.mode,
            status: record.status,
            compassDirection: record.compassDirection,
            revision,
            modelHash,
            unmodeledCount,
            noteCount: notes.length
          }));
        }
      }
      return {
        streams,
        pageCount: pages.length,
        pages: Object.freeze(pages),
        pageSize, orientation, scale,
        pageWidth, pageHeight,
        revision, modelHash,
        order: Object.freeze(pages.map(item => `${item.representation}:${item.facade}`))
      };
    },
    export({ outputPath, ...options } = {}) {
      const built = this.renderPackage(options);
      const buffer = createAfriCADMultiPagePdf(built.pageWidth, built.pageHeight, built.streams);
      const result = {
        buffer,
        pageCount: built.pageCount,
        pages: built.pages,
        pageSize: built.pageSize,
        orientation: built.orientation,
        scale: built.scale,
        revision: built.revision,
        modelHash: built.modelHash,
        order: built.order
      };
      if (outputPath) return writeFile(outputPath, buffer).then(() => ({ ...result, outputPath }));
      return result;
    }
  };
}

export async function exportAfriCADElevationPdf(options) {
  return createAfriCADElevationPdfExporter().export(options);
}

export default createAfriCADElevationPdfExporter;
