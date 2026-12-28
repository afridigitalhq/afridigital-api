import { writeFile } from "node:fs/promises";
import { createAfriCADSectionSvgRenderer } from "../rendering/AfriCADSectionSvgRenderer.js";
import {
  createAfriCADSheetDrawingNumber,
  createAfriCADSheetLegend,
  createAfriCADTitleBlock
} from "../drawing/AfriCADTitleBlock.js";

const PT_PER_MM = 72 / 25.4;
const PAGE_SIZES = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594] };
const REPRESENTATIONS = Object.freeze([
  { key: "2D_RAW", label: "2D Raw", mode: "raw" },
  { key: "2D_FINISHED", label: "2D Finished", mode: "finished" }
]);

const fail = (code) => { throw new Error(code); };
const finite = Number.isFinite;
const fmt = (n) => { if (!finite(n)) fail("AFRICAD_SECTION_PDF_COORDINATE_INVALID"); return Number(n.toFixed(3)).toString(); };
const esc = (value) => String(value ?? "").replace(/[^\x20-\x7E]/g, "?").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? null;
const numAttr = (tag, name) => { const raw = attr(tag, name); if (raw === null || !finite(Number(raw))) fail("AFRICAD_SECTION_PDF_SVG_INVALID"); return Number(raw); };

