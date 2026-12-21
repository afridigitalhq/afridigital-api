import DxfParser from "dxf-parser";
export function createAfriCADDxfImporter({ Parser = DxfParser } = {}) {
  return Object.freeze({
    importText(text) {
      if (typeof text !== "string" || !text.trim()) throw new Error("DXF_TEXT_REQUIRED");
      const parsed = new Parser().parseSync(text);
      if (!parsed) throw new Error("DXF_PARSE_FAILED");
      const entities = parsed.entities || [];
      const supported = new Set(["LINE", "LWPOLYLINE", "POLYLINE", "ARC", "CIRCLE", "TEXT", "MTEXT", "INSERT"]);
      const counts = {};
      for (const entity of entities) counts[entity.type] = (counts[entity.type] || 0) + 1;
      const unsupportedCount = entities.filter(entity => !supported.has(entity.type)).length;
      return Object.freeze({
        sourceFormat: "DXF",
        sourceMetadata: structuredClone(parsed.header || {}),
        entityCount: entities.length,
        entityTypeCounts: counts,
        unsupportedEntityCount: unsupportedCount,
        entities: structuredClone(entities),
        reconstructionStatus: "NOT_PERFORMED",
        reviewRequired: true,
        limitations: ["Parsed entities are not a reconstructed canonical building model.", "Units, layers, dimensions and drawing intent require validation."]
      });
    }
  });
}
