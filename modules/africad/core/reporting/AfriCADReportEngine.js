import { createAfriCADReport } from "./AfriCADReportSchema.js";
import { createAfriCADJurisdictionRegistry } from "../standards/AfriCADJurisdictionRegistry.js";
import { createAfriCADStandardsResolver } from "../standards/AfriCADStandardsResolver.js";
import { createAfriCADRegulatoryApplicabilityResolver } from "../regulatory/AfriCADRegulatoryApplicabilityResolver.js";

const fail = code => { throw new Error(code); };
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

const roundQuantity = (value, places = 4) => Number(value.toFixed(places));

export function createPartitionQuantity(partition) {
  const lengthMm = Math.hypot(partition.end.x - partition.start.x, partition.end.y - partition.start.y);
  const singleFaceAreaM2 = lengthMm * partition.height / 1_000_000;
  return {
    id: partition.id, type: partition.type, roomA: partition.roomA, roomB: partition.roomB,
    material: partition.material ?? null,
    lengthMm: roundQuantity(lengthMm, 2),
    thicknessMm: partition.thickness,
    heightMm: partition.height,
    singleFaceAreaM2: roundQuantity(singleFaceAreaM2),
    bothFacesAreaM2: roundQuantity(singleFaceAreaM2 * 2),
    volumeM3: roundQuantity(lengthMm * partition.thickness * partition.height / 1_000_000_000, 6)
  };
}

export function summarizePartitionQuantities(items) {
  return {
    partitionCount: items.length,
    totalLengthMm: roundQuantity(items.reduce((sum, item) => sum + item.lengthMm, 0), 2),
    totalSingleFaceAreaM2: roundQuantity(items.reduce((sum, item) => sum + item.singleFaceAreaM2, 0)),
    totalBothFacesAreaM2: roundQuantity(items.reduce((sum, item) => sum + item.bothFacesAreaM2, 0)),
    totalVolumeM3: roundQuantity(items.reduce((sum, item) => sum + item.volumeM3, 0), 6)
  };
}

function createArchitectureSection(model, buildingType) {
  const storeys = model.storeys.map(storey => {
    const partitions = (storey.partitions ?? []).map(createPartitionQuantity);
    return {
      id: storey.id, name: storey.name,
      elevationMm: storey.elevation, heightMm: storey.height,
      livingDiningArrangement: storey.livingDiningArrangement ?? "OPEN_PLAN",
      clearPassageWidthMm: storey.clearPassageWidthMm ?? 1200,
      roomCount: storey.rooms.length,
      rooms: storey.rooms.map(room => ({
        id: room.id, name: room.name, widthMm: room.width, depthMm: room.depth,
        areaM2: roundQuantity(room.width * room.depth / 1_000_000)
      })),
      partitionQuantities: partitions,
      partitionQuantityTotals: summarizePartitionQuantities(partitions)
    };
  });
  const roomCount = storeys.reduce((total, storey) => total + storey.roomCount, 0);
  const floorAreaM2 = roundQuantity(storeys.reduce((total, storey) =>
    total + storey.rooms.reduce((area, room) => area + room.widthMm * room.depthMm / 1_000_000, 0), 0));
  const partitionQuantities = storeys.flatMap(storey => storey.partitionQuantities);
  return {
    id: "architectural-room-schedule",
    title: "Architectural room and partition quantity schedule",
    status: "CALCULATED",
    results: [{
      projectId: model.project.id,
      buildingType,
      buildingWidthMm: model.building.width,
      buildingDepthMm: model.building.depth,
      buildingFootprintM2: roundQuantity(model.building.width * model.building.depth / 1_000_000),
      storeyCount: storeys.length, roomCount, totalRoomFloorAreaM2: floorAreaM2,
      storeys,
      partitionQuantityTotals: summarizePartitionQuantities(partitionQuantities)
    }],
    assumptions: [
      "Room areas are calculated from the supplied rectangular room dimensions.",
      "Partition quantities use canonical centreline length, thickness and actual height.",
      "Single-face area is length multiplied by height; both-face area is twice the single-face area.",
      "Partition volume is length multiplied by thickness and actual height. Clear passage openings are excluded.",
      "Material rates, labour rates and construction costs are excluded; no market prices are assumed."
    ],
    warnings: [], issues: []
  };
}

