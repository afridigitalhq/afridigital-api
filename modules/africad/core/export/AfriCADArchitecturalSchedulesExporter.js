import { createAfriCADMultiPagePdf } from "./AfriCADElevationPdfExporter.js";
import { validateArchitecturalSchedules } from "../drawing/AfriCADArchitecturalPackageRegister.js";

const PT_PER_MM = 72 / 25.4;
const PAGE_WIDTH_MM = 420;
const PAGE_HEIGHT_MM = 297;
const ROWS_PER_PAGE = 22;
const fail = code => { throw new Error(code); };
const fmt = n => {
  if (!Number.isFinite(n)) fail("AFRICAD_ARCHITECTURAL_SCHEDULES_PDF_COORDINATE_INVALID");
  return Number(n.toFixed(3)).toString();
};
const pdfSafe = value => String(value ?? "").replace(/[^\x20-\x7E\u00B2]/g, "?");
const esc = value => pdfSafe(value)
  .replace(/\\/g, "\\\\")
  .replace(/\(/g, "\\(")
  .replace(/\)/g, "\\)");

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function dimensionText(dimensions) {
  return Object.entries(dimensions ?? {})
    .map(([key, entry]) => `${key}=${entry?.valueMm ?? ""} (${entry?.source ?? "NOT_MODELLED"})`)
    .join("; ");
}

export function createAfriCADArchitecturalSchedulesJson(schedules, { revision, modelHash } = {}) {
  validateArchitecturalSchedules(schedules, { revision, modelHash });
  return JSON.stringify(schedules, null, 2) + "\n";
}

export function createAfriCADArchitecturalSchedulesCsv(schedules, { revision, modelHash } = {}) {
  validateArchitecturalSchedules(schedules, { revision, modelHash });
  const lines = [
    `# AfriCAD architectural schedules`,
    `# revision=${revision}`,
    `# model_hash=${modelHash}`,
    `# status=UNVERIFIED units=mm`,
    ...schedules.unmodeled.map(note => `# UNMODELLED: ${note}`),
    ...schedules.limitations.map(note => `# LIMITATION: ${note}`),
    [
      "schedule", "row_id", "element_ref", "storey", "type", "description",
      "dimensions", "quantity", "quantity_unit", "derived_json",
      "revision", "model_hash", "status"
    ].join(",")
  ];
  for (const [scheduleId, schedule] of Object.entries(schedules.schedules)) {
    for (const row of schedule.rows) {
      lines.push([
        scheduleId,
        row.id,
        row.elementRef,
        row.storeyId ?? "",
        row.type ?? "",
        row.description ?? "",
        dimensionText(row.dimensions),
        row.quantity ?? "",
        row.quantityUnit ?? "",
        JSON.stringify(row.derived ?? {}),
        row.revision,
        row.modelHash,
        row.status
      ].map(csvCell).join(","));
    }
  }
  return lines.join("\n") + "\n";
}