function pdfMultiDocument(pageWidth, pageHeight, streams) {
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
  for (let i = 0; i < objects.length; i++) { offsets.push(Buffer.byteLength(output, "binary")); output += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`; }
  const xref = Buffer.byteLength(output, "binary");
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) output += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output, "binary");
}

function renderSvgToPdf(svgText, area) {
  const svgWidth = numAttr(svgText, "width");
  const svgHeight = numAttr(svgText, "height");
  if (svgWidth <= 0 || svgHeight <= 0) fail("AFRICAD_SECTION_PDF_SVG_INVALID");
  const svgWidthPt = svgWidth * PT_PER_MM;
  const svgHeightPt = svgHeight * PT_PER_MM;
  if (svgWidthPt > area.widthPt + 1e-3 || svgHeightPt > area.heightPt + 1e-3) fail("AFRICAD_SECTION_PDF_SCALE_DOES_NOT_FIT");
  const originX = area.leftPt + (area.widthPt - svgWidthPt) / 2;
  const originY = area.bottomPt + (area.heightPt - svgHeightPt) / 2;
  const sx = (x) => originX + x * PT_PER_MM;
  const sy = (y) => originY + (svgHeight - y) * PT_PER_MM;
  const commands = [];
  const line = (a, b) => commands.push(`${fmt(sx(a.x))} ${fmt(sy(a.y))} m ${fmt(sx(b.x))} ${fmt(sy(b.y))} l S`);
  const text = (value, x, y, size = 6, center = false) => {
    const xOffset = center ? value.length * size * 0.27 : 0;
    commands.push(`BT /F1 ${fmt(size)} Tf ${fmt(sx(x) - xOffset)} ${fmt(sy(y))} Td (${esc(value)}) Tj ET`);
  };

  for (const tag of svgText.match(/<rect\b[^>]*\/>/g) ?? []) {
    const x = numAttr(tag, "x"), y = numAttr(tag, "y"), w = numAttr(tag, "width"), h = numAttr(tag, "height");
    const layer = attr(tag, "data-layer") ?? "";
    const fill = attr(tag, "fill") ?? "none";
    if (layer === "A-WALL-CUT") {
      if (fill === "none") { commands.push("0 G 0.8 w [] 0 d"); commands.push(`${fmt(sx(x))} ${fmt(sy(y + h))} ${fmt(w * PT_PER_MM)} ${fmt(h * PT_PER_MM)} re S`); }
      else { commands.push("0 G 0 g 0.5 w [] 0 d"); commands.push(`${fmt(sx(x))} ${fmt(sy(y + h))} ${fmt(w * PT_PER_MM)} ${fmt(h * PT_PER_MM)} re B`); }
    } else if (layer === "A-PARTITION-CUT") {
      if (fill === "none") { commands.push("0.3 G 0.7 w [2 2] 0 d"); commands.push(`${fmt(sx(x))} ${fmt(sy(y + h))} ${fmt(w * PT_PER_MM)} ${fmt(h * PT_PER_MM)} re S`); commands.push("[] 0 d"); }
      else { commands.push("0.3 G 0.55 g 0.6 w [] 0 d"); commands.push(`${fmt(sx(x))} ${fmt(sy(y + h))} ${fmt(w * PT_PER_MM)} ${fmt(h * PT_PER_MM)} re B`); commands.push("0 g"); }
    } else if (layer === "A-OPENING-CUT") {
      commands.push("0.05 0.5 0.4 RG 1 g 0.6 w [] 0 d");
      commands.push(`${fmt(sx(x))} ${fmt(sy(y + h))} ${fmt(w * PT_PER_MM)} ${fmt(h * PT_PER_MM)} re B`);
      commands.push("0 G 0 g");
    }
  }
  for (const tag of svgText.match(/<line\b[^>]*\/>/g) ?? []) {
    const a = { x: numAttr(tag, "x1"), y: numAttr(tag, "y1") };
    const b = { x: numAttr(tag, "x2"), y: numAttr(tag, "y2") };
    const kind = attr(tag, "data-kind") ?? "";
    if (kind === "floor") { commands.push("0.4 G 0.8 w [] 0 d"); line(a,b); }
    else if (kind === "ceiling") { commands.push("0.6 G 0.6 w [3 2] 0 d"); line(a,b); commands.push("[] 0 d"); }
    else if (attr(tag, "id") === "cut-direction") { commands.push("0.8 0 0 RG 0.8 w [] 0 d"); line(a,b); commands.push("0 G"); }
  }
  for (const tag of svgText.match(/<polyline\b[^>]*\/>/g) ?? []) {
    if (attr(tag, "id") !== "roof-cut-profile") continue;
    commands.push("0 G 1 w [] 0 d");
    const pts = (attr(tag, "points") ?? "").trim().split(/\s+/).map((pair) => { const [px, py] = pair.split(",").map(Number); return { x: px, y: py }; });
    if (pts.length) {
      commands.push(`${fmt(sx(pts[0].x))} ${fmt(sy(pts[0].y))} m`);
      for (const p of pts.slice(1)) commands.push(`${fmt(sx(p.x))} ${fmt(sy(p.y))} l`);
      commands.push("S");
    }
  }
  commands.push("0 G 0 g [] 0 d");
  for (const tag of svgText.match(/<text\b[^>]*>[^<]*<\/text>/g) ?? []) {
    const textId = attr(tag, "id") ?? "";
    if (textId === "section-title" || textId === "section-meta") continue;
    const value = (tag.match(/>([^<]*)<\/text>/)?.[1] ?? "").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&apos;/g,"'");
    const isNote = attr(tag, "data-unmodeled-note") === "true";
    const isAnnot = attr(tag, "data-layer") === "A-ANNOTATION";
    commands.push(isNote ? "0.7 0.1 0.1 rg" : (isAnnot ? "0.05 0.5 0.4 rg" : "0 g"));
    const size = isNote ? 4.5 : (isAnnot ? 4.5 : 5);
    text(value, numAttr(tag, "x"), numAttr(tag, "y"), size, attr(tag, "text-anchor") === "middle");
  }
  commands.push("0 g");
  return commands;
}

export function createAfriCADSectionPdfExporter() {
  return {
    renderPackage({ drawingDocument, pageSize = "A3", orientation = "landscape", scale = 100, generatedAt = new Date().toISOString(), titleBlock = drawingDocument?.titleBlock ?? {}, clientName, expectedRevision, expectedModelHash } = {}) {
      if (!PAGE_SIZES[pageSize]) fail("AFRICAD_SECTION_PDF_PAGE_SIZE_UNSUPPORTED");
      if (!["landscape", "portrait"].includes(orientation)) fail("AFRICAD_SECTION_PDF_ORIENTATION_INVALID");
      if (!finite(scale) || scale <= 0) fail("AFRICAD_SECTION_PDF_SCALE_INVALID");
      const drawing = drawingDocument;
      if (!drawing || drawing.schema !== "AfriCADDrawingDocument" || drawing.schemaVersion !== 1 || drawing.units !== "mm") fail("AFRICAD_SECTION_PDF_DRAWING_DOCUMENT_INVALID");
      const sections = drawing.sections?.sections;
      if (!Array.isArray(sections) || sections.length === 0) fail("AFRICAD_SECTION_PDF_GEOMETRY_UNAVAILABLE");
      const revision = String(drawing.revision);
      const modelHash = drawing.modelHash;
      if (!modelHash ||
          (expectedRevision !== undefined && String(expectedRevision) !== revision) ||
          (expectedModelHash !== undefined && expectedModelHash !== modelHash) ||
          drawing.sections?.revision !== revision ||
          (drawing.sections?.modelHash && drawing.sections.modelHash !== modelHash)) {
        fail("AFRICAD_SECTION_PDF_REVISION_MISMATCH");
      }

      const [longSide, shortSide] = PAGE_SIZES[pageSize];
      const pageWidthMm = orientation === "landscape" ? longSide : shortSide;
      const pageHeightMm = orientation === "landscape" ? shortSide : longSide;
      const pageWidth = pageWidthMm * PT_PER_MM;
      const pageHeight = pageHeightMm * PT_PER_MM;
      const svgRenderer = createAfriCADSectionSvgRenderer({ pixelsPerMetre: 1000 / scale, margin: 60, minSize: 40 });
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

      // Representation-first order matches sectionSheetOrder() in both drawing
      // registers and the project ZIP validator (all 2D Raw sections, then all
      // 2D Finished sections).
      for (const representation of REPRESENTATIONS) {
        for (const section of sections) {
          if (section.revision !== revision || (section.modelHash && section.modelHash !== modelHash)) fail("AFRICAD_SECTION_PDF_REVISION_MISMATCH");
          const index = pages.length + 1;
          const notes = section.unmodeled || [];
          const area = { leftPt: 16 * PT_PER_MM, bottomPt: 54 * PT_PER_MM, widthPt: (pageWidthMm - 32) * PT_PER_MM, heightPt: (pageHeightMm - 74) * PT_PER_MM };
          const commands = [`% SHEET=${index} SECTION=${section.id} STOREY=${section.storeyId} DIRECTION=${section.viewDirection} REPRESENTATION=${representation.key} REV=${revision} HASH=${modelHash}`];
          const title = `${section.name} SECTION (${section.viewDirection}) - ${representation.label}`;
          commands.push("0.6 w");
          commands.push(`${fmt(12 * PT_PER_MM)} ${fmt(10 * PT_PER_MM)} ${fmt((pageWidthMm - 24) * PT_PER_MM)} ${fmt(38 * PT_PER_MM)} re S`);
          commands.push(`${fmt(12 * PT_PER_MM)} ${fmt(32 * PT_PER_MM)} m ${fmt((pageWidthMm - 12) * PT_PER_MM)} ${fmt(32 * PT_PER_MM)} l S`);
          const pageText = (value, xMm, yMm, size = 7, bold = false) => commands.push(`BT /${bold ? "F2" : "F1"} ${fmt(size)} Tf ${fmt(xMm * PT_PER_MM)} ${fmt(yMm * PT_PER_MM)} Td (${esc(value)}) Tj ET`);
          const drawingNumber = createAfriCADSheetDrawingNumber({
            drawingNumber: sheetTitleBlock.drawing.number,
            projectNumber: sheetTitleBlock.project.number,
            sheet: index
          });
          pageText(title, 16, 40, 11, true);
          pageText(`SECTION: ${section.id} | STOREY: ${section.storeyName || section.storeyId} | DIRECTION: ${section.viewDirection} | REPRESENTATION: ${representation.label}`, 16, 35, 7);
          pageText(`SCALE 1:${scale} | UNITS: mm | REV: ${revision} | MODEL HASH: ${modelHash}`, 16, 26, 6.5, true);
          pageText(`STATUS: ${section.status} | UNMODELED ITEMS: ${notes.length} | ${generatedAt}`, 16, 20, 6);
          pageText(`${sheetTitleBlock.project.name} | CLIENT: ${sheetTitleBlock.project.clientName} | CANONICAL SECTION PACKAGE`, 16, 14, 6);
          pageText(`DRAWING NO: ${drawingNumber}`, pageWidthMm - 105, 14, 5.5);
          pageText(createAfriCADSheetLegend({ viewType: "SECTION", mode: representation.mode }), 16, 11.5, 4.5);
          const svgText = svgRenderer.render({ drawingDocument: drawing, sectionId: section.id, mode: representation.mode });
          commands.push(...renderSvgToPdf(svgText, area));
          if (notes.length) {
            pageText(`UNMODELED / UNVERIFIED NOTES (${Math.min(notes.length, 4)} of ${notes.length} shown):`, 16, pageHeightMm - 10, 5.5, true);
            notes.slice(0, 4).forEach((note, i) => pageText(`- ${String(note).slice(0, 140)}`, 16, pageHeightMm - 14.2 - i * 4.2, 5));
          }
          streams.push(commands.join("\n"));
          pages.push(Object.freeze({
            index, sectionId: section.id, storeyId: section.storeyId, direction: section.viewDirection,
            representation: representation.key, title, mode: representation.mode,
            status: section.status, revision, modelHash, unmodeledCount: notes.length,
            unmodeledNotes: Object.freeze([...notes])
          }));
        }
      }
      return {
        streams, pageCount: pages.length, pages: Object.freeze(pages),
        pageSize, orientation, scale, pageWidth, pageHeight, revision, modelHash,
        order: Object.freeze(pages.map((p) => `${p.representation}:${p.sectionId}`))
      };
    },
    export({ outputPath, ...options } = {}) {
      const built = this.renderPackage(options);
      const buffer = pdfMultiDocument(built.pageWidth, built.pageHeight, built.streams);
      const result = {
        buffer, pageCount: built.pageCount, pages: built.pages,
        pageSize: built.pageSize, orientation: built.orientation, scale: built.scale,
        revision: built.revision, modelHash: built.modelHash, order: built.order
      };
      if (outputPath) return writeFile(outputPath, buffer).then(() => ({ ...result, outputPath }));
      return result;
    }
  };
}

export async function exportAfriCADSectionPdf(options) {
  return createAfriCADSectionPdfExporter().export(options);
}

export default createAfriCADSectionPdfExporter;
