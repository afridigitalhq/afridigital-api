import { createHash, timingSafeEqual } from "node:crypto";
import { getAfriIdentityRuntime } from "../../afriidentity/bootstrap/index.js";

const TARGET_EMAIL = "afridigitalhq@gmail.com";
const HASH_PATTERN = /^scrypt\$16384\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/i;

function secretMatches(supplied, configured) {
  if (typeof supplied !== "string" || !supplied ||
      typeof configured !== "string" || configured.length < 43) return false;
  return timingSafeEqual(
    createHash("sha256").update(supplied, "utf8").digest(),
    createHash("sha256").update(configured, "utf8").digest()
  );
}

export default function identityDiagnosticsRoute(app, {
  getIdentityRuntime = getAfriIdentityRuntime,
  getDiagnosticsSecret = () => process.env.AFRI_IDENTITY_DIAGNOSTICS_SECRET
} = {}) {
  app.get("/api/identity/internal-admin-diagnostic", async (req, res) => {
    res.setHeader?.("Cache-Control", "no-store");
    const supplied = typeof req.get === "function"
      ? req.get("x-afri-diagnostics-secret")
      : req.headers?.["x-afri-diagnostics-secret"];

    if (!secretMatches(supplied, getDiagnosticsSecret())) {
      return res.status(404).json({ error: "NOT_FOUND" });
    }

    try {
      const runtime = getIdentityRuntime();
      const user = await runtime.repository.findUserByEmail(TARGET_EMAIL);
      const roles = user
        ? await runtime.repository.listUserRoles(user.userId)
        : [];
      const database = await runtime.repository.pool.query(
        "SELECT current_database() AS database_name"
      );

      return res.status(200).json({
        databaseName: database.rows?.[0]?.database_name ?? null,
        adminExists: Boolean(user),
        accountStatus: user?.status ?? "MISSING",
        diagnosticsAdminRole: roles.includes("AFRIAI_DIAGNOSTICS_ADMIN"),
        expectedScryptFormat: Boolean(
          user && typeof user.passwordHash === "string" &&
          HASH_PATTERN.test(user.passwordHash)
        )
      });
    } catch {
      return res.status(503).json({
        error: "IDENTITY_DIAGNOSTICS_UNAVAILABLE"
      });
    }
  });
}
