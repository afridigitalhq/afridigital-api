import { transformAfriCADLocalPointToSite } from "../coordinates/AfriCADCoordinateTransform.js";

const fail = code => { throw new Error(code); };
const finite = Number.isFinite;
const clean = value => Math.abs(value) < 1e-9 ? 0 : Number(value.toFixed(6));
const EPS = 1e-6;
const COMPASS = Object.freeze(["N", "E", "S", "W"]);

// Local building sides follow COORDINATE_SYSTEM.md: +x east, +y south.
// Each facade axis runs left-to-right as seen from outside the building.
const FACADES = Object.freeze([
  { name: "FRONT", side: "north", compassOffset: 0, normal: { x: 0, y: -1 }, axis: { x: 1, y: 0 }, origin: b => ({ x: 0, y: 0 }) },
  { name: "REAR", side: "south", compassOffset: 2, normal: { x: 0, y: 1 }, axis: { x: -1, y: 0 }, origin: b => ({ x: b.width, y: b.depth }) },
  { name: "LEFT", side: "west", compassOffset: 3, normal: { x: -1, y: 0 }, axis: { x: 0, y: -1 }, origin: b => ({ x: 0, y: b.depth }) },
  { name: "RIGHT", side: "east", compassOffset: 1, normal: { x: 1, y: 0 }, axis: { x: 0, y: 1 }, origin: b => ({ x: b.width, y: 0 }) }
].map(Object.freeze));

const levelLabel = elevationMm => `+${(elevationMm / 1000).toFixed(2)} m`;
const rotate = (value, cos, sin) => ({
  x: value.x * cos - value.y * sin,
  y: value.x * sin + value.y * cos
});

function linearDimension({ id, kind, entityId, start, end, offset = 250, center = null, orientation = "horizontal" }) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthMm = Math.hypot(dx, dy);
  if (!finite(lengthMm) || lengthMm <= EPS) fail("AFRICAD_DRAWING_DIMENSION_INVALID");
  let nx = -dy / lengthMm;
  let ny = dx / lengthMm;
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  if (center && nx * (middle.x - center.x) + ny * (middle.y - center.y) < 0) {
    nx = -nx;
    ny = -ny;
  }
  const shift = value => ({
    x: clean(value.x + nx * offset),
    y: clean(value.y + ny * offset)
  });
  return Object.freeze({
    id, kind, entityId, orientation,
    witnessStart: Object.freeze({ ...start }),
    witnessEnd: Object.freeze({ ...end }),
    start: Object.freeze(shift(start)),
    end: Object.freeze(shift(end)),
    labelAnchor: Object.freeze(shift(middle)),
    lengthMm: clean(lengthMm),
    label: `${(lengthMm / 1000).toFixed(2)} m`
  });
}

function sortUnique(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const unique = [];
  for (const value of sorted) {
    if (!unique.length || Math.abs(value - unique[unique.length - 1]) > EPS) unique.push(value);
  }
  return unique;
}

