const fail = code => { throw new Error(code); };
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
}[c]));
const num = value => {
  if (!Number.isFinite(value)) fail("AFRICAD_ELEVATION_SVG_COORDINATE_INVALID");
  return Number(value.toFixed(4)).toString();
};
const id = value => String(value).replace(/[^A-Za-z0-9_-]/g, "_");
const EPS = 1e-6;

export function createAfriCADElevationSvgRenderer({ pixelsPerMetre = 50, margin = 1000 } = {}) {
  if (!Number.isFinite(pixelsPerMetre) || pixelsPerMetre <= 0 ||
      !Number.isFinite(margin) || margin < 0) {
    fail("AFRICAD_ELEVATION_SVG_RENDERER_CONFIG_INVALID");
  }
  const scale = pixelsPerMetre / 1000;

  return {
    render({ drawingDocument, facade, mode = "finished" } = {}) {
      if (!["raw", "finished"].includes(mode)) fail("AFRICAD_ELEVATION_SVG_MODE_INVALID");
      const drawing = drawingDocument;
      if (!drawing || drawing.schema !== "AfriCADDrawingDocument" ||
          drawing.schemaVersion !== 1) {
        fail("AFRICAD_ELEVATION_SVG_DRAWING_DOCUMENT_INVALID");
      }
      const elevations = drawing.elevations;
      if (elevations === null || elevations === undefined ||
          (Array.isArray(elevations) && !elevations.length) ||
          (Array.isArray(elevations?.facades) && !elevations.facades.length)) {
        fail("AFRICAD_ELEVATION_SVG_GEOMETRY_UNAVAILABLE");
      }
      if (!Array.isArray(elevations?.facades)) {
        fail("AFRICAD_ELEVATION_SVG_DRAWING_DOCUMENT_INVALID");
      }
      if (typeof facade !== "string" || !elevations.facadeNames?.includes(facade)) {
        fail("AFRICAD_ELEVATION_SVG_FACADE_INVALID");
      }
      const record = elevations.facades.find(item => item.facade === facade);
      if (!record) fail("AFRICAD_ELEVATION_SVG_FACADE_INVALID");
      if (!Array.isArray(record.storeys) || !record.roof ||
          !Array.isArray(record.roof.profile) || !record.roof.profile.length) {
        fail("AFRICAD_ELEVATION_SVG_GEOMETRY_UNAVAILABLE");
      }
      const revision = String(drawing.revision);
      const modelHash = drawing.modelHash;
      if (record.revision !== revision || record.modelHash !== modelHash ||
          record.storeys.some(storey => storey.revision !== revision || storey.modelHash !== modelHash)) {
        fail("AFRICAD_ELEVATION_SVG_REVISION_MISMATCH");
      }

      const frame = record.siteFrame;
      if (!frame || !Array.isArray([frame.origin?.x, frame.origin?.y, frame.axis?.x, frame.axis?.y, frame.normal?.x, frame.normal?.y]) ||
          [frame.origin.x, frame.origin.y, frame.axis.x, frame.axis.y, frame.normal.x, frame.normal.y]
            .some(value => !Number.isFinite(value))) {
        fail("AFRICAD_ELEVATION_SVG_SITE_FRAME_INVALID");
      }
      const { origin, axis, normal } = frame;
      const axisLength = Math.hypot(axis.x, axis.y);
      const normalLength = Math.hypot(normal.x, normal.y);
      if (Math.abs(axisLength - 1) > EPS || Math.abs(normalLength - 1) > EPS ||
          Math.abs(axis.x * normal.x + axis.y * normal.y) > EPS) {
        fail("AFRICAD_ELEVATION_SVG_SITE_FRAME_INVALID");
      }

      // Reconstruct every drawing point in site coordinates through the facade's
      // siteFrame, then project it back onto the facade axis. No global X/Y
      // alignment is assumed for the facade.
      const framePoint = point => {
        if (!point || !Number.isFinite(point.u) || !Number.isFinite(point.z)) {
          fail("AFRICAD_ELEVATION_SVG_COORDINATE_INVALID");
        }
        const site = {
          x: origin.x + axis.x * point.u,
          y: origin.y + axis.y * point.u,
          z: point.z
        };
        const normalOffset = (site.x - origin.x) * normal.x + (site.y - origin.y) * normal.y;
        if (Math.abs(normalOffset) > 1e-3) fail("AFRICAD_ELEVATION_SVG_SITE_FRAME_INVALID");
        const u = (site.x - origin.x) * axis.x + (site.y - origin.y) * axis.y;
        return { u, z: site.z, site };
      };
      const rect = (uStart, uEnd, zBottom, zTop) => {
        const lowerLeft = framePoint({ u: uStart, z: zBottom });
        const upperRight = framePoint({ u: uEnd, z: zTop });
        if (!Number.isFinite(lowerLeft.u) || !Number.isFinite(upperRight.u) ||
            upperRight.u <= lowerLeft.u + EPS || upperRight.z <= lowerLeft.z + EPS) {
          fail("AFRICAD_ELEVATION_SVG_COORDINATE_INVALID");
        }
        return {
          u: lowerLeft.u,
          z: upperRight.z,
          width: upperRight.u - lowerLeft.u,
          height: upperRight.z - lowerLeft.z
        };
      };

      const raw = mode === "raw";
      const uMin = framePoint({ u: record.uMin, z: 0 }).u;
      const uMax = framePoint({ u: record.uMax, z: 0 }).u;
      const profilePoints = record.roof.profile.map(framePoint);
      const maxRoofZ = Math.max(...profilePoints.map(point => point.z));
      const overallHeight = Math.max(record.overallHeightMm, maxRoofZ);
      const drawingPoint = point => framePoint({ u: point?.x, z: point?.y });
      // Fixed technical padding is reserved in both modes so raw and finished
      // share the exact same view mapping and geometry coordinates.
      const dimensionPad = 900;
      const viewMinU = Math.min(uMin, uMax, ...profilePoints.map(point => point.u)) - margin - dimensionPad;
      const viewMaxU = Math.max(uMin, uMax, ...profilePoints.map(point => point.u)) + margin + dimensionPad;
      const viewMinZ = Math.min(0, overallHeight, ...profilePoints.map(point => point.z)) - margin - dimensionPad;
      const viewMaxZ = Math.max(0, overallHeight, ...profilePoints.map(point => point.z)) + margin + dimensionPad;
      const notes = raw ? [
        ...record.unmodeled,
        ...record.storeys.flatMap(storey => storey.unmodeled),
        ...record.roof.unmodeled
      ] : [];
      const notesHeight = raw ? 12 + notes.length * 12 : 0;
      const width = (viewMaxU - viewMinU) * scale;
      const height = (viewMaxZ - viewMinZ) * scale + notesHeight;
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        fail("AFRICAD_ELEVATION_SVG_CANVAS_DIMENSIONS_INVALID");
      }
      const sx = u => num((framePoint({ u, z: 0 }).u - viewMinU) * scale);
      const sy = z => num((viewMaxZ - z) * scale);
      const toSvgRect = box => ({
        x: sx(box.u),
        y: sy(box.z),
        width: num(box.width * scale),
        height: num(box.height * scale)
      });
      const svgRect = (tag, box, attributes) => {
        const r = toSvgRect(box);
        return `<${tag} ${attributes} x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}"/>`;
      };

      const elements = [];
      const add = value => elements.push(value);
      const title = `${facade} ELEVATION${record.compassDirection ? ` (${record.compassDirection})` : ""}`;
      add(`<title>${esc(title)} - ${esc(revision)}</title>`);

      // Geometry is produced by one code path for both modes: identical
      // coordinates, openings, unmodeled spans and roof profiles.
      const geometry = [];
      for (const storey of record.storeys) {
        for (const span of storey.unmodeledSpans ?? []) {
          geometry.push(svgRect("rect", rect(span.uStart, span.uEnd, storey.elevationMm, storey.topElevationMm),
            `id="unmodeled-span-${id(storey.storeyId)}-${num(span.uStart)}-${num(span.uEnd)}" data-unmodeled-span="true" data-storey="${esc(storey.storeyId)}" data-u-start="${num(span.uStart)}" data-u-end="${num(span.uEnd)}"`));
        }
        for (const band of storey.wallBands) {
          geometry.push(svgRect("rect", rect(band.uStart, band.uEnd, band.zBottom, band.zTop),
            `id="wall-band-${id(band.id)}" data-wall="${esc(band.wallId)}" data-storey="${esc(band.storeyId)}" data-layer="A-WALL"`));
        }
        for (const opening of storey.openings) {
          geometry.push(svgRect("rect", rect(opening.uStart, opening.uEnd, opening.zBottom, opening.zTop),
            `id="opening-${id(opening.id)}" data-opening="${esc(opening.id)}" data-opening-type="${esc(opening.type)}" data-storey="${esc(opening.storeyId)}" data-layer="${esc(opening.layer)}"`));
        }
      }
      const profile = `<polyline id="roof-profile" data-layer="A-ROOF" data-roof-type="${esc(record.roof.type)}" points="${profilePoints
        .map(point => `${sx(point.u)},${sy(point.z)}`).join(" ")}"/>`;
      geometry.push(profile);

      add(`<g id="layer-unmodeled-spans" data-layer="A-UNMODELED" fill="none" stroke="${raw ? "#dc2626" : "#94a3b8"}" stroke-width="1.5" stroke-dasharray="6 4">`);
      add(geometry.filter(item => item.includes('data-unmodeled-span="true"')).join(""));
      add(`</g>`);
      add(`<g id="layer-walls" data-layer="A-WALL" fill="${raw ? "#334155" : "#000000"}" stroke="none">`);
      add(geometry.filter(item => item.includes('data-layer="A-WALL"')).join(""));
      add(`</g>`);
      add(`<g id="layer-openings" data-layer="A-DOOR A-WINDOW" fill="#FFFFFF" stroke="${raw ? "#334155" : "#000000"}" stroke-width="1.5">`);
      add(geometry.filter(item => /data-layer="A-(DOOR|WINDOW)"/.test(item)).join(""));
      add(`</g>`);
      add(`<g id="layer-roof" data-layer="A-ROOF" fill="none" stroke="${raw ? "#1e3a8a" : "#000000"}" stroke-width="2">`);
      add(profile);
      add(`</g>`);

      if (raw) {
        const roofEdges = [];
        for (const [faceIndex, face] of record.roof.faces.entries()) {
          for (const [edgeIndex, point] of face.entries()) {
            const a = framePoint(point);
            const b = framePoint(face[(edgeIndex + 1) % face.length]);
            roofEdges.push(`<line id="roof-face-${faceIndex + 1}-edge-${edgeIndex + 1}" data-roof-face="${faceIndex + 1}" x1="${sx(a.u)}" y1="${sy(a.z)}" x2="${sx(b.u)}" y2="${sy(b.z)}"/>`);
          }
        }
        add(`<g id="layer-roof-edges" data-layer="A-ROOF" fill="none" stroke="#93c5fd" stroke-width="0.75" stroke-dasharray="3 3">`);
        add(roofEdges.join(""));
        add(`</g>`);

        add(`<g id="layer-levels" data-layer="A-ANNOTATION" fill="none" stroke="#0f766e" stroke-width="1">`);
        for (const level of record.levelAnnotations) {
          const anchor = drawingPoint(level.position);
          const x1 = sx(anchor.u - 200);
          const x2 = sx(anchor.u + 600);
          const y = sy(anchor.z);
          add(`<g id="level-${id(level.id)}" data-level-id="${esc(level.id)}" data-elevation-mm="${num(level.elevationMm)}">`);
          add(`<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}"/>`);
          add(`<text x="${num(Number(x2) + 6)}" y="${y}" fill="#0f766e" stroke="none" dominant-baseline="middle" font-size="11">${esc(level.label)}</text>`);
          add(`</g>`);
        }
        add(`</g>`);

        add(`<g id="layer-chain" data-layer="A-DIMS" fill="none" stroke="#0f766e" stroke-width="0.75" stroke-dasharray="2 3">`);
        for (const storey of record.storeys) {
          for (const segment of storey.chainSegments) {
            const box = rect(segment.uStart, segment.uEnd, storey.elevationMm, storey.topElevationMm);
            add(svgRect("rect", box,
              `id="chain-${id(segment.id)}" data-chain-id="${esc(segment.id)}" data-chain-kind="${esc(segment.kind)}" data-entity-id="${esc(segment.entityId ?? "")}"`));
          }
        }
        add(`</g>`);

        add(`<g id="layer-dimensions" data-layer="A-DIMS" fill="none" stroke="#0f766e" stroke-width="1">`);
        for (const dimension of record.dimensions) {
          const a = drawingPoint(dimension.witnessStart);
          const b = drawingPoint(dimension.witnessEnd);
          const p1 = drawingPoint(dimension.start);
          const p2 = drawingPoint(dimension.end);
          const label = drawingPoint(dimension.labelAnchor);
          add(`<g id="dimension-${id(dimension.id)}" data-dimension-id="${esc(dimension.id)}" data-dimension-kind="${esc(dimension.kind)}" data-entity-id="${esc(dimension.entityId ?? "")}">`);
          add(`<line x1="${sx(p1.u)}" y1="${sy(p1.z)}" x2="${sx(p2.u)}" y2="${sy(p2.z)}"/>`);
          add(`<line x1="${sx(a.u)}" y1="${sy(a.z)}" x2="${sx(p1.u)}" y2="${sy(p1.z)}"/>`);
          add(`<line x1="${sx(b.u)}" y1="${sy(b.z)}" x2="${sx(p2.u)}" y2="${sy(p2.z)}"/>`);
          add(`<text x="${sx(label.u)}" y="${sy(label.z)}" fill="#0f766e" stroke="none" text-anchor="middle" dominant-baseline="middle" font-size="11">${esc(dimension.label)}</text>`);
          add(`</g>`);
        }
        add(`</g>`);
      }

      const arrowX = 28;
      const arrowY = 34;
      const arrowLength = 16;
      const directionX = normal.x * arrowLength;
      const directionY = -normal.y * arrowLength;
      add(`<g id="site-frame-orientation" data-site-origin="${num(origin.x)},${num(origin.y)}" data-site-axis="${num(axis.x)},${num(axis.y)}" data-site-normal="${num(normal.x)},${num(normal.y)}" data-compass-direction="${esc(record.compassDirection ?? "")}" data-compass-asserted="${record.compassDirection ? "true" : "false"}" fill="none" stroke="#0f172a" stroke-width="1.5">`);
      add(`<line x1="${arrowX}" y1="${arrowY}" x2="${num(arrowX)}" y2="${num(arrowY - arrowLength)}"/>`);
      add(`<text x="${arrowX}" y="${num(arrowY - arrowLength - 4)}" fill="#0f172a" stroke="none" text-anchor="middle" font-size="9">N</text>`);
      add(`<line id="facade-normal-indicator" x1="${arrowX}" y1="${arrowY}" x2="${num(arrowX + directionX)}" y2="${num(arrowY + directionY)}"/>`);
      add(`</g>`);

      const titleY = 22;
      add(`<text id="elevation-title" x="${num(width - 12)}" y="${titleY}" text-anchor="end" font-size="12" fill="#111827">${esc(title)}</text>`);
      if (raw) {
        add(`<text id="elevation-traceability" x="${num(width - 12)}" y="${titleY + 14}" text-anchor="end" font-size="9" fill="#475569">REV ${esc(revision)} | HASH ${esc(modelHash)} | UNVERIFIED CANONICAL PROJECTION${record.compassDirection ? ` | ${record.compassDirection}` : " | COMPASS UNVERIFIED"}</text>`);
        add(`<g id="layer-notes" data-layer="A-ANNOTATION" font-size="9" fill="#b91c1c">`);
        notes.forEach((note, index) => {
          add(`<text id="unmodeled-note-${index + 1}" x="12" y="${num(height - 12 - (notes.length - 1 - index) * 12)}">${esc(note)}</text>`);
        });
        add(`</g>`);
      }

      const unmodeledCount = notes.length + (record.storeys.reduce((sum, storey) => sum + (storey.unmodeledSpans?.length ?? 0), 0));
      const storeyScope = record.storeys.map(storey => storey.storeyId).join(",");
      return `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${num(width)}" height="${num(height)}" viewBox="0 0 ${num(width)} ${num(height)}" role="img" data-drawing="elevation" data-facade="${esc(facade)}" data-side="${esc(record.side)}" data-mode="${mode}" data-revision="${esc(revision)}" data-model-hash="${esc(modelHash)}" data-orientation="${num(record.orientation)}" data-compass-direction="${esc(record.compassDirection ?? "")}" data-status="${esc(record.status)}" data-unmodeled-count="${unmodeledCount}" data-units="mm" data-storeys="${esc(storeyScope)}" data-section="N/A" aria-label="${esc(title)}">${elements.join("")}</svg>`;
    }
  };
}

export default createAfriCADElevationSvgRenderer;
