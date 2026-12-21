# AfriCAD Synchronization and Generation Roadmap

**Status:** DEFERRED — implement after current three-bedroom Oyo project integration and validation are complete.

## Objective

Provide one canonical building model as the source of truth for all AfriCAD geometry, drawings, engineering calculations, reports and exports.

## Phase 1 — Model Synchronization Engine

Planned location: `modules/africad/core/synchronization/`

Responsibilities:

- Track canonical model revisions and element-level changes.
- Maintain dependencies between model elements and derived artifacts.
- Detect affected drawings, geometry, schedules, calculations and reports.
- Invalidate stale artifacts immediately after relevant model changes.
- Selectively regenerate affected outputs instead of rebuilding everything.
- Keep unaffected outputs reusable.
- Support autosave and recoverable model state.
- Support undo/redo and revision history.
- Detect conflicting concurrent edits.
- Prevent stale outputs from being presented as current.
- Record regeneration status, errors and artifact provenance.

## Phase 2 — Generation and Export Coordinator

Planned location: `modules/africad/core/generation/` and/or `modules/africad/core/export/`.

Responsibilities:

- Provide one coordinated Generate operation.
- Create or update the canonical building model.
- Orchestrate applicable 2D and 3D geometry.
- Generate raw and finished architectural drawings.
- Generate applicable floor plans, elevations, sections and roof plans.
- Generate electrical, plumbing, structural and other supported discipline outputs.
- Generate engineering reports and schedules from the same model revision.
- Invoke existing individual exporters internally.
- Package all supported deliverables in one export operation.
- Generate a manifest linking each artifact to project ID, model revision, generation time and format.
- Use client/project-aware sanitized filenames.
- Never create placeholder artifacts merely to increase package file count.
- Reject incomplete or stale packages.

## Shared Architectural Requirements

- The canonical building model remains the single source of truth.
- All generated outputs must identify their source model revision.
- Synchronization and generation must use the same dependency contract.
- Preserve existing individual exporters for internal and specialist use.
- Support selective regeneration and full regeneration.
- Fail visibly and report missing or unsupported deliverables.
- Do not claim regulatory compliance without verified jurisdiction-specific checks.

## Acceptance Criteria

1. Editing a room, wall, door, window or other supported element updates the canonical model.
2. All affected dependent outputs are invalidated.
3. Unaffected outputs are not unnecessarily regenerated.
4. Regenerated artifacts reference the latest model revision.
5. Stale reports and drawings cannot be packaged as current.
6. Undo/redo and revision history restore consistent model state.
7. One Generate action produces all applicable supported deliverables.
8. The export manifest accurately identifies every packaged artifact.
9. PDF and editable CAD exports represent the same model revision.
10. Integration tests verify synchronization and coordinated exports together.

## Implementation Order

1. Finish current canonical model integration and actual three-bedroom Oyo design.
2. Validate walls, openings, architectural geometry and editable DXF exports.
3. Implement Phase 1: Model Synchronization Engine.
4. Test dependency invalidation, selective regeneration and revision consistency.
5. Implement Phase 2: Generation and Export Coordinator.
6. Test complete one-action generation and multi-file export on the actual three-bedroom project.
7. Verify PDF, DXF and other applicable deliverables in supported viewers.

## Deferred Work Rule

Do not begin implementation of these phases until the current AfriCAD building-model integration and three-bedroom Oyo project work are completed. This document preserves the requirements and intended implementation sequence.
