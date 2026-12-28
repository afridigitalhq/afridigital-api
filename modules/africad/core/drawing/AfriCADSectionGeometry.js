const fail = (code) => { throw new Error(code); };
const finite = Number.isFinite;
const clean = (value) => Math.abs(value) < 1e-9 ? 0 : Number(value.toFixed(6));
const EPS = 1e-6;

const normalizeDirection = (value) => {
  if (typeof value !== "string") fail("AFRICAD_SECTION_DIRECTION_INVALID");
  const direction = value.trim().toUpperCase();
  if (!["LEFT", "RIGHT"].includes(direction)) fail("AFRICAD_SECTION_DIRECTION_INVALID");
  return direction;
};

const point2 = (value, code) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(code);
  if (!finite(value.x) || !finite(value.y)) fail(code);
  return { x: clean(value.x), y: clean(value.y) };
};

export function normalizeAfriCADSectionDefinitions(input = [], { storeys = [] } = {}) {
  if (input == null) return [];
  if (!Array.isArray(input)) fail("AFRICAD_SECTION_DEFINITIONS_INVALID");
  const storeyIds = new Set((storeys || []).map((storey) => storey.id));
  const seen = new Set();
  return input.map((section) => {
    if (!section || typeof section !== "object" || Array.isArray(section)) fail("AFRICAD_SECTION_INVALID");
    const id = typeof section.id === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(section.id)
      ? section.id : fail("AFRICAD_SECTION_ID_INVALID");
    if (seen.has(id)) fail("AFRICAD_SECTION_ID_DUPLICATE");
    seen.add(id);
    const name = String(section.name || id).trim();
    if (!name) fail("AFRICAD_SECTION_NAME_INVALID");
    const storeyId = typeof section.storeyId === "string" ? section.storeyId : fail("AFRICAD_SECTION_STOREY_INVALID");
    if (!storeyIds.has(storeyId)) fail("AFRICAD_SECTION_STOREY_NOT_FOUND");
    const cut = section.cut;
    if (!cut || typeof cut !== "object" || Array.isArray(cut)) fail("AFRICAD_SECTION_CUT_INVALID");
    const start = point2(cut.start, "AFRICAD_SECTION_CUT_INVALID");
    const end = point2(cut.end, "AFRICAD_SECTION_CUT_INVALID");
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    if (length <= EPS) fail("AFRICAD_SECTION_CUT_ZERO_LENGTH");
    const viewDirection = normalizeDirection(section.viewDirection ?? section.direction);
    // Provenance is explicit caller-supplied metadata only; never inferred.
    const provenance = section.provenance == null ? null : (() => {
      if (!section.provenance || typeof section.provenance !== "object" || Array.isArray(section.provenance)) {
        fail("AFRICAD_SECTION_PROVENANCE_INVALID");
      }
      const source = section.provenance.source;
      if (typeof source !== "string" || !source.trim()) fail("AFRICAD_SECTION_PROVENANCE_INVALID");
      const out = { source: source.trim() };
      if (section.provenance.note != null) {
        if (typeof section.provenance.note !== "string" || !section.provenance.note.trim()) {
          fail("AFRICAD_SECTION_PROVENANCE_INVALID");
        }
        out.note = section.provenance.note.trim();
      }
      return Object.freeze(out);
    })();
    return Object.freeze({
      id,
      name,
      storeyId,
      cut: Object.freeze({ start: Object.freeze(start), end: Object.freeze(end) }),
      viewDirection,
      units: "mm",
      ...(provenance ? { provenance } : {})
    });
  });
}

function orientCut(start, end, viewDirection) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const axis = { x: dx / length, y: dy / length };
  // Left normal of axis (-dy,dx). View direction LEFT means visible side is left normal.
  const leftNormal = { x: -axis.y, y: axis.x };
  const normal = viewDirection === "LEFT" ? leftNormal : { x: -leftNormal.x, y: -leftNormal.y };
  return { start, axis, normal, length: clean(length) };
}

