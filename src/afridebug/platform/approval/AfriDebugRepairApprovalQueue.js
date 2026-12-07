import { randomUUID } from "node:crypto";
import ArtifactStorage from "../storage/AfriDebugArtifactStorage.js";
import Ledger from "../audit/AfriDebugImmutableAuditLedger.js";
import CoreApprovalContract from "../../../../modules/core/approval/CoreApprovalContract.js";

export function createAfriDebugRepairApprovalQueue({
  artifactStorage = ArtifactStorage,
  ledger = Ledger
} = {}) {
  const stored = artifactStorage.get("approvals", "repair-queue");
  const restoredFromSnapshot = Array.isArray(stored);
  let queue = restoredFromSnapshot
    ? stored.filter(item => item && typeof item.approvalId === "string")
    : [];

  function persist(record, nextQueue) {
    artifactStorage.save("approvals/repair-queue", record.approvalId, record);
    artifactStorage.save("approvals", "repair-queue", nextQueue);
    queue = nextQueue;
  }

  function find(id) {
    return queue.find(item => item.approvalId === id);
  }

  function hasConfirmedAudit(record, eventType, approvalId) {
    try {
      if (!record?.ledgerId || !record?.hash || record.event?.type !== eventType || record.event?.approvalId !== approvalId) return false;
      if (ledger.verify?.().verified !== true) return false;

      const history = ledger.history?.();
      if (!Array.isArray(history)) return false;

      return history.some(entry =>
        entry.ledgerId === record.ledgerId &&
        entry.hash === record.hash &&
        entry.event?.type === eventType &&
        entry.event?.approvalId === record.event?.approvalId
      );
    } catch {
      return false;
    }
  }

  function decide(id, reviewer, decision) {
    const request = find(id);

    if (!request) {
      return { success: false, reason: "APPROVAL_NOT_FOUND" };
    }

    if (request.status !== CoreApprovalContract.statuses.PENDING) {
      return { success: false, reason: "APPROVAL_ALREADY_FINALIZED" };
    }

    if (typeof reviewer !== "string" || !reviewer.trim()) {
      return { success: false, reason: "APPROVAL_REVIEWER_REQUIRED" };
    }

    const normalizedReviewer = reviewer.trim();
    const eventType = decision === "approve"
      ? "HUMAN_APPROVAL_GRANTED"
      : "HUMAN_APPROVAL_REJECTED";

    let auditRecord;
    try {
      auditRecord = ledger.record({
        type: eventType,
        approvalId: id,
        reviewer: normalizedReviewer,
        actor: "AfriDebugRepairApprovalQueue"
      });
    } catch {
      return { success: false, reason: "APPROVAL_AUDIT_FAILED" };
    }

    if (!hasConfirmedAudit(auditRecord, eventType, id)) {
      return { success: false, reason: "APPROVAL_AUDIT_CONFIRMATION_FAILED" };
    }

    const updated = decision === "approve"
      ? CoreApprovalContract.approve(
          { ...request, id: request.approvalId },
          normalizedReviewer
        )
      : CoreApprovalContract.reject(
          { ...request, id: request.approvalId },
          normalizedReviewer
        );

    updated.approvalId = request.approvalId;
    updated.coreApprovalId = request.approvalId;
    updated.approvalAuditLedgerId = auditRecord.ledgerId;
    updated.approvalAuditHash = auditRecord.hash;

    const nextQueue = queue.map(item =>
      item.approvalId === id ? updated : item
    );

    try {
      persist(updated, nextQueue);
    } catch {
      return { success: false, reason: "APPROVAL_PERSISTENCE_FAILED" };
    }

    return { success: true, request: updated };
  }

  return {
    submit(input = {}) {
      const approvalId = input.approvalId || `APPROVAL-${randomUUID()}`;

      if (find(approvalId)) {
        return { success: false, reason: "APPROVAL_ID_ALREADY_EXISTS" };
      }

      const planId = input.planId || null;
      const incidentId = input.incidentId || input.investigationId || null;
      const patchId = input.patchId || planId;
      const subjectType = input.subjectType || "repair";

      const request = CoreApprovalContract.request({
        id: approvalId,
        source: input.source || "AfriDebug",
        subjectType,
        subjectId: planId,
        investigationId: incidentId,
        patchId
      });

      const record = {
        approvalId: request.id,
        planId,
        incidentId,
        patchId,
        action: input.action || "repair",
        subjectType,
        status: request.status,
        approvalRequired: request.approvalRequired,
        approved: false,
        submittedAt: Date.now(),
        requestedAt: request.requestedAt,
        coreApprovalId: request.id
      };

      const nextQueue = [...queue, record];

      try {
        persist(record, nextQueue);
      } catch {
        return { success: false, reason: "APPROVAL_PERSISTENCE_FAILED" };
      }

      try {
        ledger.record({
          type: "HUMAN_APPROVAL_REQUESTED",
          approvalId: record.approvalId,
          actor: "AfriDebugRepairApprovalQueue"
        });
      } catch {
        return {
          success: false,
          reason: "APPROVAL_REQUEST_AUDIT_FAILED",
          approvalId: record.approvalId
        };
      }

      return record;
    },

    approve(id, reviewer = "human") {
      return decide(id, reviewer, "approve");
    },

    reject(id, reviewer = "human") {
      return decide(id, reviewer, "reject");
    },

    get(id) {
      const record = find(id);
      return record ? { ...record } : null;
    },

    list() {
      return queue.map(item => ({ ...item }));
    },

    health() {
      return {
        service: "AfriDebugRepairApprovalQueue",
        persistent: true,
        persistenceType: "filesystem-backed",
        durabilityAcrossDeploys: "unverified",
        restoredFromSnapshot,
        auditBound: true,
        coreApprovalContract: true,
        status: "healthy"
      };
    }
  };
}

export default createAfriDebugRepairApprovalQueue();
