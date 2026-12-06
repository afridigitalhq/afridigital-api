import fs from "fs";

const AfriDebugRepositoryIntakeWorker = {
  execute(input = {}) {
    const repository = input.repository && typeof input.repository === "object"
      ? input.repository : {};
    const repositoryPath = input.path || input.repositoryPath ||
      repository.path || repository.repositoryPath;

    if (typeof repositoryPath !== "string" || !repositoryPath.trim()) {
      return {
        investigationId: input.investigationId || null,
        repository: { ...repository, connected: false },
        status: "INTAKE_FAILED",
        error: "REPOSITORY_PATH_REQUIRED",
        completedAt: Date.now()
      };
    }

    let validDirectory = false;
    try {
      validDirectory = fs.statSync(repositoryPath).isDirectory();
    } catch {
      validDirectory = false;
    }

    if (!validDirectory) {
      return {
        investigationId: input.investigationId || null,
        repository: { ...repository, path: repositoryPath, connected: false },
        status: "INTAKE_FAILED",
        error: "REPOSITORY_PATH_INVALID",
        completedAt: Date.now()
      };
    }

    return {
      investigationId: input.investigationId || null,
      repository: {
        name: input.name || repository.name || null,
        branch: input.branch || repository.branch || "main",
        type: input.type || repository.type || "local",
        url: input.url || repository.url || null,
        path: repositoryPath,
        connected: true
      },
      status: "INTAKE_COMPLETED",
      completedAt: Date.now()
    };
  }
};

export default AfriDebugRepositoryIntakeWorker;
