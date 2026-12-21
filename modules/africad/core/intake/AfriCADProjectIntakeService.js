const WORKFLOWS = ["NEW_DESIGN", "EXISTING_ANALYSIS", "EXISTING_UPGRADE"];
export function classifyAfriCADWorkflow(input = {}) {
  const signals = [];
  if (input.site || input.coordinates || input.survey || input.brief) signals.push("NEW_DESIGN");
  if (input.drawings?.length || input.documents?.length || input.uploads?.length) signals.push("EXISTING_ANALYSIS");
  if (input.existingProject || input.upgradeRequest) signals.push("EXISTING_UPGRADE");
  const unique = [...new Set(signals)];
  if (input.workflowOverride) {
    if (!WORKFLOWS.includes(input.workflowOverride)) throw new Error("INVALID_WORKFLOW_OVERRIDE");
    return { workflow: input.workflowOverride, overridden: true, signals: unique };
  }
  if (unique.length === 1) return { workflow: unique[0], overridden: false, signals: unique };
  return { workflow: "NEEDS_CLASSIFICATION", overridden: false, signals: unique };
}
export function validateAfriCADCoordinates(points = []) {
  if (!Array.isArray(points) || points.length < 3) return { valid: false, reason: "AT_LEAST_THREE_POINTS_REQUIRED" };
  for (const point of points) {
    if (!Number.isFinite(point.latitude) || point.latitude < -90 || point.latitude > 90 ||
        !Number.isFinite(point.longitude) || point.longitude < -180 || point.longitude > 180) {
      return { valid: false, reason: "INVALID_LATITUDE_OR_LONGITUDE" };
    }
  }
  const distinct = new Set(points.map(p => p.latitude + "," + p.longitude));
  if (distinct.size < 3) return { valid: false, reason: "THREE_DISTINCT_POINTS_REQUIRED" };
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    area += a.longitude * b.latitude - b.longitude * a.latitude;
  }
  if (Math.abs(area) < 1e-12) return { valid: false, reason: "DEGENERATE_BOUNDARY" };
  return { valid: true, pointCount: points.length, closedForValidation: true, crs: "WGS84_REQUIRED_OR_CONFIRM" };
}
export function createAfriCADProjectIntakeService() {
  return {
    classify: classifyAfriCADWorkflow,
    validateCoordinates: validateAfriCADCoordinates,
    intake(input = {}) {
      const classification = classifyAfriCADWorkflow(input);
      const coordinateValidation = input.coordinates ? validateAfriCADCoordinates(input.coordinates) : null;
      return Object.freeze({
        classification,
        coordinateValidation,
        status: classification.workflow === "NEEDS_CLASSIFICATION" ? "NEEDS_CLASSIFICATION" :
          coordinateValidation?.valid === false ? "REQUIRES_REVIEW" : "INTAKE_RECORDED"
      });
    }
  };
}
