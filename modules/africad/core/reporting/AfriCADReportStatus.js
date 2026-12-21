export const AFRICAD_REPORT_STATUSES = Object.freeze([
  "CALCULATED",
  "ESTIMATED",
  "VERIFIED",
  "UNVERIFIED",
  "APPROVED",
  "REJECTED",
  "NOT_APPLICABLE"
]);

export function isAfriCADReportStatus(value) {
  return AFRICAD_REPORT_STATUSES.includes(value);
}
