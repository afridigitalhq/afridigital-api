import AfriDigitalAIGateway from "../../../afridigital-ai/runtime/AfriDigitalAI.js";
import AfriBuildBuildIntelligence from "../../intelligence/AfriBuildBuildIntelligence.js";

export function createOllamaBuilderAdapter({
  generationGateway = AfriDigitalAIGateway,
  buildIntelligence = AfriBuildBuildIntelligence
} = {}) {
  return {
    name: "ollama-builder",

    capabilities: [
      "generate",
      "preview"
    ],

    async generate(request = {}) {
      const intelligence = buildIntelligence.analyze({
        type: "UI",
        buildType: request.type || "web_app",
        prompt: request.prompt
      });

      const prompt = `
You are AfriBuild, an autonomous application builder.

Build:
${request.type || "web_app"}

User request:
${request.prompt || ""}

Use ecosystem intelligence:

Previous successful builds:
${JSON.stringify(intelligence.previousBuilds)}

Recommended creators:
${JSON.stringify(intelligence.recommendations)}

Generate:
- application structure
- components
- styling approach
- required files
- technical stack

Make the UI modern, scalable and mobile friendly.
`;

      try {
        const response = await generationGateway.generate({
          prompt,
          profile: "design"
        });

        if (typeof response?.content !== "string" || !response.content.trim()) {
          return {
            provider: this.name,
            status: "FAILED",
            reason: "LLM_EMPTY_RESPONSE"
          };
        }

        return {
          provider: "AfriDigital",
          engine: "AfriBuild",
          status: "GENERATED",
          output: response.content
        };
      } catch {
        return {
          provider: this.name,
          status: "FAILED",
          reason: "LLM_GENERATION_FAILED"
        };
      }
    }
  };
}

const OllamaBuilderAdapter = createOllamaBuilderAdapter();

export default OllamaBuilderAdapter;
