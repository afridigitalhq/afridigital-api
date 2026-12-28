const fail = (code) => { throw new Error(code); };
const finite = Number.isFinite;
const num = (value) => {
  if (!finite(value)) fail("AFRICAD_SECTION_SVG_COORDINATE_INVALID");
  return Number(value.toFixed(3)).toString();
};
const esc = (value) => String(value ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/\"/g, "&quot;").replace(/'/g, "&apos;");

const PX_PER_MM = 1;
const MARGIN = 80;
const MIN_SIZE = 240;

function sectionById(drawing, sectionId) {
  const sections = drawing?.sections?.sections;
  if (!Array.isArray(sections)) fail("AFRICAD_SECTION_SVG_GEOMETRY_UNAVAILABLE");
  const section = sections.find((s) => s.id === sectionId);
  if (!section) fail("AFRICAD_SECTION_NOT_FOUND");
  return section;
}

function toSvgY(z, bounds, margin, contentHeight) {
  const span = Math.max(bounds.zMax - bounds.zMin, 1);
  return margin + (bounds.zMax - z) * (contentHeight / span);
}
function toSvgX(u, bounds, margin, contentWidth) {
  const span = Math.max(bounds.uMax - bounds.uMin, 1);
  return margin + (u - bounds.uMin) * (contentWidth / span);
}

export function createAfriCADSectionSvgRenderer({ pixelsPerMetre = 1000, margin = MARGIN, minSize = MIN_SIZE } = {}) {
  if (!finite(pixelsPerMetre) || pixelsPerMetre <= 0 ||
      !finite(margin) || margin < 0 || !finite(minSize) || minSize < 0) {
    fail("AFRICAD_SECTION_SVG_CONFIG_INVALID");
  }
  const pxPerMm = pixelsPerMetre / 1000;
  return {
    render({ drawingDocument, sectionId, mode = "finished" } = {}) {
      if (!["raw", "finished"].includes(mode)) fail("AFRICAD_SECTION_SVG_MODE_UNSUPPORTED");
      const drawing = drawingDocument;
      if (!drawing || drawing.schema !== "AfriCADDrawingDocument" || drawing.schemaVersion !== 1 || drawing.units !== "mm") {
        fail("AFRICAD_SECTION_SVG_DRAWING_DOCUMENT_INVALID");
      }
      const section = sectionById(drawing, sectionId);
      const revision = String(drawing.revision);
      const modelHash = drawing.modelHash;
      if (section.revision !== revision || (section.modelHash && section.modelHash !== modelHash)) {
        fail("AFRICAD_SECTION_SVG_REVISION_MISMATCH");
      }
      if (!modelHash || !/^[a-f0-9]{64}$/.test(modelHash)) fail("AFRICAD_SECTION_SVG_REVISION_MISMATCH");

      const bounds = section.bounds;
      const spanU = Math.max(bounds.uMax - bounds.uMin, 1);
      const spanZ = Math.max(bounds.zMax - bounds.zMin, 1);
      const contentWidth = Math.max(minSize, spanU * pxPerMm);
      const contentHeight = Math.max(minSize, spanZ * pxPerMm);
      const width = contentWidth + margin * 2;
      const height = contentHeight + margin * 2;
      const x = (u) => toSvgX(u, bounds, margin, contentWidth);
      const y = (z) => toSvgY(z, bounds, margin, contentHeight);

      const elements = [];
      elements.push(`<rect x="0" y="0" width="${num(width)}" height="${num(height)}" fill="#ffffff"/>`);
      elements.push(`<text id="section-title" x="${num(margin)}" y="28" font-family="monospace" font-size="16">${esc(section.name)} - ${esc(mode.toUpperCase())}</text>`);
      elements.push(`<text id="section-meta" x="${num(margin)}" y="48" font-family="monospace" font-size="10">STOREY: ${esc(section.storeyName || section.storeyId)} | DIRECTION: ${esc(section.viewDirection)} | REV: ${esc(revision)} | STATUS: ${esc(section.status)}</text>`);

      // Ground/storey datum lines (modeled elevations only)
      for (const seg of section.floorSegments || []) {
        elements.push(`<line data-layer="A-LEVEL" data-kind="floor" x1="${num(x(seg.uStart))}" y1="${num(y(seg.z))}" x2="${num(x(seg.uEnd))}" y2="${num(y(seg.z))}" stroke="#888" stroke-width="1"/>`);
      }
      for (const seg of section.ceilingSegments || []) {
        elements.push(`<line data-layer="A-LEVEL" data-kind="ceiling" x1="${num(x(seg.uStart))}" y1="${num(y(seg.z))}" x2="${num(x(seg.uEnd))}" y2="${num(y(seg.z))}" stroke="#aaa" stroke-width="0.8" stroke-dasharray="4 3"/>`);
      }

      // Roof intersection (actual modeled roof face intersection points)
      const rp = section.roofPoints || [];
      if (rp.length >= 2) {
        const points = rp.map((p) => `${num(x(p.u))},${num(y(p.z))}`).join(" ");
        elements.push(`<polyline id="roof-cut-profile" data-layer="A-ROOF" points="${points}" fill="none" stroke="#333" stroke-width="1.2"/>`);
      }

      // Wall cuts (modeled wall solids intersected by cut plane)
      for (const cut of section.wallCuts || []) {
        // Actual cut width derived from solid/plane intersection when available; no fabricated fallback dimension.
        const w = Math.max(1, ((Number.isFinite(cut.cutWidthMm) ? cut.cutWidthMm : cut.thickness) || 1) * pxPerMm);
        const x1 = (Number.isFinite(cut.uStart) ? x(cut.uStart) : x(cut.u) - w / 2);
        const y1 = y(cut.zTop);
        const h = Math.max(1, (cut.zTop - cut.zBottom) * pxPerMm);
        const fill = mode === "raw" ? "none" : "#111";
        const stroke = "#111";
        const sw = mode === "raw" ? 1 : 0.6;
        elements.push(`<rect data-layer="A-WALL-CUT" data-wall-id="${esc(cut.id)}" data-storey-id="${esc(cut.storeyId)}" x="${num(x1)}" y="${num(y1)}" width="${num(w)}" height="${num(h)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`);
      }

      // Partition cuts
      for (const cut of section.partitionCuts || []) {
        const w = Math.max(1, ((Number.isFinite(cut.cutWidthMm) ? cut.cutWidthMm : cut.thickness) || 1) * pxPerMm);
        const x1 = (Number.isFinite(cut.uStart) ? x(cut.uStart) : x(cut.u) - w / 2);
        const y1 = y(cut.zTop);
        const h = Math.max(1, (cut.zTop - cut.zBottom) * pxPerMm);
        const fill = mode === "raw" ? "none" : "#666";
        const dash = cut.partitionType === "DECORATIVE_PARTITION" ? ' stroke-dasharray="4 2"' : "";
        elements.push(`<rect data-layer="A-PARTITION-CUT" data-partition-id="${esc(cut.id)}" data-storey-id="${esc(cut.storeyId)}" x="${num(x1)}" y="${num(y1)}" width="${num(w)}" height="${num(h)}" fill="${fill}" stroke="#444" stroke-width="0.8"${dash}/>`);
      }

      // Opening markers at actual cut intersection (voids) - shown as outline only.
      for (const op of section.openingCuts || []) {
        const markerW = Math.max(1, ((Number.isFinite(op.cutWidthMm) ? op.cutWidthMm : 10) || 10) * pxPerMm);
        const x1 = (Number.isFinite(op.uStart) ? x(op.uStart) : x(op.u) - markerW / 2);
        const y1 = y(op.zTop);
        const h = Math.max(1, (op.zTop - op.zBottom) * pxPerMm);
        elements.push(`<rect data-layer="A-OPENING-CUT" data-opening-id="${esc(op.id)}" data-opening-type="${esc(op.type)}" data-wall-id="${esc(op.wallId)}" x="${num(x1)}" y="${num(y1)}" width="${num(markerW)}" height="${num(h)}" fill="#fff" stroke="#0a7" stroke-width="0.8"/>`);
        if (mode === "raw") {
          elements.push(`<text data-layer="A-ANNOTATION" x="${num((Number.isFinite(op.uEnd) ? x(op.uEnd) : x(op.u)) + 4)}" y="${num(y((op.zTop + op.zBottom) / 2))}" font-family="monospace" font-size="7" fill="#0a7">${esc(op.type)} ${esc((op.heightMm/1000).toFixed(2))}m</text>`);
        }
      }

      // Cut line / direction indicator
      elements.push(`<line id="cut-direction" x1="${num(margin)}" y1="${num(height - 30)}" x2="${num(margin + 60)}" y2="${num(height - 30)}" stroke="#c00" stroke-width="1" marker-end="url(#arrow)"/>`);
      elements.push(`<defs><marker id="arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#c00"/></marker></defs>`);
      elements.push(`<text x="${num(margin)}" y="${num(height - 16)}" font-family="monospace" font-size="8" fill="#c00">VIEW ${esc(section.viewDirection)} (cut ${esc(section.id)})</text>`);

      // Unmodeled notes
      const notes = section.unmodeled || [];
      notes.slice(0, 4).forEach((note, i) => {
        elements.push(`<text data-unmodeled-note="true" x="${num(margin)}" y="${num(height - 60 - (notes.slice(0,4).length - 1 - i) * 10)}" font-family="monospace" font-size="7" fill="#a33">${esc(note)}</text>`);
      });

      const title = `${section.name} Section (${mode})`;
      return `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${num(width)}" height="${num(height)}" viewBox="0 0 ${num(width)} ${num(height)}" role="img" data-drawing="section" data-section-id="${esc(section.id)}" data-storey-id="${esc(section.storeyId)}" data-direction="${esc(section.viewDirection)}" data-mode="${esc(mode)}" data-revision="${esc(revision)}" data-model-hash="${esc(modelHash)}" data-units="mm" data-status="${esc(section.status)}" aria-label="${esc(title)}">${elements.join("")}</svg>`;
    }
  };
}

export default createAfriCADSectionSvgRenderer;