// Upper envelope of the projected roof edges: only actual 3D roof face edges
// contribute to the elevation silhouette; no roof profile is invented.
function roofProfile(faces, minU, maxU) {
  const edges = [];
  for (const face of faces) {
    for (let i = 0; i < face.length; i++) {
      const a = face[i];
      const b = face[(i + 1) % face.length];
      if (Math.abs(a.u - b.u) <= EPS) continue;
      const left = a.u <= b.u ? a : b;
      const right = a.u <= b.u ? b : a;
      const slope = (right.z - left.z) / (right.u - left.u);
      edges.push({
        u1: left.u, z1: left.z, u2: right.u, z2: right.z,
        slope, at: u => left.z + slope * (u - left.u)
      });
    }
  }
  if (!edges.length) fail("AFRICAD_DRAWING_ELEVATION_ROOF_INVALID");

  const breakpoints = sortUnique([
    minU, maxU,
    ...edges.flatMap(edge => [edge.u1, edge.u2])
      .filter(u => u >= minU - EPS && u <= maxU + EPS)
      .map(u => Math.min(maxU, Math.max(minU, u)))
  ]);
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const a = edges[i];
      const b = edges[j];
      if (Math.abs(a.slope - b.slope) <= EPS) continue;
      const u = (b.z1 - b.slope * b.u1 - (a.z1 - a.slope * a.u1)) / (a.slope - b.slope);
      const lo = Math.max(minU, a.u1, b.u1);
      const hi = Math.min(maxU, a.u2, b.u2);
      if (u > lo + EPS && u < hi - EPS) breakpoints.push(u);
    }
  }

  const stops = sortUnique(breakpoints);
  const points = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const u1 = stops[i];
    const u2 = stops[i + 1];
    if (u2 - u1 <= EPS) continue;
    const mid = (u1 + u2) / 2;
    const candidates = edges.filter(edge => edge.u1 <= mid + EPS && edge.u2 >= mid - EPS);
    if (!candidates.length) fail("AFRICAD_DRAWING_ELEVATION_ROOF_INVALID");
    const top = candidates.reduce((best, edge) => edge.at(mid) > best.at(mid) ? edge : best);
    points.push({ u: clean(u1), z: clean(top.at(u1)) });
    points.push({ u: clean(u2), z: clean(top.at(u2)) });
  }
  if (!points.length || Math.abs(points[0].u - minU) > 1e-3 ||
      Math.abs(points[points.length - 1].u - maxU) > 1e-3) {
    fail("AFRICAD_DRAWING_ELEVATION_ROOF_INVALID");
  }

  const merged = [points[0]];
  for (const point of points.slice(1)) {
    const last = merged[merged.length - 1];
    if (Math.abs(point.u - last.u) <= EPS && Math.abs(point.z - last.z) <= EPS) continue;
    if (merged.length >= 2) {
      const previous = merged[merged.length - 2];
      const slopeA = (last.z - previous.z) / (last.u - previous.u);
      const slopeB = (point.z - last.z) / (point.u - last.u);
      if (Math.abs(slopeA - slopeB) <= EPS) {
        merged[merged.length - 1] = Object.freeze(point);
        continue;
      }
    }
    merged.push(point);
  }
  return Object.freeze(merged.map(Object.freeze));
}

function onFacade(wall, side, building) {
  const axis = side === "north" || side === "south" ? "y" : "x";
  const boundary = side === "north" ? 0 :
    side === "south" ? building.depth :
    side === "west" ? 0 : building.width;
  return Math.abs(wall.start[axis] - boundary) <= EPS &&
    Math.abs(wall.end[axis] - boundary) <= EPS;
}

