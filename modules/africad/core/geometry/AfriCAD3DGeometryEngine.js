import { transformAfriCADLocalPointToSite } from "../coordinates/AfriCADCoordinateTransform.js";

const fail = code => { throw new Error(code); };
const finite = Number.isFinite;
const clean = n => { const rounded = Math.round(n); if (Math.abs(n - rounded) < 1e-9) return rounded; return Math.abs(n) < 1e-9 ? 0 : n; };

function transform(x, y, z, building, elevation = 0) {
  const angle = ((building.orientation % 360) + 360) % 360;
  const r = angle * Math.PI / 180;
  const transformed = transformAfriCADLocalPointToSite(
    { x, y }, building, Math.cos(r), Math.sin(r)
  );
  return {
    x: clean(transformed.x),
    y: clean(transformed.y),
    z: clean(elevation + z)
  };
}

function surface(points, building, elevation) {
  return points.map(p => transform(p.x, p.y, p.z, building, elevation));
}

function makeBox(start, end, thickness, z0, z1, building, elevation) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length <= 0) fail("AFRICAD_3D_WALL_LENGTH_INVALID");

  const nx = -dy / length * thickness / 2;
  const ny = dx / length * thickness / 2;

  const local = [
    { x: start.x + nx, y: start.y + ny, z: z0 },
    { x: end.x + nx, y: end.y + ny, z: z0 },
    { x: end.x - nx, y: end.y - ny, z: z0 },
    { x: start.x - nx, y: start.y - ny, z: z0 },
    { x: start.x + nx, y: start.y + ny, z: z1 },
    { x: end.x + nx, y: end.y + ny, z: z1 },
    { x: end.x - nx, y: end.y - ny, z: z1 },
    { x: start.x - nx, y: start.y - ny, z: z1 }
  ];

  return {
    vertices: local.map(p => transform(p.x, p.y, p.z, building, elevation)),
    faces: [
      [0, 3, 2, 1], [4, 5, 6, 7],
      [0, 1, 5, 4], [1, 2, 6, 5],
      [2, 3, 7, 6], [3, 0, 4, 7]
    ]
  };
}

function wallSolids(wall, openings, building, elevation) {
  const length = Math.hypot(
    wall.end.x - wall.start.x,
    wall.end.y - wall.start.y
  );

  const cuts = [0, length];
  for (const opening of openings) {
    cuts.push(opening.offset, opening.offset + opening.width);
  }

  const positions = [...new Set(cuts)].sort((a, b) => a - b);
  const solids = [];

  for (let i = 0; i < positions.length - 1; i++) {
    const from = positions[i];
    const to = positions[i + 1];
    if (to - from < 1e-8) continue;

    const midpoint = (from + to) / 2;
    const active = openings
      .filter(o => midpoint > o.offset - 1e-8 &&
                   midpoint < o.offset + o.width + 1e-8)
      .map(o => ({
        bottom: o.sillHeight,
        top: o.sillHeight + o.height
      }))
      .sort((a, b) => a.bottom - b.bottom);

    const holes = [];
    for (const hole of active) {
      const last = holes[holes.length - 1];
      if (last && hole.bottom <= last.top) {
        last.top = Math.max(last.top, hole.top);
      } else {
        holes.push({ ...hole });
      }
    }

    const bands = [];
    let cursor = 0;
    for (const hole of holes) {
      if (hole.bottom > cursor) bands.push([cursor, hole.bottom]);
      cursor = Math.max(cursor, hole.top);
    }
    if (cursor < wall.height) bands.push([cursor, wall.height]);

    const pointAt = distance => ({
      x: wall.start.x + (wall.end.x - wall.start.x) * distance / length,
      y: wall.start.y + (wall.end.y - wall.start.y) * distance / length
    });

    for (const [bottom, top] of bands) {
      if (top <= bottom) continue;
      solids.push({
        wallId: wall.id,
        from,
        to,
        bottom,
        top,
        mesh: makeBox(
          pointAt(from), pointAt(to), wall.thickness,
          bottom, top, building, elevation
        )
      });
    }
  }

  return solids;
}

