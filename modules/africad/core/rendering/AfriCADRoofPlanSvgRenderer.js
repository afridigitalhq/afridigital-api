const fail = code => { throw new Error(code); };
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
}[c]));
const num = value => {
  if (!Number.isFinite(value)) fail("AFRICAD_ROOF_PLAN_COORDINATE_INVALID");
  return Number(value.toFixed(4)).toString();
};

export function createAfriCADRoofPlanSvgRenderer({ pixelsPerMetre = 50, margin = 1000 } = {}) {
  if (!Number.isFinite(pixelsPerMetre) || pixelsPerMetre <= 0 ||
      !Number.isFinite(margin) || margin < 0) {
    fail("AFRICAD_ROOF_PLAN_RENDERER_CONFIG_INVALID");
  }
  const scale = pixelsPerMetre / 1000;

  return {
    render({ drawingDocument, mode = "finished" } = {}) {
      if (!["raw", "finished"].includes(mode)) fail("AFRICAD_ROOF_PLAN_MODE_INVALID");
      const raw = mode === "raw";
      const drawing = drawingDocument;
      if (!drawing || drawing.schema !== "AfriCADDrawingDocument" ||
          drawing.schemaVersion !== 1 || !drawing.site ||
          !Array.isArray(drawing.building?.footprint)) {
        fail("AFRICAD_ROOF_PLAN_DRAWING_DOCUMENT_INVALID");
      }
      if (typeof drawing.revision !== "string" || !drawing.revision.trim()) {
        fail("AFRICAD_ROOF_PLAN_REVISION_REQUIRED");
      }
      if (typeof drawing.modelHash !== "string" || !/^[a-f0-9]{64}$/.test(drawing.modelHash)) {
        fail("AFRICAD_ROOF_PLAN_MODEL_HASH_INVALID");
      }
      const revision = drawing.revision;
      const modelHash = drawing.modelHash;
      const roof = drawing.roof;
      if (!roof || !Array.isArray(roof.faces) || roof.faces.length === 0) {
        fail("AFRICAD_ROOF_PLAN_GEOMETRY_UNAVAILABLE");
      }
      const siteWidth = drawing.site.width;
      const siteDepth = drawing.site.depth;
      if (!Number.isFinite(siteWidth) || siteWidth <= 0 ||
          !Number.isFinite(siteDepth) || siteDepth <= 0) {
        fail("AFRICAD_ROOF_PLAN_SITE_INVALID");
      }
      const width = (siteWidth + margin * 2) * scale;
      const height = (siteDepth + margin * 2) * scale;
      const sx = x => num((x + margin) * scale);
      const sy = y => num((siteDepth + margin - y) * scale);
      const polygon = points => points.map(p => `${sx(p.x)},${sy(p.y)}`).join(" ");
      const faces = roof.faces.map((face, index) => {
        if (!Array.isArray(face) || face.length < 3 ||
            face.some(p => !Number.isFinite(p?.x) || !Number.isFinite(p?.y))) {
          fail("AFRICAD_ROOF_PLAN_FACE_INVALID");
        }
        return `<polygon id="roof-face-${index + 1}" data-face="${index + 1}" points="${polygon(face)}" fill="#dbeafe" fill-opacity="0.55" stroke="#1e3a8a" stroke-width="1.5"/>`;
      });
      const footprintPoints = drawing.building.footprint;
      if (footprintPoints.length < 3 || footprintPoints.some(p => !Number.isFinite(p?.x) || !Number.isFinite(p?.y))) {
        fail("AFRICAD_ROOF_PLAN_FOOTPRINT_INVALID");
      }
      const footprint = `<polygon id="roof-building-footprint" points="${polygon(footprintPoints)}" fill="none" stroke="#111827" stroke-width="2"/>`;
      const dimensions = raw ? (() => {
        const records = drawing.building?.dimensions;
        if (!Array.isArray(records)) fail("AFRICAD_ROOF_PLAN_DIMENSIONS_INVALID");
        if (records.some(d => !d || typeof d !== "object" || Array.isArray(d))) {
          fail("AFRICAD_ROOF_PLAN_DIMENSIONS_INVALID");
        }
        const edges = records.filter(d => d.kind === "BUILDING_EDGE");
        if (edges.length !== 4) fail("AFRICAD_ROOF_PLAN_DIMENSIONS_INVALID");
        const seenIds = new Set();
        const seenEdges = new Set();
        const edgeKey = d => {
          const pts = [d.witnessStart, d.witnessEnd]
            .map(p => `${Number(p?.x)},${Number(p?.y)}`)
            .sort();
          return pts.join("|");
        };
        const lines = [];
        for (const dimension of edges) {
          if (typeof dimension.id !== "string" || !dimension.id.trim()) {
            fail("AFRICAD_ROOF_PLAN_DIMENSION_INVALID");
          }
          if (typeof dimension.entityId !== "string" || !dimension.entityId.trim()) {
            fail("AFRICAD_ROOF_PLAN_DIMENSION_INVALID");
          }
          const a = dimension.witnessStart;
          const b = dimension.witnessEnd;
          const p1 = dimension.start;
          const p2 = dimension.end;
          const labelAnchor = dimension.labelAnchor;
          const label = dimension.label;
          const points = [a, b, p1, p2, labelAnchor];
          if (points.some(p => !p || typeof p !== "object" || Array.isArray(p) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) ||
              typeof label !== "string" || !label.trim()) {
            fail("AFRICAD_ROOF_PLAN_DIMENSION_INVALID");
          }
          if (seenIds.has(dimension.id)) fail("AFRICAD_ROOF_PLAN_DIMENSIONS_INVALID");
          const key = edgeKey(dimension);
          if (seenEdges.has(key)) fail("AFRICAD_ROOF_PLAN_DIMENSIONS_INVALID");
          seenIds.add(dimension.id);
          seenEdges.add(key);
          lines.push(`<line x1="${sx(p1.x)}" y1="${sy(p1.y)}" x2="${sx(p2.x)}" y2="${sy(p2.y)}"/><line x1="${sx(a.x)}" y1="${sy(a.y)}" x2="${sx(p1.x)}" y2="${sy(p1.y)}"/><line x1="${sx(b.x)}" y1="${sy(b.y)}" x2="${sx(p2.x)}" y2="${sy(p2.y)}"/><text x="${sx(labelAnchor.x)}" y="${sy(labelAnchor.y)}" text-anchor="middle" fill="#0f766e" stroke="none" font-size="11">${esc(label)}</text>`);
        }
        return `<g id="layer-dimensions" data-layer="A-DIMS" fill="none" stroke="#0f766e" stroke-width="1">${lines.join("")}</g>`;
      })() : "";
      const hash = esc(modelHash);
      return `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${num(width)}" height="${num(height)}" viewBox="0 0 ${num(width)} ${num(height)}" role="img" data-drawing="roof-plan" data-mode="${mode}" data-revision="${esc(revision)}" data-model-hash="${hash}" data-roof-type="${esc(roof.type)}" data-roof-pitch="${esc(roof.pitch)}" aria-label="AfriCAD roof plan"><title>Roof Plan - ${esc(roof.type)} roof</title><g id="roof-plan" data-layer="A-ROOF">${faces.join("")}${footprint}</g>${dimensions}<text x="${num(width - 12)}" y="22" text-anchor="end" font-size="12" fill="#111827">ROOF PLAN</text><text x="${num(width - 12)}" y="38" text-anchor="end" font-size="10" fill="#475569">${esc(roof.type)} roof${roof.pitch == null ? "" : ` - ${esc(roof.pitch)}° pitch`}</text></svg>`;
    }
  };
}

export default createAfriCADRoofPlanSvgRenderer;
