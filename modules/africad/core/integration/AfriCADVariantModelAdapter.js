import { createAfriCADBuildingModel } from "../model/AfriCADBuildingModel.js";
import { createAfriCADEntranceGeometry } from "../coordinates/AfriCADEntranceGeometry.js";

const fail = code => { throw new Error(code); };
const createPartitions = (specification, variant) => {
  const arrangement = specification.livingDiningArrangement ?? "OPEN_PLAN";
  if (arrangement === "OPEN_PLAN") return [];
  const templates = specification.partitions ?? [];
  if (templates.length !== 1) {
    fail("AFRICAD_VARIANT_ADAPTER_PARTITION_TEMPLATE_COUNT_INVALID");
  }
  const roomById = new Map(variant.rooms.map(room => [room.id, room]));
  const matches = (variant.adjacency ?? []).filter(item => {
    const a = roomById.get(item.roomA);
    const b = roomById.get(item.roomB);
    return a && b &&
      ((a.type === "livingRoom" && b.type === "diningRoom") ||
       (a.type === "diningRoom" && b.type === "livingRoom"));
  });
  if (matches.length !== 1) {
    fail("AFRICAD_VARIANT_ADAPTER_LIVING_DINING_ADJACENCY_INVALID");
  }
  const adjacency = matches[0];
  const start = adjacency.boundary?.start;
  const end = adjacency.boundary?.end;
  if (!start || !end ||
      ![start.x, start.y, end.x, end.y].every(Number.isFinite)) {
    fail("AFRICAD_VARIANT_ADAPTER_LIVING_DINING_BOUNDARY_INVALID");
  }
  const dx = Math.abs(end.x - start.x);
  const dy = Math.abs(end.y - start.y);
  const axis = dx <= 1e-8 && dy > 1e-8 ? "y" :
    dy <= 1e-8 && dx > 1e-8 ? "x" : null;
  if (!axis) fail("AFRICAD_VARIANT_ADAPTER_LIVING_DINING_BOUNDARY_INVALID");
  const passage = specification.clearPassageWidthMm ?? 1200;
  const length = axis === "x" ? dx : dy;
  if (!Number.isFinite(passage) || passage <= 0 || length <= passage) {
    fail("AFRICAD_VARIANT_ADAPTER_PARTITION_PASSAGE_INVALID");
  }
  const partitionEnd = { ...end, [axis]: end[axis] - passage };
  const template = templates[0];
  return [{
    id: template.id,
    type: template.type,
    roomA: adjacency.roomA,
    roomB: adjacency.roomB,
    start: { ...start },
    end: partitionEnd,
    thickness: template.thickness,
    height: template.height,
    ...(template.material == null ? {} : { material: template.material })
  }];
};