function createProvenanceSnapshot(sourceId, editionId, provenanceRegistry) {
  const snapshot = provenanceRegistry
    ? provenanceRegistry.snapshot(sourceId, editionId)
    : { schemaVersion: 1, sourceId, editionId, evidence: [] };

  const evidence = snapshot.evidence ?? [];
  const conclusions = evidence.map(item => item.conclusion ?? "INCONCLUSIVE");
  const status = evidence.length === 0
    ? "MISSING"
    : conclusions.includes("CONTRADICTS")
      ? "CONTRADICTORY"
      : conclusions.every(value => value !== "INCONCLUSIVE")
        ? "EVIDENCE_RECORDED"
        : "INCOMPLETE";

  return {
    schemaVersion: 1,
    sourceId,
    editionId,
    status,
    reviewRequired: ["MISSING", "INCOMPLETE", "CONTRADICTORY"].includes(status),
    evidence
  };
}

function resolveRegulatoryReferences(references, registry, provenanceRegistry, sections, capturedAt, applicabilityResolver, projectJurisdiction) {
  if (!Array.isArray(references)) fail("AFRICAD_REPORT_REGULATORY_REFERENCES_INVALID");
  if (references.length && (!registry ||
      typeof registry.get !== "function" ||
      typeof registry.getVersion !== "function")) {
    fail("AFRICAD_REPORT_REGULATORY_REGISTRY_REQUIRED");
  }

  const sectionIds = new Set(sections.map(section => section.id));

  return references.map(reference => {
    if (!isObject(reference)) fail("AFRICAD_REPORT_REGULATORY_REFERENCE_INVALID");
    for (const key of ["sourceId", "editionId", "provisionId"]) {
      if (typeof reference[key] !== "string" || !reference[key].trim()) {
        fail("AFRICAD_REPORT_REGULATORY_REFERENCE_ID_REQUIRED");
      }
    }

    if (reference.sectionId != null &&
        (typeof reference.sectionId !== "string" || !sectionIds.has(reference.sectionId))) {
      fail("AFRICAD_REPORT_REGULATORY_SECTION_NOT_FOUND");
    }

    const source = registry.get(reference.sourceId);
    if (!source) fail("AFRICAD_REPORT_REGULATORY_SOURCE_NOT_FOUND");

    const edition = registry.getVersion(reference.sourceId, reference.editionId);
    if (!edition) fail("AFRICAD_REPORT_REGULATORY_EDITION_NOT_FOUND");

    const provision = (edition.provisions ?? []).find(item => item.id === reference.provisionId);
    if (!provision) fail("AFRICAD_REPORT_REGULATORY_PROVISION_NOT_FOUND");

    if (reference.requirementId != null &&
        (typeof reference.requirementId !== "string" || !reference.requirementId.trim())) {
      fail("AFRICAD_REPORT_REGULATORY_REQUIREMENT_ID_INVALID");
    }
    if (reference.requirementId && provision.requirementId &&
        reference.requirementId !== provision.requirementId) {
      fail("AFRICAD_REPORT_REGULATORY_REQUIREMENT_MISMATCH");
    }

    const applicability = applicabilityResolver.resolve({ projectJurisdiction, source, edition, assessedAt: capturedAt });
    const { versions: ignoredVersions, ...sourceSnapshot } = source;
    const { provisions: ignoredProvisions, ...editionSnapshot } = edition;

    return {
      referenceId: reference.referenceId ??
        [reference.sourceId, reference.editionId, reference.provisionId].join(":"),
      sectionId: reference.sectionId ?? null,
      requirementId: reference.requirementId ?? provision.requirementId ?? null,
      source: sourceSnapshot,
      edition: editionSnapshot,
      provision,
      applicability,
      provenance: createProvenanceSnapshot(reference.sourceId, reference.editionId, provenanceRegistry),
      capturedAt
    };
  });
}

