import { createAfriCADDrawingDocument } from "../drawing/AfriCADDrawingDocument.js";
import { computeAfriCADModelHash, normalizeAfriCADRevision, resolveAfriCADDrawingDocument } from "../drawing/AfriCADRevisionIntegrity.js";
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

function addDimensions(dimensions, output) {
  if (!Array.isArray(dimensions) || dimensions.length < 2) fail("AFRICAD_DXF_DIMENSIONS_INVALID");
  for (const dimension of dimensions) {
    if (!dimension?.witnessStart || !dimension?.witnessEnd || !dimension?.start ||
        !dimension?.end || !dimension?.labelAnchor || !finite(dimension.lengthMm) ||
        dimension.lengthMm < 0) fail("AFRICAD_DXF_DIMENSION_INVALID");
    output.push(line(dimension.start, dimension.end, "A-DIMS"));
    output.push(line(dimension.witnessStart, dimension.start, "A-DIMS"));
    output.push(line(dimension.witnessEnd, dimension.end, "A-DIMS"));
    output.push(text(dimension.label, dimension.labelAnchor, 180, "A-DIMS"));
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
      const { model, geometry, drawingDocument, mode = "finished" } = input ?? {};
      if (!["raw", "finished"].includes(mode)) fail("AFRICAD_DXF_MODE_INVALID");
      let drawing;
      if (drawingDocument) {
        const resolved = resolveAfriCADDrawingDocument({
          drawingDocument,
          model: model ?? null,
          geometry: geometry ?? null,
          revision: model?.revision,
          code: "AFRICAD_DXF_DRAWING_DOCUMENT_INVALID",
          revisionCode: "AFRICAD_DXF_DRAWING_DOCUMENT_INVALID",
          hashCode: "AFRICAD_DXF_DRAWING_DOCUMENT_INVALID",
          modelCode: "AFRICAD_DXF_INPUT_INVALID"
        });
        drawing = resolved.drawingDocument;
        if (!Array.isArray(drawing.storeys) || drawing.storeys.length === 0) fail("AFRICAD_DXF_DRAWING_DOCUMENT_INVALID");
      } else {
        if (!model?.site || !Array.isArray(model.storeys) ||
            !geometry?.building?.footprint || !Array.isArray(geometry.storeys)) {
          fail("AFRICAD_DXF_INPUT_INVALID");
        }
        if (geometry.storeys.length !== model.storeys.length) fail("AFRICAD_DXF_STOREY_MISMATCH");
        const revision = normalizeAfriCADRevision(model.revision, { code: "AFRICAD_DXF_DRAWING_DOCUMENT_INVALID", allowFallback: true, fallback: "1" });
        const modelHash = computeAfriCADModelHash(model, revision, {
          revisionCode: "AFRICAD_DXF_DRAWING_DOCUMENT_INVALID",
          modelCode: "AFRICAD_DXF_INPUT_INVALID"
        });
        drawing = createAfriCADDrawingDocument({ model, geometry, revision, modelHash });
      }
      const entities = [];
      const footprint = drawing.building.footprint;
      const site = drawing.site;
      entities.push(polyline([
        { x: 0, y: 0 }, { x: site.width, y: 0 },
        { x: site.width, y: site.depth }, { x: 0, y: site.depth }
      ], "A-SITE"));
      entities.push(polyline(footprint, "A-FOOTPRINT"));

      drawing.storeys.forEach((storey, index) => {
        if (!storey?.id || !Array.isArray(storey.rooms) ||
            !Array.isArray(storey.wallPolygons) || !Array.isArray(storey.partitions) ||
            !Array.isArray(storey.openings) || !Array.isArray(storey.dimensions)) fail("AFRICAD_DXF_STOREY_INVALID");
        entities.push(text(
          `${storey.name} | ELEVATION ${storey.elevation} mm`,
          { x: footprint[0].x, y: footprint[0].y - 1200 - index * 300 },
          180, "A-ANNOTATION"
        ));
        for (const room of storey.rooms) {
          entities.push(polyline(room.polygon, "A-ROOM"));
          if (!room.label?.position) fail("AFRICAD_DXF_ROOM_LABEL_POSITION_MISSING");
          entities.push(text(room.name, room.label.position, 180, "A-ANNOTATION"));
        }
        for (const wall of storey.wallPolygons) {
          entities.push(polyline(wall.polygon, wall.layer ?? "A-WALL"));
        }
        for (const partition of storey.partitions) {
          const color = partition.type === "DECORATIVE_PARTITION" ? 4 : 6;
          const points = partition.polygon;
          for (let i = 0; i < points.length; i++) {
            entities.push(line(points[i], points[(i + 1) % points.length], "A-PARTITION") + pair(62, color));
          }
        }
        for (const opening of storey.openings) {
          if (opening.type === "window") {
            for (const symbol of opening.symbol) {
              entities.push(line(symbol.start, symbol.end, "A-WINDOW"));
            }
            continue;
          }
          if (opening.type !== "door") fail("AFRICAD_DXF_OPENING_TYPE_INVALID");
          entities.push(line(opening.leaf.start, opening.leaf.end, "A-DOOR"));
          const angle = point =>
            Math.atan2(point.y - opening.swing.center.y, point.x - opening.swing.center.x) * 180 / Math.PI;
          entities.push(arc(
            opening.swing.center, opening.swing.radius,
            angle(opening.swing.start), angle(opening.swing.end), "A-DOOR"
          ));
        }
      });
      addDimensions(drawing.building.dimensions, entities);
      for (const storey of drawing.storeys) {
        if (storey.dimensions.length > 0) addDimensions(storey.dimensions, entities);
      }
      return makeDocument(entities);
    }
  };
}

export function exportAfriCADToDxf(input) {
  return createAfriCADDxfExporter().export(input);
}

export default createAfriCADDxfExporter;