export function createAfriCADArchitecturalSchedulesPdf(schedules, { revision, modelHash, generatedAt = new Date().toISOString() } = {}) {
  validateArchitecturalSchedules(schedules, { revision, modelHash });
  const streams = [];
  const pageText = (commands, value, xMm, yMm, size = 7, bold = false) =>
    commands.push(`BT /${bold ? "F2" : "F1"} ${fmt(size)} Tf ${fmt(xMm * PT_PER_MM)} ${fmt(yMm * PT_PER_MM)} Td (${esc(value)}) Tj ET`);

  const header = (commands, title, sheet, scheduleId) => {
    commands.push(`% AFRICAD_ARCHITECTURAL_SCHEDULES SHEET=${sheet} SCHEDULE=${scheduleId} REV=${revision} HASH=${modelHash}`);
    commands.push("0.6 w");
    commands.push(`${fmt(12 * PT_PER_MM)} ${fmt(10 * PT_PER_MM)} ${fmt((PAGE_WIDTH_MM - 24) * PT_PER_MM)} ${fmt(38 * PT_PER_MM)} re S`);
    commands.push(`${fmt(12 * PT_PER_MM)} ${fmt(32 * PT_PER_MM)} m ${fmt((PAGE_WIDTH_MM - 12) * PT_PER_MM)} ${fmt(32 * PT_PER_MM)} l S`);
    pageText(commands, title, 16, 40, 11, true);
    pageText(commands, `PROJECT: ${schedules.projectName ?? schedules.projectId ?? "AfriCAD Architectural Drawing"} | STATUS: UNVERIFIED`, 16, 35, 7);
    pageText(commands, `SCALE: N/A (SCHEDULE) | UNITS: mm, m2, m3, count | REV: ${revision} | MODEL HASH: ${modelHash}`, 16, 26, 6.5, true);
    pageText(commands, `SHEET ${sheet} | DATE: ${generatedAt} | CANONICAL ARCHITECTURAL SCHEDULES`, 16, 20, 6);
    pageText(commands, `TOTALS: ${JSON.stringify(schedules.schedules[scheduleId]?.totals ?? {})}`, 16, 14, 5.5);
  };

  const columns = [
    { key: "row", label: "ROW", x: 14, max: 4 },
    { key: "elementRef", label: "ELEMENT REF", x: 24, max: 50 },
    { key: "storey", label: "STOREY", x: 134, max: 16 },
    { key: "type", label: "TYPE", x: 168, max: 24 },
    { key: "description", label: "DESCRIPTION", x: 214, max: 28 },
    { key: "dimensions", label: "DIMENSIONS (mm)", x: 264, max: 40 },
    { key: "quantity", label: "QTY", x: 350, max: 12 },
    { key: "unit", label: "UNIT", x: 378, max: 10 }
  ];

  for (const [scheduleId, schedule] of Object.entries(schedules.schedules)) {
    for (let offset = 0; offset < schedule.rows.length; offset += ROWS_PER_PAGE) {
      const sheet = streams.length + 1;
      const chunk = schedule.rows.slice(offset, offset + ROWS_PER_PAGE);
      const commands = [];
      header(commands, `${schedule.title} (${offset + 1}-${offset + chunk.length} of ${schedule.rowCount})`, sheet, scheduleId);
      const yHeader = 272;
      commands.push("0.6 w");
      commands.push(`${fmt(12 * PT_PER_MM)} ${fmt(256 * PT_PER_MM)} ${fmt((PAGE_WIDTH_MM - 24) * PT_PER_MM)} ${fmt(0.3 * PT_PER_MM)} re S`);
      for (const column of columns) pageText(commands, column.label, column.x, yHeader, 5.8, true);
      chunk.forEach((row, i) => {
        const y = yHeader - 8 - i * 9.2;
        const values = {
          row: offset + i + 1,
          elementRef: row.elementRef,
          storey: row.storeyId ?? "-",
          type: row.type ?? "-",
          description: row.description ?? "-",
          dimensions: dimensionText(row.dimensions).replace(/ \(canonical[^)]*\)/g, ""),
          quantity: row.quantity ?? "NOT_MODELLED",
          unit: row.quantityUnit ?? "-"
        };
        for (const column of columns) {
          const text = pdfSafe(values[column.key]).slice(0, column.max);
          pageText(commands, text, column.x, y, 5.2, false);
        }
      });
      streams.push(commands.join("\n"));
    }
  }

  // Unmodelled notes can exceed one A3 sheet for multi-storey/multi-section
  // models; paginate them instead of drawing past the title block.
  const NOTES_PER_PAGE = 26;
  const noteGroups = [
    { heading: `UNMODELLED / MISSING INFORMATION (${schedules.unmodeled.length}):`, items: schedules.unmodeled },
    { heading: "LIMITATIONS:", items: schedules.limitations }
  ];
  let noteCommands = null;
  let y = 262;
  let linesOnPage = 0;
  let notesSheet = 0;
  const finishNotesPage = () => {
    if (noteCommands) streams.push(noteCommands.join("\n"));
  };
  const startNotesPage = () => {
    finishNotesPage();
    notesSheet += 1;
    noteCommands = [];
    header(
      noteCommands,
      notesSheet === 1
        ? "Unmodelled, missing and unverified architectural information"
        : `Unmodelled, missing and unverified architectural information (sheet ${notesSheet})`,
      streams.length + 1,
      "unmodeled"
    );
    y = 262;
    linesOnPage = 0;
  };
  const pushLine = (value, size, bold) => {
    if (linesOnPage >= NOTES_PER_PAGE) startNotesPage();
    pageText(noteCommands, value, 16, y, size, bold);
    y -= bold ? 8 : 6.2;
    linesOnPage += 1;
  };
  startNotesPage();
  for (const group of noteGroups) {
    pushLine(group.heading, 7, true);
    for (const note of group.items) pushLine(`- ${pdfSafe(note).slice(0, 130)}`, 5.5, false);
  }
  finishNotesPage();

  return createAfriCADMultiPagePdf(
    PAGE_WIDTH_MM * PT_PER_MM,
    PAGE_HEIGHT_MM * PT_PER_MM,
    streams
  );
}

export function createAfriCADArchitecturalScheduleArtifacts(schedules, options = {}) {
  const { revision = schedules?.revision, modelHash = schedules?.modelHash } = options;
  validateArchitecturalSchedules(schedules, { revision, modelHash });
  return Object.freeze({
    json: createAfriCADArchitecturalSchedulesJson(schedules, { revision, modelHash }),
    csv: createAfriCADArchitecturalSchedulesCsv(schedules, { revision, modelHash }),
    pdf: createAfriCADArchitecturalSchedulesPdf(schedules, { revision, modelHash, generatedAt: options.generatedAt })
  });
}

export default createAfriCADArchitecturalScheduleArtifacts;
