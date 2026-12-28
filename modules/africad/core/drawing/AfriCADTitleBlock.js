const UNSPECIFIED = "UNSPECIFIED";

const clean = value => {
  if (value === undefined || value === null || String(value).trim() === "") return UNSPECIFIED;
  return String(value).trim();
};

export function createAfriCADTitleBlock({
  model = {},
  titleBlock = {},
  revision = "1",
  generatedAt = new Date().toISOString(),
  scale = UNSPECIFIED,
  units = "mm",
  mode = "finished",
  storey = {}
} = {}) {
  if (!titleBlock || typeof titleBlock !== "object" || Array.isArray(titleBlock)) {
    throw new Error("AFRICAD_TITLE_BLOCK_INPUT_INVALID");
  }

  const project = model.project || {};
  const jurisdiction = project.jurisdiction || {};

  return {
    schemaVersion: 1,
    practice: {
      name: clean(titleBlock.practice?.name),
      logo: clean(titleBlock.practice?.logo),
      address: clean(titleBlock.practice?.address),
      phone: clean(titleBlock.practice?.phone),
      email: clean(titleBlock.practice?.email)
    },
    professional: {
      architectName: clean(titleBlock.professional?.architectName),
      designation: clean(titleBlock.professional?.designation),
      registrationBody: clean(titleBlock.professional?.registrationBody),
      registrationNumber: clean(titleBlock.professional?.registrationNumber)
    },
    project: {
      name: clean(titleBlock.project?.name ?? project.name),
      number: clean(titleBlock.project?.number ?? project.id),
      clientName: clean(titleBlock.project?.clientName ?? titleBlock.clientName ?? project.clientName),
      jurisdiction: [
        jurisdiction.country,
        jurisdiction.state,
        jurisdiction.localAuthority
      ].filter(Boolean).join(" / ") || UNSPECIFIED
    },
    drawing: {
      title: clean(titleBlock.drawing?.title ?? "Architectural Floor Plan"),
      number: clean(titleBlock.drawing?.number),
      storey: clean(storey.name ?? storey.id),
      sheet: clean(titleBlock.drawing?.sheet),
      revision: clean(revision),
      date: clean(generatedAt),
      scale: clean(scale),
      units: clean(units),
      mode: clean(mode).toUpperCase(),
      status: clean(titleBlock.drawing?.status ?? "UNVERIFIED")
    },
    responsibility: {
      preparedBy: clean(titleBlock.responsibility?.preparedBy ?? titleBlock.professional?.architectName),
      checkedBy: clean(titleBlock.responsibility?.checkedBy),
      approvedBy: clean(titleBlock.responsibility?.approvedBy)
    },
    branding: {
      showAfriCADAttribution: titleBlock.branding?.showAfriCADAttribution === true
    }
  };
}

// Deterministic, non-authoritative sheet identifier for UNVERIFIED canonical
// packages. A user-supplied drawing number is used as the prefix when present;
// no approval or registration number is asserted.
export function createAfriCADSheetDrawingNumber({ drawingNumber, projectNumber, sheet = 1 } = {}) {
  const base = clean(drawingNumber) !== UNSPECIFIED
    ? clean(drawingNumber)
    : clean(projectNumber) !== UNSPECIFIED ? clean(projectNumber) : "AFRICAD";
  const index = Number(sheet);
  if (!Number.isInteger(index) || index < 1) return `${base}-A`;
  return `${base}-A-${String(index).padStart(3, "0")}`;
}

// Shared ASCII legend text describing only symbols emitted by the canonical
// renderers; no specifications, standards or approvals are implied.
export function createAfriCADSheetLegend({ viewType = "FLOOR_PLAN", mode = "finished", representation = null } = {}) {
  if (representation === "3D") {
    return "LEGEND: 3D CANONICAL PROJECTION | GREY WALL SOLIDS | BLUE ROOF FACES | DIMENSIONS IN mm | UNVERIFIED";
  }
  if (viewType === "SECTION") {
    return mode === "raw"
      ? "LEGEND: OUTLINED WALL CUTS | DASHED PARTITION CUTS | TEAL OPENING VOIDS + LABELS | RED UNMODELED NOTES | mm"
      : "LEGEND: SOLID WALL POCHE | GREY PARTITION CUTS | TEAL OPENING VOIDS | FLOOR / CEILING LINES | RED UNMODELED NOTES | mm";
  }
  if (viewType === "ELEVATION") {
    return mode === "raw"
      ? "LEGEND: SOLID WALL MASSES | WHITE OPENINGS | ROOF PROFILE | TEAL DIMENSIONS | RED UNMODELED NOTES | mm"
      : "LEGEND: SOLID WALL MASSES | WHITE OPENINGS | ROOF PROFILE | FLOOR LEVELS | TEAL DIMENSIONS | RED UNMODELED NOTES | mm";
  }
  return mode === "raw"
    ? "LEGEND: DASHED ROOMS | DARK GREY WALL POCHE | TEAL DIMENSION WITNESSES (mm) | N NORTH ARROW | UNVERIFIED"
    : "LEGEND: SOLID WALL POCHE | WHITE ROOMS | DOOR SWING / WINDOW SYMBOL | PARTITION HEIGHT LABEL | N NORTH ARROW | UNVERIFIED";
}

export default createAfriCADTitleBlock;
