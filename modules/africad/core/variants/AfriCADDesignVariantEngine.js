import { createAfriCADRoomLayoutEngine } from "../layout/AfriCADRoomLayoutEngine.js";
import { createAfriCADVariantScorer } from "./AfriCADVariantScorer.js";

const fail = (code, details) => {
  const error = new Error(code);
  error.code = code;
  if (details) error.details = details;
  throw error;
};

function signature(rooms) {
  return [...rooms]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(room => [room.id, room.x, room.y, room.width, room.depth].join(":"))
    .join("|");
}

function stableId(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `africad-variant-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function createAfriCADDesignVariantEngine({
  layoutEngine = createAfriCADRoomLayoutEngine(),
  scorer = createAfriCADVariantScorer()
} = {}) {
  if (!layoutEngine || typeof layoutEngine.generate !== "function") {
    fail("AFRICAD_VARIANT_LAYOUT_ENGINE_INVALID");
  }
  if (!scorer || typeof scorer.score !== "function") {
    fail("AFRICAD_VARIANT_SCORER_INVALID");
  }

  function generate(specification, options = {}) {
    if (!specification || typeof specification !== "object" ||
        !specification.preferences || typeof specification.preferences !== "object") {
      fail("AFRICAD_VARIANT_SPECIFICATION_INVALID");
    }

    if (specification.entrance == null) {
      fail("AFRICAD_VARIANT_ENTRANCE_REQUIRED");
    }
    const entrance = specification.entrance;
    if (
      typeof entrance !== "object" ||
      Array.isArray(entrance) ||
      !["north", "south", "east", "west"].includes(entrance.side) ||
      !Number.isFinite(entrance.offsetMm) ||
      entrance.offsetMm < 0 ||
      !Number.isFinite(entrance.widthMm) ||
      entrance.widthMm <= 0
    ) {
      fail("AFRICAD_VARIANT_ENTRANCE_INVALID");
    }
    const entranceSideLength =
      entrance.side === "north" || entrance.side === "south"
        ? specification.building?.width
        : specification.building?.depth;
    if (
      !Number.isFinite(entranceSideLength) ||
      entrance.offsetMm + entrance.widthMm > entranceSideLength
    ) {
      fail("AFRICAD_VARIANT_ENTRANCE_INVALID");
    }

    const requestedCount = options.variantCount ?? specification.preferences.variantCount ?? 4;
    const baseSeed = options.seed ?? specification.preferences.seed ?? 1001;

    if (!Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > 100) {
      fail("AFRICAD_VARIANT_COUNT_INVALID");
    }
    if (!Number.isSafeInteger(baseSeed) || baseSeed < 0) {
      fail("AFRICAD_VARIANT_SEED_INVALID");
    }

    const variants = [];
    const seen = new Set();
    const rejected = [];
    const maxAttempts = requestedCount * 20;

    for (let attempt = 0; attempt < maxAttempts && variants.length < requestedCount; attempt += 1) {
      const seed = (baseSeed + attempt * 104729) % Number.MAX_SAFE_INTEGER;

      let layout;
      try {
        layout = layoutEngine.generate(specification, { seed });
      } catch (error) {
        rejected.push({ seed, reason: error.code || error.message || "LAYOUT_GENERATION_FAILED" });
        continue;
      }

      if (!layout.validation?.valid) {
        rejected.push({ seed, reason: "AFRICAD_VARIANT_LAYOUT_INVALID" });
        continue;
      }

      const layoutSignature = signature(layout.rooms);
      if (seen.has(layoutSignature)) {
        rejected.push({ seed, reason: "AFRICAD_VARIANT_DUPLICATE_LAYOUT" });
        continue;
      }
      seen.add(layoutSignature);

      const scored = scorer.score(layout);
      variants.push({
        variantId: stableId(layoutSignature),
        seed,
        strategy: layout.strategy,
        building: { ...layout.building },
        rooms: layout.rooms.map(room => ({ ...room })),
        adjacency: (layout.adjacency ?? []).map(edge => ({
          ...edge,
          boundary: edge.boundary ? {
            start: { ...edge.boundary.start },
            end: { ...edge.boundary.end }
          } : edge.boundary
        })),
        validation: layout.validation,
        metrics: layout.metrics,
        score: scored.score,
        scoreFactors: scored.factors
      });
    }

    if (variants.length !== requestedCount) {
      fail("AFRICAD_VARIANTS_INSUFFICIENT_UNIQUE_LAYOUTS", {
        requestedCount,
        generatedCount: variants.length,
        attempts: maxAttempts,
        rejected
      });
    }

    variants.sort((a, b) =>
      b.score - a.score ||
      a.seed - b.seed ||
      a.variantId.localeCompare(b.variantId)
    );

    return {
      schemaVersion: 1,
      units: "mm",
      projectId: specification.project?.id || "africad-project",
      strategy: specification.preferences.strategy,
      baseSeed,
      requestedCount,
      generatedCount: variants.length,
      variants: variants.map((variant, index) => ({ ...variant, rank: index + 1 })),
      rejectedCount: rejected.length
    };
  }

  return Object.freeze({ generate });
}

export default createAfriCADDesignVariantEngine;
