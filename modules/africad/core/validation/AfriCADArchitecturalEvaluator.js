const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const PUBLIC_ROOM_TYPES = new Set(["livingRoom", "diningRoom", "kitchen", "guestWc"]);

export function createAfriCADArchitecturalEvaluator() {
  function evaluate({ specification, layout } = {}) {
    if (!isObject(specification) || !isObject(layout) || !Array.isArray(layout.rooms)) {
      throw new Error("AFRICAD_ARCHITECTURAL_EVALUATOR_INPUT_INVALID");
    }

    const errors = [];
    const warnings = [];
    const findings = [];
    const rooms = new Map();

    const add = (target, code, roomId = null, details = {}) => {
      target.push({ code, roomId, ...details });
    };

    for (const room of layout.rooms) {
      if (!isObject(room) || typeof room.id !== "string" || !room.id.trim() || rooms.has(room.id)) {
        add(errors, "AFRICAD_ARCHITECTURAL_ROOM_ID_INVALID", room?.id ?? null);
        continue;
      }
      rooms.set(room.id, room);
    }

    const adjacency = Array.isArray(layout.adjacency) ? layout.adjacency : [];
    const boundaries = new Map();

    for (const edge of adjacency) {
      if (!isObject(edge) || !rooms.has(edge.roomA) || !rooms.has(edge.roomB) ||
          edge.roomA === edge.roomB || !Number.isFinite(edge.sharedLength) || edge.sharedLength <= 0) {
        add(warnings, "AFRICAD_ARCHITECTURAL_ADJACENCY_UNVERIFIABLE");
        continue;
      }
      const key = [edge.roomA, edge.roomB].sort().join("|");
      boundaries.set(key, (boundaries.get(key) ?? 0) + edge.sharedLength);
    }

    const sharesBoundary = (a, b) => boundaries.has([a, b].sort().join("|"));
    const relatedRooms = room => [...rooms.values()].filter(other =>
      other.id !== room.id && sharesBoundary(room.id, other.id)
    );

    const byType = type => [...rooms.values()].filter(room => room.type === type);
    const masterBedrooms = byType("masterBedroom");
    const ensuites = [...rooms.values()].filter(room =>
      room.type === "bathroom" && room.role === "masterEnsuite"
    );
    const sharedBathrooms = [...rooms.values()].filter(room =>
      room.type === "bathroom" && room.role === "sharedBathroom"
    );

    if (ensuites.length > 0 && masterBedrooms.length !== 1) {
      add(errors, "AFRICAD_ARCHITECTURAL_MASTER_BEDROOM_COUNT_INVALID", null, {
        expected: 1, actual: masterBedrooms.length
      });
    }

    for (const ensuite of ensuites) {
      const neighbours = relatedRooms(ensuite);
      const hasMasterBoundary = masterBedrooms.some(master => sharesBoundary(ensuite.id, master.id));
      if (!hasMasterBoundary) {
        add(errors, "AFRICAD_ARCHITECTURAL_ENSUITE_NOT_ADJACENT_TO_MASTER", ensuite.id, {
          requiredRoomType: "masterBedroom"
        });
      }

      const publicNeighbours = neighbours.filter(room => PUBLIC_ROOM_TYPES.has(room.type));
      if (publicNeighbours.length) {
        add(errors, "AFRICAD_ARCHITECTURAL_ENSUITE_ADJACENT_TO_PUBLIC_ROOM", ensuite.id, {
          adjacentRoomIds: publicNeighbours.map(room => room.id)
        });
      }

      add(findings, "AFRICAD_ARCHITECTURAL_ENSUITE_RELATIONSHIP_CHECKED", ensuite.id, {
        masterBedroomBoundaryPresent: hasMasterBoundary,
        adjacentRoomIds: neighbours.map(room => room.id)
      });
    }

    for (const bathroom of sharedBathrooms) {
      const hasCirculationBoundary = relatedRooms(bathroom).some(room => room.type === "circulation");
      if (!hasCirculationBoundary) {
        add(warnings, "AFRICAD_ARCHITECTURAL_SHARED_BATHROOM_CIRCULATION_ADJACENCY_MISSING", bathroom.id);
      }
      add(findings, "AFRICAD_ARCHITECTURAL_SHARED_BATHROOM_RELATIONSHIP_CHECKED", bathroom.id, {
        circulationBoundaryPresent: hasCirculationBoundary
      });
    }

    for (const wc of byType("guestWc")) {
      const neighbours = relatedRooms(wc);
      const hasSuitableNeighbour = neighbours.some(room =>
        ["circulation", "livingRoom", "diningRoom"].includes(room.type)
      );
      if (!hasSuitableNeighbour) {
        add(warnings, "AFRICAD_ARCHITECTURAL_GUEST_WC_LOCATION_REVIEW_REQUIRED", wc.id);
      }
      add(findings, "AFRICAD_ARCHITECTURAL_GUEST_WC_RELATIONSHIP_CHECKED", wc.id, {
        suitableAdjacentRoomPresent: hasSuitableNeighbour,
        adjacentRoomIds: neighbours.map(room => room.id)
      });
    }

    for (const kitchen of byType("kitchen")) {
      const neighbours = relatedRooms(kitchen);
      const hasServiceRelationship = neighbours.some(room =>
        ["diningRoom", "circulation"].includes(room.type)
      );
      if (!hasServiceRelationship) {
        add(warnings, "AFRICAD_ARCHITECTURAL_KITCHEN_DINING_CIRCULATION_REVIEW_REQUIRED", kitchen.id);
      }
      add(findings, "AFRICAD_ARCHITECTURAL_KITCHEN_RELATIONSHIP_CHECKED", kitchen.id, {
        diningOrCirculationBoundaryPresent: hasServiceRelationship,
        adjacentRoomIds: neighbours.map(room => room.id)
      });
    }

    for (const dining of byType("diningRoom")) {
      const neighbours = relatedRooms(dining);
      const hasLivingOrKitchenBoundary = neighbours.some(room =>
        ["livingRoom", "kitchen"].includes(room.type)
      );
      if (!hasLivingOrKitchenBoundary) {
        add(warnings, "AFRICAD_ARCHITECTURAL_DINING_RELATIONSHIP_REVIEW_REQUIRED", dining.id);
      }
      add(findings, "AFRICAD_ARCHITECTURAL_DINING_RELATIONSHIP_CHECKED", dining.id, {
        livingOrKitchenBoundaryPresent: hasLivingOrKitchenBoundary
      });
    }

    if (ensuites.length || sharedBathrooms.length || byType("guestWc").length ||
        byType("kitchen").length || byType("diningRoom").length) {
      add(warnings, "AFRICAD_ARCHITECTURAL_DOORWAY_ACCESS_NOT_VERIFIED", null, {
        reason: "Shared room boundaries do not establish door locations or usable access."
      });
    }

    add(warnings, "AFRICAD_ARCHITECTURAL_ENTRANCE_TOPOLOGY_NOT_VERIFIED", null, {
      reason: "Entrance and veranda geometry have not yet been reconciled with wall and opening topology."
    });

    return {
      schemaVersion: 1,
      valid: errors.length === 0,
      errors,
      warnings,
      findings,
      metrics: {
        roomCount: rooms.size,
        adjacencyCount: boundaries.size,
        masterBedroomCount: masterBedrooms.length,
        masterEnsuiteCount: ensuites.length,
        sharedBathroomCount: sharedBathrooms.length,
        guestWcCount: byType("guestWc").length
      }
    };
  }

  return Object.freeze({ evaluate });
}
