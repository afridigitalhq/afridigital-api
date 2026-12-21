const fail = code => { throw new Error(code); };
const finite = value => Number.isFinite(value);
const clean = value => Math.abs(value) < 1e-8 ? 0 : value;
const fmt = value => {
  if (!finite(value)) fail("AFRICAD_DXF_COORDINATE_INVALID");
  return String(Number(clean(value).toFixed(4)));
};
const safeText = value => String(value ?? "")
  .replace(/[\r\n\t]/g, " ")
  .replace(/[^\x20-\x7E]/g, "?")
  .replace(/[\\{}]/g, " ");

const LAYERS = [
  ["0", 7],
  ["A-SITE", 8],
  ["A-FOOTPRINT", 7],
  ["A-WALL", 7],
  ["A-PARTITION", 6],
  ["A-ROOM", 9],
  ["A-DOOR", 3],
  ["A-WINDOW", 4],
  ["A-DIMS", 6],
  ["A-ANNOTATION", 7]
];

function pair(code, value) {
  return `${code}\n${value}\n`;
}

function line(a, b, layer) {
  return pair(0, "LINE") +
    pair(8, layer) +
    pair(10, fmt(a.x)) +
    pair(20, fmt(a.y)) +
    pair(30, "0") +
    pair(11, fmt(b.x)) +
    pair(21, fmt(b.y)) +
    pair(31, "0");
}

function polyline(points, layer, closed = true) {
  if (!Array.isArray(points) || points.length < 2) {
    fail("AFRICAD_DXF_POLYLINE_INVALID");
  }
  let output = pair(0, "LWPOLYLINE") +
    pair(8, layer) +
    pair(90, points.length) +
    pair(70, closed ? 1 : 0);
  for (const point of points) {
    output += pair(10, fmt(point.x)) + pair(20, fmt(point.y));
  }
  return output;
}

function text(value, position, height, layer, rotation = 0) {
  return pair(0, "TEXT") +
    pair(8, layer) +
    pair(10, fmt(position.x)) +
    pair(20, fmt(position.y)) +
    pair(30, "0") +
    pair(40, fmt(height)) +
    pair(1, safeText(value)) +
    pair(50, fmt(rotation));
}

function arc(center, radius, start, end, layer) {
  return pair(0, "ARC") +
    pair(8, layer) +
    pair(10, fmt(center.x)) +
    pair(20, fmt(center.y)) +
    pair(30, "0") +
    pair(40, fmt(radius)) +
    pair(50, fmt(start)) +
    pair(51, fmt(end));
}

function addWallSegments(wall, openings, output) {
  const a = wall.start;
  const b = wall.end;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (!finite(length) || length <= 0) fail("AFRICAD_DXF_WALL_ZERO_LENGTH");

  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const half = wall.thickness / 2;

  if (!finite(half) || half <= 0) fail("AFRICAD_DXF_WALL_THICKNESS_INVALID");

  const intervals = openings
    .filter(item => item.wallId === wall.id)
    .map(item => {
      const start = (item.start.x - a.x) * ux + (item.start.y - a.y) * uy;
      const end = (item.end.x - a.x) * ux + (item.end.y - a.y) * uy;
      return {
        start: Math.max(0, Math.min(start, end)),
        end: Math.min(length, Math.max(start, end))
      };
    })
    .sort((left, right) => left.start - right.start);

  let cursor = 0;
  const segments = [];
  for (const interval of intervals) {
    if (interval.start < cursor - 1e-7) {
      fail("AFRICAD_DXF_OPENINGS_OVERLAP");
    }
    if (interval.start > cursor + 1e-7) {
      segments.push([cursor, interval.start]);
    }
    cursor = Math.max(cursor, interval.end);
  }
  if (cursor < length - 1e-7) segments.push([cursor, length]);

  const pointAt = (distance, offset) => ({
    x: a.x + ux * distance + nx * offset,
    y: a.y + uy * distance + ny * offset
  });

  for (const [from, to] of segments) {
    const startLeft = pointAt(from, half);
    const endLeft = pointAt(to, half);
    const startRight = pointAt(from, -half);
    const endRight = pointAt(to, -half);
    output.push(line(startLeft, endLeft, "A-WALL"));
    output.push(line(startRight, endRight, "A-WALL"));
    output.push(line(startLeft, startRight, "A-WALL"));
    output.push(line(endLeft, endRight, "A-WALL"));
  }
}

function addPartitionSegments(partition, output) {
  const dx = partition.end.x - partition.start.x;
  const dy = partition.end.y - partition.start.y;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length <= 0) {
    fail("AFRICAD_DXF_PARTITION_INVALID");
  }
  const nx = -dy / length * partition.thickness / 2;
  const ny = dx / length * partition.thickness / 2;
  const a = { x: partition.start.x + nx, y: partition.start.y + ny };
  const b = { x: partition.end.x + nx, y: partition.end.y + ny };
  const c = { x: partition.end.x - nx, y: partition.end.y - ny };
  const d = { x: partition.start.x - nx, y: partition.start.y - ny };
  const color = partition.type === "DECORATIVE_PARTITION" ? 4 : 6;
  for (const [start, end] of [[a,b], [b,c], [c,d], [d,a]]) {
    output.push(line(start, end, "A-PARTITION") + pair(62, color));
  }
}

