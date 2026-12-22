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

export default createAfriCADTitleBlock;