function projectToCut(frame, point) {
  const dx = point.x - frame.start.x;
  const dy = point.y - frame.start.y;
  return {
    u: clean(dx * frame.axis.x + dy * frame.axis.y),
    v: clean(dx * frame.normal.x + dy * frame.normal.y)
  };
}

function intersectSegmentRange(frame, a, b) {
  const pa = projectToCut(frame, a);
  const pb = projectToCut(frame, b);
  const dv = pb.v - pa.v;
  if (Math.abs(dv) <= EPS) return null; // parallel
  const t = (0 - pa.v) / dv;
  if (t < -EPS || t > 1 + EPS) return null;
  const u = pa.u + (pb.u - pa.u) * t;
  if (u < -EPS || u > frame.length + EPS) return null;
  return clean(Math.min(frame.length, Math.max(0, u)));
}

function uniqueSorted(values, tol = 1e-4) {
  const sorted = [...values].map((v) => clean(v)).sort((a, b) => a - b);
  const out = [];
  for (const v of sorted) {
    if (!out.length || Math.abs(v - out[out.length - 1]) > tol) out.push(v);
  }
  return out;
}

function openingIntersectsCut(opening, wall, frame) {
  // Opening is on wall centerline from wall.start along wall axis at opening.offset/width.
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const len = Math.hypot(dx, dy);
  if (len <= EPS) return null;
  const ux = dx / len;
  const uy = dy / len;
  const a = { x: wall.start.x + ux * opening.offset, y: wall.start.y + uy * opening.offset };
  const b = { x: wall.start.x + ux * (opening.offset + opening.width), y: wall.start.y + uy * (opening.offset + opening.width) };
  const u = intersectSegmentRange(frame, a, b);
  if (u === null) return null;
  return { u, opening };
}

function intersectConvexPolygonWithCut(frame, points2D) {
  // Intersect cut line (v==0 in frame coords) with a convex planar polygon.
  // Returns [uMin,uMax] actual interval along the section cut, or null.
  const us = [];
  for (let i = 0; i < points2D.length; i++) {
    const a = points2D[i];
    const b = points2D[(i + 1) % points2D.length];
    const pa = projectToCut(frame, a);
    const pb = projectToCut(frame, b);
    const dv = pb.v - pa.v;
    if (Math.abs(dv) <= EPS) {
      if (Math.abs(pa.v) <= EPS) { us.push(pa.u); us.push(pb.u); }
      continue;
    }
    const t = (0 - pa.v) / dv;
    if (t < -EPS || t > 1 + EPS) continue;
    us.push(pa.u + (pb.u - pa.u) * t);
  }
  if (us.length < 2) return null;
  const uMin = Math.max(0, Math.min(...us));
  const uMax = Math.min(frame.length, Math.max(...us));
  if (uMax - uMin <= EPS) return null;
  return [clean(uMin), clean(uMax)];
}

function cutWallSolids(storey3D, walls2DById, frame) {
  const cuts = [];
  for (const wall3D of storey3D.walls || []) {
    const wall2D = walls2DById.get(wall3D.id);
    if (!wall2D) continue;
    for (const solid of wall3D.solids || []) {
      if (!solid || !Array.isArray(solid.mesh?.vertices) || solid.mesh.vertices.length !== 8) {
        fail("AFRICAD_SECTION_GEOMETRY_INVALID");
      }
      if (![solid.bottom, solid.top].every(finite) || solid.top <= solid.bottom + EPS) {
        fail("AFRICAD_SECTION_GEOMETRY_INVALID");
      }
      // Actual cut extent: intersect section plane with the solid's plan footprint (bottom face vertices 0-3).
      const footprint = solid.mesh.vertices.slice(0, 4).map((v) => ({ x: v.x, y: v.y }));
      const interval = intersectConvexPolygonWithCut(frame, footprint);
      if (!interval) continue;
      const [uStart, uEnd] = interval;
      const u = clean((uStart + uEnd) / 2);
      cuts.push(Object.freeze({
        kind: "WALL",
        id: wall3D.id,
        storeyId: storey3D.id,
        u,
        uStart,
        uEnd,
        cutWidthMm: clean(uEnd - uStart),
        zBottom: clean(solid.bottom),
        zTop: clean(solid.top),
        thickness: clean(wall3D.thickness ?? wall2D.thickness)
      }));
    }
  }
  return cuts;
}

