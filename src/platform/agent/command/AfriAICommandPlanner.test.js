import test from "node:test";
import assert from "node:assert/strict";
import { buildAfriAICommandPlan, buildAfriAICommandPlanWithAI, validateAfriAICommandPlan } from "./AfriAICommandPlanner.js";

const agents = [
  {
    id: "AGENT-AFRIFOREX-001",
    name: "AfriForex",
    key: "afriforex",
    status: "ACTIVE",
    capabilities: ["market.analyze"]
  },
  {
    id: "AGENT-AFRIREA-001",
    name: "AfriREA Agent",
    key: "afrirea",
    status: "ACTIVE",
    capabilities: ["research.analyze"]
  },
  {
    id: "AGENT-DISABLED-001",
    name: "Disabled Agent",
    status: "SUSPENDED",
    capabilities: ["market.analyze"]
  }
];

const capabilities = [
  {
    id: "market.analyze",
    service: "AfriForex",
    description: "Analyze forex crypto commodities and stocks",
    enabled: true
  },
  {
    id: "research.analyze",
    service: "AfriREA",
    description: "Research public websites and analyze HTML",
    enabled: true
  }
];

test("plans against live registered capabilities", () => {
  const result = buildAfriAICommandPlan({
    objective: "Analyze forex market conditions",
    agents,
    capabilities
  });

  assert.equal(result.status, "PREVIEW");
  assert.equal(result.executionStarted, false);
  assert.equal(result.requiresApprovalBeforeDelegation, true);
  assert.equal(result.executionChannel, "INTERNAL_ADMIN");
  assert.equal(result.paymentPolicy, "NO_AUTOMATIC_PAYMENT");
  assert.equal(result.steps[0].candidates[0].agentId, "AGENT-AFRIFOREX-001");
});

test("excludes suspended agents and disabled capabilities", () => {
  const result = buildAfriAICommandPlan({
    objective: "Analyze forex market conditions",
    agents,
    capabilities: capabilities.map(item => ({
      ...item,
      enabled: false
    }))
  });

  assert.equal(result.candidateCount, 0);
});

test("does not select AfriAICommand itself", () => {
  const result = buildAfriAICommandPlan({
    objective: "AfriAICommand execute internal command",
    requesterAgentId: "AGENT-AFRIAICOMMAND-001",
    agents: [{
      id: "AGENT-AFRIAICOMMAND-001",
      name: "AfriAICommand Agent",
      status: "ACTIVE",
      capabilities: ["afriaicommand.execute"]
    }],
    capabilities: [{
      id: "afriaicommand.execute",
      description: "Execute internal command",
      enabled: true
    }]
  });

  assert.equal(result.candidateCount, 0);
});

test("validated structured proposals require independent trusted approval", () => {
  const result = validateAfriAICommandPlan({
    objective: "Analyze forex market conditions",
    proposedPlan: {
      summary: "Analyze current market conditions",
      steps: [{
        agentId: "AGENT-AFRIFOREX-001",
        capability: "market.analyze",
        task: "Analyze forex market conditions",
        dependsOn: []
      }]
    },
    agents,
    capabilities
  });

  assert.equal(result.status, "PREVIEW");
  assert.equal(result.planningMode, "AI_STRUCTURED");
  assert.equal(result.executionStarted, false);
  assert.equal(result.requiresApprovalBeforeDelegation, true);
  assert.match(result.message, /independent trusted approval/i);
});

test("rejects empty objectives", () => {
  assert.throws(
    () => buildAfriAICommandPlan({ objective: " " }),
    { message: "AFRIAICOMMAND_OBJECTIVE_REQUIRED" }
  );
});


test("AI planner prompt requires minimal, correctly paired delegation", async () => {
  let capturedPrompt = "";
  await buildAfriAICommandPlanWithAI({
    objective: "Analyze forex market conditions", agents, capabilities,
    reasoner: async prompt => {
      capturedPrompt = prompt;
      return { ok: true, provider: "ollama", content: JSON.stringify({
        summary: "Analyze forex market conditions",
        steps: [{ agentId: "AGENT-AFRIFOREX-001", capability: "market.analyze", task: "Analyze forex market conditions", dependsOn: [] }]
      }) };
    }
  });
  assert.match(capturedPrompt, /minimum number of agents and steps/i);
  assert.match(capturedPrompt, /Do NOT create a step for every eligible agent/i);
  assert.match(capturedPrompt, /same agent entry/i);
  assert.match(capturedPrompt, /summary MUST be a meaningful, non-empty/i);
});

test("AI planner blocks proposals with an empty summary", async () => {
  const result = await buildAfriAICommandPlanWithAI({
    objective: "Analyze forex market conditions", agents, capabilities,
    reasoner: async () => ({ ok: true, provider: "ollama", content: JSON.stringify({
      summary: " ",
      steps: [{ agentId: "AGENT-AFRIFOREX-001", capability: "market.analyze", task: "Analyze forex", dependsOn: [] }]
    }) })
  });
  assert.equal(result.status, "BLOCKED");
  assert.equal(result.error, "AFRI_AGENT_EXECUTION_PLAN_SUMMARY_INVALID");
  assert.equal(result.executionStarted, false);
  assert.deepEqual(result.steps, []);
});

test("AI planner blocks a capability not assigned to the selected agent", async () => {
  const result = await buildAfriAICommandPlanWithAI({
    objective: "Analyze forex market conditions", agents, capabilities,
    reasoner: async () => ({ ok: true, provider: "ollama", content: JSON.stringify({
      summary: "Analyze forex market conditions",
      steps: [{ agentId: "AGENT-AFRIFOREX-001", capability: "research.analyze", task: "Analyze forex", dependsOn: [] }]
    }) })
  });
  assert.equal(result.status, "BLOCKED");
  assert.equal(result.error, "AFRI_AGENT_EXECUTION_PLAN_CAPABILITY_NOT_ELIGIBLE");
  assert.equal(result.executionStarted, false);
  assert.deepEqual(result.steps, []);
});
