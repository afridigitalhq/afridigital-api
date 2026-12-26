const fail = code => { throw new Error(code); };
const finite = Number.isFinite;
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
}[c]));
const num = value => {
  if (!finite(value)) fail("AFRICAD_ROOF_3D_COORDINATE_INVALID");
  const rounded = Number(value.toFixed(4));
  return Object.is(rounded, -0) ? 0 : rounded;
};
const fmt = value => String(num(value));

export const AFRICAD_ROOF_3D_PROJECTION = Object.freeze({
  id: "axonometric-isometric",
  azimuthDegrees: 45,
  elevationDegrees: 30,
  // Right = (cos45, -cos45, 0), down = (cos45*sin30, cos45*sin30, -cos30).
  cos45: Math.SQRT1_2,
  cos30: Math.sqrt(3) / 2,
  sin30: 0.5,
  // Unit vector pointing toward the viewer: (sqrt(6)/4, sqrt(6)/4, 1/2).
  viewDepthXy: Math.sqrt(6) / 4,
  viewDepthZ: 0.5
});

export const AFRICAD_ROOF_3D_TYPES = Object.freeze(["flat", "mono-pitch", "gable", "hip"]);

const EXPECTED_FACE_COUNTS = Object.freeze({ flat: 1, "mono-pitch": 1, gable: 4, hip: 4 });
const EXPECTED_VERTEX_COUNTS = Object.freeze({ flat: 4, "mono-pitch": 4 });
const COINCIDENT_TOLERANCE_MM = 1e-6;
const MIN_FACE_AREA_MM2 = 1e-3;
const MIN_PROJECTED_AREA_PX2 = 1e-6;
const FACE_FILLS = Object.freeze(["#dbeafe", "#bfdbfe", "#e0e7ff", "#c7d2fe"]);

// Deterministic axonometric projection of a canonical site-coordinate vertex
// in millimetres. `u` is screen-right, `v` is screen-down and `depth` increases
// toward the viewer. Including z is essential: taller roof points rise on screen
// and are ordered in front of lower, farther surfaces.
export function projectAfriCADRoof3DPoint(point) {
  if (!point || typeof point !== "object" || Array.isArray(point) ||
      !finite(point.x) || !finite(point.y) || !finite(point.z)) {
    fail("AFRICAD_ROOF_3D_COORDINATE_INVALID");
  }
  const { x, y, z } = point;
  const { cos45, cos30, sin30, viewDepthXy, viewDepthZ } = AFRICAD_ROOF_3D_PROJECTION;
  return {
    u: (x - y) * cos45,
    v: (x + y) * cos45 * sin30 - z * cos30,
    depth: (x + y) * viewDepthXy + z * viewDepthZ
  };
}

const sameVertex = (a, b) =>
  Math.abs(a.x - b.x) <= COINCIDENT_TOLERANCE_MM &&
  Math.abs(a.y - b.y) <= COINCIDENT_TOLERANCE_MM &&
  Math.abs(a.z - b.z) <= COINCIDENT_TOLERANCE_MM;

const vertexKey = point => [
  Math.round(point.x / COINCIDENT_TOLERANCE_MM) || 0,
  Math.round(point.y / COINCIDENT_TOLERANCE_MM) || 0,
  Math.round(point.z / COINCIDENT_TOLERANCE_MM) || 0
].join(",");

const edgeKey = (a, b) => {
  const ka = vertexKey(a);
  const kb = vertexKey(b);
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
};

// Equal-width/depth hip roofs collapse the two ridge endpoints onto one apex.
// Consecutive coincident vertices are removed without moving, averaging or
// inventing any coordinate; a degenerate quad becomes a true triangle.
function normalizeFace(face) {
  if (!Array.isArray(face) || face.length < 3) fail("AFRICAD_ROOF_3D_FACE_INVALID");
  const vertices = face.map(point => {
    if (!point || typeof point !== "object" || Array.isArray(point) ||
        !finite(point.x) || !finite(point.y) || !finite(point.z)) {
      fail("AFRICAD_ROOF_3D_COORDINATE_INVALID");
    }
    return { x: point.x, y: point.y, z: point.z };
  });
  const collapsed = [];
  for (const vertex of vertices) {
    if (collapsed.length === 0 || !sameVertex(collapsed[collapsed.length - 1], vertex)) {
      collapsed.push(vertex);
    }
  }
  if (collapsed.length > 1 && sameVertex(collapsed[0], collapsed[collapsed.length - 1])) {
    collapsed.pop();
  }
  if (collapsed.length < 3) fail("AFRICAD_ROOF_3D_FACE_DEGENERATE");
  for (let i = 0; i < collapsed.length; i++) {
    for (let j = i + 1; j < collapsed.length; j++) {
      if (sameVertex(collapsed[i], collapsed[j])) fail("AFRICAD_ROOF_3D_FACE_DEGENERATE");
    }
  }
  return collapsed;
}