function openingGeometry(opening, wall, building, elevation) {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy);
  if (length <= 0) fail("AFRICAD_3D_WALL_LENGTH_INVALID");
  const from = opening.offset;
  const to = opening.offset + opening.width;
  if (!finite(from) || !finite(to) || from < -1e-8 || to > length + 1e-8 || to - from <= 1e-8) {
    fail("AFRICAD_3D_OPENING_INVALID");
  }
  if (!finite(opening.sillHeight) || !finite(opening.height) || opening.sillHeight < 0 || opening.height <= 0 ||
      opening.sillHeight + opening.height > wall.height + 1e-8) {
    fail("AFRICAD_3D_OPENING_INVALID");
  }
  const pointAt = distance => ({
    x: wall.start.x + dx * distance / length,
    y: wall.start.y + dy * distance / length
  });
  const bottom = opening.sillHeight;
  const top = opening.sillHeight + opening.height;
  // Thin panel centered on the wall, derived from canonical opening dimensions.
  const panelThickness = Math.max(20, Math.min(wall.thickness, 60));
  return {
    id: opening.id,
    type: opening.type,
    wallId: wall.id,
    width: opening.width,
    height: opening.height,
    sillHeight: opening.sillHeight,
    offset: opening.offset,
    start: transform(pointAt(from).x, pointAt(from).y, 0, building, elevation),
    end: transform(pointAt(to).x, pointAt(to).y, 0, building, elevation),
    bottomZ: clean(elevation + bottom),
    topZ: clean(elevation + top),
    panel: makeBox(pointAt(from), pointAt(to), panelThickness, bottom, top, building, elevation)
  };
}

function roofGeometry(model, building, topElevation) {
  const { width, depth } = building;
  const type = model.roof.type;
  const pitch = model.roof.pitch;
  const base = (x, y) => ({ x, y, z: 0 });
  let faces = [];

  if (type === "flat" || type === "other") {
    faces = [[
      base(0, 0), base(width, 0),
      base(width, depth), base(0, depth)
    ]];
  } else {
    if (!finite(pitch) || pitch <= 0 || pitch >= 90) {
      fail("AFRICAD_3D_ROOF_PITCH_INVALID");
    }

    const rise = depth / 2 * Math.tan(pitch * Math.PI / 180);

    if (type === "gable") {
      const e1 = base(0, 0), e2 = base(width, 0);
      const e3 = base(width, depth), e4 = base(0, depth);
      const r1 = { x: 0, y: depth / 2, z: rise };
      const r2 = { x: width, y: depth / 2, z: rise };
      faces = [
        [e1, e2, r2, r1],
        [r1, r2, e3, e4],
        [e1, e4, r1],
        [e2, r2, e3]
      ];
    } else if (type === "mono-pitch") {
      faces = [[
        base(0, 0), base(width, 0),
        { x: width, y: depth, z: rise },
        { x: 0, y: depth, z: rise }
      ]];
    } else if (type === "hip") {
      if (width >= depth) {
        const a = depth / 2;
        const b = width - a;
        const ridge1 = { x: a, y: depth / 2, z: rise };
        const ridge2 = { x: b, y: depth / 2, z: rise };
        const p1 = base(0, 0), p2 = base(width, 0);
        const p3 = base(width, depth), p4 = base(0, depth);
        faces = [
          [p1, p2, ridge2, ridge1],
          [ridge1, ridge2, p3, p4],
          [p1, p4, ridge1],
          [p2, ridge2, p3]
        ];
      } else {
        const a = width / 2;
        const b = depth - a;
        const ridge1 = { x: width / 2, y: a, z: rise };
        const ridge2 = { x: width / 2, y: b, z: rise };
        const p1 = base(0, 0), p2 = base(width, 0);
        const p3 = base(width, depth), p4 = base(0, depth);
        faces = [
          [p1, p2, ridge1],
          [p2, p3, ridge2, ridge1],
          [ridge1, ridge2, p4, p1],
          [p4, ridge2, p3]
        ];
      }
    }
  }

  return {
    type,
    pitch,
    faces: faces.map(face => surface(face, building, topElevation))
  };
}

