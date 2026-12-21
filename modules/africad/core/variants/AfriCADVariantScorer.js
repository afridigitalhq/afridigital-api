const fail = code => { throw new Error(code); };

export function createAfriCADVariantScorer() {
  function score(layout) {
    if (!layout || !layout.building || !Array.isArray(layout.rooms) || !layout.rooms.length) {
      fail("AFRICAD_VARIANT_SCORER_LAYOUT_INVALID");
    }

    const { width, depth } = layout.building;
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(depth) || depth <= 0) {
      fail("AFRICAD_VARIANT_SCORER_BUILDING_INVALID");
    }

    const minX = Math.min(...layout.rooms.map(room => room.x));
    const minY = Math.min(...layout.rooms.map(room => room.y));
    const maxX = Math.max(...layout.rooms.map(room => room.x + room.width));
    const maxY = Math.max(...layout.rooms.map(room => room.y + room.depth));

    const roomArea = layout.rooms.reduce((sum, room) => sum + room.width * room.depth, 0);
    const occupiedBoundsArea = (maxX - minX) * (maxY - minY);
    const buildingArea = width * depth;
    const compactness = occupiedBoundsArea > 0 ? roomArea / occupiedBoundsArea : 0;
    const coverage = roomArea / buildingArea;
    const score = Math.round(Math.max(0, Math.min(100, (compactness * 60 + coverage * 40) * 100)) * 100) / 100;

    return {
      score,
      factors: {
        compactness: Math.round(compactness * 10000) / 10000,
        roomCoverage: Math.round(coverage * 10000) / 10000,
        roomArea,
        occupiedBoundsArea,
        buildingArea
      }
    };
  }

  return Object.freeze({ score });
}

export default createAfriCADVariantScorer;
