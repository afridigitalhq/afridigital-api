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
    render({ model, geometry, mode = "finished", viewRotation = 0 } = {}) {
      if (
        !model?.building || !model?.site ||
        !Array.isArray(model.storeys) ||
        !geometry?.building?.footprint ||
        !Array.isArray(geometry.storeys)
      ) fail("AFRICAD_SVG_RENDER_INPUT_INVALID");
      if (!["raw", "finished"].includes(mode)) fail("AFRICAD_SVG_MODE_INVALID");
      if (!Number.isFinite(viewRotation)) fail("AFRICAD_SVG_VIEW_ROTATION_INVALID");

      const siteWidth = model.site.width;
      const siteDepth = model.site.depth;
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

      const footprint = geometry.building.footprint;
      add(`<g id="layer-building" data-layer="A-WALL">`);
      add(`<polygon id="building-footprint" points="${polygon(footprint)}" fill="none" stroke="${wallColor}" stroke-width="2"/>`);
      add(`</g>`);

      geometry.storeys.forEach((storey, index) => {
        const sourceStorey = model.storeys.find(s => s.id === storey.id);
        if (!sourceStorey) fail("AFRICAD_SVG_STOREY_MISMATCH");
        add(`<g id="storey-${id(storey.id)}" data-storey="${esc(storey.id)}">`);
        add(`<g id="layer-rooms-${index}" data-layer="A-ROOM">`);
        storey.rooms.forEach(room => {
          const points = room.polygon;
          const center = {
            x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
            y: points.reduce((sum, p) => sum + p.y, 0) / points.length
          };
          add(`<polygon id="room-${id(room.id)}" points="${polygon(points)}" fill="${roomFill}" fill-opacity="${roomOpacity}" stroke="${raw ? "#64748b" : "#94a3b8"}" stroke-width="1" stroke-dasharray="${raw ? "2 2" : "4 3"}"/>`);
          add(`<text id="room-label-${id(room.id)}" x="${sx(center.x)}" y="${sy(center.y)}" text-anchor="middle" dominant-baseline="middle" font-size="12" fill="#334155" transform="${textRotation(center.x, center.y)}">${esc(room.name)}</text>`);
        });
        add(`</g>`);
        add(`<g id="layer-walls-${index}" data-layer="A-WALL">`);
        storey.walls.forEach(wall => {
          const sourceWall = sourceStorey.walls.find(w => w.id === wall.id);
          if (!sourceWall) fail("AFRICAD_SVG_WALL_MISMATCH");
          const a = wall.start;
          const b = wall.end;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const length = Math.hypot(dx, dy);
          if (!length) fail("AFRICAD_SVG_WALL_ZERO_LENGTH");
          const half = sourceWall.thickness / 2;
          const connectedEndpoint = point => storey.walls.some(other =>
            other.id !== wall.id &&
            [other.start, other.end].some(endpoint =>
              Math.hypot(endpoint.x - point.x, endpoint.y - point.y) <= 1
            )
          );
          const extendStart = connectedEndpoint(a);
          const extendEnd = connectedEndpoint(b);
          const openings = storey.openings
            .filter(o => o.wallId === wall.id)
            .map(o => ({
              opening: o,
              start: Math.max(0, ((o.start.x - a.x) * dx + (o.start.y - a.y) * dy) / length),
              end: Math.min(length, ((o.end.x - a.x) * dx + (o.end.y - a.y) * dy) / length)
            }))
            .sort((x, y) => x.start - y.start);
          let cursor = 0;
          const intervals = [];
          for (const opening of openings) {
            if (opening.start > cursor) intervals.push([cursor, opening.start]);
            cursor = Math.max(cursor, opening.end);
          }
          if (cursor < length) intervals.push([cursor, length]);
          intervals.forEach(([from, to], segmentIndex) => {
            const startExtension = from === 0 && extendStart ? half : 0;
            const endExtension = to === length && extendEnd ? half : 0;
            const p1 = {
              x: a.x + dx * (from - startExtension) / length,
              y: a.y + dy * (from - startExtension) / length
            };
            const p2 = {
              x: a.x + dx * (to + endExtension) / length,
              y: a.y + dy * (to + endExtension) / length
            };
            const nx = -dy / length;
            const ny = dx / length;
            const wallBody = [
              { x: p1.x + nx * half, y: p1.y + ny * half },
              { x: p2.x + nx * half, y: p2.y + ny * half },
              { x: p2.x - nx * half, y: p2.y - ny * half },
              { x: p1.x - nx * half, y: p1.y - ny * half }
            ];
            add(`<polygon id="wall-${id(wall.id)}-${segmentIndex}" data-wall="${esc(wall.id)}" points="${polygon(wallBody)}" fill="${wallColor}"/>`);
          });
        });
        add(`</g>`);
        add(`<g id="layer-partitions-${index}" data-layer="A-PARTITION" fill="none">`);
        (storey.partitions || []).forEach(partition => {
          const sourcePartition = (sourceStorey.partitions || []).find(p => p.id === partition.id);
          if (!sourcePartition || sourcePartition.type !== partition.type) {
            fail("AFRICAD_SVG_PARTITION_MISMATCH");
          }
          if (!["HALF_WALL_DEMARCATION", "DECORATIVE_PARTITION"].includes(partition.type)) {
            fail("AFRICAD_SVG_PARTITION_TYPE_INVALID");
          }
          const decorative = partition.type === "DECORATIVE_PARTITION";
          const dx = partition.end.x - partition.start.x;
          const dy = partition.end.y - partition.start.y;
          const partitionLength = Math.hypot(dx, dy);
          if (!partitionLength || !Number.isFinite(partition.thickness) || partition.thickness <= 0) {
            fail("AFRICAD_SVG_PARTITION_GEOMETRY_INVALID");
          }
          const half = partition.thickness / 2;
          const nx = -dy / partitionLength * half;
          const ny = dx / partitionLength * half;
          const partitionBody = [
            { x: partition.start.x + nx, y: partition.start.y + ny },
            { x: partition.end.x + nx, y: partition.end.y + ny },
            { x: partition.end.x - nx, y: partition.end.y - ny },
            { x: partition.start.x - nx, y: partition.start.y - ny }
          ];
          add(`<polygon id="partition-${id(partition.id)}" data-partition="${esc(partition.id)}" data-partition-type="${partition.type}" data-height-mm="${num(partition.height)}" points="${polygon(partitionBody)}" fill="${decorative ? "none" : "#000000"}" stroke="#000000" stroke-width="1"${decorative ? ' stroke-dasharray="6 3"' : ""}/>`);
          const midpoint = {
            x: (partition.start.x + partition.end.x) / 2,
            y: (partition.start.y + partition.end.y) / 2
          };
          const length = Math.hypot(partition.end.x - partition.start.x, partition.end.y - partition.start.y) || 1;
          const labelX = midpoint.x - (partition.end.y - partition.start.y) / length * 180;
          const labelY = midpoint.y + (partition.end.x - partition.start.x) / length * 180;
          add(`<text id="partition-height-${id(partition.id)}" data-partition="${esc(partition.id)}" x="${sx(labelX)}" y="${sy(labelY)}" fill="#000000" stroke="none" text-anchor="middle" font-size="10" transform="${textRotation(labelX, labelY)}">H=${num(partition.height / 1000)} m</text>`);
        });
        add(`</g>`);
        add(`<g id="layer-openings-${index}" data-layer="A-DOOR A-WINDOW" fill="none" stroke="${raw ? "#334155" : "#000000"}" stroke-width="1.5">`);
        storey.openings.forEach(opening => {
          const a = opening.start;
          const b = opening.end;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const length = distance(a, b);
          const nx = -dy / length;
          const ny = dx / length;
          const offset = Math.max(350, model.storeys[index].walls.find(w => w.id === opening.wallId)?.thickness || 200);
          if (opening.type === "door") {
            const leaf = { x: a.x + nx * offset, y: a.y + ny * offset };
            add(`<line id="door-leaf-${id(opening.id)}" x1="${sx(a.x)}" y1="${sy(a.y)}" x2="${sx(leaf.x)}" y2="${sy(leaf.y)}"/>`);
            add(`<path id="door-swing-${id(opening.id)}" d="M ${sx(leaf.x)} ${sy(leaf.y)} A ${num(length * scale)} ${num(length * scale)} 0 0 1 ${sx(b.x)} ${sy(b.y)}"/>`);
          } else {
            const gap = 90;
            add(`<line id="window-symbol-${id(opening.id)}" x1="${sx(a.x + nx * gap)}" y1="${sy(a.y + ny * gap)}" x2="${sx(b.x + nx * gap)}" y2="${sy(b.y + ny * gap)}"/>`);
            add(`<line x1="${sx(a.x - nx * gap)}" y1="${sy(a.y - ny * gap)}" x2="${sx(b.x - nx * gap)}" y2="${sy(b.y - ny * gap)}"/>`);
          }
        });
        add(`</g>`);
        add(`</g>`);
      });

      add(`<g id="layer-dimensions" data-layer="A-DIMS" fill="none" stroke="#0f766e" stroke-width="1">`);
      const corners = footprint;
      for (let i = 0; i < 2; i++) {
        const a = corners[i];
        const b = corners[i + 1];
        const m = midpoint(a, b);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        const nx = -dy / len;
        const ny = dx / len;
        const offset = 500;
        const p1 = { x: a.x + nx * offset, y: a.y + ny * offset };
        const p2 = { x: b.x + nx * offset, y: b.y + ny * offset };
        add(`<line x1="${sx(p1.x)}" y1="${sy(p1.y)}" x2="${sx(p2.x)}" y2="${sy(p2.y)}"/>`);
        add(`<line x1="${sx(a.x)}" y1="${sy(a.y)}" x2="${sx(p1.x)}" y2="${sy(p1.y)}"/>`);
        add(`<line x1="${sx(b.x)}" y1="${sy(b.y)}" x2="${sx(p2.x)}" y2="${sy(p2.y)}"/>`);
        add(`<text x="${sx(m.x + nx * offset)}" y="${sy(m.y + ny * offset)}" fill="#0f766e" stroke="none" text-anchor="middle" font-size="11" transform="${textRotation(m.x + nx * offset, m.y + ny * offset)}">${num(distance(a, b) / 1000)} m</text>`);
      }
      add(`</g>`);
      add(`</g>`);

      const northX = width - 32;
      const northY = 42;
      const northDx = sin * 16;
      const northDy = -cos * 16;
      add(`<g id="orientation-indicator" data-view-rotation="${num(angle)}" aria-label="True north orientation" fill="none" stroke="#0f172a" stroke-width="2">`);
      add(`<line x1="${num(northX)}" y1="${num(northY)}" x2="${num(northX + northDx)}" y2="${num(northY + northDy)}"/>`);
      add(`<text x="${num(northX)}" y="${num(northY - 22)}" fill="#0f172a" stroke="none" text-anchor="middle" font-size="12">N</text>`);
      add(`</g>`);

      return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="${num(width)}" height="${num(height)}" viewBox="0 0 ${num(width)} ${num(height)}" role="img" data-mode="${mode}" data-view-rotation="${num(angle)}" aria-label="${esc(model.project?.name || "AfriCAD architectural drawing")}">${elements.join("")}</svg>`;
    }
  };
}
export default createAfriCAD2DSvgRenderer;
