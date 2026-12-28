import { assertAfriCADDrawingDocumentShape, computeAfriCADModelHash } from "./AfriCADRevisionIntegrity.js";
import { collectArchitecturalUnmodeledNotes } from "./AfriCADArchitecturalPackageRegister.js";
import {
  createPartitionQuantity,
  summarizePartitionQuantities
} from "../reporting/AfriCADReportEngine.js";

const fail = code => { throw new Error(code); };
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const round = (value, places = 4) => Number(value.toFixed(places));
const deepFreeze = value => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
};
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

// Canonical dimensions are read from the drawing document's single validated
// dimensionRecords collection; schedules never re-measure or invent geometry.
function dimensionIndex(drawingDocument) {
  const index = new Map();
  for (const record of drawingDocument.dimensionRecords ?? []) {
    if (!isObject(record) || typeof record.sourceRef !== "string" || typeof record.kind !== "string") {
      fail("AFRICAD_ARCHITECTURAL_SCHEDULES_DIMENSION_INVALID");
    }
    if (record.revision !== drawingDocument.revision || record.modelHash !== drawingDocument.modelHash) {
      fail("AFRICAD_ARCHITECTURAL_SCHEDULES_REVISION_MISMATCH");
    }
    const key = `${record.sourceRef}::${record.kind}`;
    if (!index.has(key)) index.set(key, record);
  }
  return index;
}

function canonicalDimension(index, ref, kind, fallbackMm = null) {
  const record = index.get(`${ref}::${kind}`);
  if (record) {
    if (!Number.isFinite(record.valueMm)) {
      fail("AFRICAD_ARCHITECTURAL_SCHEDULES_DIMENSION_INVALID");
    }
    return { valueMm: record.valueMm, source: "canonical-dimension", sourceRef: record.sourceRef, kind };
  }
  if (fallbackMm !== null && Number.isFinite(fallbackMm)) {
    return { valueMm: fallbackMm, source: "canonical-entity", sourceRef: ref, kind };
  }
  return { valueMm: null, source: "NOT_MODELLED", sourceRef: ref, kind };
}

function dimensionValues(index, ref, definitions) {
  const result = {};
  for (const [key, kind, fallback] of definitions) {
    result[key] = canonicalDimension(index, ref, kind, fallback);
  }
  return result;
}

