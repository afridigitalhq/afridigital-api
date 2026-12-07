import Persistence from "./AfriDebugKnowledgePersistence.js";

const records = Persistence.load().map(record => ({ ...record, verified: false }));

const AfriDebugKnowledgeStore = {
  save(record = {}) {
    const entry = {
      id: record.id || `KNOW-${Date.now()}`,
      issue: record.issue || "",
      diagnosis: record.diagnosis || "",
      resolution: record.resolution || "",
      verified: false,
      createdAt: record.createdAt || Date.now()
    };
    records.push(entry);
    Persistence.save(records);
    return entry;
  },

  find(issue = "") {
    return records
      .filter(item => item.issue.toLowerCase() === String(issue).toLowerCase())
      .map(item => ({ ...item, verified: false }));
  },

  list() {
    return records.map(record => ({ ...record, verified: false }));
  },

  update(id, data = {}) {
    const record = records.find(item => item.id === id);
    if (!record) return null;
    const { verified, ...safeData } = data;
    Object.assign(record, safeData, { verified: false });
    Persistence.save(records);
    return { ...record };
  },

  remove(id) {
    const index = records.findIndex(record => record.id === id);
    if (index === -1) return false;
    records.splice(index, 1);
    Persistence.save(records);
    return true;
  },

  health() {
    return {
      service: "AfriDebugKnowledgeStore",
      records: records.length,
      status: "healthy"
    };
  }
};

export default AfriDebugKnowledgeStore;
