const fail = code => { throw new Error(code); };

const HEADERS = Object.freeze([
  "report_id", "project_id", "discipline", "revision", "generated_at",
  "report_status", "section_id", "section_title", "section_status",
  "record_type", "record_index", "field", "value",
  "storey_id", "storey_name", "arrangement", "clear_passage_width_mm",
  "partition_id", "partition_type", "room_a", "room_b", "material",
  "length_mm", "thickness_mm", "height_mm", "single_face_area_m2",
  "both_faces_area_m2", "volume_m3"
]);

function csvCell(value) {
  const text = value == null
    ? ""
    : typeof value === "string"
      ? value
      : JSON.stringify(value);

  return /[",\r\n]/.test(text)
    ? `"${text.replace(/"/g, '""')}"`
    : text;
}

function recordRow(report, section, recordType, recordIndex, field, value) {
  return [
    report.id,
    report.projectId,
    report.discipline,
    report.revision,
    report.generatedAt,
    report.status,
    section?.id ?? "",
    section?.title ?? "",
    section?.status ?? "",
    recordType,
    recordIndex,
    field,
    value
  ];
}

export function exportAfriCADReportToCsv(report) {
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    fail("AFRICAD_CSV_REPORT_INVALID");
  }

  for (const key of ["id", "projectId", "discipline", "revision", "generatedAt", "status"]) {
    if (typeof report[key] !== "string" || !report[key].trim()) {
      fail("AFRICAD_CSV_REPORT_METADATA_INVALID");
    }
  }

  if (!Array.isArray(report.sections)) {
    fail("AFRICAD_CSV_REPORT_SECTIONS_INVALID");
  }

  const rows = [HEADERS];

  for (const section of report.sections) {
    if (!section || typeof section !== "object" || Array.isArray(section)) {
      fail("AFRICAD_CSV_SECTION_INVALID");
    }

    rows.push(recordRow(report, section, "SECTION", "", "title", section.title));

    for (const collection of ["results", "assumptions", "warnings", "issues"]) {
      const entries = section[collection] ?? [];

      if (!Array.isArray(entries)) {
        fail("AFRICAD_CSV_SECTION_COLLECTION_INVALID");
      }

      entries.forEach((entry, index) => {
        if (entry && typeof entry === "object" && !Array.isArray(entry)) {
          const fields = Object.entries(entry);
          if (!fields.length) {
            rows.push(recordRow(report, section, collection.toUpperCase(), index + 1, "value", "{}"));
          } else {
            for (const [field, value] of fields) {
              rows.push(recordRow(report, section, collection.toUpperCase(), index + 1, field, value));
            }
          }
        } else {
          rows.push(recordRow(report, section, collection.toUpperCase(), index + 1, "value", entry));
        }
      });
    }
  }

  for (const section of report.sections) {
    if (section.id !== "architectural-room-schedule") continue;
    for (const result of section.results ?? []) {
      for (const storey of result?.storeys ?? []) {
        for (const partition of storey.partitionQuantities ?? []) {
          const row = recordRow(report, section, "PARTITION", partition.id, "", "");
          row.push(
            storey.id, storey.name,
            storey.livingDiningArrangement ?? "OPEN_PLAN",
            storey.clearPassageWidthMm ?? 1200,
            partition.id, partition.type, partition.roomA, partition.roomB,
            partition.material ?? "", partition.lengthMm, partition.thicknessMm,
            partition.heightMm, partition.singleFaceAreaM2,
            partition.bothFacesAreaM2, partition.volumeM3
          );
          rows.push(row);
        }
      }
    }
  }

  return rows.map(row => [...row, ...Array(Math.max(0, HEADERS.length - row.length)).fill("")].map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export const AFRICAD_REPORT_CSV_HEADERS = HEADERS;