function makeRow({
  scheduleId,
  index,
  elementRef,
  storeyId = null,
  storeyName = null,
  type,
  description,
  dimensions,
  quantity,
  quantityUnit,
  derived = {},
  sourceRef = elementRef,
  revision,
  modelHash,
  ...extra
}) {
  const id = `${scheduleId}-${index + 1}-${elementRef.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  return Object.freeze({
    id,
    elementRef,
    storeyId,
    storeyName,
    type,
    description,
    dimensions,
    quantity,
    quantityUnit,
    derived,
    sourceRef,
    material: null,
    revision,
    modelHash,
    status: "UNVERIFIED",
    ...extra
  });
}

function makeSchedule(id, title, rows, units, totals, revision, modelHash) {
  return Object.freeze({
    id,
    title,
    status: "UNVERIFIED",
    revision,
    modelHash,
    rowCount: rows.length,
    units,
    totals,
    rows: Object.freeze(rows)
  });
}

export function createAfriCADArchitecturalSchedules({
  model,
  drawingDocument,
  generatedAt = new Date().toISOString()
} = {}) {
  const code = "AFRICAD_ARCHITECTURAL_SCHEDULES_REVISION_MISMATCH";
  const doc = assertAfriCADDrawingDocumentShape(drawingDocument, { code });
  const revision = doc.revision;
  const modelHash = doc.modelHash;
  if (!isObject(model) || !Array.isArray(model.storeys)) fail("AFRICAD_ARCHITECTURAL_SCHEDULES_MODEL_INVALID");
  if (model.revision !== undefined && String(model.revision) !== revision) fail(code);
  if (computeAfriCADModelHash(model, revision) !== modelHash) fail(code);
  if (model.storeys.length !== doc.storeys.length ||
      model.storeys.some((storey, i) => storey.id !== doc.storeys[i].id)) fail(code);

  const index = dimensionIndex(doc);
  const modelStoreysById = new Map(model.storeys.map(storey => [storey.id, storey]));
  const schedules = {};
  const wallRef = (storeyId, wallId) => `model/storeys/${storeyId}/walls/${wallId}`;
  const openingRef = (storeyId, openingId) => `model/storeys/${storeyId}/openings/${openingId}`;
  const partitionRef = (storeyId, partitionId) => `model/storeys/${storeyId}/partitions/${partitionId}`;
  const roomRef = (storeyId, roomId) => `model/storeys/${storeyId}/rooms/${roomId}`;
  const storeyRef = storeyId => `model/storeys/${storeyId}`;

  const wallRows = { EXTERNAL: [], INTERNAL: [] };
  const doorRows = [];
  const windowRows = [];
  const partitionRows = [];
  const roomRows = [];
  const storeyRows = [];

  for (const storey of doc.storeys) {
    const sourceStorey = modelStoreysById.get(storey.id);
    const sourceWallsById = new Map((sourceStorey?.walls ?? []).map(wall => [wall.id, wall]));
    const sourceOpeningsById = new Map((sourceStorey?.openings ?? []).map(opening => [opening.id, opening]));
    const sourceRoomsById = new Map((sourceStorey?.rooms ?? []).map(room => [room.id, room]));
    const wallById = new Map(storey.walls.map(wall => [wall.id, wall]));

    for (const wall of storey.walls) {
      const ref = wallRef(storey.id, wall.id);
      const dims = dimensionValues(index, ref, [
        ["lengthMm", "WALL_LENGTH", distance(wall.start, wall.end)],
        ["thicknessMm", "WALL_THICKNESS", wall.thickness],
        ["heightMm", "WALL_HEIGHT", wall.height],
        ["positionXmm", "WALL_POSITION_X", wall.start.x],
        ["positionYmm", "WALL_POSITION_Y", wall.start.y]
      ]);
      const lengthMm = dims.lengthMm.valueMm;
      const heightMm = dims.heightMm.valueMm;
      const thicknessMm = dims.thicknessMm.valueMm;
      const derived = {
        faceAreaM2: round(lengthMm * heightMm / 1_000_000),
        volumeM3: round(lengthMm * thicknessMm * heightMm / 1_000_000_000, 6),
        openingCount: storey.openings.filter(opening => opening.wallId === wall.id).length
      };
      const row = makeRow({
        scheduleId: wall.classification === "EXTERNAL" ? "externalWalls" : "internalWalls",
        index: wallRows[wall.classification]?.length ?? 0,
        elementRef: ref,
        storeyId: storey.id,
        storeyName: storey.name,
        type: wall.classification,
        description: `${wall.classification === "EXTERNAL" ? "External" : "Internal"} wall ${wall.id}`,
        dimensions: dims,
        quantity: round(lengthMm, 2),
        quantityUnit: "mm",
        derived,
        revision,
        modelHash,
        start: wall.start,
        end: wall.end,
        sourceClassification: sourceWallsById.get(wall.id)?.classification ?? wall.classification
      });
      if (!wallRows[wall.classification]) fail("AFRICAD_ARCHITECTURAL_SCHEDULES_WALL_CLASSIFICATION_INVALID");
      wallRows[wall.classification].push(row);
    }

    for (const opening of storey.openings) {
      const ref = openingRef(storey.id, opening.id);
      const wall = wallById.get(opening.wallId);
      if (!wall) fail("AFRICAD_ARCHITECTURAL_SCHEDULES_OPENING_WALL_INVALID");
      const dims = dimensionValues(index, ref, [
        ["widthMm", "OPENING_WIDTH", opening.width],
        ["heightMm", "OPENING_HEIGHT", opening.height],
        ["sillHeightMm", "OPENING_SILL_HEIGHT", opening.sillHeight],
        ["headHeightMm", "OPENING_HEAD_HEIGHT", opening.sillHeight + opening.height],
        ["endOffsetMm", "OPENING_END_OFFSET", null]
      ]);
      const source = sourceOpeningsById.get(opening.id) ?? {};
      const widthMm = dims.widthMm.valueMm;
      const heightMm = dims.heightMm.valueMm;
      const row = makeRow({
        scheduleId: opening.type === "door" ? "doors" : "windows",
        index: (opening.type === "door" ? doorRows : windowRows).length,
        elementRef: ref,
        storeyId: storey.id,
        storeyName: storey.name,
        type: opening.type,
        description: `${opening.type === "door" ? "Door" : "Window"} ${opening.id}`,
        dimensions: dims,
        quantity: round(widthMm, 2),
        quantityUnit: "mm",
        derived: {
          openingAreaM2: round(widthMm * heightMm / 1_000_000),
          wallClassification: wall.classification,
          glazedAreaMm2: source.glazedAreaMm2 ?? null,
          openableAreaMm2: source.openableAreaMm2 ?? null,
          opensTo: source.opensTo ?? null,
          clearWidthMm: source.clearWidthMm ?? null,
          clearHeightMm: source.clearHeightMm ?? null,
          servesRoomIds: source.servesRoomIds ?? null
        },
        revision,
        modelHash,
        wallId: opening.wallId,
        wallRef: wallRef(storey.id, wall.id),
        frameType: null,
        hardware: null
      });
      if (opening.type === "door") doorRows.push(row);
      else if (opening.type === "window") windowRows.push(row);
      else fail("AFRICAD_ARCHITECTURAL_SCHEDULES_OPENING_TYPE_INVALID");
    }

    for (const partition of storey.partitions) {
      const ref = partitionRef(storey.id, partition.id);
      const dims = dimensionValues(index, ref, [
        ["lengthMm", "PARTITION_LENGTH", partition.lengthMm],
        ["thicknessMm", "PARTITION_THICKNESS", partition.thickness],
        ["heightMm", "PARTITION_HEIGHT", partition.height],
        ["positionXmm", "PARTITION_POSITION_X", null],
        ["positionYmm", "PARTITION_POSITION_Y", null]
      ]);
      const quantities = createPartitionQuantity({
        ...partition,
        length: dims.lengthMm.valueMm,
        height: dims.heightMm.valueMm
      });
      partitionRows.push(makeRow({
        scheduleId: "partitions",
        index: partitionRows.length,
        elementRef: ref,
        storeyId: storey.id,
        storeyName: storey.name,
        type: partition.type,
        description: `${partition.type} ${partition.id}`,
        dimensions: dims,
        quantity: quantities.singleFaceAreaM2,
        quantityUnit: "m2",
        derived: {
          lengthMm: quantities.lengthMm,
          thicknessMm: quantities.thicknessMm,
          heightMm: quantities.heightMm,
          singleFaceAreaM2: quantities.singleFaceAreaM2,
          bothFacesAreaM2: quantities.bothFacesAreaM2,
          volumeM3: quantities.volumeM3,
          roomA: partition.roomA,
          roomB: partition.roomB
        },
        revision,
        modelHash,
        material: partition.material ?? null
      }));
    }

    for (const room of storey.rooms) {
      const ref = roomRef(storey.id, room.id);
      const source = sourceRoomsById.get(room.id) ?? {};
      const dims = dimensionValues(index, ref, [
        ["widthMm", "ROOM_WIDTH", source.width ?? null],
        ["depthMm", "ROOM_DEPTH", source.depth ?? null],
        ["areaMm2", "ROOM_AREA", null],
        ["ceilingHeightMm", "ROOM_CEILING_HEIGHT", source.ceilingHeightMm ?? null]
      ]);
      const areaMm2 = dims.areaMm2.valueMm;
      roomRows.push(makeRow({
        scheduleId: "rooms",
        index: roomRows.length,
        elementRef: ref,
        storeyId: storey.id,
        storeyName: storey.name,
        type: source.type ?? source.role ?? source.occupancyUse ?? "NOT_SPECIFIED",
        description: room.name || room.id,
        dimensions: dims,
        quantity: areaMm2 === null ? null : round(areaMm2 / 1_000_000),
        quantityUnit: "m2",
        derived: {
          xMm: source.x ?? null,
          yMm: source.y ?? null,
          occupancyUse: source.occupancyUse ?? null,
          ceilingHeightMm: source.ceilingHeightMm ?? null
        },
        revision,
        modelHash,
        name: room.name || room.id
      }));
    }

    const ref = storeyRef(storey.id);
    const dims = dimensionValues(index, ref, [
      ["elevationMm", "STOREY_ELEVATION", storey.elevation],
      ["heightMm", "STOREY_HEIGHT", storey.height],
      ["clearPassageWidthMm", "CLEAR_PASSAGE_WIDTH", storey.clearPassageWidthMm ?? null]
    ]);
    const roomFloorAreaM2 = round(roomRows
      .filter(row => row.storeyId === storey.id && row.quantityUnit === "m2")
      .reduce((sum, row) => sum + (row.quantity ?? 0), 0));
    storeyRows.push(makeRow({
      scheduleId: "storeys",
      index: storeyRows.length,
      elementRef: ref,
      storeyId: storey.id,
      storeyName: storey.name,
      type: "STOREY",
      description: storey.name,
      dimensions: dims,
      quantity: dims.heightMm.valueMm,
      quantityUnit: "mm",
      derived: {
        roomCount: storey.rooms.length,
        externalWallCount: storey.walls.filter(wall => wall.classification === "EXTERNAL").length,
        internalWallCount: storey.walls.filter(wall => wall.classification === "INTERNAL").length,
        doorCount: storey.openings.filter(opening => opening.type === "door").length,
        windowCount: storey.openings.filter(opening => opening.type === "window").length,
        partitionCount: storey.partitions.length,
        roomFloorAreaM2,
        livingDiningArrangement: storey.livingDiningArrangement ?? sourceStorey?.livingDiningArrangement ?? null
      },
      revision,
      modelHash
    }));
  }

  const componentRows = [];
  const addComponent = ({ elementRef, type, description, dimensions, quantity, quantityUnit, derived = {}, ...extra }) => {
    componentRows.push(makeRow({
      scheduleId: "components",
      index: componentRows.length,
      elementRef,
      type,
      description,
      dimensions,
      quantity,
      quantityUnit,
      derived,
      revision,
      modelHash,
      ...extra
    }));
  };

  const buildingDims = dimensionValues(index, "model/building", [
    ["widthMm", "BUILDING_WIDTH", model.building?.width ?? null],
    ["depthMm", "BUILDING_DEPTH", model.building?.depth ?? null],
    ["originOffsetXmm", "BUILDING_ORIGIN_OFFSET_X", model.building?.origin?.x ?? null],
    ["originOffsetYmm", "BUILDING_ORIGIN_OFFSET_Y", model.building?.origin?.y ?? null]
  ]);
  addComponent({
    elementRef: "model/building",
    type: "BUILDING",
    description: "Building footprint",
    dimensions: buildingDims,
    quantity: round(
      buildingDims.widthMm.valueMm * buildingDims.depthMm.valueMm / 1_000_000
    ),
    quantityUnit: "m2",
    derived: { orientationDeg: model.building?.orientation ?? 0, footprintPoints: doc.building?.footprint?.length ?? null }
  });

  const siteDims = dimensionValues(index, "model/site", [
    ["widthMm", "SITE_WIDTH", model.site?.width ?? null],
    ["depthMm", "SITE_DEPTH", model.site?.depth ?? null]
  ]);
  addComponent({
    elementRef: "model/site",
    type: "SITE",
    description: "Canonical site boundary",
    dimensions: siteDims,
    quantity: round(siteDims.widthMm.valueMm * siteDims.depthMm.valueMm / 1_000_000),
    quantityUnit: "m2"
  });

  if (model.building?.entrance) {
    addComponent({
      elementRef: "model/building/entrance",
      type: "BUILDING_ENTRANCE",
      description: `Building entrance (${model.building.entrance.side})`,
      dimensions: { widthMm: { valueMm: model.building.entrance.widthMm, source: "canonical-model", sourceRef: "model/building/entrance", kind: "ENTRANCE_WIDTH" } },
      quantity: model.building.entrance.widthMm,
      quantityUnit: "mm",
      derived: { side: model.building.entrance.side, start: model.building.entrance.start, end: model.building.entrance.end }
    });
  }

  const roof = model.roof;
  if (roof) {
    addComponent({
      elementRef: "model/roof",
      type: "ROOF",
      description: `Roof (${roof.type})`,
      dimensions: {
        topElevationMm: { valueMm: doc.topElevation ?? null, source: "canonical-drawing", sourceRef: "model/roof", kind: "TOP_ELEVATION" }
      },
      quantity: doc.roof?.faces?.length ?? 0,
      quantityUnit: "count",
      derived: { roofType: roof.type, pitchDeg: roof.pitch ?? null, faceCount: doc.roof?.faces?.length ?? 0 }
    });
  }

  for (const section of model.sections ?? []) {
    const cutLengthMm = distance(section.cut.start, section.cut.end);
    addComponent({
      elementRef: `model/sections/${section.id}`,
      type: "SECTION_CUT",
      description: `${section.name} (${section.viewDirection})`,
      dimensions: {
        cutLengthMm: { valueMm: round(cutLengthMm, 2), source: "canonical-model", sourceRef: `model/sections/${section.id}`, kind: "SECTION_CUT_LENGTH" }
      },
      quantity: round(cutLengthMm, 2),
      quantityUnit: "mm",
      derived: {
        storeyId: section.storeyId,
        viewDirection: section.viewDirection,
        provenance: section.provenance ?? null
      },
      storeyId: section.storeyId,
      storeyName: modelStoreysById.get(section.storeyId)?.name ?? null
    });
  }

  const wallTotals = rows => ({
    rowCount: rows.length,
    totalLengthMm: round(rows.reduce((sum, row) => sum + row.quantity, 0), 2),
    totalFaceAreaM2: round(rows.reduce((sum, row) => sum + row.derived.faceAreaM2, 0))
  });
  const openingTotals = rows => ({
    rowCount: rows.length,
    totalWidthMm: round(rows.reduce((sum, row) => sum + row.quantity, 0), 2),
    totalOpeningAreaM2: round(rows.reduce((sum, row) => sum + row.derived.openingAreaM2, 0))
  });

  schedules.externalWalls = makeSchedule(
    "externalWalls", "External wall schedule", wallRows.EXTERNAL,
    { length: "mm", area: "m2", volume: "m3", count: "count" }, wallTotals(wallRows.EXTERNAL),
    revision, modelHash
  );
  schedules.internalWalls = makeSchedule(
    "internalWalls", "Internal wall schedule", wallRows.INTERNAL,
    { length: "mm", area: "m2", volume: "m3", count: "count" }, wallTotals(wallRows.INTERNAL),
    revision, modelHash
  );
  schedules.doors = makeSchedule(
    "doors", "Door schedule", doorRows,
    { width: "mm", height: "mm", area: "m2", count: "count" }, openingTotals(doorRows),
    revision, modelHash
  );
  schedules.windows = makeSchedule(
    "windows", "Window schedule", windowRows,
    { width: "mm", height: "mm", area: "m2", count: "count" }, openingTotals(windowRows),
    revision, modelHash
  );
  const partitionQuantities = partitionRows.map(row => ({
    id: row.elementRef.split("/").pop(),
    length: row.derived.lengthMm,
    thickness: row.derived.thicknessMm,
    height: row.derived.heightMm,
    singleFaceAreaM2: row.derived.singleFaceAreaM2,
    bothFacesAreaM2: row.derived.bothFacesAreaM2,
    volumeM3: row.derived.volumeM3
  }));
  schedules.partitions = makeSchedule(
    "partitions", "Partition schedule and quantity take-off", partitionRows,
    { length: "mm", thickness: "mm", height: "mm", singleFaceArea: "m2", bothFacesArea: "m2", volume: "m3" },
    {
      rowCount: partitionRows.length,
      ...summarizePartitionQuantities(partitionQuantities)
    },
    revision, modelHash
  );
  schedules.rooms = makeSchedule(
    "rooms", "Room schedule", roomRows,
    { width: "mm", depth: "mm", area: "m2" },
    {
      rowCount: roomRows.length,
      totalFloorAreaM2: round(roomRows.reduce((sum, row) => sum + (row.quantity ?? 0), 0))
    },
    revision, modelHash
  );
  schedules.storeys = makeSchedule(
    "storeys", "Storey schedule", storeyRows,
    { elevation: "mm", height: "mm", area: "m2", count: "count" },
    {
      rowCount: storeyRows.length,
      totalRoomFloorAreaM2: round(storeyRows.reduce((sum, row) => sum + row.derived.roomFloorAreaM2, 0))
    },
    revision, modelHash
  );
  schedules.components = makeSchedule(
    "components", "Other modelled architectural components", componentRows,
    { length: "mm", area: "m2", count: "count" },
    { rowCount: componentRows.length },
    revision, modelHash
  );

  const unmodeled = [
    ...collectArchitecturalUnmodeledNotes(doc),
    "Door and window frame profiles, hardware, glazing specifications, materials and finishes are not modelled.",
    "Wall and partition material, finish and fire-rating specifications are not modelled unless explicitly supplied.",
    "Roof covering, insulation, drainage details and overhang dimensions are not modelled beyond canonical roof faces.",
    "All quantities are UNVERIFIED concept-stage take-offs derived from canonical model geometry and dimension records; no rates, costs, structural or MEP quantities are included."
  ];

  return deepFreeze({
    schemaVersion: 1,
    packageType: "AFRICAD_ARCHITECTURAL_SCHEDULES",
    generatedAt,
    projectId: doc.projectId,
    projectName: doc.projectName,
    status: "UNVERIFIED",
    revision,
    modelRevision: revision,
    modelHash,
    units: "mm",
    scheduleIds: Object.freeze(Object.keys(schedules)),
    schedules: Object.freeze(schedules),
    unmodeled: Object.freeze([...new Set(unmodeled)]),
    limitations: Object.freeze([
      "UNVERIFIED conceptual schedules: no statutory approval, code compliance or professional certification is established.",
      "Missing or unmodelled dimensions are recorded as NOT_MODELLED rather than inferred.",
      "3D floor-plan and 3D section sheets are not generated; no 3D section geometry is fabricated."
    ])
  });
}

export default createAfriCADArchitecturalSchedules;