function cutPartition(partition, frame, storey) {
  const a = partition.start;
  const b = partition.end;
  if (!a || !b) return null;
  // Build partition solid footprint from canonical start/end/thickness (same geometry as 3D box).
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len <= EPS) fail("AFRICAD_SECTION_GEOMETRY_INVALID");
  const half = (partition.thickness || 0) / 2;
  const nx = -dy / len * half;
  const ny = dx / len * half;
  const footprint = [
    { x: a.x + nx, y: a.y + ny },
    { x: b.x + nx, y: b.y + ny },
    { x: b.x - nx, y: b.y - ny },
    { x: a.x - nx, y: a.y - ny }
  ];
  const interval = intersectConvexPolygonWithCut(frame, footprint);
  if (!interval) return null;
  const [uStart, uEnd] = interval;
  const zBottom = clean(storey.elevation);
  const zTop = clean(storey.elevation + (partition.height ?? storey.height));
  if (zTop <= zBottom + EPS) fail("AFRICAD_SECTION_GEOMETRY_INVALID");
  return Object.freeze({
    kind: "PARTITION",
    id: partition.id,
    storeyId: storey.id,
    u: clean((uStart + uEnd) / 2),
    uStart,
    uEnd,
    cutWidthMm: clean(uEnd - uStart),
    zBottom,
    zTop,
    thickness: clean(partition.thickness),
    partitionType: partition.type
  });
}

function cutFloorSurface(surface, frame, storeyId, label) {
  if (!Array.isArray(surface) || surface.length < 3) return [];
  const us = [];
  for (let i = 0; i < surface.length; i++) {
    const a = surface[i];
    const b = surface[(i + 1) % surface.length];
    const u = intersectSegmentRange(frame, a, b);
    if (u !== null) us.push(u);
  }
  const uniq = uniqueSorted(us);
  if (uniq.length < 2) return [];
  const z = clean(surface[0].z);
  // pair consecutive intersections
  const segments = [];
  for (let i = 0; i + 1 < uniq.length; i += 2) {
    segments.push(Object.freeze({
      kind: label,
      storeyId,
      uStart: uniq[i],
      uEnd: uniq[i + 1],
      z
    }));
  }
  return segments;
}

function cutRoofFaces(faces, frame) {
  const points = [];
  for (const face of faces || []) {
    if (!Array.isArray(face)) continue;
    for (let i = 0; i < face.length; i++) {
      const a = face[i];
      const b = face[(i + 1) % face.length];
      if (!a || !b || ![a.x,a.y,a.z,b.x,b.y,b.z].every(finite)) fail("AFRICAD_SECTION_GEOMETRY_INVALID");
      const pa = projectToCut(frame, a);
      const pb = projectToCut(frame, b);
      const dv = pb.v - pa.v;
      if (Math.abs(dv) <= EPS) continue;
      const t = (0 - pa.v) / dv;
      if (t < -EPS || t > 1 + EPS) continue;
      const u = pa.u + (pb.u - pa.u) * t;
      if (u < -EPS || u > frame.length + EPS) continue;
      const z = a.z + (b.z - a.z) * t;
      points.push({ u: clean(Math.min(frame.length, Math.max(0, u))), z: clean(z) });
    }
  }
  // dedupe and sort by u
  points.sort((a, b) => a.u - b.u || a.z - b.z);
  const dedup = [];
  for (const p of points) {
    if (!dedup.some((q) => Math.abs(q.u - p.u) <= 1e-3 && Math.abs(q.z - p.z) <= 1e-3)) dedup.push(p);
  }
  return Object.freeze(dedup.map(Object.freeze));
}