export function createAfriCAD3DGeometryEngine() {
  return {
    generate(model = {}) {
      if (
        !model || typeof model !== "object" ||
        !model.building || !model.site ||
        !Array.isArray(model.storeys) || !model.storeys.length ||
        !model.building.origin ||
        !finite(model.building.width) ||
        !finite(model.building.depth) ||
        !finite(model.building.origin.x) ||
        !finite(model.building.origin.y) ||
        !finite(model.building.orientation) ||
        !finite(model.site.width) ||
        !finite(model.site.depth)
      ) fail("AFRICAD_3D_MODEL_INVALID");

      const building = model.building;
      const footprint = surface([
        { x: 0, y: 0, z: 0 },
        { x: building.width, y: 0, z: 0 },
        { x: building.width, y: building.depth, z: 0 },
        { x: 0, y: building.depth, z: 0 }
      ], building, 0);

      const storeys = model.storeys.map(storey => {
        if (
          !storey || !Array.isArray(storey.walls) ||
          !Array.isArray(storey.openings) ||
          !finite(storey.elevation) || !finite(storey.height)
        ) fail("AFRICAD_3D_STOREY_INVALID");

        const walls = storey.walls.map(wall => {
          const openings = storey.openings.filter(
            opening => opening.wallId === wall.id
          );
          return {
            id: wall.id,
            thickness: wall.thickness,
            height: wall.height,
            solids: wallSolids(
              wall, openings, building, storey.elevation
            )
          };
        });

        const openings = storey.openings.map(opening => {
          const wall = storey.walls.find(w => w.id === opening.wallId);
          if (!wall) fail("AFRICAD_3D_OPENING_WALL_INVALID");
          return openingGeometry(opening, wall, building, storey.elevation);
        });

        const partitions = (storey.partitions ?? []).map(partition => ({
          id: partition.id, type: partition.type,
          roomA: partition.roomA, roomB: partition.roomB,
          thickness: partition.thickness, height: partition.height,
          ...(partition.material == null ? {} : { material: partition.material }),
          solid: makeBox(
            partition.start, partition.end, partition.thickness,
            0, partition.height, building, storey.elevation
          )
        }));
        const floor = surface([
          { x: 0, y: 0, z: 0 },
          { x: building.width, y: 0, z: 0 },
          { x: building.width, y: building.depth, z: 0 },
          { x: 0, y: building.depth, z: 0 }
        ], building, storey.elevation);

        const ceiling = surface([
          { x: 0, y: 0, z: storey.height },
          { x: building.width, y: 0, z: storey.height },
          { x: building.width, y: building.depth, z: storey.height },
          { x: 0, y: building.depth, z: storey.height }
        ], building, storey.elevation);

        return {
          id: storey.id,
          name: storey.name,
          elevation: storey.elevation,
          height: storey.height,
          floor,
          ceiling,
          walls,
          openings,
          livingDiningArrangement: storey.livingDiningArrangement ?? "OPEN_PLAN",
          clearPassageWidthMm: storey.clearPassageWidthMm ?? 1200,
          partitions
        };
      });

      const topElevation = Math.max(
        ...model.storeys.map(s => s.elevation + s.height)
      );

      const roof = roofGeometry(model, building, topElevation);

      return {
        schemaVersion: 1,
        units: "mm",
        projectId: model.project?.id ?? null,
        building: {
          footprint,
          entrance: building.entrance == null ? null : {
            side: building.entrance.side,
            start: transform(building.entrance.start.x, building.entrance.start.y, 0, building),
            end: transform(building.entrance.end.x, building.entrance.end.y, 0, building),
            widthMm: building.entrance.widthMm
          }
        },
        storeys,
        roof,
        topElevation
      };
    }
  };
}

export default createAfriCAD3DGeometryEngine;
