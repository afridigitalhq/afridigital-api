import { writeFile } from "node:fs/promises";
import {
  createAfriCADSheetDrawingNumber,
  createAfriCADSheetLegend,
  createAfriCADTitleBlock
} from "../drawing/AfriCADTitleBlock.js";
import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import {
  createAfriCADElevationPdfExporter,
  createAfriCADMultiPagePdf
} from "./AfriCADElevationPdfExporter.js";
import { createAfriCADSectionPdfExporter } from "./AfriCADSectionPdfExporter.js";
import {
  architecturalSheetOrder,
  architecturalUnsupportedViews,
  collectArchitecturalUnmodeledNotes
} from "../drawing/AfriCADArchitecturalPackageRegister.js";
import {
  AFRICAD_RAW_ANNOTATION_SCALAR_KINDS,
  computeAfriCADModelHash,
  getAfriCADCanonicalDimensions,
  normalizeAfriCADRevision,
  resolveAfriCADDrawingDocument
} from "../drawing/AfriCADRevisionIntegrity.js";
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
// Preserve U+00B2 (²) for area labels; Helvetica/WinAnsiEncoding maps 0xB2 to superscript two.
const pdfSafe = value => String(value ?? "").replace(/[^\x20-\x7E\u00B2]/g, "?");
const esc = value => pdfSafe(value)
  .replace(/\\/g, "\\\\")
  .replace(/\(/g, "\\(")
  .replace(/\)/g, "\\)");