export function createAfriCADElevations({ model, geometry, geometry3D, revision, modelHash }) {
  if (!geometry3D) return null;
  const building = model.building;
  const orientation = geometry.building.orientation;
  if (!finite(orientation) || !finite(geometry3D.topElevation)) {
    fail("AFRICAD_DRAWING_ELEVATION_ORIENTATION_INVALID");
  }
  const radians = orientation * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const topElevation = geometry3D.topElevation;
  const roof = geometry3D.roof;
  if (!roof || !Array.isArray(roof.faces) || !roof.faces.length) {
    fail("AFRICAD_DRAWING_ELEVATION_ROOF_INVALID");
  }

  const quarterTurn = Math.round(orientation / 90);
  const axisAligned = Math.abs(orientation - quarterTurn * 90) <= EPS;
  const quarterTurns = axisAligned ? ((quarterTurn % 4) + 4) % 4 : null;

  const facades = FACADES.map(definition => {
    const siteOrigin = transformAfriCADLocalPointToSite(
      definition.origin(building), building, cos, sin
    );
    const siteAxis = rotate(definition.axis, cos, sin);
    const siteNormal = rotate(definition.normal, cos, sin);
    const projectU = point => clean(
      (point.x - siteOrigin.x) * siteAxis.x + (point.y - siteOrigin.y) * siteAxis.y
    );
    const normalOffset = point =>
      (point.x - siteOrigin.x) * siteNormal.x + (point.y - siteOrigin.y) * siteNormal.y;

    const footprintUs = geometry.building.footprint.map(projectU);
    const minU = clean(Math.min(...footprintUs));
    const maxU = clean(Math.max(...footprintUs));
    const widthMm = clean(maxU - minU);
    const maxProjectedExtent = Math.hypot(building.width, building.depth);
    if (widthMm <= EPS || widthMm > maxProjectedExtent + 1e-3) {
      fail("AFRICAD_DRAWING_ELEVATION_FOOTPRINT_INVALID");
    }

    const prefix = `elevation-${definition.name.toLowerCase()}`;
    const compassDirection = quarterTurns === null
      ? null : COMPASS[(quarterTurns + definition.compassOffset) % 4];
    const unmodeled = [];
    if (compassDirection === null) {
      unmodeled.push(`Building orientation ${orientation}° is not a 90° multiple; true compass direction is not asserted.`);
    }

    const storeys = model.storeys.map((source, index) => {
      const storey2D = geometry.storeys[index];
      const storey3D = geometry3D.storeys[index];
      const ceilingZs = (storey3D.ceiling ?? []).map(point => point.z);
      const ceilingZ = ceilingZs.length ? Math.max(...ceilingZs) : null;
      const expectedTop = clean(source.elevation + source.height);
      if (ceilingZ !== null && Math.abs(ceilingZ - expectedTop) > 1e-3) {
        fail("AFRICAD_DRAWING_ELEVATION_STOREY_HEIGHT_INVALID");
      }

      const facadeWalls = source.walls.filter(wall => onFacade(wall, definition.side, building));
      const facadeWallIds = new Set(facadeWalls.map(wall => wall.id));
      const wallBands = [];
      for (const wall3D of storey3D.walls) {
        if (!facadeWallIds.has(wall3D.id)) continue;
        const canonicalWall = source.walls.find(wall => wall.id === wall3D.id);
        const halfThickness = canonicalWall.thickness / 2;
        for (const [solidIndex, solid] of wall3D.solids.entries()) {
          if (solid.wallId !== wall3D.id || !Array.isArray(solid.mesh?.vertices) ||
              solid.mesh.vertices.length !== 8 ||
              solid.mesh.vertices.some(point => !finite(point?.x) || !finite(point?.y) || !finite(point?.z))) {
            fail("AFRICAD_DRAWING_ELEVATION_WALL_SOLID_INVALID");
          }
          const vertices = solid.mesh.vertices;
          if (vertices.some(point => Math.abs(normalOffset(point)) > halfThickness + 1e-3)) {
            fail("AFRICAD_DRAWING_ELEVATION_WALL_PLANE_INVALID");
          }
          const us = vertices.map(projectU);
          const zs = vertices.map(point => point.z);
          const uStart = clean(Math.min(...us));
          const uEnd = clean(Math.max(...us));
          const zBottom = clean(Math.min(...zs));
          const zTop = clean(Math.max(...zs));
          if (uStart < minU - 1e-3 || uEnd > maxU + 1e-3 ||
              zTop - zBottom <= EPS || zBottom < source.elevation - 1e-3 ||
              zTop > expectedTop + 1e-3) {
            fail("AFRICAD_DRAWING_ELEVATION_WALL_EXTENT_INVALID");
          }
          wallBands.push(Object.freeze({
            id: `${prefix}-${source.id}-${wall3D.id}-${solidIndex}`,
            wallId: wall3D.id,
            storeyId: source.id,
            layer: "A-WALL",
            uStart, uEnd, zBottom, zTop,
            widthMm: clean(uEnd - uStart),
            heightMm: clean(zTop - zBottom)
          }));
        }
      }
      wallBands.sort((a, b) => a.uStart - b.uStart || a.zBottom - b.zBottom);

      const openings = storey2D.openings
        .filter(opening => facadeWallIds.has(opening.wallId))
        .map(opening => {
          const uA = projectU(opening.start);
          const uB = projectU(opening.end);
          const uStart = clean(Math.min(uA, uB));
          const uEnd = clean(Math.max(uA, uB));
          const zBottom = clean(source.elevation + opening.sillHeight);
          const zTop = clean(zBottom + opening.height);
          if (Math.abs((uEnd - uStart) - opening.width) > 1e-3) {
            fail("AFRICAD_DRAWING_ELEVATION_OPENING_MISMATCH");
          }
          const blocked = wallBands.some(band =>
            band.uEnd > uStart + EPS && band.uStart < uEnd - EPS &&
            band.zTop > zBottom + EPS && band.zBottom < zTop - EPS
          );
          if (blocked) fail("AFRICAD_DRAWING_ELEVATION_OPENING_MISMATCH");
          return Object.freeze({
            id: opening.id,
            wallId: opening.wallId,
            storeyId: source.id,
            type: opening.type,
            layer: opening.type === "door" ? "A-DOOR" : "A-WINDOW",
            uStart, uEnd, zBottom, zTop,
            widthMm: clean(uEnd - uStart),
            heightMm: clean(zTop - zBottom),
            offsetMm: clean(uStart - minU),
            sillHeightMm: clean(zBottom - source.elevation),
            headHeightMm: clean(zTop - source.elevation)
          });
        })
        .sort((a, b) => a.uStart - b.uStart);

      const chainIntervals = [];
      for (const item of [...wallBands, ...openings]) {
        if (!chainIntervals.some(([a, b]) => Math.abs(a - item.uStart) <= EPS && Math.abs(b - item.uEnd) <= EPS)) {
          chainIntervals.push([item.uStart, item.uEnd]);
        }
      }
      chainIntervals.sort((a, b) => a[0] - b[0]);
      if (chainIntervals.some(([a, b]) => a < minU - 1e-3 || b > maxU + 1e-3 || b - a <= EPS)) {
        fail("AFRICAD_DRAWING_ELEVATION_CHAIN_INVALID");
      }
      const unmodeledSpans = [];
      let cursor = minU;
      for (let i = 0; i < chainIntervals.length; i++) {
        const [uStart, uEnd] = chainIntervals[i];
        if (uStart < cursor - 1e-3) fail("AFRICAD_DRAWING_ELEVATION_CHAIN_INVALID");
        if (uStart > cursor + 1e-3) {
          unmodeledSpans.push(Object.freeze({
            uStart: clean(cursor), uEnd: clean(uStart), widthMm: clean(uStart - cursor)
          }));
        }
        cursor = uEnd;
      }
      if (maxU > cursor + 1e-3) {
        unmodeledSpans.push(Object.freeze({
          uStart: clean(cursor), uEnd: clean(maxU), widthMm: clean(maxU - cursor)
        }));
      }
      const chainSegments = Object.freeze(chainIntervals.map(([uStart, uEnd], index) => {
        const opening = openings.find(item => Math.abs(item.uStart - uStart) <= EPS && Math.abs(item.uEnd - uEnd) <= EPS);
        return Object.freeze({
          id: `${prefix}-${source.id}-chain-${index + 1}`,
          uStart, uEnd,
          widthMm: clean(uEnd - uStart),
          entityId: opening?.id ?? null,
          kind: opening ? "OPENING" : "WALL"
        });
      }));

      const dimensions = [];
      if (source.elevation > EPS) {
        dimensions.push(linearDimension({
          id: `${prefix}-${source.id}-storey-elevation`,
          kind: "STOREY_ELEVATION", entityId: source.id, orientation: "vertical",
          start: { x: minU, y: 0 }, end: { x: minU, y: source.elevation },
          offset: 350, center: { x: widthMm / 2, y: source.elevation / 2 }
        }));
      }
      dimensions.push(linearDimension({
        id: `${prefix}-${source.id}-storey-height`,
        kind: "STOREY_HEIGHT", entityId: source.id, orientation: "vertical",
        start: { x: minU, y: source.elevation }, end: { x: minU, y: expectedTop },
        offset: 350, center: { x: widthMm / 2, y: source.elevation + source.height / 2 }
      }));

      const uniqueBandHeights = [];
      for (const band of wallBands) {
        if (!uniqueBandHeights.some(item => Math.abs(item.zBottom - band.zBottom) <= EPS &&
            Math.abs(item.zTop - band.zTop) <= EPS && item.wallId === band.wallId)) {
          uniqueBandHeights.push(band);
        }
      }
      for (const band of uniqueBandHeights) {
        dimensions.push(linearDimension({
          id: `${prefix}-${band.id}-wall-height`,
          kind: "WALL_HEIGHT", entityId: band.wallId, orientation: "vertical",
          start: { x: band.uStart, y: band.zBottom }, end: { x: band.uStart, y: band.zTop },
          offset: 150, center: { x: band.uStart + 100, y: (band.zBottom + band.zTop) / 2 }
        }));
      }

      for (const opening of openings) {
        dimensions.push(linearDimension({
          id: `${prefix}-${opening.id}-opening-offset`,
          kind: "OPENING_OFFSET", entityId: opening.id, orientation: "horizontal",
          start: { x: minU, y: opening.zBottom }, end: { x: opening.uStart, y: opening.zBottom },
          offset: 250, center: { x: (minU + opening.uStart) / 2, y: opening.zBottom + opening.heightMm / 2 }
        }));
        dimensions.push(linearDimension({
          id: `${prefix}-${opening.id}-opening-width`,
          kind: "OPENING_WIDTH", entityId: opening.id, orientation: "horizontal",
          start: { x: opening.uStart, y: opening.zBottom }, end: { x: opening.uEnd, y: opening.zBottom },
          offset: 250, center: { x: (opening.uStart + opening.uEnd) / 2, y: opening.zBottom + opening.heightMm / 2 }
        }));
        dimensions.push(linearDimension({
          id: `${prefix}-${opening.id}-opening-height`,
          kind: "OPENING_HEIGHT", entityId: opening.id, orientation: "vertical",
          start: { x: opening.uEnd, y: opening.zBottom }, end: { x: opening.uEnd, y: opening.zTop },
          offset: 150, center: { x: opening.uEnd - 100, y: (opening.zBottom + opening.zTop) / 2 }
        }));
        if (opening.sillHeightMm > EPS) {
          dimensions.push(linearDimension({
            id: `${prefix}-${opening.id}-sill-height`,
            kind: "OPENING_SILL_HEIGHT", entityId: opening.id, orientation: "vertical",
            start: { x: opening.uStart, y: source.elevation }, end: { x: opening.uStart, y: opening.zBottom },
            offset: 200, center: { x: opening.uStart + 100, y: (source.elevation + opening.zBottom) / 2 }
          }));
        }
        dimensions.push(linearDimension({
          id: `${prefix}-${opening.id}-head-height`,
          kind: "OPENING_HEAD_HEIGHT", entityId: opening.id, orientation: "vertical",
          start: { x: opening.uEnd, y: source.elevation }, end: { x: opening.uEnd, y: opening.zTop },
          offset: 250, center: { x: opening.uEnd - 100, y: (source.elevation + opening.zTop) / 2 }
        }));
      }

      const storeyUnmodeled = [];
      if (!wallBands.length) {
        storeyUnmodeled.push(`No exterior wall is modelled for ${source.name} on this facade.`);
      } else if (wallBands.every(band => band.zTop < expectedTop - EPS)) {
        storeyUnmodeled.push(`Wall height is below the ${source.name} storey height; upper zone is not modelled.`);
      }
      if (!openings.length) {
        storeyUnmodeled.push(`No openings are modelled for ${source.name} on this facade.`);
      }
      for (const span of unmodeledSpans) {
        storeyUnmodeled.push(`Horizontal span ${(span.uStart / 1000).toFixed(2)} m - ${(span.uEnd / 1000).toFixed(2)} m has no exterior wall geometry on this facade.`);
      }
      if (source.elevation > EPS) {
        storeyUnmodeled.push(`Substructure below ${levelLabel(source.elevation)} is not modelled.`);
      }

      return Object.freeze({
        storeyId: source.id,
        name: source.name,
        revision: String(revision),
        modelHash,
        elevationMm: source.elevation,
        heightMm: source.height,
        topElevationMm: expectedTop,
        wallBands: Object.freeze(wallBands),
        openings: Object.freeze(openings),
        chainSegments,
        unmodeledSpans: Object.freeze(unmodeledSpans),
        dimensions: Object.freeze(dimensions),
        levelAnnotation: Object.freeze({
          id: `${prefix}-level-${source.id}`,
          name: source.name,
          elevationMm: source.elevation,
          label: levelLabel(source.elevation),
          position: Object.freeze({ x: minU, y: source.elevation })
        }),
        unmodeled: Object.freeze(storeyUnmodeled)
      });
    });

    const projectedFaces = Object.freeze(roof.faces.map(face =>
      Object.freeze(face.map(point => {
        if (!finite(point?.x) || !finite(point?.y) || !finite(point?.z)) {
          fail("AFRICAD_DRAWING_ELEVATION_ROOF_INVALID");
        }
        return Object.freeze({ u: projectU(point), z: clean(point.z) });
      }))
    ));
    const roofZs = roof.faces.flat().map(point => point.z);
    const roofMaxZ = clean(Math.max(...roofZs));
    if (Math.abs(Math.min(...roofZs) - topElevation) > 1e-3 || roofMaxZ < topElevation - 1e-3) {
      fail("AFRICAD_DRAWING_ELEVATION_ROOF_INVALID");
    }
    const riseMm = clean(roofMaxZ - topElevation);
    const profile = roofProfile(projectedFaces, minU, maxU);
    const overallHeightMm = clean(Math.max(roofMaxZ, ...storeys.map(storey => storey.topElevationMm)));
    const midU = clean((minU + maxU) / 2);

    const facadeDimensions = [
      linearDimension({
        id: `${prefix}-width`,
        kind: "FACADE_WIDTH", entityId: definition.name, orientation: "horizontal",
        start: { x: minU, y: 0 }, end: { x: maxU, y: 0 },
        offset: 600, center: { x: midU, y: overallHeightMm / 2 }
      }),
      linearDimension({
        id: `${prefix}-overall-height`,
        kind: "OVERALL_HEIGHT", entityId: definition.name, orientation: "vertical",
        start: { x: maxU, y: 0 }, end: { x: maxU, y: overallHeightMm },
        offset: 700, center: { x: midU, y: overallHeightMm / 2 }
      })
    ];
    for (const storey of storeys) {
      for (const segment of storey.chainSegments) {
        facadeDimensions.push(linearDimension({
          id: `${prefix}-chain-${segment.id.slice(prefix.length + 1)}`,
          kind: "FACADE_CHAIN", entityId: segment.entityId ?? definition.name, orientation: "horizontal",
          start: { x: segment.uStart, y: 0 }, end: { x: segment.uEnd, y: 0 },
          offset: 350, center: { x: midU, y: overallHeightMm / 2 }
        }));
      }
    }
    const roofDimensions = [];
    if (riseMm > EPS) {
      roofDimensions.push(linearDimension({
        id: `${prefix}-roof-rise`,
        kind: "ROOF_RISE", entityId: definition.name, orientation: "vertical",
        start: { x: maxU, y: topElevation }, end: { x: maxU, y: roofMaxZ },
        offset: 400, center: { x: midU, y: (topElevation + roofMaxZ) / 2 }
      }));
    }

    const levelAnnotations = [
      ...storeys.map(storey => storey.levelAnnotation),
      Object.freeze({
        id: `${prefix}-level-roof-base`,
        name: "Roof datum",
        elevationMm: topElevation,
        label: levelLabel(topElevation),
        position: Object.freeze({ x: minU, y: topElevation })
      })
    ];
    if (riseMm > EPS) {
      levelAnnotations.push(Object.freeze({
        id: `${prefix}-level-roof-ridge`,
        name: "Roof ridge",
        elevationMm: roofMaxZ,
        label: levelLabel(roofMaxZ),
        position: Object.freeze({ x: midU, y: roofMaxZ })
      }));
    }

    if (!storeys.some(storey => storey.openings.some(opening => opening.type === "window"))) {
      unmodeled.push("No window openings are modelled on this facade.");
    }
    if (roof.type === "other") {
      unmodeled.push("Roof type is 'other'; profile is limited to the supplied 3D roof faces.");
    }
    if (riseMm <= EPS && roof.type !== "flat") {
      unmodeled.push(`Supplied ${roof.type} roof faces show no rise above ${levelLabel(topElevation)}.`);
    }

    const roofRecord = Object.freeze({
      type: roof.type,
      pitch: roof.pitch ?? null,
      baseElevationMm: topElevation,
      maxElevationMm: roofMaxZ,
      riseMm,
      faces: projectedFaces,
      profile,
      dimensions: Object.freeze(roofDimensions),
      unmodeled: Object.freeze(roof.type === "other"
        ? ["Roof type is 'other'; roof profile is not asserted beyond the supplied 3D faces."] : [])
    });

    return Object.freeze({
      facade: definition.name,
      side: definition.side,
      compassDirection,
      orientation,
      revision: String(revision),
      modelHash,
      status: "UNVERIFIED",
      uMin: minU,
      uMax: maxU,
      widthMm,
      overallHeightMm,
      siteFrame: Object.freeze({
        origin: Object.freeze({ x: clean(siteOrigin.x), y: clean(siteOrigin.y) }),
        axis: Object.freeze({ x: clean(siteAxis.x), y: clean(siteAxis.y) }),
        normal: Object.freeze({ x: clean(siteNormal.x), y: clean(siteNormal.y) })
      }),
      storeys: Object.freeze(storeys),
      roof: roofRecord,
      dimensions: Object.freeze([...facadeDimensions, ...roofDimensions, ...storeys.flatMap(storey => storey.dimensions)]),
      levelAnnotations: Object.freeze(levelAnnotations),
      unmodeled: Object.freeze(unmodeled)
    });
  });

  return Object.freeze({
    status: "DERIVED",
    revision: String(revision),
    modelHash,
    orientation,
    facadeNames: Object.freeze(FACADES.map(definition => definition.name)),
    compassBasis: "FRONT=local north, REAR=local south, LEFT=local west, RIGHT=local east; compassDirection reflects building orientation.",
    facades: Object.freeze(facades),
    unmodeled: Object.freeze([
      "Foundation, substructure, structural framing, finishes, roof overhangs and MEP elements are not modelled in the canonical building model.",
      "Elevations are UNVERIFIED projections of canonical geometry; statutory approval and professional certification are not established."
    ])
  });
}

export default createAfriCADElevations;
