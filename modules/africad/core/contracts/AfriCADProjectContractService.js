const STATUSES = ["DRAFT", "PROPOSED", "ACCEPTED", "IN_PROGRESS", "DELIVERED", "COMPLETED", "CANCELLED"];
export function createAfriCADProjectContractService() {
  const contracts = new Map();
  return Object.freeze({
    create(input = {}) {
      if (!input.id || !input.projectId || !input.clientId || !Array.isArray(input.scope) || !input.scope.length) throw new Error("CONTRACT_FIELDS_REQUIRED");
      if (contracts.has(input.id)) throw new Error("DUPLICATE_CONTRACT_ID");
      const contract = {
        id: input.id, projectId: input.projectId, clientId: input.clientId,
        scope: structuredClone(input.scope),
        exclusions: structuredClone(input.exclusions || []),
        milestones: (input.milestones || []).map((item, index) => ({ id: item.id || "milestone-" + (index + 1), title: item.title, status: "PENDING", dueAt: item.dueAt || null })),
        deliverables: [], status: "DRAFT", revision: 1,
        createdAt: new Date().toISOString()
      };
      if (contract.milestones.some(item => !item.title)) throw new Error("MILESTONE_TITLE_REQUIRED");
      contracts.set(contract.id, contract);
      return structuredClone(contract);
    },
    transition(id, status) {
      const current = contracts.get(id);
      if (!current) throw new Error("CONTRACT_NOT_FOUND");
      const allowed = { DRAFT: ["PROPOSED", "CANCELLED"], PROPOSED: ["ACCEPTED", "CANCELLED"], ACCEPTED: ["IN_PROGRESS", "CANCELLED"], IN_PROGRESS: ["DELIVERED", "CANCELLED"], DELIVERED: ["COMPLETED", "IN_PROGRESS"], COMPLETED: [], CANCELLED: [] };
      if (!STATUSES.includes(status) || !allowed[current.status].includes(status)) throw new Error("INVALID_CONTRACT_TRANSITION");
      current.status = status;
      current.revision++;
      return structuredClone(current);
    },
    updateMilestone(id, milestoneId, status) {
      const contract = contracts.get(id);
      if (!contract) throw new Error("CONTRACT_NOT_FOUND");
      const milestone = contract.milestones.find(item => item.id === milestoneId);
      if (!milestone) throw new Error("MILESTONE_NOT_FOUND");
      if (!["PENDING", "IN_PROGRESS", "BLOCKED", "COMPLETED"].includes(status)) throw new Error("INVALID_MILESTONE_STATUS");
      milestone.status = status;
      contract.revision++;
      return structuredClone(contract);
    },
    recordDelivery(id, artifact) {
      const contract = contracts.get(id);
      if (!contract) throw new Error("CONTRACT_NOT_FOUND");
      if (!artifact?.id || !artifact?.uri || !artifact?.revision) throw new Error("DELIVERY_ARTIFACT_FIELDS_REQUIRED");
      contract.deliverables.push(Object.freeze(structuredClone(artifact)));
      contract.revision++;
      return structuredClone(contract);
    },
    get(id) { const value = contracts.get(id); return value ? structuredClone(value) : null; }
  });
}