const comment = value => pdfSafe(value);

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
    resolveDrawing({ model, geometry, geometry3D, drawingDocument, revision } = {}) {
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
        return { drawing: resolved.drawingDocument, effectiveRevision: resolved.revision };
      }
      if (!model || !geometry || !geometry.site || !geometry.building ||
          !Array.isArray(geometry.storeys) || !geometry.building.footprint?.length) {
        fail("AFRICAD_ARCH_PDF_INPUT_INVALID");
      }
      const effectiveRevision = normalizeAfriCADRevision(
        revision !== undefined ? revision : model?.revision,
        { code: "AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID", allowFallback: true, fallback: "1" }
      );
      const modelHash = computeAfriCADModelHash(model, effectiveRevision, {
        revisionCode: "AFRICAD_ARCH_PDF_DRAWING_DOCUMENT_INVALID",
        modelCode: "AFRICAD_ARCH_PDF_INPUT_INVALID"
      });
      const drawing = createAfriCADDrawingDocument({ model, geometry, geometry3D, revision: effectiveRevision, modelHash });
      return { drawing, effectiveRevision };
    },
    // Shared canonical page renderer: the single-page architectural PDF and the
    // multi-page architectural package use the exact same vector commands so
    // raw/finished presentation, wall poche, openings, partition heights,
    // annotations and storey filtering remain byte-identical.
    renderPage({ model, geometry, geometry3D, drawingDocument, pageSize = "A3", orientation = "landscape", scale = 100, mode = "finished", storeyId, revision, sheet = 1, drawingNumber, generatedAt = new Date().toISOString(), titleBlock: titleBlockInput = model?.titleBlock ?? {} } = {}) {
      if (!PAGE_SIZES[pageSize]) fail("AFRICAD_ARCH_PDF_PAGE_SIZE_UNSUPPORTED");
      if (!["landscape", "portrait"].includes(orientation)) fail("AFRICAD_ARCH_PDF_ORIENTATION_INVALID");
      if (!finite(scale) || scale <= 0) fail("AFRICAD_ARCH_PDF_SCALE_INVALID");
      if (!["raw", "finished"].includes(mode)) fail("AFRICAD_ARCH_PDF_MODE_UNSUPPORTED");

      const { drawing, effectiveRevision } = this.resolveDrawing({ model, geometry, geometry3D, drawingDocument, revision });
      const storey = storeyId
        ? drawing.storeys.find(item => item.id === storeyId)
        : drawing.storeys[0];
      if (!storey) fail("AFRICAD_ARCH_PDF_STOREY_NOT_FOUND");
      const selectedStoreyIds = storeyId
        ? new Set([storey.id])
        : new Set(drawing.storeys.map(item => item.id));
      const titleModel = model ?? {
        project: {
          id: drawing.projectId ?? undefined,
          name: drawing.projectName ?? undefined,
          clientName: titleBlockInput.project?.clientName ?? titleBlockInput.clientName
        }
      };
      const titleBlock = createAfriCADTitleBlock({
        model: titleModel,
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
      const canonicalDimensions = getAfriCADCanonicalDimensions(drawing).filter(dimension => {
        const storeyScope = dimension.sourceElement?.storeyId;
        return !storeyScope || selectedStoreyIds.has(storeyScope);
      });
      const canonicalHeightLabel = partitionId => canonicalDimensions.find(
        dimension => dimension.kind === "PARTITION_HEIGHT" &&
          dimension.sourceElement?.type === "partition" &&
          dimension.sourceElement?.id === partitionId
      )?.label;
      const raw = mode === "raw";
      const commands = [
        `% AFRICAD_ARCHITECTURAL_DRAWING REV=${drawing.revision} HASH=${drawing.modelHash} UNITS=mm`
      ];
      if (raw) {
        for (const dimension of canonicalDimensions) {
          commands.push(comment(
            `% DIMENSION=${dimension.id ?? ""} KIND=${dimension.kind ?? ""} CATEGORY=${dimension.category ?? ""} ` +
            `CLASSIFICATION=${dimension.classification ?? ""} VALUE_MM=${dimension.valueMm ?? dimension.lengthMm ?? ""} ` +
            `UNIT=${dimension.unit ?? "mm"} LABEL=${dimension.label ?? ""} ` +
            `SOURCE=${dimension.sourceRef ?? ""} ENTITY=${dimension.sourceElement?.id ?? dimension.entityId ?? ""} ` +
            `REVISION=${dimension.revision ?? drawing.revision} MODEL_HASH=${dimension.modelHash ?? drawing.modelHash}`
          ));
        }
      }
      const line = (a, b) => {
        const [x1, y1] = p(a);
        const [x2, y2] = p(b);
        commands.push(`${fmt(x1)} ${fmt(y1)} m ${fmt(x2)} ${fmt(y2)} l S`);
      };
      const polyline = (points, close = false, paint = "S") => {
        if (!points?.length) return;
        const [x, y] = p(points[0]);
        commands.push(`${fmt(x)} ${fmt(y)} m`);
        for (const point of points.slice(1)) {
          const [px, py] = p(point);
          commands.push(`${fmt(px)} ${fmt(py)} l`);
        }
        if (close) commands.push("h");
        commands.push(paint);
      };
      // The canonical door swing arc is drawn as cubic Bézier segments in PDF
      // coordinates (y up), using the same centered circular arc as raw SVG.
      const swingArc = swing => {
        const center = p(swing.center);
        const startAngle = Math.atan2(swing.start.y - swing.center.y, swing.start.x - swing.center.x);
        const endAngle = Math.atan2(swing.end.y - swing.center.y, swing.end.x - swing.center.x);
        let delta = endAngle - startAngle;
        while (delta > 0) delta -= 2 * Math.PI;
        while (delta <= -2 * Math.PI) delta += 2 * Math.PI;
        const radius = swing.radius * factor;
        const segments = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2)));
        const step = delta / segments;
        const kappa = 4 / 3 * Math.tan(step / 4);
        const at = angle => [
          center[0] + radius * Math.cos(angle),
          center[1] + radius * Math.sin(angle)
        ];
        const [x0, y0] = at(startAngle);
        commands.push(`${fmt(x0)} ${fmt(y0)} m`);
        for (let i = 1; i <= segments; i++) {
          const a0 = startAngle + step * (i - 1);
          const a1 = startAngle + step * i;
          const [cx1, cy1] = at(a0);
          const [cx2, cy2] = at(a1);
          const c1 = [cx1 - kappa * radius * Math.sin(a0), cy1 + kappa * radius * Math.cos(a0)];
          const c2 = [cx2 + kappa * radius * Math.sin(a1), cy2 - kappa * radius * Math.cos(a1)];
          commands.push(`${fmt(c1[0])} ${fmt(c1[1])} ${fmt(c2[0])} ${fmt(c2[1])} ${fmt(cx2)} ${fmt(cy2)} c`);
        }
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

      // Room interiors are painted before wall poche so finished sheets show
      // light room fills with solid black wall poche and raw sheets keep dashed
      // unfilled room outlines, matching the 2D SVG renderer.
      if (raw) {
        commands.push("0.39 0.45 0.51 RG 0.7 w [2 2] 0 d");
      } else {
        commands.push("0.58 0.65 0.72 RG 1 1 1 rg 0.7 w [4 3] 0 d");
      }
      for (const room of storey.rooms || []) {
        const labelPosition = room.label?.position;
        if (!labelPosition) throw new Error("AFRICAD_ARCH_PDF_ROOM_LABEL_POSITION_MISSING");
        polyline(room.polygon, true, raw ? "S" : "B");
        commands.push(raw ? "0.2 0.2 0.33 rg" : "0.2 0.2 0.2 rg");
        const [x, y] = p(labelPosition);
        text(room.name || room.id || "ROOM", x, y, 7, false);
      }
      commands.push("[] 0 d");

      if (raw) {
        commands.push("0.2 0.25 0.33 RG 0.2 0.25 0.33 rg 0.7 w");
      } else {
        commands.push("0 G 0 g 0.7 w");
      }
      for (const segment of storey.wallPolygons) {
        polyline(segment.polygon, true, "B");
      }
      commands.push("0 G 0 g");
      commands.push(raw ? "0.2 0.25 0.33 RG 1 w" : "0 G 0.7 w");
      for (const opening of storey.openings) {
        if (opening.type === "window") {
          for (const symbol of opening.symbol) line(symbol.start, symbol.end);
        } else if (opening.type === "door") {
          line(opening.leaf.start, opening.leaf.end);
          swingArc(opening.swing);
        }
      }

      for (const partition of storey.partitions) {
        const decorative = partition.type === "DECORATIVE_PARTITION";
        const halfWall = partition.type === "HALF_WALL_DEMARCATION";
        if (!decorative && !halfWall) fail("AFRICAD_ARCH_PDF_PARTITION_INVALID");
        // Finished presentation distinguishes partitions by canonical height/type:
        // lower half-wall demarcations render as solid poche, taller decorative
        // partitions render as outlined dashed elements. Height label always uses
        // the canonical partition-height record.
        if (decorative) {
          commands.push("0 G 1 1 1 rg 0.8 w [4 2] 0 d");
          polyline(partition.polygon, true, "B");
        } else {
          commands.push("0 G 0 g 0.8 w [] 0 d");
          polyline(partition.polygon, true, "B");
        }
        commands.push("0 g");
        const [labelX, labelY] = p(partition.heightLabel.position);
        text(canonicalHeightLabel(partition.id) ?? partition.heightLabel.text, labelX, labelY, 6, false);
      }
      commands.push("[] 0 d 0 G 0 g 0.7 w");

      const buildingDimensions = drawing.building.dimensions;
      const storeyDimensions = storey.dimensions;
      if (!Array.isArray(buildingDimensions) || buildingDimensions.length < 2) {
        fail("AFRICAD_ARCH_PDF_BUILDING_DIMENSIONS_MISSING");
      }
      if (!Array.isArray(storeyDimensions)) {
        fail("AFRICAD_ARCH_PDF_STOREY_DIMENSIONS_MISSING");
      }
      for (const dimension of canonicalDimensions) {
        if (!dimension || typeof dimension.label !== "string" || !dimension.label) {
          fail("AFRICAD_ARCH_PDF_DIMENSION_RECORD_INVALID");
        }
        const hasWitness = Boolean(
          dimension.witnessStart && dimension.witnessEnd &&
          dimension.start && dimension.end && dimension.labelAnchor
        );
        // Witness-less canonical records are scalar annotations (legacy records
        // may omit the scalar flag); matches the raw 2D SVG renderer.
        if (!raw) continue;
        if (hasWitness) {
          commands.push("0.06 0.46 0.49 RG 0.7 w [] 0 d");
          line(dimension.witnessStart, dimension.start);
          line(dimension.witnessEnd, dimension.end);
          line(dimension.start, dimension.end);
          commands.push("0.06 0.46 0.49 rg");
          const [labelX, labelY] = p(dimension.labelAnchor);
          text(dimension.label, labelX - 15, labelY - 10, 7);
        } else if (AFRICAD_RAW_ANNOTATION_SCALAR_KINDS.includes(dimension.kind) && dimension.annotationAnchor) {
          commands.push("0.06 0.46 0.49 rg");
          const [labelX, labelY] = p(dimension.annotationAnchor);
          text(dimension.label, labelX - 8, labelY + 6, 5);
        }
      }
      commands.push("[] 0 d 0 G 0 g 0.7 w");

      const [northX, northY] = p({ x: siteWidth - siteWidth * 0.06, y: siteDepth - siteDepth * 0.06 });
      commands.push(`${fmt(northX)} ${fmt(northY - 18)} m ${fmt(northX)} ${fmt(northY + 18)} l S`);
      commands.push(`${fmt(northX)} ${fmt(northY + 18)} m ${fmt(northX - 5)} ${fmt(northY + 8)} l ${fmt(northX + 5)} ${fmt(northY + 8)} l h S`);
      text("N", northX - 3, northY + 23, 9, true);

      commands.push("0.6 w");
      const titleY = 8 * PT_PER_MM;
      commands.push(`${fmt(margin * PT_PER_MM)} ${fmt(titleY)} ${fmt((pageWidthMm - margin * 2) * PT_PER_MM)} ${fmt(31 * PT_PER_MM)} re S`);
      commands.push(`${fmt(margin * PT_PER_MM)} ${fmt(25 * PT_PER_MM)} m ${fmt((pageWidthMm - margin) * PT_PER_MM)} ${fmt(25 * PT_PER_MM)} l S`);

      const projectTitle = titleBlock.project;
      const drawingTitle = titleBlock.drawing;
      const sheetDrawingNumber = drawingNumber ?? createAfriCADSheetDrawingNumber({
        drawingNumber: drawingTitle.number,
        projectNumber: projectTitle.number,
        sheet
      });
      pageText(projectTitle.name, 16, 33, 10, true);
      pageText(`PROJECT: ${projectTitle.number} | CLIENT: ${projectTitle.clientName} | STOREY: ${drawingTitle.storey}`, 16, 28, 7);
      pageText(`JURISDICTION: ${projectTitle.jurisdiction}`, 16, 22, 7);
      pageText(`SCALE ${drawingTitle.scale} | UNITS: ${drawingTitle.units} | MODE: ${drawingTitle.mode}`, 16, 16, 8, true);
      pageText(createAfriCADSheetLegend({ viewType: "FLOOR_PLAN", mode }), 16, 11, 4);
      pageText(`SHEET: ${drawingTitle.sheet === "UNSPECIFIED" ? pageSize : drawingTitle.sheet} ${orientation.toUpperCase()} | REV: ${drawingTitle.revision}`, pageWidthMm - 105, 33, 7);
      pageText(`MODEL HASH: ${drawing.modelHash}`, pageWidthMm - 105, 28, 5.5);
      pageText(`DATE: ${drawingTitle.date} | STATUS: ${drawingTitle.status}`, pageWidthMm - 105, 22, 6);
      pageText(`DRAWING NO: ${sheetDrawingNumber}`, pageWidthMm - 105, 16, 6, true);
      pageText(`DRAWING: ${drawingTitle.title} | DIMENSIONS IN MILLIMETRES`, pageWidthMm - 105, 11, 5.5);

      return {
        commands,
        pageWidth,
        pageHeight,
        pageSize,
        orientation,
        scale,
        mode,
        storeyId: storey.id,
        revision: effectiveRevision,
        modelHash: drawing.modelHash
      };
    },
    export({ outputPath, ...options } = {}) {
      const page = this.renderPage(options);
      const buffer = pdfDocument(page.pageWidth, page.pageHeight, [page.commands.join("\n")]);
      const result = {
        buffer,
        pageSize: page.pageSize,
        orientation: page.orientation,
        scale: page.scale,
        mode: page.mode,
        storeyId: page.storeyId
      };
      if (outputPath) return writeFile(outputPath, buffer).then(() => ({ ...result, outputPath }));
      return result;
    },
    // Ordered multi-page architectural package: representation grouping
    // (2D_RAW, 2D_FINISHED, 3D) with one page per view, reusing the exact
    // canonical floor-plan, elevation and section renderers. No 3D floor-plan
    // or 3D section sheets are generated or fabricated.
    renderPackage({
      model, geometry, geometry3D, drawingDocument,
      pageSize = "A3", orientation = "landscape", scale = 100,
      revision, modelHash: expectedModelHash, generatedAt = new Date().toISOString(),
      titleBlock: titleBlockInput = model?.titleBlock ?? {}
    } = {}) {
      if (!PAGE_SIZES[pageSize]) fail("AFRICAD_ARCH_PDF_PAGE_SIZE_UNSUPPORTED");
      if (!["landscape", "portrait"].includes(orientation)) fail("AFRICAD_ARCH_PDF_ORIENTATION_INVALID");
      if (!finite(scale) || scale <= 0) fail("AFRICAD_ARCH_PDF_SCALE_INVALID");

      const { drawing, effectiveRevision } = this.resolveDrawing({ model, geometry, geometry3D, drawingDocument, revision });
      const rev = effectiveRevision;
      const modelHash = drawing.modelHash;
      if (expectedModelHash !== undefined && expectedModelHash !== modelHash) {
        fail("AFRICAD_ARCH_PDF_PACKAGE_REVISION_MISMATCH");
      }
      const storeyIds = drawing.storeys.map(storey => storey.id);
      const sectionIds = (drawing.sections?.sections ?? []).map(section => section.id);
      const expectedOrder = architecturalSheetOrder({ storeyIds, sectionIds });
      const [longSide, shortSide] = PAGE_SIZES[pageSize];
      const pageWidthMm = orientation === "landscape" ? longSide : shortSide;
      const pageHeightMm = orientation === "landscape" ? shortSide : longSide;
      const pageWidth = pageWidthMm * PT_PER_MM;
      const pageHeight = pageHeightMm * PT_PER_MM;

      const common = {
        drawingDocument: drawing, pageSize, orientation, scale, generatedAt,
        expectedRevision: rev, expectedModelHash: modelHash,
        titleBlock: titleBlockInput,
        clientName: titleBlockInput?.project?.clientName ?? titleBlockInput?.clientName ?? model?.project?.clientName
      };
      const elevationPackage = createAfriCADElevationPdfExporter().renderPackage(common);
      const sectionPackage = sectionIds.length
        ? createAfriCADSectionPdfExporter().renderPackage(common)
        : { streams: [], pages: [], revision: rev, modelHash };
      const assertPackageRevision = (built, code) => {
        if (built.revision !== rev || built.modelHash !== modelHash ||
            built.pages.some(page => page.revision !== rev || page.modelHash !== modelHash)) fail(code);
      };
      assertPackageRevision(elevationPackage, "AFRICAD_ARCH_PDF_PACKAGE_REVISION_MISMATCH");
      assertPackageRevision(sectionPackage, "AFRICAD_ARCH_PDF_PACKAGE_REVISION_MISMATCH");

      const elevationByKey = new Map(elevationPackage.pages.map((page, i) =>
        [`${page.representation}:ELEVATION:${page.facade}`, { page, commands: elevationPackage.streams[i].split("\n") }]));
      const sectionByKey = new Map(sectionPackage.pages.map((page, i) =>
        [`${page.representation}:SECTION:${page.sectionId}`, { page, commands: sectionPackage.streams[i].split("\n") }]));

      const streams = [];
      const pages = [];
      for (const key of expectedOrder) {
        const [representation, viewType, viewId] = key.split(":");
        const index = streams.length + 1;
        const mode = representation === "2D_RAW" ? "raw" : representation === "2D_FINISHED" ? "finished" : null;
        let commands;
        let title;
        let status = "UNVERIFIED";
        let unmodeledCount = 0;
        let unmodeledNotes = [];
        if (viewType === "FLOOR_PLAN") {
          if (mode === null) fail("AFRICAD_ARCH_PDF_PACKAGE_ORDER_INVALID");
          const rendered = this.renderPage({
            ...common, mode, storeyId: viewId, revision: rev, sheet: index,
            drawingNumber: createAfriCADSheetDrawingNumber({
              drawingNumber: titleBlockInput?.drawing?.number,
              projectNumber: titleBlockInput?.project?.number,
              sheet: index
            })
          });
          commands = rendered.commands;
          const storey = drawing.storeys.find(item => item.id === viewId);
          title = `FLOOR PLAN - ${storey?.name ?? viewId} (${representation})`;
        } else if (viewType === "ELEVATION") {
          const item = elevationByKey.get(key);
          if (!item || item.page.mode !== mode) fail("AFRICAD_ARCH_PDF_PACKAGE_ORDER_INVALID");
          commands = item.commands[0]?.startsWith("% SHEET=") ? item.commands.slice(1) : item.commands;
          title = item.page.title;
          status = item.page.status;
          unmodeledCount = item.page.unmodeledCount;
          unmodeledNotes = item.page.unmodeledNotes ?? [];
        } else if (viewType === "SECTION") {
          if (mode === null) fail("AFRICAD_ARCH_PDF_PACKAGE_ORDER_INVALID");
          const item = sectionByKey.get(key);
          if (!item || item.page.mode !== mode) fail("AFRICAD_ARCH_PDF_PACKAGE_ORDER_INVALID");
          commands = item.commands[0]?.startsWith("% SHEET=") ? item.commands.slice(1) : item.commands;
          title = item.page.title;
          status = item.page.status;
          unmodeledCount = item.page.unmodeledCount;
          unmodeledNotes = item.page.unmodeledNotes ?? [];
        } else {
          fail("AFRICAD_ARCH_PDF_PACKAGE_ORDER_INVALID");
        }
        const marker = `% SHEET=${index} VIEW_TYPE=${viewType} VIEW_ID=${viewId} REPRESENTATION=${representation} REV=${rev} HASH=${modelHash}`;
        streams.push([marker, ...commands].join("\n"));
        pages.push(Object.freeze({
          index,
          sheet: index,
          page: index,
          key,
          representation,
          viewType,
          viewId,
          title,
          mode,
          status,
          revision: rev,
          modelRevision: rev,
          modelHash,
          scale,
          scaleLabel: `1:${scale}`,
          units: "mm",
          verificationStatus: "UNVERIFIED",
          unmodeledCount,
          unmodeledNotes: Object.freeze(unmodeledNotes),
          artifactPath: null,
          pdfHash: null
        }));
      }

      const markers = streams.flatMap(stream =>
        [...stream.matchAll(/^% SHEET=(\d+) VIEW_TYPE=(\w+) VIEW_ID=([^\s]+) REPRESENTATION=(\w+) REV=([^\s]+) HASH=([^\s]+)$/gm)]
      );
      if (markers.length !== expectedOrder.length ||
          markers.some((marker, i) =>
            Number(marker[1]) !== i + 1 ||
            `${marker[4]}:${marker[2]}:${marker[3]}` !== expectedOrder[i] ||
            marker[5] !== rev || marker[6] !== modelHash)) {
        fail("AFRICAD_ARCH_PDF_PACKAGE_ORDER_INVALID");
      }

      return {
        streams,
        pageCount: pages.length,
        pages: Object.freeze(pages),
        order: Object.freeze(pages.map(page => page.key)),
        pageSize, orientation, scale,
        pageWidth, pageHeight,
        revision: rev,
        modelHash,
        storeyOrder: Object.freeze(storeyIds),
        sectionOrder: Object.freeze(sectionIds),
        unsupported: architecturalUnsupportedViews({ storeyIds, sectionIds }),
        unmodeled: collectArchitecturalUnmodeledNotes(drawing)
      };
    },
    exportPackage({ outputPath, ...options } = {}) {
      const built = this.renderPackage(options);
      const buffer = createAfriCADMultiPagePdf(built.pageWidth, built.pageHeight, built.streams);
      const result = {
        buffer,
        pageCount: built.pageCount,
        pages: built.pages,
        order: built.order,
        pageSize: built.pageSize,
        orientation: built.orientation,
        scale: built.scale,
        revision: built.revision,
        modelHash: built.modelHash,
        storeyOrder: built.storeyOrder,
        sectionOrder: built.sectionOrder,
        unsupported: built.unsupported,
        unmodeled: built.unmodeled
      };
      if (outputPath) return writeFile(outputPath, buffer).then(() => ({ ...result, outputPath }));
      return result;
    }
  };
}

export async function exportAfriCADArchitecturalPdf(options) {
  return createAfriCADArchitecturalPdfExporter().export(options);
}

export default createAfriCADArchitecturalPdfExporter;
