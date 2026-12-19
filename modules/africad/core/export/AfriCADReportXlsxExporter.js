import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const fail = code => { throw new Error(code); };

const SHEETS = Object.freeze([
  "Summary", "Results", "Assumptions", "Warnings", "Issues", "Provenance", "Partitions"
]);

const escapeXml = value => String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&apos;");

function cellValue(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function worksheet(rows) {
  const xmlRows = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const reference = `${String.fromCharCode(65 + columnIndex)}${rowIndex + 1}`;
      if (typeof value === "number" && Number.isFinite(value)) {
        return `<c r="${reference}"><v>${value}</v></c>`;
      }
      const text = escapeXml(cellValue(value));
      return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
    }).join("");
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${xmlRows}</sheetData></worksheet>`;
}

function collectRows(report, collection) {
  const rows = [[
    "report_id", "project_id", "discipline", "revision",
    "generated_at", "report_status", "section_id",
    "section_title", "section_status", "record_index", "field", "value"
  ]];

  for (const section of report.sections) {
    const entries = section[collection] ?? [];
    if (!Array.isArray(entries)) fail("AFRICAD_XLSX_SECTION_COLLECTION_INVALID");

    entries.forEach((entry, index) => {
      const fields = entry && typeof entry === "object" && !Array.isArray(entry)
        ? Object.entries(entry)
        : [["value", entry]];

      for (const [field, value] of fields) {
        rows.push([
          report.id, report.projectId, report.discipline, report.revision,
          report.generatedAt, report.status, section.id, section.title,
          section.status, index + 1, field, cellValue(value)
        ]);
      }
    });
  }

  return rows;
}

function collectPartitionRows(report) {
  const rows = [[
    "report_id", "project_id", "section_id", "storey_id", "storey_name",
    "arrangement", "clear_passage_width_mm", "partition_id", "partition_type",
    "room_a", "room_b", "material", "length_mm", "thickness_mm",
    "height_mm", "single_face_area_m2", "both_faces_area_m2", "volume_m3"
  ]];
  for (const section of report.sections) {
    if (section.id !== "architectural-room-schedule") continue;
    for (const result of section.results ?? []) {
      for (const storey of result?.storeys ?? []) {
        for (const item of storey.partitionQuantities ?? []) {
          rows.push([
            report.id, report.projectId, section.id, storey.id, storey.name,
            storey.livingDiningArrangement ?? "OPEN_PLAN",
            storey.clearPassageWidthMm ?? 1200,
            item.id, item.type, item.roomA, item.roomB, item.material ?? "",
            item.lengthMm, item.thicknessMm, item.heightMm,
            item.singleFaceAreaM2, item.bothFacesAreaM2, item.volumeM3
          ]);
        }
      }
    }
  }
  return rows;
}

function buildSheets(report) {
  const summary = [
    ["AfriCAD Engineering Report"],
    ["Report ID", report.id],
    ["Project ID", report.projectId],
    ["Discipline", report.discipline],
    ["Report Revision", report.revision],
    ["Generated At", report.generatedAt],
    ["Report Status", report.status],
    ["Approval", report.approval],
    ["Section Count", report.sections.length]
  ];

  const results = collectRows(report, "results");
  const assumptions = collectRows(report, "assumptions");
  const warnings = collectRows(report, "warnings");
  const issues = collectRows(report, "issues");

  const provenance = [
    ["Provenance Field", "Value"],
    ["Source", report.source],
    ["Standards", report.standards]
  ];

  const partitions = collectPartitionRows(report);
  return [summary, results, assumptions, warnings, issues, provenance, partitions];
}

export async function exportAfriCADReportToXlsx(report, outputPath) {
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    fail("AFRICAD_XLSX_REPORT_INVALID");
  }

  for (const key of ["id", "projectId", "discipline", "revision", "generatedAt", "status"]) {
    if (typeof report[key] !== "string" || !report[key].trim()) {
      fail("AFRICAD_XLSX_REPORT_METADATA_INVALID");
    }
  }

  if (!Array.isArray(report.sections)) fail("AFRICAD_XLSX_REPORT_SECTIONS_INVALID");
  if (typeof outputPath !== "string" || !outputPath.trim()) fail("AFRICAD_XLSX_OUTPUT_PATH_REQUIRED");

  const sheets = buildSheets(report);
  const workspace = await mkdtemp(join(tmpdir(), "africad-xlsx-"));

  try {
    const root = join(workspace, "package");
    const xl = join(root, "xl");
    const worksheets = join(xl, "worksheets");
    await mkdir(worksheets, { recursive: true });

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${SHEETS.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`;

    const relationships = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

    const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${SHEETS.map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;

    const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${SHEETS.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`;

    await writeFile(join(root, "[Content_Types].xml"), contentTypes);
    await mkdir(join(root, "_rels"), { recursive: true });
    await writeFile(join(root, "_rels", ".rels"), relationships);
    await writeFile(join(xl, "workbook.xml"), workbook);
    await mkdir(join(xl, "_rels"), { recursive: true });
    await writeFile(join(xl, "_rels", "workbook.xml.rels"), workbookRels);

    for (let i = 0; i < sheets.length; i++) {
      await writeFile(join(worksheets, `sheet${i + 1}.xml`), worksheet(sheets[i]));
    }

    await execFileAsync("zip", ["-q", "-r", outputPath, "."], { cwd: root });
    return { outputPath, sheetCount: sheets.length, sheets: SHEETS };
  } catch (error) {
    throw error;
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

export const AFRICAD_REPORT_XLSX_SHEETS = SHEETS;
