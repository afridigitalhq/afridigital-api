import { writeFile } from "node:fs/promises";

const fail = code => { throw new Error(code); };

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 48;
const BOTTOM = 54;
const LINE_HEIGHT = 14;

function pdfEscape(value) {
  return String(value ?? "")
    .replace(/[^\x20-\x7E]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function printable(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return "[Unserializable value]";
    }
  }
  return String(value);
}

function wrapText(value, maxLength = 88) {
  const words = printable(value).split(/\s+/);
  const lines = [];
  let line = "";

  for (const word of words) {
    if (!word) continue;

    if (word.length > maxLength) {
      if (line) lines.push(line);
      line = "";
      for (let i = 0; i < word.length; i += maxLength) {
        lines.push(word.slice(i, i + maxLength));
      }
      continue;
    }

    if (line && `${line} ${word}`.length > maxLength) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }

  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function makePages(report) {
  const pages = [[]];
  let page = 0;
  let y = PAGE_HEIGHT - MARGIN;

  const addPage = () => {
    pages.push([]);
    page++;
    y = PAGE_HEIGHT - MARGIN;
    pages[page].push({ type: "text", text: "AfriCAD Engineering Report", size: 10, bold: true, y });
    y -= LINE_HEIGHT * 2;
  };

  const ensureSpace = (height = LINE_HEIGHT) => {
    if (y - height < BOTTOM) addPage();
  };

  const addLine = (value, options = {}) => {
    const lines = wrapText(value, options.maxLength ?? 88);
    for (const line of lines) {
      ensureSpace();
      pages[page].push({
        type: "text",
        text: line,
        size: options.size ?? 9,
        bold: Boolean(options.bold),
        y
      });
      y -= LINE_HEIGHT;
    }
  };

  const addHeading = value => {
    ensureSpace(LINE_HEIGHT * 2);
    y -= 5;
    addLine(value, { size: 12, bold: true });
    y -= 3;
  };

  addLine("AFRIDIGITAL | AFRICAD", { size: 9, bold: true });
  addLine("ENGINEERING REPORT", { size: 18, bold: true });
  y -= 8;

  addHeading("REPORT METADATA");
  for (const [label, value] of [
    ["Report ID", report.id],
    ["Project ID", report.projectId],
    ["Discipline", report.discipline],
    ["Report Revision", report.revision],
    ["Generated At", report.generatedAt],
    ["Report Status", report.status]
  ]) {
    addLine(`${label}: ${printable(value)}`);
  }

  addLine("Approval: " + (report.approval ? printable(report.approval) : "No approval recorded"));
  y -= 5;

  if (report.status !== "VERIFIED" && report.status !== "APPROVED") {
    addHeading("IMPORTANT STATUS NOTICE");
    addLine("This report is not verified or approved.");
  }

  const hasMockMarker = JSON.stringify(report).toLowerCase().includes("mock");
  if (hasMockMarker) {
    addLine("MOCK / TEST DATA - NOT FOR CONSTRUCTION OR REGULATORY SUBMISSION.", {
      bold: true,
      size: 10
    });
  }

  for (const section of report.sections) {
    addHeading(section.title);
    addLine(`Section ID: ${section.id}`);
    addLine(`Section Status: ${section.status}`);

    for (const collection of ["results", "assumptions", "warnings", "issues"]) {
      const entries = section[collection] ?? [];
      if (!Array.isArray(entries)) fail("AFRICAD_PDF_SECTION_COLLECTION_INVALID");
      if (!entries.length) continue;

      addLine(collection.toUpperCase(), { bold: true });

      entries.forEach((entry, index) => {
        const architectureResult = collection === "results" &&
          section.id === "architectural-room-schedule" &&
          Array.isArray(entry?.storeys);
        addLine(`${index + 1}. ${architectureResult
          ? `Building type: ${String(entry.buildingType ?? "unspecified").replace(/\b\w/g, c => c.toUpperCase())} (${entry.storeyCount === 1 ? "single-level" : "multi-level"})`
          : printable(entry)}`);
        if (architectureResult) {
          addLine(`Technical storeys: ${entry.storeyCount}`);
          (entry.storeys ?? []).forEach((storey, storeyIndex) => {
            const abbreviations = ["GF", "FF", "SF", "TF"];
            const abbreviation = abbreviations[storeyIndex] ?? `${storeyIndex + 1}F`;
            addLine(`Storey ${storeyIndex + 1}: ${storey.name ?? storey.id} (${abbreviation})`);
          });
          addLine(`Rooms: ${entry.roomCount}`);
          addLine(`Total room floor area: ${entry.totalRoomFloorAreaM2} m2`);
        }
      });
    }

    if (section.id === "architectural-room-schedule") {
      for (const result of section.results ?? []) {
        if (!Array.isArray(result?.storeys)) continue;
        for (const storey of result.storeys) {
          const partitions = storey.partitionQuantities ?? [];
          addHeading(`PARTITION QUANTITY SCHEDULE - ${storey.name ?? storey.id}`);
          addLine(`Arrangement: ${storey.livingDiningArrangement ?? "OPEN_PLAN"}`);
          addLine(`Clear passage: ${storey.clearPassageWidthMm ?? 1200} mm`);
          if (!partitions.length) {
            addLine("No partitions - open-plan arrangement.");
            continue;
          }
          for (const item of partitions) {
            addLine(`Partition ${item.id}: ${item.type}; material ${item.material ?? "UNSPECIFIED"}`);
            addLine(`Length ${item.lengthMm} mm; thickness ${item.thicknessMm} mm; height ${item.heightMm} mm`);
            addLine(`Single-face area ${item.singleFaceAreaM2} m2; both-face area ${item.bothFacesAreaM2} m2; volume ${item.volumeM3} m3`);
          }
          const t = storey.partitionQuantityTotals ?? {};
          addLine(`STOREY TOTALS: ${t.partitionCount ?? partitions.length} partitions; length ${t.totalLengthMm ?? 0} mm; single-face area ${t.totalSingleFaceAreaM2 ?? 0} m2; both-face area ${t.totalBothFacesAreaM2 ?? 0} m2; volume ${t.totalVolumeM3 ?? 0} m3`, { bold: true });
        }
        const t = result.partitionQuantityTotals ?? {};
        addHeading("PROJECT PARTITION TOTALS");
        addLine(`Partitions ${t.partitionCount ?? 0}; length ${t.totalLengthMm ?? 0} mm; single-face area ${t.totalSingleFaceAreaM2 ?? 0} m2; both-face area ${t.totalBothFacesAreaM2 ?? 0} m2; volume ${t.totalVolumeM3 ?? 0} m3`);
      }
    }
  }

  addHeading("SOURCE PROVENANCE");
  addLine(report.source);

  addHeading("STANDARDS AND JURISDICTION");
  addLine(report.standards);

  return pages;
}

function buildPdf(pages) {
  const objects = [];
  const addObject = content => {
    objects.push(content);
    return objects.length;
  };

  const fontRegular = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const fontBold = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");

  const pageIds = [];
  const contentIds = [];

  for (let i = 0; i < pages.length; i++) {
    const commands = [];

    for (const item of pages[i]) {
      commands.push(
        `BT /${item.bold ? "F2" : "F1"} ${item.size} Tf ${MARGIN} ${item.y} Td (${pdfEscape(item.text)}) Tj ET`
      );
    }

    commands.push(
      `BT /F1 8 Tf ${PAGE_WIDTH - 105} 28 Td (Page ${i + 1} of ${pages.length}) Tj ET`
    );

    const stream = commands.join("\n");
    const contentId = addObject(
      `<< /Length ${Buffer.byteLength(stream, "ascii")} >>\nstream\n${stream}\nendstream`
    );
    contentIds.push(contentId);

    const pageId = addObject("");
    pageIds.push(pageId);
  }

  const pagesId = addObject(
    `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`
  );

  pageIds.forEach((pageId, i) => {
    objects[pageId - 1] =
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      `/Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> ` +
      `/Contents ${contentIds[i]} 0 R >>`;
  });

  const catalogId = addObject(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

  let output = "%PDF-1.4\n";
  const offsets = [0];

  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(output, "ascii"));
    output += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(output, "ascii");
  output += `xref\n0 ${objects.length + 1}\n`;
  output += "0000000000 65535 f \n";

  for (const offset of offsets.slice(1)) {
    output += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }

  output +=
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(output, "ascii");
}

export async function exportAfriCADReportToPdf(report, outputPath) {
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    fail("AFRICAD_PDF_REPORT_INVALID");
  }

  for (const key of ["id", "projectId", "discipline", "revision", "generatedAt", "status"]) {
    if (typeof report[key] !== "string" || !report[key].trim()) {
      fail("AFRICAD_PDF_REPORT_METADATA_INVALID");
    }
  }

  if (!Array.isArray(report.sections)) fail("AFRICAD_PDF_REPORT_SECTIONS_INVALID");
  if (typeof outputPath !== "string" || !outputPath.trim()) {
    fail("AFRICAD_PDF_OUTPUT_PATH_REQUIRED");
  }

  for (const section of report.sections) {
    if (!section || typeof section !== "object" || Array.isArray(section)) {
      fail("AFRICAD_PDF_SECTION_INVALID");
    }
  }

  const pages = makePages(report);
  const pdf = buildPdf(pages);
  await writeFile(outputPath, pdf);

  return {
    outputPath,
    pageCount: pages.length,
    byteLength: pdf.length,
    format: "PDF"
  };
}
