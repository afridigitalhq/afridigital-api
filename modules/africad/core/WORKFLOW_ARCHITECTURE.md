# AfriCAD unified project workflow architecture

## Canonical foundation
All project workflows use one project identity, canonical building model, revision history and evidence registry. Imported drawings and survey inputs remain source evidence. Reconstruction creates proposed model changes with source references; it never silently overwrites an accepted model revision.

## Intake paths
- New design: land/site information, survey evidence, coordinates and client brief.
- Existing analysis: third-party drawings, models, reports and supporting documents.
- Existing upgrade: an existing project plus a client-authorised change scope.
- Mixed or ambiguous evidence requires classification review. Workflow overrides must be explicit.

## Import and reconstruction
Import adapters parse source formats and report their limitations. DXF parsing is not equivalent to building-model reconstruction. PDF, image, DWG and 3D adapters must declare supported content, extraction confidence and review requirements. Geographic coordinates require an identified CRS/datum and a documented transformation before they can be related to local millimetre building geometry.

## Evidence and assessment
Every extracted claim should retain its source, location, revision, timestamp, hash where available, confidence and verification state. Discipline readiness is evidence-based. Architectural drawings alone do not establish structural, electrical, plumbing or mechanical adequacy.

## Reports and professional responsibility
Automated reports distinguish verified facts, assumptions, missing information and professional review requirements. Professional verification must be independently checked against the applicable registration body, current registration status and authorised scope. A recorded review is not automatically a statutory certification.

## Contracts and delivery
Contracts define client, scope, exclusions, milestones and deliverables. Scope changes require revision. Delivery records identify artifact URI and source revision. Payment processing is intentionally outside this scaffold.

## Authority support
Authority checklists and comments are tracking tools only. Jurisdiction-specific requirements must be verified for the project location. AfriCAD does not issue statutory approvals or guarantee approval outcomes.

## Jurisdiction isolation
State-specific instruments must never cross between Lagos, Oyo and Enugu projects. Federal instruments may be reused only when their legal scope applies. Legal source validity and applicability are separate from evidence provenance.

## Deferred adapters and services
Future work includes PDF/image/DWG/3D importers, survey and coordinate transformation, full drawing reconstruction, model synchronization, professional marketplace operations, payment/refund/dispute workflows, authority-specific submission rules, and coordinated generation/export. Each must integrate with the same project, evidence and revision contracts.
