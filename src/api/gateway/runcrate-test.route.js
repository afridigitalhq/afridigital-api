import AfriDigitalAIGateway from "../../../modules/afridigital-ai/runtime/AfriDigitalAI.js";
import { createOllamaDiagnosticsAuthorization } from "./ollama-diagnostics-auth.js";

const PROMPT = "Explain AfriCommerce in one sentence.";
const MAX_DURATION_MS = 30000;
const MAX_RESULT_LENGTH = 2000;

const SAFE_RUNCRATE_ERRORS = new Set([
  "AFRI_RUNCRATE_API_KEY_MISSING",
  "AFRI_RUNCRATE_AUTH_FAILED",
  "AFRI_RUNCRATE_PROMPT_TOO_LARGE",
  "AFRI_RUNCRATE_RATE_LIMITED",
  "AFRI_RUNCRATE_OVERLOADED",
  "AFRI_RUNCRATE_UPSTREAM_ERROR",
  "AFRI_RUNCRATE_TIMEOUT",
  "AFRI_RUNCRATE_REQUEST_FAILED",
  "AFRI_RUNCRATE_NO_CHOICES",
  "AFRI_RUNCRATE_MISSING_MESSAGE",
  "AFRI_RUNCRATE_MISSING_CONTENT",
  "AFRI_RUNCRATE_INVALID_CONTENT",
  "AFRI_RUNCRATE_EMPTY_CONTENT",
  "AFRI_RUNCRATE_FINISHED_WITHOUT_TEXT"
]);

export default function runcrateTestRoute(app, {
  generationGateway = AfriDigitalAIGateway,
  timeoutMs = MAX_DURATION_MS,
  ...authOptions
} = {}) {
  const requireDiagnosticsAdmin =
    createOllamaDiagnosticsAuthorization(authOptions);

  app.get("/api/afriai/runcrate-test", requireDiagnosticsAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const started = Date.now();
    let timer;

    try {
      const result = await Promise.race([
        Promise.resolve().then(() => generationGateway.generate({
          prompt: PROMPT,
          profile: "conversation",
          provider: "runcrate",
          options: { maxOutputTokens: 512 }
        })),
        new Promise((_, reject) => {
          const limit = Math.min(
            Math.max(Number(timeoutMs) || MAX_DURATION_MS, 1),
            MAX_DURATION_MS
          );
          timer = setTimeout(() => {
            const error = new Error("RUNCRATE_DIAGNOSTIC_TIMEOUT");
            error.code = "RUNCRATE_DIAGNOSTIC_TIMEOUT";
            reject(error);
          }, limit);
        })
      ]);

      const content = result?.ok === true && typeof result.content === "string"
        ? result.content.trim().slice(0, MAX_RESULT_LENGTH)
        : "";

      if (!content) {
        return res.status(502).json({
          provider: "runcrate",
          status: "EMPTY_RESPONSE",
          error: "RUNCRATE_DIAGNOSTIC_FAILED",
          model: result?.model || null,
          durationMs: Date.now() - started
        });
      }

      return res.json({
        provider: "runcrate",
        status: "SUCCESS",
        model: result.model || null,
        durationMs: Date.now() - started,
        result: content
      });
    } catch (error) {
      const timedOut = error?.code === "RUNCRATE_DIAGNOSTIC_TIMEOUT";
      const providerError = SAFE_RUNCRATE_ERRORS.has(error?.message)
        ? error.message
        : "RUNCRATE_DIAGNOSTIC_FAILED";

      return res.status(timedOut ? 504 : 502).json({
        provider: "runcrate",
        status: timedOut ? "TIMEOUT" : "FAILED",
        error: timedOut ? "RUNCRATE_DIAGNOSTIC_TIMEOUT" : providerError,
        durationMs: Date.now() - started
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  });
}
