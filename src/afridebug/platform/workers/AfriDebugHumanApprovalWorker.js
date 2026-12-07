import Queue from "../approval/AfriDebugRepairApprovalQueue.js";

export function createAfriDebugHumanApprovalWorker({ queue = Queue } = {}) {
  return {
    review(input = {}) {
      const decision = typeof input.decision === "string"
        ? input.decision.trim().toLowerCase()
        : "";

      if (decision !== "approve" && decision !== "reject") {
        return { success: false, reason: "APPROVAL_DECISION_REQUIRED" };
      }

      if (typeof input.approvalId !== "string" || !input.approvalId) {
        return { success: false, reason: "APPROVAL_ID_REQUIRED" };
      }

      return decision === "approve"
        ? queue.approve(input.approvalId, input.reviewer || "human")
        : queue.reject(input.approvalId, input.reviewer || "human");
    },

    health() {
      return {
        service: "AfriDebugHumanApprovalWorker",
        responsibility: "human-review",
        status: "healthy"
      };
    }
  };
}

export default createAfriDebugHumanApprovalWorker();