export function createAfriCADReportEngine({
  standardsResolver,
  regulatoryRegistry,
  regulatoryProvenanceRegistry,
  jurisdictionRegistry = createAfriCADJurisdictionRegistry()
} = {}) {
  const resolver = standardsResolver ??
    createAfriCADStandardsResolver({ registry: jurisdictionRegistry });
  const applicabilityResolver =
    createAfriCADRegulatoryApplicabilityResolver({ jurisdictionRegistry });

  function generate({
    model,
    buildingType = "unspecified",
    discipline,
    revision = "1",
    generatedAt = new Date().toISOString(),
    approval = null,
    status = "UNVERIFIED",
    source = {},
    standards = {},
    calculationResults = [],
    validationResults = [],
    additionalSections = [],
    regulatoryReferences = []
  } = {}) {
    if (typeof buildingType !== "string" || !buildingType.trim()) {
      fail("AFRICAD_REPORT_BUILDING_TYPE_INVALID");
    }
    if (!isObject(model) || !model.project || !Array.isArray(model.storeys)) {
      fail("AFRICAD_REPORT_MODEL_INVALID");
    }
    if (typeof generatedAt !== "string") fail("AFRICAD_REPORT_GENERATED_AT_REQUIRED");
    if (!isObject(source)) fail("AFRICAD_REPORT_SOURCE_INVALID");
    if (!isObject(standards)) fail("AFRICAD_REPORT_STANDARDS_INVALID");
    if (!Array.isArray(calculationResults) || !Array.isArray(validationResults) ||
        !Array.isArray(additionalSections)) {
      fail("AFRICAD_REPORT_INPUT_COLLECTION_INVALID");
    }

    const sections = [];
    if (discipline === "architecture") sections.push(createArchitectureSection(model, buildingType.trim().toLowerCase()));

    for (const [index, result] of calculationResults.entries()) {
      if (!isObject(result)) fail("AFRICAD_REPORT_CALCULATION_RESULT_INVALID");
      sections.push({
        id: result.id ?? `calculation-${index + 1}`,
        title: result.title ?? `Calculation ${index + 1}`,
        status: result.status ?? "UNVERIFIED",
        results: result.results ?? [],
        assumptions: result.assumptions ?? [],
        warnings: result.warnings ?? [],
        issues: result.issues ?? []
      });
    }

    for (const [index, result] of validationResults.entries()) {
      if (!isObject(result)) fail("AFRICAD_REPORT_VALIDATION_RESULT_INVALID");
      sections.push({
        id: result.id ?? `validation-${index + 1}`,
        title: result.title ?? `Validation ${index + 1}`,
        status: result.status ?? "UNVERIFIED",
        results: result.results ?? [],
        assumptions: result.assumptions ?? [],
        warnings: result.warnings ?? [],
        issues: result.issues ?? []
      });
    }

    sections.push(...additionalSections);
    if (!resolver || typeof resolver.resolve !== "function") {
      fail("AFRICAD_REPORT_STANDARDS_RESOLVER_INVALID");
    }

    const jurisdictionSnapshot = resolver.resolve(
      model.project.jurisdiction ?? { country: "NG" }
    );
    const resolvedReferences = resolveRegulatoryReferences(
      regulatoryReferences, regulatoryRegistry, regulatoryProvenanceRegistry, sections, generatedAt,
      applicabilityResolver, model.project.jurisdiction ?? { country: "NG" }
    );

    return createAfriCADReport({
      id: `${model.project.id}-${discipline}-${revision}`,
      projectId: model.project.id,
      discipline,
      revision,
      generatedAt,
      status,
      approval,
      source: {
        modelSchemaVersion: model.schemaVersion ?? null,
        modelRevision: source.modelRevision ?? null,
        modelHash: source.modelHash ?? null,
        ...source
      },
      standards: { ...standards, jurisdiction: jurisdictionSnapshot },
      sections,
      regulatoryReferences: resolvedReferences
    });
  }

  return Object.freeze({ generate });
}

export default createAfriCADReportEngine;