export function createAfriCADSectionGeometry({ model, geometry, geometry3D, revision, modelHash } = {}) {
  // Validate explicitly supplied definitions before checking 3D inputs: malformed definitions
  // must always be rejected, while models without sections yield an empty section package
  // without requiring 3D geometry (legacy 2D drawing documents pass geometry3D === null).
  const definitions = normalizeAfriCADSectionDefinitions(model?.sections ?? [], { storeys: model?.storeys });
  if (definitions.length) {
    if (!model || !geometry || !geometry3D) fail("AFRICAD_SECTION_INPUT_INVALID");
    if (!Array.isArray(geometry3D.storeys) || !Array.isArray(model.storeys)) fail("AFRICAD_SECTION_INPUT_INVALID");
  }
  const normalizedRevision = String(revision ?? model?.revision ?? "1");
  const normalizedHash = modelHash == null ? null : String(modelHash);
  if (normalizedHash !== null && !/^[a-f0-9]{64}$/.test(normalizedHash)) {
    fail("AFRICAD_SECTION_MODEL_HASH_INVALID");
  }
  if (!definitions.length) {
    return Object.freeze({
      status: "DERIVED",
      revision: normalizedRevision,
      ...(normalizedHash ? { modelHash: normalizedHash } : {}),
      sectionIds: Object.freeze([]),
      sections: Object.freeze([]),
      unmodeled: Object.freeze([
        "Sections are UNVERIFIED projections of canonical modeled geometry only.",
        "No section is invented when no section definition exists."
      ])
    });
  }

  const storeyById = new Map(model.storeys.map((s) => [s.id, s]));
  const geomStoreyById = new Map((geometry.storeys || []).map((s) => [s.id, s]));
  const g3StoreyById = new Map((geometry3D.storeys || []).map((s) => [s.id, s]));

  const sections = definitions.map((def) => {
    const frame = orientCut(def.cut.start, def.cut.end, def.viewDirection);
    const storey = storeyById.get(def.storeyId);
    const storey2D = geomStoreyById.get(def.storeyId);
    const storey3D = g3StoreyById.get(def.storeyId);
    if (!storey || !storey2D || !storey3D) fail("AFRICAD_SECTION_STOREY_NOT_FOUND");

    const walls2DById = new Map((storey2D.walls || []).map((w) => [w.id, w]));
    const wallCuts = cutWallSolids(storey3D, walls2DById, frame);

    // Openings: only those on walls that actually intersect the cut and belong to selected storey.
    const openingCuts = [];
    for (const opening of storey2D.openings || []) {
      const wall = walls2DById.get(opening.wallId);
      if (!wall) continue;
      // only include if this wall has a cut in this section (actual intersection)
      const matchingWallCuts = wallCuts.filter((c) => c.id === opening.wallId);
      if (!matchingWallCuts.length) continue;
      const hit = openingIntersectsCut(opening, wall, frame);
      if (!hit) continue;
      // Actual cut extent across the wall at this opening: use the wall solid cut interval
      // that contains the opening intersection point (derived from real geometry).
      const containing = matchingWallCuts.find((c) => hit.u >= c.uStart - EPS && hit.u <= c.uEnd + EPS) || matchingWallCuts[0];
      openingCuts.push(Object.freeze({
        kind: "OPENING",
        id: opening.id,
        wallId: opening.wallId,
        storeyId: storey.id,
        type: opening.type,
        u: clean(hit.u),
        uStart: clean(containing.uStart),
        uEnd: clean(containing.uEnd),
        cutWidthMm: clean(containing.cutWidthMm),
        zBottom: clean(storey.elevation + (opening.sillHeight ?? 0)),
        zTop: clean(storey.elevation + (opening.sillHeight ?? 0) + opening.height),
        widthMm: clean(opening.width),
        heightMm: clean(opening.height)
      }));
    }

    const partitionCuts = [];
    for (const partition of storey2D.partitions || []) {
      // storey filtering is implicit: we only look at selected storey
      const cut = cutPartition(partition, frame, storey);
      if (cut) partitionCuts.push(cut);
    }

    const floorSegments = cutFloorSurface(storey3D.floor, frame, storey.id, "FLOOR_LINE");
    const ceilingSegments = cutFloorSurface(storey3D.ceiling, frame, storey.id, "CEILING_LINE");

    // Roof: include only when cut intersects building footprint / roof faces (modeled). We compute from actual roof faces.
    const roofPoints = cutRoofFaces(geometry3D.roof?.faces || [], frame);

    const unmodeled = [];
    if (!wallCuts.length) unmodeled.push(`No modeled wall cut intersections found for section ${def.id}.`);
    if (!openingCuts.length) unmodeled.push(`No modeled opening cut intersections found for section ${def.id}.`);
    if (!partitionCuts.length) unmodeled.push(`No modeled partition cut intersections found for section ${def.id}.`);
    if (!floorSegments.length) unmodeled.push(`No modeled floor surface intersection found for section ${def.id}.`);
    if (!roofPoints.length) unmodeled.push(`No modeled roof face intersection found for section ${def.id}.`);
    unmodeled.push("Foundation, structural framing, finishes, and MEP are not modeled in canonical section geometry.");

    const bounds = (() => {
      const zs = [
        ...wallCuts.flatMap((c) => [c.zBottom, c.zTop]),
        ...openingCuts.flatMap((c) => [c.zBottom, c.zTop]),
        ...partitionCuts.flatMap((c) => [c.zBottom, c.zTop]),
        ...floorSegments.map((s) => s.z),
        ...ceilingSegments.map((s) => s.z),
        ...roofPoints.map((p) => p.z)
      ];
      const us = [
        0, frame.length,
        ...wallCuts.map((c) => c.u),
        ...openingCuts.map((c) => c.u),
        ...partitionCuts.map((c) => c.u),
        ...floorSegments.flatMap((s) => [s.uStart, s.uEnd]),
        ...ceilingSegments.flatMap((s) => [s.uStart, s.uEnd]),
        ...roofPoints.map((p) => p.u)
      ].filter(finite);
      if (!zs.length) return Object.freeze({ uMin: 0, uMax: clean(frame.length), zMin: clean(storey.elevation), zMax: clean(storey.elevation + storey.height) });
      return Object.freeze({
        uMin: clean(Math.min(...us)),
        uMax: clean(Math.max(...us)),
        zMin: clean(Math.min(...zs, storey.elevation)),
        zMax: clean(Math.max(...zs, storey.elevation + storey.height))
      });
    })();

    return Object.freeze({
      id: def.id,
      name: def.name,
      storeyId: def.storeyId,
      storeyName: storey.name,
      revision: normalizedRevision,
      ...(normalizedHash ? { modelHash: normalizedHash } : {}),
      units: "mm",
      status: "UNVERIFIED",
      viewDirection: def.viewDirection,
      cut: def.cut,
      frame: Object.freeze({
        start: Object.freeze({ x: clean(frame.start.x), y: clean(frame.start.y) }),
        axis: Object.freeze({ x: clean(frame.axis.x), y: clean(frame.axis.y) }),
        normal: Object.freeze({ x: clean(frame.normal.x), y: clean(frame.normal.y) }),
        length: clean(frame.length)
      }),
      provenance: def.provenance ?? null,
      bounds,
      wallCuts: Object.freeze(wallCuts),
      openingCuts: Object.freeze(openingCuts),
      partitionCuts: Object.freeze(partitionCuts),
      floorSegments: Object.freeze(floorSegments),
      ceilingSegments: Object.freeze(ceilingSegments),
      roofPoints,
      unmodeled: Object.freeze(unmodeled)
    });
  });

  return Object.freeze({
    status: "DERIVED",
    revision: normalizedRevision,
    ...(normalizedHash ? { modelHash: normalizedHash } : {}),
    sectionIds: Object.freeze(sections.map((s) => s.id)),
    sections: Object.freeze(sections),
    unmodeled: Object.freeze([
      "Sections are UNVERIFIED projections of canonical modeled geometry only.",
      "No section is invented when no section definition exists."
    ])
  });
}

export default createAfriCADSectionGeometry;
