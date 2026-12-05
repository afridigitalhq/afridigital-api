import AfriDigitalAIGateway from "../../afridigital-ai/runtime/AfriDigitalAI.js";

const FALLBACK_ANALYSIS = {
  rootCause: "Unable to parse structured diagnosis",
  confidence: "LOW",
  riskLevel: "UNKNOWN",
  recommendedAction: "Review evidence manually"
};

function parseAnalysis(content) {
  if (typeof content !== "string" || !content.trim()) {
    return FALLBACK_ANALYSIS;
  }

  const cleaned = content
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return FALLBACK_ANALYSIS;
    }
    return {
      rootCause: typeof parsed.rootCause === "string" ? parsed.rootCause : FALLBACK_ANALYSIS.rootCause,
      confidence: typeof parsed.confidence === "string" ? parsed.confidence : FALLBACK_ANALYSIS.confidence,
      riskLevel: typeof parsed.riskLevel === "string" ? parsed.riskLevel : FALLBACK_ANALYSIS.riskLevel,
      recommendedAction: typeof parsed.recommendedAction === "string" ? parsed.recommendedAction : FALLBACK_ANALYSIS.recommendedAction
    };
  } catch {
    return FALLBACK_ANALYSIS;
  }
}

export function createAfriAIRootCauseEngine({
  generationGateway = AfriDigitalAIGateway
} = {}) {
  return {
    async analyze(evidence) {
      const prompt = `
You are AfriAI Root Cause Engine.
Analyze this engineering evidence:
${JSON.stringify(evidence, null, 2)}
Return JSON:
{
  "rootCause":"",
  "confidence":"",
  "riskLevel":"",
  "recommendedAction":""
}
`;

      let analysis = FALLBACK_ANALYSIS;
      try {
        const response = await generationGateway.generate({
          prompt,
          profile: "debugging",
          options: { responseFormat: "json" }
        });
        analysis = parseAnalysis(response?.content);
      } catch {
        // Return the safe manual-review result.
      }

      return {
        engine: "AfriAI Root Cause Engine",
        evidence,
        analysis,
        status: "ROOT_CAUSE_ANALYZED"
      };
    }
  };
}

const AfriAIRootCauseEngine = createAfriAIRootCauseEngine();

export default AfriAIRootCauseEngine;
