import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import {
  AFRICAD_RAW_ANNOTATION_SCALAR_KINDS,
  computeAfriCADModelHash,
  getAfriCADCanonicalDimensions,
  normalizeAfriCADRevision,
  resolveAfriCADDrawingDocument
} from "../drawing/AfriCADRevisionIntegrity.js";
const fail = code => { throw new Error(code); };
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
}[c]));
const num = value => {
  if (!Number.isFinite(value)) fail("AFRICAD_SVG_COORDINATE_INVALID");
  return Number(value.toFixed(4)).toString();
};
const id = value => String(value).replace(/[^A-Za-z0-9_-]/g, "_");
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function createAfriCAD2DSvgRenderer({
  pixelsPerMetre = 50,
  margin = 1000
} = {}) {
  if (!Number.isFinite(pixelsPerMetre) || pixelsPerMetre <= 0 ||
      !Number.isFinite(margin) || margin < 0) {
    fail("AFRICAD_SVG_RENDERER_CONFIG_INVALID");
  }
  const scale = pixelsPerMetre / 1000;

  return {
    render({ model, geometry, geometry3D, drawingDocument, mode = "finished", viewRotation = 0, storeyId, revision } = {}) {
      if (!["raw", "finished"].includes(mode)) fail("AFRICAD_SVG_MODE_INVALID");
      if (!Number.isFinite(viewRotation)) fail("AFRICAD_SVG_VIEW_ROTATION_INVALID");
      if (storeyId !== undefined && (typeof storeyId !== "string" || !storeyId)) {
        fail("AFRICAD_SVG_STOREY_NOT_FOUND");
      }
      const effectiveRevision = revision !== undefined
        ? normalizeAfriCADRevision(revision, { code: "AFRICAD_SVG_DRAWING_DOCUMENT_INVALID" })
        : undefined;

      let drawing = drawingDocument;
      if (drawing) {
        const resolved = resolveAfriCADDrawingDocument({
          drawingDocument,
          model: model ?? null,
          geometry: geometry ?? null,
          revision: effectiveRevision !== undefined ? effectiveRevision : (model?.revision ?? drawingDocument?.revision),
          code: "AFRICAD_SVG_DRAWING_DOCUMENT_INVALID",
          revisionCode: "AFRICAD_SVG_DRAWING_DOCUMENT_INVALID",
          hashCode: "AFRICAD_SVG_DRAWING_DOCUMENT_INVALID",
          modelCode: "AFRICAD_SVG_RENDER_INPUT_INVALID"
        });
        drawing = resolved.drawingDocument;
      } else {
        if (
          !model?.building || !model?.site ||
          !Array.isArray(model.storeys) ||
          !geometry?.building?.footprint ||
          !Array.isArray(geometry.storeys)
        ) fail("AFRICAD_SVG_RENDER_INPUT_INVALID");
        const normalizedRevision = normalizeAfriCADRevision(
          effectiveRevision !== undefined ? effectiveRevision : model.revision,
          { code: "AFRICAD_SVG_DRAWING_DOCUMENT_INVALID", allowFallback: true, fallback: "1" }
        );
        const modelHash = computeAfriCADModelHash(model, normalizedRevision, {
          revisionCode: "AFRICAD_SVG_DRAWING_DOCUMENT_INVALID",
          modelCode: "AFRICAD_SVG_RENDER_INPUT_INVALID"
        });
        drawing = createAfriCADDrawingDocument({ model, geometry, geometry3D, revision: normalizedRevision, modelHash });
      }
      const storeys = storeyId !== undefined
        ? drawing.storeys.filter(storey => storey.id === storeyId)
        : drawing.storeys;
      if (storeyId !== undefined && storeys.length !== 1) fail("AFRICAD_SVG_STOREY_NOT_FOUND");
      const selectedStoreyIds = storeyId !== undefined
        ? new Set(storeys.map(storey => storey.id))
        : new Set(drawing.storeys.map(storey => storey.id));
      const siteWidth = drawing.site.width;
      const siteDepth = drawing.site.depth;
      const angle = ((viewRotation % 360) + 360) % 360;
      const radians = angle * Math.PI / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      const baseWidth = siteWidth + margin * 2;
      const baseHeight = siteDepth + margin * 2;
      const width = (Math.abs(baseWidth * cos) + Math.abs(baseHeight * sin)) * scale;
      const height = (Math.abs(baseWidth * sin) + Math.abs(baseHeight * cos)) * scale;
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        fail("AFRICAD_SVG_CANVAS_DIMENSIONS_INVALID");
      }

      const padX = (width - baseWidth * scale) / 2;
      const padY = (height - baseHeight * scale) / 2;
      const centerX = baseWidth * scale / 2;
      const centerY = baseHeight * scale / 2;
      const sx = x => num((x + margin) * scale);
      const sy = y => num((siteDepth + margin - y) * scale);
      const point = p => `${sx(p.x)},${sy(p.y)}`;
      const textRotation = (x, y) => `rotate(${-angle} ${sx(x)} ${sy(y)})`;
      const polygon = points => points.map(point).join(" ");
      const elements = [];
      const add = value => elements.push(value);
      const raw = mode === "raw";
      const canonicalDimensions = getAfriCADCanonicalDimensions(drawing).filter(dimension => {
        const storeyScope = dimension.sourceElement?.storeyId;
        return !storeyScope || selectedStoreyIds.has(storeyScope);
      });
      const canonicalHeightLabel = partitionId => canonicalDimensions.find(
        dimension => dimension.kind === "PARTITION_HEIGHT" &&
          dimension.sourceElement?.type === "partition" &&
          dimension.sourceElement?.id === partitionId
      )?.label;
      const wallColor = raw ? "#334155" : "#000000";
      const roomFill = raw ? "none" : "#FFFFFF";
      const roomOpacity = raw ? "0" : "1";
      add(`<g id="drawing-view" transform="translate(${num(padX)} ${num(padY)}) rotate(${num(angle)} ${num(centerX)} ${num(centerY)})">`);

      add(`<g id="layer-site" data-layer="A-SITE">`);
      add(`<polygon id="site-boundary" points="${polygon([
        { x: 0, y: 0 }, { x: siteWidth, y: 0 },
        { x: siteWidth, y: siteDepth }, { x: 0, y: siteDepth }
      ])}" fill="none" stroke="#64748b" stroke-width="1.5" stroke-dasharray="8 5"/>`);
      add(`</g>`);

      const footprint = drawing.building.footprint;
      add(`<g id="layer-building" data-layer="A-WALL">`);
      add(`<polygon id="building-footprint" points="${polygon(footprint)}" fill="none" stroke="${wallColor}" stroke-width="2"/>`);
      add(`</g>`);

      storeys.forEach((storey, index) => {
        add(`<g id="storey-${id(storey.id)}" data-storey="${esc(storey.id)}">`);
        add(`<g id="layer-rooms-${index}" data-layer="A-ROOM">`);
        storey.rooms.forEach(room => {
          const points = room.polygon;
          const center = room.label?.position ?? {
            x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
            y: points.reduce((sum, p) => sum + p.y, 0) / points.length
          };
          // Finished is a presentation plan: clean white interiors and unobtrusive labels.
          // Raw keeps dashed technical room outlines and never implies finish styling.
          add(`<polygon id="room-${id(room.id)}" points="${polygon(points)}" fill="${roomFill}" fill-opacity="${roomOpacity}" stroke="${raw ? "#64748b" : "#cbd5e1"}" stroke-width="1"${raw ? ' stroke-dasharray="2 2"' : ""}/>`);
          add(`<text id="room-label-${id(room.id)}" x="${sx(center.x)}" y="${sy(center.y)}" text-anchor="middle" dominant-baseline="middle" font-size="11" fill="${raw ? "#334155" : "#475569"}" transform="${textRotation(center.x, center.y)}">${esc(room.name)}</text>`);
        });
        add(`</g>`);
        add(`<g id="layer-walls-${index}" data-layer="A-WALL">`);
        storey.wallPolygons.forEach(segment => {
          const segmentIndex = segment.id.slice(segment.id.lastIndexOf(":") + 1);
          add(`<polygon id="wall-${id(segment.wallId)}-${id(segmentIndex)}" data-wall="${esc(segment.wallId)}" points="${polygon(segment.polygon)}" fill="${wallColor}"/>`);
        });
        add(`</g>`);
        add(`<g id="layer-partitions-${index}" data-layer="A-PARTITION" fill="none">`);
        storey.partitions.forEach(partition => {
          const decorative = partition.type === "DECORATIVE_PARTITION";
          const label = partition.heightLabel.position;
          // Partition visuals are driven by canonical partition records (type/height)
          // and rendered only as presentation; no geometry is recalculated.
          add(`<polygon id="partition-${id(partition.id)}" data-partition="${esc(partition.id)}" data-partition-type="${partition.type}" data-height-mm="${num(partition.height)}" points="${polygon(partition.polygon)}" fill="${decorative ? "none" : "#000000"}" stroke="#000000" stroke-width="1"${decorative ? ' stroke-dasharray="6 3"' : ""}/>`);
          add(`<text id="partition-height-${id(partition.id)}" data-partition="${esc(partition.id)}" x="${sx(label.x)}" y="${sy(label.y)}" fill="${raw ? "#000000" : "#475569"}" stroke="none" text-anchor="middle" font-size="9" transform="${textRotation(label.x, label.y)}">${esc(canonicalHeightLabel(partition.id) ?? partition.heightLabel.text)}</text>`);
        });
        add(`</g>`);
        add(`<g id="layer-openings-${index}" data-layer="A-DOOR A-WINDOW" fill="none" stroke="${raw ? "#334155" : "#000000"}" stroke-width="1.5">`);
        storey.openings.forEach(opening => {
          if (opening.type === "door") {
            const leaf = opening.leaf, swing = opening.swing;
            add(`<line id="door-leaf-${id(opening.id)}" x1="${sx(leaf.start.x)}" y1="${sy(leaf.start.y)}" x2="${sx(leaf.end.x)}" y2="${sy(leaf.end.y)}"/>`);
            add(`<path id="door-swing-${id(opening.id)}" d="M ${sx(swing.start.x)} ${sy(swing.start.y)} A ${num(swing.radius * scale)} ${num(swing.radius * scale)} 0 0 1 ${sx(swing.end.x)} ${sy(swing.end.y)}"/>`);
          } else {
            const [first, second] = opening.symbol;
            add(`<line id="window-symbol-${id(opening.id)}" x1="${sx(first.start.x)}" y1="${sy(first.start.y)}" x2="${sx(first.end.x)}" y2="${sy(first.end.y)}"/>`);
            add(`<line x1="${sx(second.start.x)}" y1="${sy(second.start.y)}" x2="${sx(second.end.x)}" y2="${sy(second.end.y)}"/>`);
          }
        });
        add(`</g>`);
        add(`</g>`);
      });

      if (raw) {
        add(`<g id="layer-dimensions" data-layer="A-DIMS" fill="none" stroke="#0f766e" stroke-width="1">`);
        canonicalDimensions.forEach(dimension => {
          const valueMm = dimension.valueMm ?? dimension.lengthMm;
          const attrs = [
            `id="dimension-${id(dimension.id)}"`,
            `data-dimension-id="${esc(dimension.id)}"`,
            `data-dimension-kind="${esc(dimension.kind)}"`,
            `data-dimension-category="${esc(dimension.category ?? "")}"`,
            `data-dimension-classification="${esc(dimension.classification ?? "")}"`,
            `data-value-mm="${esc(valueMm)}"`,
            `data-unit="${esc(dimension.unit ?? "mm")}"`,
            `data-label="${esc(dimension.label)}"`,
            `data-source-ref="${esc(dimension.sourceRef ?? "")}"`,
            `data-entity-id="${esc(dimension.sourceElement?.id ?? dimension.entityId ?? "")}"`,
            `data-model-revision="${esc(dimension.revision ?? drawing.revision)}"`,
            `data-model-hash="${esc(dimension.modelHash ?? drawing.modelHash)}"`
          ].join(" ");
          const a = dimension.witnessStart;
          const b = dimension.witnessEnd;
          const p1 = dimension.start;
          const p2 = dimension.end;
          const label = dimension.labelAnchor;
          if (!a || !b || !p1 || !p2 || !label) {
            // Scalar model dimensions (heights, levels, coordinates) have no
            // 2D witness geometry. They are exposed as canonical annotations,
            // with the shared raw scalar subset also rendered as visible text.
            const anchor = raw && AFRICAD_RAW_ANNOTATION_SCALAR_KINDS.includes(dimension.kind)
              ? dimension.annotationAnchor : null;
            if (anchor) {
              add(`<g ${attrs} data-dimension-scalar="true"><text x="${sx(anchor.x)}" y="${sy(anchor.y)}" fill="#0f766e" stroke="none" text-anchor="middle" font-size="8" transform="${textRotation(anchor.x, anchor.y)}">${esc(dimension.label)}</text></g>`);
            } else {
              add(`<g ${attrs} data-dimension-scalar="true"/>`);
            }
            return;
          }
          add(`<g ${attrs}>`);
          add(`<line x1="${sx(p1.x)}" y1="${sy(p1.y)}" x2="${sx(p2.x)}" y2="${sy(p2.y)}"/>`);
          add(`<line x1="${sx(a.x)}" y1="${sy(a.y)}" x2="${sx(p1.x)}" y2="${sy(p1.y)}"/>`);
          add(`<line x1="${sx(b.x)}" y1="${sy(b.y)}" x2="${sx(p2.x)}" y2="${sy(p2.y)}"/>`);
          add(`<text x="${sx(label.x)}" y="${sy(label.y)}" fill="#0f766e" stroke="none" text-anchor="middle" font-size="11" transform="${textRotation(label.x, label.y)}">${esc(dimension.label)}</text>`);
          add(`</g>`);
        });
        add(`</g>`);
      }
      add(`</g>`);

      const northX = width - 32;
      const northY = 42;
      const northDx = sin * 16;
      const northDy = -cos * 16;
      add(`<g id="orientation-indicator" data-view-rotation="${num(angle)}" aria-label="True north orientation" fill="none" stroke="#0f172a" stroke-width="2">`);
      add(`<line x1="${num(northX)}" y1="${num(northY)}" x2="${num(northX + northDx)}" y2="${num(northY + northDy)}"/>`);
      add(`<text x="${num(northX)}" y="${num(northY - 22)}" fill="#0f172a" stroke="none" text-anchor="middle" font-size="12">N</text>`);
      add(`</g>`);

      const ariaLabel = esc(model?.project?.name || drawing.projectName || "AfriCAD architectural drawing");
      return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="${num(width)}" height="${num(height)}" viewBox="0 0 ${num(width)} ${num(height)}" role="img" data-mode="${mode}" data-view-rotation="${num(angle)}" data-revision="${esc(drawing.revision)}" data-model-hash="${esc(drawing.modelHash)}" aria-label="${ariaLabel}">${elements.join("")}</svg>`;
    }
  };
}
export default createAfriCAD2DSvgRenderer;
