import { writeFile } from "node:fs/promises";
import { createAfriCADTitleBlock } from "../drawing/AfriCADTitleBlock.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import { createAfriCADElevationPdfExporter } from "./AfriCADElevationPdfExporter.js";
import { computeAfriCADModelHash, normalizeAfriCADRevision, resolveAfriCADDrawingDocument } from "../drawing/AfriCADRevisionIntegrity.js";
const PT_PER_MM = 72 / 25.4;
const PAGE_SIZES = {
  A4: [297, 210],
  A3: [420, 297],
  A2: [594, 420],
  A1: [841, 594]
};

const fail = code => { throw new Error(code); };
const finite = Number.isFinite;
const fmt = n => {
  if (!finite(n)) fail("AFRICAD_PDF_COORDINATE_INVALID");
  return Number(n.toFixed(3)).toString();
};
const esc = value => String(value ?? "")
  .replace(/[^\x20-\x7E]/g, "?")
  .replace(/\\/g, "\\\\")
  .replace(/\(/g, "\\(")
  .replace(/\)/g, "\\)");

function pdfDocument(width, height, content) {
  const stream = content.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(width)} ${fmt(height)}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    `<< /Length ${Buffer.byteLength(stream, "binary")} >>\nstream\n${stream}\nendstream`
  ];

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

