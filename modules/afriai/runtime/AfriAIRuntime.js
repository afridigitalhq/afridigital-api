import KnowledgeProvider from "../providers/KnowledgeProvider.js";
import AfriAIKnowledgeRetriever from "../knowledge-engine/AfriAIKnowledgeRetriever.js";
import AfriAIResponseNormalizer from "../response/AfriAIResponseNormalizer.js";
import AfriAIGroundingGuard from "../guards/AfriAIGroundingGuard.js";
import AfriAIKnowledgeProjection from "../prompt/AfriAIKnowledgeProjection.js";
import AfriAIExecutionTrace from "../execution/trace/AfriAIExecutionTrace.js";
import CoreTraceEngine from "../../core/trace/CoreTraceEngine.js";
import AfriDigitalAIGateway from "../../afridigital-ai/runtime/AfriDigitalAI.js";

export class AfriAIRuntime {

  constructor({generationGateway=AfriDigitalAIGateway}={}){
    this.status = "ready";
    this.generationGateway = generationGateway;
  }

  async generateStructuredPlan(prompt, { provider = null } = {}) {
    const providerLabel = String(provider || "ollama").toUpperCase();
    const errorCode = suffix => `AFRIAICOMMAND_${providerLabel}_${suffix}`;

    try {
      const result = await this.generationGateway.generate({
        prompt,
        profile: "planning",
        ...(provider ? { provider } : {})
      });

      if (typeof result?.content !== "string" || !result.content.trim()) {
        return { ok: false, code: errorCode("EMPTY_RESPONSE") };
      }

      return {
        ok: true,
        provider: result.provider || provider || "ollama",
        content: result.content
      };
    } catch (error) {
      const code = error?.message;

      if (code === "AFRI_LLM_PROVIDER_NOT_REGISTERED") {
        return { ok: false, code: errorCode("PROVIDER_MISSING") };
      }

      if (code === "AFRI_LLM_PROVIDER_UNAVAILABLE") {
        return { ok: false, code: errorCode("UNAVAILABLE") };
      }

      if (code === "AFRI_LLM_EMPTY_RESPONSE") {
        return { ok: false, code: errorCode("EMPTY_RESPONSE") };
      }

      return { ok: false, code: errorCode("GENERATION_FAILED") };
    }
  }

  async ask(message){
    const trace = AfriAIExecutionTrace.start();
    const debugRequestId = CoreTraceEngine.start("AfriAI");

    CoreTraceEngine.event(debugRequestId, "REQUEST_RECEIVED", {
      service: "AfriAI"
    });

    const knowledge = AfriAIKnowledgeRetriever.retrieve(message);
    const projectedKnowledge = AfriAIKnowledgeProjection.project(message, knowledge);
    const prompt = `You are AfriAI, the official intelligence assistant of AfriDigital.

Rules:
- Answer using only the AfriDigital knowledge provided.
- Do not invent features, products, capabilities, dates, or claims.
- Be concise and professional.
- Answer in 1-2 sentences unless the user asks for detail.

Knowledge:
${JSON.stringify(projectedKnowledge)}

User:
${message}

AfriAI:`;

    let selectedResponse = null;
    let selectedProvider = null;

    try {
      const result = await this.generationGateway.generate({
        prompt,
        profile: "conversation"
      });
      const reply = result?.content;
      const provider = result?.provider || "unknown";

      trace.providersChecked.push({
        provider,
        status: typeof reply === "string" && reply.trim() ? "READY" : "EMPTY_RESPONSE"
      });

      if (typeof reply === "string" && reply.trim()) {
        const grounding = AfriAIGroundingGuard.evaluate(reply, knowledge);
        CoreTraceEngine.event(debugRequestId, "GROUNDING_VALIDATION", {
          supported: grounding.supported,
          status: grounding.status,
          unsupportedClaimCount: grounding.unsupportedClaims.length
        });
        if (grounding.supported) {
          selectedResponse = reply;
          selectedProvider = provider;
        }
      }
    } catch {
      trace.providersChecked.push({
        provider: "shared-gateway",
        status: "UNAVAILABLE"
      });
    }

    if (!selectedResponse) {
      trace.providersChecked.push({
        provider: KnowledgeProvider.name,
        status: "FALLBACK"
      });
      try {
        const fallback = await KnowledgeProvider.generate(prompt);
        const normalizedFallback = AfriAIResponseNormalizer.normalize(fallback);
        if (
          normalizedFallback.provider === "knowledge" &&
          normalizedFallback.grounded === true &&
          normalizedFallback.status === "READY" &&
          typeof normalizedFallback.reply === "string" &&
          normalizedFallback.reply.trim()
        ) {
          selectedResponse = fallback;
          selectedProvider = "knowledge";
        }
      } catch {
        // Keep the safe no-provider response.
      }
    }

    if (!selectedResponse) {
      CoreTraceEngine.event(debugRequestId, "FINAL_OUTPUT", {
        provider: "runtime",
        status: "NO_PROVIDER_AVAILABLE"
      });
      return JSON.stringify({
        provider: "runtime",
        status: "NO_PROVIDER_AVAILABLE",
        knowledge
      });
    }

    trace.selectedProvider = selectedProvider;
    const normalized = AfriAIResponseNormalizer.normalize(
      selectedResponse,
      { provider: selectedProvider }
    );
    normalized.trace = AfriAIExecutionTrace.finish(trace, {
      selectedProvider
    });
    CoreTraceEngine.event(debugRequestId, "FINAL_OUTPUT", {
      provider: normalized.provider,
      status: normalized.status
    });
    normalized.debug = CoreTraceEngine.finish(debugRequestId);
    return normalized;
  }

}

export const afriAIRuntime = new AfriAIRuntime();

export function init(server){
  console.log("🧠 AfriAI Runtime initialized");
}

export default afriAIRuntime;
