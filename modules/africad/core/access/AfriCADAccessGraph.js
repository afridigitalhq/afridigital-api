const fail = code => { throw new Error(code); };
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const validId = value => typeof value === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value);

const reachable = (startId, target, adjacency, blocked = new Set()) => {
  const visited = new Set([startId]);
  const queue = [startId];

  while (queue.length) {
    const current = queue.shift();
    if (target(current)) return true;

    for (const next of adjacency.get(current) ?? []) {
      if (!visited.has(next) && !blocked.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  return false;
};

export function createAfriCADAccessGraph(input = {}) {
  if (!object(input)) fail("AFRICAD_ACCESS_GRAPH_INPUT_INVALID");

  const rooms = input.rooms ?? [];
  const entrances = input.entrances ?? [];
  const connections = input.connections ?? [];

  if (!Array.isArray(rooms) || !Array.isArray(entrances) || !Array.isArray(connections)) {
    fail("AFRICAD_ACCESS_GRAPH_COLLECTION_INVALID");
  }

  const nodes = [];
  const nodeById = new Map();

  const addNode = node => {
    if (!object(node) || !validId(node.id)) fail("AFRICAD_ACCESS_NODE_INVALID");
    if (nodeById.has(node.id)) fail("AFRICAD_ACCESS_NODE_DUPLICATE");

    const normalized = node.kind === "room"
      ? {
          id: node.id,
          kind: "room",
          type: String(node.type ?? ""),
          ...(node.role == null ? {} : { role: String(node.role) })
        }
      : node.kind === "entrance"
        ? {
            id: node.id,
            kind: "entrance",
            type: String(node.type ?? "")
          }
        : fail("AFRICAD_ACCESS_NODE_KIND_INVALID");

    if (normalized.kind === "room" && !normalized.type) fail("AFRICAD_ACCESS_ROOM_TYPE_REQUIRED");
    if (normalized.kind === "entrance" && !["main", "secondary", "service"].includes(normalized.type)) {
      fail("AFRICAD_ACCESS_ENTRANCE_TYPE_INVALID");
    }
    if (normalized.role !== undefined && !normalized.role.trim()) fail("AFRICAD_ACCESS_ROOM_ROLE_INVALID");

    nodes.push(normalized);
    nodeById.set(normalized.id, normalized);
  };

  for (const room of rooms) {
    if (!object(room)) fail("AFRICAD_ACCESS_ROOM_INVALID");
    addNode({ ...room, kind: "room" });
  }

  for (const entrance of entrances) {
    if (!object(entrance)) fail("AFRICAD_ACCESS_ENTRANCE_INVALID");
    addNode({ ...entrance, kind: "entrance" });
  }

  const mainEntranceId = input.mainEntranceId;
  const mainEntrances = entrances.filter(entrance => entrance.type === "main");
  const mainEntrance = nodeById.get(mainEntranceId);

  if (mainEntrances.length !== 1) fail("AFRICAD_ACCESS_MAIN_ENTRANCE_COUNT_INVALID");
  if (!mainEntrance || mainEntrance.kind !== "entrance" || mainEntrance.type !== "main") {
    fail("AFRICAD_ACCESS_MAIN_ENTRANCE_REQUIRED");
  }

  const edgeIds = new Set();
  const edgePairs = new Set();
  const edges = [];
  const adjacency = new Map(nodes.map(node => [node.id, new Set()]));

  for (const connection of connections) {
    if (!object(connection) || !validId(connection.id) ||
        !validId(connection.from) || !validId(connection.to)) {
      fail("AFRICAD_ACCESS_CONNECTION_INVALID");
    }
    if (edgeIds.has(connection.id)) fail("AFRICAD_ACCESS_CONNECTION_DUPLICATE");
    if (connection.from === connection.to) fail("AFRICAD_ACCESS_SELF_CONNECTION");
    if (!nodeById.has(connection.from) || !nodeById.has(connection.to)) {
      fail("AFRICAD_ACCESS_NODE_NOT_FOUND");
    }

    const pair = [connection.from, connection.to].sort().join("|");
    if (edgePairs.has(pair)) fail("AFRICAD_ACCESS_CONNECTION_REDUNDANT");

    edgeIds.add(connection.id);
    edgePairs.add(pair);
    edges.push({ id: connection.id, from: connection.from, to: connection.to });
    adjacency.get(connection.from).add(connection.to);
    adjacency.get(connection.to).add(connection.from);
  }

  const errors = [];
  const addError = (code, nodeId) => errors.push({ code, nodeId });

  const roomNodes = nodes.filter(node => node.kind === "room");
  const roomsByType = type => roomNodes.filter(node => node.type === type);
  const roomsByRole = role => roomNodes.filter(node => node.role === role);
  const hasDirectConnection = (a, b) => adjacency.get(a)?.has(b) ?? false;

  for (const room of roomNodes) {
    if (room.type !== "veranda" &&
        !reachable(mainEntranceId, id => id === room.id, adjacency)) {
      addError("AFRICAD_ACCESS_ROOM_UNREACHABLE_FROM_MAIN_ENTRANCE", room.id);
    }
  }

  const livingRooms = roomsByType("livingRoom");
  if (livingRooms.length && !livingRooms.some(room => hasDirectConnection(mainEntranceId, room.id))) {
    addError("AFRICAD_ACCESS_MAIN_ENTRANCE_MUST_CONNECT_TO_LIVING_ROOM", livingRooms[0].id);
  }

  const circulationRooms = roomsByType("circulation");
  const bedrooms = [...roomsByType("masterBedroom"), ...roomsByType("bedroom")];

  for (const bedroom of bedrooms) {
    const blocked = new Set(
      roomNodes
        .filter(node =>
          (node.type === "masterBedroom" || node.type === "bedroom") &&
          node.id !== bedroom.id
        )
        .map(node => node.id)
    );

    if (!reachable(
      bedroom.id,
      id => circulationRooms.some(room => room.id === id),
      adjacency,
      blocked
    )) {
      addError("AFRICAD_ACCESS_BEDROOM_CIRCULATION_REQUIRED", bedroom.id);
    }
  }

  const ensuites = roomsByRole("masterEnsuite");
  const masterBedrooms = roomsByType("masterBedroom");

  for (const ensuite of ensuites) {
    const neighbors = [...(adjacency.get(ensuite.id) ?? [])];

    if (masterBedrooms.length !== 1 ||
        neighbors.length !== 1 ||
        neighbors[0] !== masterBedrooms[0].id) {
      addError("AFRICAD_ACCESS_MASTER_ENSUITE_PRIVACY_VIOLATION", ensuite.id);
    }
  }

  for (const bathroom of roomsByRole("sharedBathroom")) {
    const privateRooms = new Set(
      bedrooms.map(room => room.id)
    );

    if (!reachable(
      bathroom.id,
      id => circulationRooms.some(room => room.id === id),
      adjacency,
      privateRooms
    )) {
      addError("AFRICAD_ACCESS_SHARED_BATHROOM_CIRCULATION_REQUIRED", bathroom.id);
    }
  }

  for (const wc of roomsByType("guestWc")) {
    const publicRooms = [...circulationRooms, ...livingRooms, ...roomsByType("diningRoom")];
    if (!publicRooms.some(room => hasDirectConnection(wc.id, room.id))) {
      addError("AFRICAD_ACCESS_GUEST_WC_PUBLIC_ACCESS_REQUIRED", wc.id);
    }
  }

  for (const kitchen of roomsByType("kitchen")) {
    const accessRooms = [...roomsByType("diningRoom"), ...circulationRooms];
    if (!accessRooms.some(room => hasDirectConnection(kitchen.id, room.id))) {
      addError("AFRICAD_ACCESS_KITCHEN_ACCESS_REQUIRED", kitchen.id);
    }
  }

  for (const veranda of roomsByType("veranda")) {
    const hasExteriorAccess = [...(adjacency.get(veranda.id) ?? [])]
      .some(id => nodeById.get(id)?.kind === "entrance");

    if (!hasExteriorAccess) {
      addError("AFRICAD_ACCESS_VERANDA_EXTERIOR_ACCESS_REQUIRED", veranda.id);
    }
  }

  return {
    schemaVersion: 1,
    mainEntranceId,
    nodes,
    connections: edges,
    validation: {
      valid: errors.length === 0,
      errors,
      metrics: {
        nodeCount: nodes.length,
        roomCount: roomNodes.length,
        entranceCount: entrances.length,
        connectionCount: edges.length
      }
    }
  };
}

export default { create: createAfriCADAccessGraph };