export function createAfriCADArchitecturalPdfExporter() {
  return {
    exportElevationPackage(options) {
      return createAfriCADElevationPdfExporter().export(options);
    },
    export({ model, geometry, drawingDocument, outputPath, pageSize = "A3", orientation = "landscape", scale = 100, mode = "finished", storeyId, revision, generatedAt = new Date().toISOString(), titleBlock: titleBlockInput = model?.titleBlock ?? {} } = {}) {
      if (!PAGE_SIZES[pageSize]) fail("AFRICAD_ARCH_PDF_PAGE_SIZE_UNSUPPORTED");
      if (!["landscape", "portrait"].includes(orientation)) fail("AFRICAD_ARCH_PDF_ORIENTATION_INVALID");
      if (!finite(scale) || scale <= 0) fail("AFRICAD_ARCH_PDF_SCALE_INVALID");
      if (!["raw", "finished"].includes(mode)) fail("AFRICAD_ARCH_PDF_MODE_UNSUPPORTED");

      let drawing;
      let effectiveRevision;
      if (drawingDocument) {
        const resolved = resolveAfriCADDrawingDocument({
          drawingDocument,
          model: model ?? null,
          geometry: geometry ?? null,
          revision: revision !== undefined ? revision : (model?.revision ?? drawingDocument?.revision),
          code: "AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID",
          revisionCode: "AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID",
          hashCode: "AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID",
          modelCode: "AFRICAD_ARCH_PDF_INPUT_INVALID"
        });
        drawing = resolved.drawingDocument;
        effectiveRevision = resolved.revision;
      } else {
        if (!model || !geometry || !geometry.site || !geometry.building ||
            !Array.isArray(geometry.storeys) || !geometry.building.footprint?.length) {
          fail("AFRICAD_ARCH_PDF_INPUT_INVALID");
        }
        effectiveRevision = normalizeAfriCADRevision(
          revision !== undefined ? revision : model?.revision,
          { code: "AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID", allowFallback: true, fallback: "1" }
        );
        const modelHash = computeAfriCADModelHash(model, effectiveRevision, {
          revisionCode: "AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID",
          modelCode: "AFRICAD_ARCH_PDF_INPUT_INVALID"
        });
        drawing = createAfriCADDrawingDocument({ model, geometry, revision: effectiveRevision, modelHash });
      }
      const storey = storeyId
        ? drawing.storeys.find(item => item.id === storeyId)
        : drawing.storeys[0];
      if (!storey) fail("AFRICAD_ARCH_PDF_STOREY_NOT_FOUND");
      const titleBlock = createAfriCADTitleBlock({
        model: model ?? {},
        titleBlock: titleBlockInput,
        revision: effectiveRevision,
        generatedAt,
        scale: `1:${scale}`,
        units: "mm",
        mode,
        storey
      });

      const [longSide, shortSide] = PAGE_SIZES[pageSize];
      const pageWidthMm = orientation === "landscape" ? longSide : shortSide;
      const pageHeightMm = orientation === "landscape" ? shortSide : longSide;
      const pageWidth = pageWidthMm * PT_PER_MM;
      const pageHeight = pageHeightMm * PT_PER_MM;

      const margin = 12;
      const drawingX = 24;
      const drawingY = 48;
      const drawingWidth = pageWidthMm - 48;
      const drawingHeight = pageHeightMm - 70;
      const siteWidth = drawing.site.width;
      const siteDepth = drawing.site.depth;

      if (!finite(siteWidth) || !finite(siteDepth) || siteWidth <= 0 || siteDepth <= 0) {
        fail("AFRICAD_ARCH_PDF_SITE_INVALID");
      }

      const requiredWidth = siteWidth / scale;
      const requiredHeight = siteDepth / scale;
      if (requiredWidth > drawingWidth || requiredHeight > drawingHeight) {
        fail("AFRICAD_ARCH_PDF_SCALE_DOES_NOT_FIT");
      }

      const factor = PT_PER_MM * (1 / scale);
      const usedWidth = requiredWidth * PT_PER_MM;
      const usedHeight = requiredHeight * PT_PER_MM;
      const originX = drawingX * PT_PER_MM + (drawingWidth * PT_PER_MM - usedWidth) / 2;
      const originY = drawingY * PT_PER_MM + (drawingHeight * PT_PER_MM - usedHeight) / 2;

      const p = point => [
        originX + point.x * factor,
        originY + point.y * factor
      ];
      const commands = [];
      const line = (a, b) => {
        const [x1, y1] = p(a);
        const [x2, y2] = p(b);
        commands.push(`${fmt(x1)} ${fmt(y1)} m ${fmt(x2)} ${fmt(y2)} l S`);
      };
      const polyline = (points, close = false) => {
        if (!points?.length) return;
        const [x, y] = p(points[0]);
        commands.push(`${fmt(x)} ${fmt(y)} m`);
        for (const point of points.slice(1)) {
          const [px, py] = p(point);
          commands.push(`${fmt(px)} ${fmt(py)} l`);
        }
        if (close) commands.push("h");
        commands.push("S");
      };
      const text = (value, x, y, size = 8, bold = false) => {
        commands.push(`BT /${bold ? "F2" : "F1"} ${fmt(size)} Tf ${fmt(x)} ${fmt(y)} Td (${esc(value)}) Tj ET`);
      };
      const pageText = (value, xMm, yMm, size = 8, bold = false) =>
        text(value, xMm * PT_PER_MM, yMm * PT_PER_MM, size, bold);

      commands.push("0 G 0 g 0.7 w");
      const site = [
        { x: 0, y: 0 },
        { x: siteWidth, y: 0 },
        { x: siteWidth, y: siteDepth },
        { x: 0, y: siteDepth }
      ];
      polyline(site, true);
      commands.push("1.2 w");
      polyline(drawing.building.footprint, true);

      for (const segment of storey.wallPolygons) {
        polyline(segment.polygon, true);
      }

      for (const opening of storey.openings) {
        if (opening.type === "window") {
          for (const symbol of opening.symbol) line(symbol.start, symbol.end);
        } else if (opening.type === "door") {
          line(opening.leaf.start, opening.leaf.end);
        }
      }

      for (const partition of storey.partitions) {
        if (partition.type === "HALF_WALL_DEMARCATION") {
          commands.push("0 0.55 0.55 RG 1.1 w [] 0 d");
        } else if (partition.type === "DECORATIVE_PARTITION") {
          commands.push("0.45 0.2 0.65 RG 1 w [4 2] 0 d");
        } else {
          fail("AFRICAD_ARCH_PDF_PARTITION_INVALID");
        }
        polyline(partition.polygon, true);
        const [labelX, labelY] = p(partition.heightLabel.position);
        text(partition.heightLabel.text, labelX, labelY, 6, true);
      }
      commands.push("[] 0 d 0 G 0.7 w");

      for (const room of storey.rooms || []) {
        polyline(room.polygon, true);
        const labelPosition = room.label?.position;
        if (!labelPosition) throw new Error("AFRICAD_ARCH_PDF_ROOM_LABEL_POSITION_MISSING");
        const [x, y] = p(labelPosition);
        text(room.name || room.id || "ROOM", x, y, 7, true);
      }

      const buildingDimensions = drawing.building.dimensions;
      const storeyDimensions = storey.dimensions;
      if (!Array.isArray(buildingDimensions) || buildingDimensions.length < 2) {
        fail("AFRICAD_ARCH_PDF_BUILDING_DIMENSIONS_MISSING");
      }
      if (!Array.isArray(storeyDimensions)) {
        fail("AFRICAD_ARCH_PDF_STOREY_DIMENSIONS_MISSING");
      }
      const renderDimension = dimension => {
        if (!dimension || !dimension.witnessStart || !dimension.witnessEnd ||
            !dimension.start || !dimension.end || !dimension.labelAnchor ||
            typeof dimension.label !== "string" || !dimension.label) {
          fail("AFRICAD_ARCH_PDF_DIMENSION_RECORD_INVALID");
        }
        line(dimension.witnessStart, dimension.start);
        line(dimension.witnessEnd, dimension.end);
        line(dimension.start, dimension.end);
        const [labelX, labelY] = p(dimension.labelAnchor);
        text(dimension.label, labelX - 15, labelY - 10, 7);
      };
      for (const dimension of [...buildingDimensions, ...storeyDimensions]) {
        renderDimension(dimension);
      }

      const [northX, northY] = p({ x: siteWidth - siteWidth * 0.06, y: siteDepth - siteDepth * 0.06 });
      commands.push(`${fmt(northX)} ${fmt(northY - 18)} m ${fmt(northX)} ${fmt(northY + 18)} l S`);
      commands.push(`${fmt(northX)} ${fmt(northY + 18)} m ${fmt(northX - 5)} ${fmt(northY + 8)} l ${fmt(northX + 5)} ${fmt(northY + 8)} l h S`);
      text("N", northX - 3, northY + 23, 9, true);

      commands.push("0.6 w");
      const titleY = 12 * PT_PER_MM;
      const titleTop = 39 * PT_PER_MM;
      commands.push(`${fmt(margin * PT_PER_MM)} ${fmt(titleY)} ${fmt((pageWidthMm - margin * 2) * PT_PER_MM)} ${fmt(27 * PT_PER_MM)} re S`);
      commands.push(`${fmt(margin * PT_PER_MM)} ${fmt(25 * PT_PER_MM)} m ${fmt((pageWidthMm - margin) * PT_PER_MM)} ${fmt(25 * PT_PER_MM)} l S`);

      const projectTitle = titleBlock.project;
      const drawingTitle = titleBlock.drawing;
      pageText(projectTitle.name, 16, 33, 10, true);
      pageText(`PROJECT: ${projectTitle.number} | STOREY: ${drawingTitle.storey}`, 16, 28, 7);
      pageText(`JURISDICTION: ${projectTitle.jurisdiction}`, 16, 22, 7);
      pageText(`SCALE ${drawingTitle.scale} | UNITS: ${drawingTitle.units} | MODE: ${drawingTitle.mode}`, 16, 16, 8, true);
      pageText(`SHEET: ${drawingTitle.sheet === "UNSPECIFIED" ? pageSize : drawingTitle.sheet} ${orientation.toUpperCase()} | REV: ${drawingTitle.revision}`, pageWidthMm - 105, 33, 7);
      pageText(`DATE: ${drawingTitle.date} | STATUS: ${drawingTitle.status}`, pageWidthMm - 105, 22, 6);
      pageText(`DRAWING: ${drawingTitle.title} | DIMENSIONS IN MILLIMETRES`, pageWidthMm - 105, 16, 5.5);

      const buffer = pdfDocument(pageWidth, pageHeight, commands);
      if (outputPath) return writeFile(outputPath, buffer).then(() => ({
        buffer, outputPath, pageSize, orientation, scale, mode, storeyId: storey.id
      }));
      return {
        buffer, pageSize, orientation, scale, mode, storeyId: storey.id
      };
    }
  };
}

export async function exportAfriCADArchitecturalPdf(options) {
  return createAfriCADArchitecturalPdfExporter().export(options);
}

export default createAfriCADArchitecturalPdfExporter;
