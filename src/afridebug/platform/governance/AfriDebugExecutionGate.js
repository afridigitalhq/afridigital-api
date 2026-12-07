import Queue from "../approval/AfriDebugRepairApprovalQueue.js";
import Bridge from "../integration/execution/AfriDebugRepairExecutionBridge.js";
import Ledger from "../audit/AfriDebugImmutableAuditLedger.js";
import ArtifactStorage from "../storage/AfriDebugArtifactStorage.js";
import CoreApprovalContract from "../../../../modules/core/approval/CoreApprovalContract.js";
import BlockExplanationContract from "../../../core/afridebug/contracts/BlockExplanationContract.js";

export function createAfriDebugExecutionGate({
  queue = Queue,
  bridge = Bridge,
  ledger = Ledger,
  artifactStorage = ArtifactStorage
} = {}) {
  function blocked(reasonCode, technicalReason, userExplanation, input = {}) {
    return BlockExplanationContract.createBlockedResponse({
      reasonCode,
      technicalReason,
      userExplanation,
      evidenceReference: input.approvalId
        ? `approvalId:${input.approvalId}`
        : "approvalId:missing",
      requiredAction: "Obtain valid human approval for the exact repair plan and investigation.",
      blockingGate: "AFRIDEBUG_EXECUTION_GATE",
      afrifixAllowed: false
    });
  }

  function hasConfirmedApprovalAudit(approval) {
    try {
      if (
        !approval.approvalAuditLedgerId ||
        !approval.approvalAuditHash ||
        ledger.verify?.().verified !== true
      ) {
        return false;
      }

      const history = ledger.history?.();
      if (!Array.isArray(history)) return false;

      return history.some(entry =>
        entry.ledgerId === approval.approvalAuditLedgerId &&
        entry.hash === approval.approvalAuditHash &&
        entry.event?.type === "HUMAN_APPROVAL_GRANTED" &&
        entry.event?.approvalId === approval.approvalId
      );
    } catch {
      return false;
    }
  }

  return {
    execute(input = {}) {
      if (
        typeof input.approvalId !== "string" || !input.approvalId ||
        typeof input.planId !== "string" || !input.planId ||
        typeof input.incidentId !== "string" || !input.incidentId
      ) {
        return blocked(
          "APPROVAL_SCOPE_REQUIRED",
          "Approval ID, plan ID, and incident ID are required.",
          "Execution is blocked because the authorization scope is incomplete.",
          input
        );
      }

      const approval = queue.get
        ? queue.get(input.approvalId)
        : queue.list().find(item => item.approvalId === input.approvalId);

      if (!approval || !CoreApprovalContract.isApproved(approval)) {
        return blocked(
          "APPROVAL_REQUIRED",
          "A contract-valid human-approved authorization was not found.",
          "Execution is blocked because valid human approval is missing.",
          input
        );
      }

      if (
        approval.action !== "repair" ||
        approval.subjectType !== "repair" ||
        approval.approvalRequired !== true
      ) {
        return blocked(
          "APPROVAL_TYPE_INVALID",
          "The approval is not an explicitly required repair authorization.",
          "Execution is blocked because this approval does not authorize a repair.",
          input
        );
      }

      if (!hasConfirmedApprovalAudit(approval)) {
        return blocked(
          "APPROVAL_AUDIT_UNVERIFIED",
          "The approval-granted event is missing or cannot be verified in the immutable audit ledger.",
          "Execution is blocked because the human approval audit evidence cannot be verified.",
          input
        );
      }

      const suppliedPatchId =
        input.patch?.id || input.patchId || input.planId;

      const approvedPatchId =
        approval.patchId || approval.planId;

      if (
        approval.planId !== input.planId ||
        approval.incidentId !== input.incidentId ||
        approvedPatchId !== suppliedPatchId
      ) {
        return blocked(
          "APPROVAL_SCOPE_MISMATCH",
          "The approved plan, incident, or patch does not match the execution request.",
          "Execution is blocked because this approval does not authorize the supplied repair.",
          input
        );
      }

      const bridgeResult = bridge.execute(input);
      const execution = bridgeResult?.execution || bridgeResult;

      if (execution?.status !== "completed") {
        return {
          status: "FAILED",
          approval,
          execution,
          bridgeResult
        };
      }

      const artifact = {
        id: `EXECUTION-${Date.now()}`,
        approvalId: input.approvalId,
        status: "EXECUTED",
        execution,
        createdAt: Date.now()
      };

      artifactStorage.save("executions", artifact.id, artifact);

      ledger.record({
        type: "EXECUTION_COMPLETED",
        executionId: artifact.id,
        approvalId: input.approvalId,
        actor: "AfriDebugExecutionGate"
      });

      return { status: "executed", approval, execution, artifact };
    },

    health() {
      return {
        service: "AfriDebugExecutionGate",
        auditBound: true,
        persistent: true,
        approvalContractEnforced: true,
        repairApprovalRequired: true,
        approvalAuditVerified: true,
        exactScopeRequired: true,
        status: "healthy"
      };
    }
  };
}

export default createAfriDebugExecutionGate();