function area3D(face) {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < face.length; i++) {
    const a = face[i];
    const b = face[(i + 1) % face.length];
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
  }
  return Math.hypot(nx, ny, nz) / 2;
}

function area2D(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function validateTopology(faces, roofType) {
  if (faces.length !== EXPECTED_FACE_COUNTS[roofType]) {
    fail("AFRICAD_ROOF_3D_TOPOLOGY_INVALID");
  }
  if (EXPECTED_VERTEX_COUNTS[roofType] && faces[0].length !== EXPECTED_VERTEX_COUNTS[roofType]) {
    fail("AFRICAD_ROOF_3D_TOPOLOGY_INVALID");
  }
  if (roofType !== "flat" && roofType !== "mono-pitch") {
    const edgeCounts = new Map();
    const faceEdges = faces.map(face => {
      const keys = face.map((vertex, index) =>
        edgeKey(vertex, face[(index + 1) % face.length])
      );
      for (const key of keys) edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
      return keys;
    });
    let boundaryEdges = 0;
    for (const count of edgeCounts.values()) {
      if (count === 1) boundaryEdges += 1;
      else if (count !== 2) fail("AFRICAD_ROOF_3D_TOPOLOGY_INVALID");
    }
    // Canonical pitched roofs are open surfaces with exactly four eave edges.
    if (boundaryEdges !== 4) fail("AFRICAD_ROOF_3D_TOPOLOGY_INVALID");
    const shared = new Map();
    for (const [index, keys] of faceEdges.entries()) {
      for (const key of keys) {
        if (edgeCounts.get(key) !== 2) continue;
        if (!shared.has(key)) shared.set(key, []);
        shared.get(key).push(index);
      }
    }
    const reached = new Set([0]);
    const queue = [0];
    while (queue.length) {
      const current = queue.shift();
      for (let index = 0; index < faceEdges.length; index++) {
        if (reached.has(index)) continue;
        if (faceEdges[index].some(key => shared.get(key)?.includes(current))) {
          reached.add(index);
          queue.push(index);
        }
      }
    }
    if (reached.size !== faces.length) fail("AFRICAD_ROOF_3D_TOPOLOGY_INVALID");
  }
}

export function createAfriCADRoof3DSvgRenderer({
  width = 1000,
  height = 700,
  margin = 60
} = {}) {
  if (!finite(width) || width <= 0 || !finite(height) || height <= 0 ||
      !finite(margin) || margin < 0 || margin * 2 >= Math.min(width, height)) {
    fail("AFRICAD_ROOF_3D_RENDERER_CONFIG_INVALID");
  }

  return {
    render({ drawingDocument } = {}) {
      const drawing = drawingDocument;
      if (!drawing || drawing.schema !== "AfriCADDrawingDocument" ||
          drawing.schemaVersion !== 1 || drawing.units !== "mm" ||
          !drawing.site || !Array.isArray(drawing.building?.footprint) ||
          !finite(drawing.site.width) || drawing.site.width <= 0 ||
          !finite(drawing.site.depth) || drawing.site.depth <= 0) {
        fail("AFRICAD_ROOF_3D_DRAWING_DOCUMENT_INVALID");
      }
      if (typeof drawing.revision !== "string" || !drawing.revision.trim()) {
        fail("AFRICAD_ROOF_3D_REVISION_REQUIRED");
      }
      if (typeof drawing.modelHash !== "string" || !/^[a-f0-9]{64}$/.test(drawing.modelHash)) {
        fail("AFRICAD_ROOF_3D_MODEL_HASH_INVALID");
      }
      const roof = drawing.roof;
      if (!roof || typeof roof.type !== "string" || !roof.type.trim() ||
          !Array.isArray(roof.faces) || roof.faces.length === 0) {
        fail("AFRICAD_ROOF_3D_GEOMETRY_UNAVAILABLE");
      }
      if (!AFRICAD_ROOF_3D_TYPES.includes(roof.type)) {
        fail("AFRICAD_ROOF_3D_ROOF_TYPE_UNSUPPORTED");
      }

      const faces = roof.faces.map(normalizeFace);
      if (roof.faces.length !== EXPECTED_FACE_COUNTS[roof.type]) {
        fail("AFRICAD_ROOF_3D_TOPOLOGY_INVALID");
      }
      if (EXPECTED_VERTEX_COUNTS[roof.type] && faces[0].length !== EXPECTED_VERTEX_COUNTS[roof.type]) {
        fail("AFRICAD_ROOF_3D_TOPOLOGY_INVALID");
      }
      for (const face of faces) {
        if (area3D(face) <= MIN_FACE_AREA_MM2) fail("AFRICAD_ROOF_3D_FACE_DEGENERATE");
      }
      validateTopology(faces, roof.type);

      const ordered = faces.map((face, index) => {
        const projected = face.map(projectAfriCADRoof3DPoint);
        const depth = projected.reduce((sum, point) => sum + point.depth, 0) / projected.length;
        return { face, index, projected, depth };
      }).sort((a, b) => a.depth - b.depth || a.index - b.index);

      const all = ordered.flatMap(item => item.projected);
      const minU = Math.min(...all.map(point => point.u));
      const maxU = Math.max(...all.map(point => point.u));
      const minV = Math.min(...all.map(point => point.v));
      const maxV = Math.max(...all.map(point => point.v));
      const spanU = maxU - minU;
      const spanV = maxV - minV;
      if (!finite(spanU) || !finite(spanV) || spanU <= 0 || spanV <= 0) {
        fail("AFRICAD_ROOF_3D_PROJECTION_DEGENERATE");
      }
      const innerWidth = width - margin * 2;
      const innerHeight = height - margin * 2;
      const scale = Math.min(innerWidth / spanU, innerHeight / spanV);
      const offsetU = margin + (innerWidth - spanU * scale) / 2 - minU * scale;
      const offsetV = margin + (innerHeight - spanV * scale) / 2 - minV * scale;
      const toScreen = point => ({ x: num(point.u * scale + offsetU), y: num(point.v * scale + offsetV) });

      const polygons = ordered.map((item, orderIndex) => {
        const points = item.projected.map(toScreen);
        if (area2D(points) <= MIN_PROJECTED_AREA_PX2) fail("AFRICAD_ROOF_3D_FACE_DEGENERATE");
        for (let i = 0; i < points.length; i++) {
          const a = points[i];
          const b = points[(i + 1) % points.length];
          if (a.x === b.x && a.y === b.y) fail("AFRICAD_ROOF_3D_FACE_DEGENERATE");
        }
        const pointText = points.map(p => `${p.x},${p.y}`).join(" ");
        const fill = FACE_FILLS[item.index % FACE_FILLS.length];
        return `<polygon id="roof-3d-face-${item.index + 1}" data-face="${item.index + 1}" data-order="${orderIndex + 1}" data-depth="${fmt(item.depth)}" points="${pointText}" fill="${fill}" fill-opacity="0.7" stroke="#1e3a8a" stroke-width="1.5"/>`;
      });

      const revision = drawing.revision;
      const modelHash = drawing.modelHash;
      const pitchLabel = roof.pitch == null ? "" : ` - ${esc(roof.pitch)}° pitch`;
      return `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${fmt(width)}" height="${fmt(height)}" viewBox="0 0 ${fmt(width)} ${fmt(height)}" role="img" data-drawing="roof-3d" data-mode="3d" data-representation="3D" data-projection="${AFRICAD_ROOF_3D_PROJECTION.id}" data-units="mm" data-revision="${esc(revision)}" data-model-hash="${esc(modelHash)}" data-roof-type="${esc(roof.type)}" data-roof-pitch="${esc(roof.pitch)}" data-face-count="${faces.length}" aria-label="AfriCAD 3D roof axonometric projection"><title>3D Roof Axonometric - ${esc(roof.type)} roof</title><desc>Deterministic ${AFRICAD_ROOF_3D_PROJECTION.id} projection of canonical site-coordinate roof faces in millimetres; status UNVERIFIED.</desc><g id="roof-3d" data-layer="A-ROOF-3D">${polygons.join("")}</g><text x="${fmt(width - 12)}" y="22" text-anchor="end" font-size="12" fill="#111827">3D ROOF AXONOMETRIC</text><text x="${fmt(width - 12)}" y="38" text-anchor="end" font-size="10" fill="#475569">${esc(roof.type)} roof${pitchLabel}</text></svg>`;
    }
  };
}

export default createAfriCADRoof3DSvgRenderer;
