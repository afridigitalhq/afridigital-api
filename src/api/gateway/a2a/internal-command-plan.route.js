import express from "express";
import { createAfriIdentityAuthenticationMiddleware } from "../../../afriidentity/middleware/AfriIdentityAuthenticationMiddleware.js";
import { getAfriAgentApprovalRuntime } from "../../../platform/agent/harness/approval/AfriAgentApprovalRuntime.js";

const PATH = "/api/a2a/internal/command/plan";
const jsonBody = express.json({ limit: "16kb", strict: true });

function sendError(res, error) {
  const code = typeof error?.message === "string" &&
    /^[A-Z0-9_:-]{1,100}$/.test(error.message)
    ? error.message
    : "AFRIAICOMMAND_PLANNING_FAILED";
  const status = code.includes("NOT_INITIALIZED") ||
    code.includes("UNAVAILABLE") ||
    code.includes("POSTGRES") ||
    code.includes("IDENTITY_SERVICE")
    ? 503
    : code.includes("FORBIDDEN") ? 403 : 400;
  return res.status(status).json({ error: { code } });
}

function requireIdentity(req, res, next, getRuntime) {
  let runtime;
  try {
    runtime = getRuntime();
  } catch {
    return res.status(503).json({
      error: { code: "AFRI_AGENT_APPROVAL_RUNTIME_NOT_INITIALIZED" }
    });
  }

  let middleware;
  try {
    middleware = createAfriIdentityAuthenticationMiddleware({
      sessionService: runtime.sessionService
    });
  } catch {
    return res.status(503).json({
      error: { code: "AFRI_IDENTITY_AUTHENTICATION_UNAVAILABLE" }
    });
  }

  return middleware(req, res, () => {
    Promise.resolve(runtime.sessionService.verifyPrincipal(req.auth))
      .then(principal => {
        if (!principal) {
          res.status(401).json({
            error: { code: "AFRI_IDENTITY_PRINCIPAL_INVALID" }
          });
          return;
        }
        req.commandRuntime = runtime.commandRuntime;
        return next();
      })
      .catch(() => {
        res.status(503).json({
          error: { code: "AFRI_IDENTITY_VERIFICATION_UNAVAILABLE" }
        });
      });
  });
}

const handle = callback => (req, res) => {
  Promise.resolve(callback(req, res)).catch(error => sendError(res, error));
};

export default function internalCommandPlanRoute(
  app,
  { getRuntime = getAfriAgentApprovalRuntime } = {}
) {
  const authenticate = (req, res, next) =>
    requireIdentity(req, res, next, getRuntime);

  app.post(PATH, jsonBody, authenticate, handle(async (req, res) => {
    const objective = req.body?.objective;
    if (
      typeof objective !== "string" ||
      !objective.trim() ||
      objective.length > 2000
    ) {
      throw new Error("AFRIAICOMMAND_OBJECTIVE_INVALID");
    }

    if (typeof req.commandRuntime?.plan !== "function") {
      throw new Error("AFRIAICOMMAND_RUNTIME_UNAVAILABLE");
    }

    const plan = await req.commandRuntime.plan(objective.trim());
    return res.json({ planningOnly: true, plan });
  }));
}