function addOpening(opening, output) {
  const a = opening.start;
  const b = opening.end;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const width = Math.hypot(dx, dy);
  if (!finite(width) || width <= 0) fail("AFRICAD_DXF_OPENING_INVALID");

  const nx = -dy / width;
  const ny = dx / width;

  if (opening.type === "window") {
    const gap = 90;
    output.push(line(
      { x: a.x + nx * gap, y: a.y + ny * gap },
      { x: b.x + nx * gap, y: b.y + ny * gap },
      "A-WINDOW"
    ));
    output.push(line(
      { x: a.x - nx * gap, y: a.y - ny * gap },
      { x: b.x - nx * gap, y: b.y - ny * gap },
      "A-WINDOW"
    ));
    return;
  }

  if (opening.type !== "door") fail("AFRICAD_DXF_OPENING_TYPE_INVALID");

  const leafEnd = { x: a.x + nx * width, y: a.y + ny * width };
  output.push(line(a, leafEnd, "A-DOOR"));

  const startAngle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
  const endAngle = Math.atan2(leafEnd.y - a.y, leafEnd.x - a.x) * 180 / Math.PI;
  output.push(arc(a, width, startAngle, endAngle, "A-DOOR"));
}

function addDimensions(footprint, output) {
  for (let index = 0; index < 2; index++) {
    const a = footprint[index];
    const b = footprint[index + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (!length) fail("AFRICAD_DXF_DIMENSION_INVALID");

    const nx = -dy / length;
    const ny = dx / length;
    const offset = 500;
    const p1 = { x: a.x + nx * offset, y: a.y + ny * offset };
    const p2 = { x: b.x + nx * offset, y: b.y + ny * offset };
    output.push(line(p1, p2, "A-DIMS"));
    output.push(line(a, p1, "A-DIMS"));
    output.push(line(b, p2, "A-DIMS"));
    output.push(text(
      `${(length / 1000).toFixed(2)} m`,
      {
        x: (p1.x + p2.x) / 2,
        y: (p1.y + p2.y) / 2
      },
      180,
      "A-DIMS"
    ));
  }
}

function makeDocument(entities) {
  let nextHandle = 1;
  const handle = () => (nextHandle++).toString(16).toUpperCase();
  const modelRecord = null;
  const table = (name, id, records) =>
    pair(0, "TABLE") + pair(2, name) + pair(5, id) +
    pair(100, "AcDbSymbolTable") + pair(70, records.length) +
    records.join("") + pair(0, "ENDTAB");

  const ltypeId = handle();
  const ltypeRecord = handle();
  const ltypeTable = table("LTYPE", ltypeId, [
    pair(0, "LTYPE") + pair(5, ltypeRecord) +
    pair(330, ltypeId) + pair(100, "AcDbSymbolTableRecord") +
    pair(100, "AcDbLinetypeTableRecord") +
    pair(2, "CONTINUOUS") + pair(70, 0) +
    pair(3, "Solid line") + pair(72, 65) +
    pair(73, 0) + pair(40, 0)
  ]);

  const layerId = handle();
  const layerRecords = LAYERS.map(([name, color]) => {
    const id = handle();
    return pair(0, "LAYER") + pair(5, id) + pair(330, layerId) +
      pair(100, "AcDbSymbolTableRecord") +
      pair(100, "AcDbLayerTableRecord") +
      pair(2, name) + pair(70, 0) + pair(62, color) +
      pair(6, "CONTINUOUS");
  });
  const layerTable = table("LAYER", layerId, layerRecords);

  const blockRecordId = handle();
  const modelId = handle();
  const paperId = handle();
  const blockRecordTable = table("BLOCK_RECORD", blockRecordId, [
    ["*Model_Space", modelId],
    ["*Paper_Space", paperId]
  ].map(([name, id]) =>
    pair(0, "BLOCK_RECORD") + pair(5, id) +
    pair(330, blockRecordId) +
    pair(100, "AcDbSymbolTableRecord") +
    pair(100, "AcDbBlockTableRecord") +
    pair(2, name) + pair(70, 0) + pair(280, 1) + pair(281, 0)
  ));

  const entityRecords = entities.map(source => {
    const values = source.trim().split(/\r?\n/);
    const pairs = [];
    for (let i = 0; i + 1 < values.length; i += 2) {
      pairs.push([values[i], values[i + 1]]);
    }
    const type = pairs[0]?.[1];
    const layer = pairs.find(([code]) => code === "8")?.[1] || "0";
    const subclasses = {
      LINE: ["AcDbLine"],
      LWPOLYLINE: ["AcDbPolyline"],
      TEXT: ["AcDbText"],
      ARC: ["AcDbCircle", "AcDbArc"]
    }[type];
    if (!subclasses) fail("AFRICAD_DXF_ENTITY_TYPE_UNSUPPORTED");
    let result = pair(0, type) + pair(5, handle()) +
      pair(330, modelId) + pair(100, "AcDbEntity") +
      pair(8, layer);
    for (const subclass of subclasses) result += pair(100, subclass);
    for (const [code, value] of pairs.slice(1)) {
      if (code !== "8") result += pair(Number(code), value);
    }
    return result;
  });

  const makeBlock = (name, owner) => {
    const blockId = handle();
    const endId = handle();
    return pair(0, "BLOCK") + pair(5, blockId) +
      pair(330, owner) + pair(100, "AcDbEntity") +
      pair(8, "0") + pair(100, "AcDbBlockBegin") +
      pair(2, name) + pair(70, 0) +
      pair(10, 0) + pair(20, 0) + pair(30, 0) +
      pair(3, name) + pair(1, "") +
      pair(0, "ENDBLK") + pair(5, endId) +
      pair(330, owner) + pair(100, "AcDbEntity") +
      pair(8, "0") + pair(100, "AcDbBlockEnd");
  };
  const blocks = makeBlock("*Model_Space", modelId) +
    makeBlock("*Paper_Space", paperId);

  const handseed = handle();
  let output = pair(0, "SECTION") + pair(2, "HEADER");
  output += pair(9, "$ACADVER") + pair(1, "AC1015");
  output += pair(9, "$INSUNITS") + pair(70, 4);
  output += pair(9, "$MEASUREMENT") + pair(70, 1);
  output += pair(9, "$LUNITS") + pair(70, 2);
  output += pair(9, "$LUPREC") + pair(70, 4);
  output += pair(9, "$HANDSEED") + pair(5, handseed);
  output += pair(0, "ENDSEC");
  output += pair(0, "SECTION") + pair(2, "TABLES");
  output += ltypeTable + layerTable + blockRecordTable;
  output += pair(0, "ENDSEC");
  output += pair(0, "SECTION") + pair(2, "BLOCKS") + blocks;
  output += pair(0, "ENDSEC");
  output += pair(0, "SECTION") + pair(2, "ENTITIES");
  output += entityRecords.join("");
  output += pair(0, "ENDSEC") + pair(0, "EOF");
  return output;
}
export function createAfriCADDxfExporter() {
  return {
    export(input = {}) {
      const { model, geometry, mode = "finished" } = input ?? {};
      if (
        !model?.site ||
        !Array.isArray(model.storeys) ||
        !geometry?.building?.footprint ||
        !Array.isArray(geometry.storeys)
      ) fail("AFRICAD_DXF_INPUT_INVALID");

      if (!["raw", "finished"].includes(mode)) {
        fail("AFRICAD_DXF_MODE_INVALID");
      }

      if (geometry.storeys.length !== model.storeys.length) {
        fail("AFRICAD_DXF_STOREY_MISMATCH");
      }

      const entities = [];
      const site = model.site;
      const footprint = geometry.building.footprint;

      entities.push(polyline([
        { x: 0, y: 0 },
        { x: site.width, y: 0 },
        { x: site.width, y: site.depth },
        { x: 0, y: site.depth }
      ], "A-SITE"));

      entities.push(polyline(footprint, "A-FOOTPRINT"));

      geometry.storeys.forEach((storey, index) => {
        const sourceStorey = model.storeys[index];
        if (sourceStorey.id !== storey.id) {
          fail("AFRICAD_DXF_STOREY_MISMATCH");
        }

        entities.push(text(
          `${storey.name} | ELEVATION ${storey.elevation} mm`,
          { x: footprint[0].x, y: footprint[0].y - 1200 - index * 300 },
          180,
          "A-ANNOTATION"
        ));

        for (const room of storey.rooms) {
          entities.push(polyline(room.polygon, "A-ROOM"));
          const center = room.polygon.reduce(
            (sum, point) => ({
              x: sum.x + point.x / room.polygon.length,
              y: sum.y + point.y / room.polygon.length
            }),
            { x: 0, y: 0 }
          );
          entities.push(text(room.name, center, 180, "A-ANNOTATION"));
        }

        for (const wall of storey.walls) {
          const sourceWall = sourceStorey.walls.find(item => item.id === wall.id);
          if (!sourceWall) fail("AFRICAD_DXF_WALL_MISMATCH");
          addWallSegments(wall, storey.openings, entities);
        }

        for (const partition of storey.partitions || []) {
          const sourcePartition = (sourceStorey.partitions || [])
            .find(item => item.id === partition.id);
          if (!sourcePartition || sourcePartition.type !== partition.type ||
              !["HALF_WALL_DEMARCATION", "DECORATIVE_PARTITION"].includes(partition.type)) {
            fail("AFRICAD_DXF_PARTITION_MISMATCH");
          }
          addPartitionSegments(partition, entities);
        }

        for (const opening of storey.openings) {
          addOpening(opening, entities);
        }
      });

      addDimensions(footprint, entities);
      return makeDocument(entities);
    }
  };
}

export function exportAfriCADToDxf(input) {
  return createAfriCADDxfExporter().export(input);
}

export default createAfriCADDxfExporter;