const createWalls = (building, variant, profile) => {
  const walls = [
    { id: "perimeter-north", classification: "EXTERNAL", start: { x: 0, y: 0 }, end: { x: building.width, y: 0 }, thickness: profile.exteriorWallThicknessMm },
    { id: "perimeter-east", classification: "EXTERNAL", start: { x: building.width, y: 0 }, end: { x: building.width, y: building.depth }, thickness: profile.exteriorWallThicknessMm },
    { id: "perimeter-south", classification: "EXTERNAL", start: { x: 0, y: building.depth }, end: { x: building.width, y: building.depth }, thickness: profile.exteriorWallThicknessMm },
    { id: "perimeter-west", classification: "EXTERNAL", start: { x: 0, y: 0 }, end: { x: 0, y: building.depth }, thickness: profile.exteriorWallThicknessMm }
  ];
  const seen = new Set();
  for (const item of variant.adjacency ?? []) {
    const pair = [item.roomA, item.roomB].sort();
    if (pair.some(id => typeof id !== "string") || !item.boundary?.start || !item.boundary?.end) {
      fail("AFRICAD_VARIANT_ADAPTER_ADJACENCY_INVALID");
    }
    if (pair.some(id => id.startsWith("livingRoom-")) && pair.some(id => id.startsWith("diningRoom-"))) continue;
    const key = `${pair[0]}|${pair[1]}|${item.boundary.start.x},${item.boundary.start.y}|${item.boundary.end.x},${item.boundary.end.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    walls.push({
      id: `room-boundary-${walls.length + 1}`,
      classification: "INTERNAL",
      start: { ...item.boundary.start },
      end: { ...item.boundary.end },
      thickness: profile.internalWallThicknessMm
    });
  }
  return walls.map(wall => ({ ...wall, height: profile.storeyHeightMm }));
};


export function createAfriCADVariantModelAdapter({
  modelFactory = createAfriCADBuildingModel
} = {}) {
  if (typeof modelFactory !== "function") {
    fail("AFRICAD_VARIANT_ADAPTER_MODEL_FACTORY_INVALID");
  }

  function convert(specification, variant, options = {}) {
    if (!specification || typeof specification !== "object" ||
        !specification.site || !specification.building) {
      fail("AFRICAD_VARIANT_ADAPTER_SPECIFICATION_INVALID");
    }

    if (!variant || typeof variant !== "object" ||
        !variant.variantId || variant.validation?.valid !== true ||
        !Array.isArray(variant.rooms) || !variant.rooms.length) {
      fail("AFRICAD_VARIANT_ADAPTER_VARIANT_INVALID");
    }

    const profile = specification.constructionProfile ?? { exteriorWallThicknessMm: 225, internalWallThicknessMm: 150, storeyHeightMm: 3000, entranceDoorHeightMm: 2100 };
    const height = options.storeyHeight ?? profile.storeyHeightMm;
    const elevation = options.elevation ?? 0;

    if (!Number.isFinite(height) || height <= 0 ||
        !Number.isFinite(elevation) || elevation < 0) {
      fail("AFRICAD_VARIANT_ADAPTER_STOREY_DIMENSIONS_INVALID");
    }

    const rooms = variant.rooms.map(room => ({
      id: room.id,
      name: room.name,
      type: room.type,
      ...(room.role == null ? {} : { role: room.role }),
      x: room.x,
      y: room.y,
      width: room.width,
      depth: room.depth
    }));

    const sections = options.sections ?? specification.sections;

    const model = modelFactory({
      project: {
        id: specification.project?.id || "africad-project",
        name: specification.project?.name || "Untitled Building",
        ...(specification.project?.clientName == null ? {} : { clientName: specification.project.clientName }),
        ...(specification.jurisdiction == null ? {} : { jurisdiction: specification.jurisdiction })
      },
      site: {
        width: specification.site.width,
        depth: specification.site.depth
      },
      building: {
        width: variant.building.width,
        depth: variant.building.depth,
        origin: {
          x: specification.building.origin?.x ?? 0,
          y: specification.building.origin?.y ?? 0
        },
        orientation: specification.building.orientation ?? 0,
        entrance: specification.entrance == null
          ? null
          : createAfriCADEntranceGeometry(variant.building, specification.entrance)
      },
      storeys: [{
        id: "ground",
        name: "Ground Floor",
        elevation,
        height,
        rooms,
        walls: createWalls(variant.building, variant, { ...profile, storeyHeightMm: height }),
        livingDiningArrangement: specification.livingDiningArrangement ?? "OPEN_PLAN",
        clearPassageWidthMm: specification.clearPassageWidthMm ?? 1200,
        partitions: createPartitions(specification, variant),
        openings: specification.entrance ? [{
          id: "main-entrance-door",
          type: "door",
          wallId: `perimeter-${specification.entrance.side}`,
          offset: specification.entrance.offsetMm,
          width: specification.entrance.widthMm,
          height: profile.entranceDoorHeightMm,
          sillHeight: 0
        }] : []
      }],
      roof: options.roof ?? { type: "flat" },
      ...(sections == null ? {} : { sections })
    });

    return {
      schemaVersion: 1,
      variantId: variant.variantId,
      variantSeed: variant.seed,
      variantRank: variant.rank ?? null,
      model
    };
  }

  return Object.freeze({ convert });
}

export default createAfriCADVariantModelAdapter;
