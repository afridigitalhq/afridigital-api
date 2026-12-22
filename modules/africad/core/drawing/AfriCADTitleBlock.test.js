import test from "node:test";
import assert from "node:assert/strict";
import { createAfriCADTitleBlock } from "./AfriCADTitleBlock.js";

test("creates a title block using project metadata and package revision", () => {
  const result = createAfriCADTitleBlock({
    model: {
      project: {
        id: "PROJECT-01",
        name: "Test House",
        jurisdiction: { country: "NG", state: "Oyo" }
      }
    },
    revision: "R3",
    generatedAt: "2026-12-21T08:00:00.000Z",
    scale: 100,
    storey: { id: "ground", name: "Ground Floor" }
  });

  assert.equal(result.project.name, "Test House");
  assert.equal(result.project.number, "PROJECT-01");
  assert.equal(result.project.jurisdiction, "NG / Oyo");
  assert.equal(result.drawing.revision, "R3");
  assert.equal(result.drawing.storey, "Ground Floor");
  assert.equal(result.drawing.scale, "100");
  assert.equal(result.drawing.status, "UNVERIFIED");
});

test("preserves architect and firm identity without claiming approval", () => {
  const result = createAfriCADTitleBlock({
    titleBlock: {
      practice: { name: "Example Architects", email: "studio@example.com" },
      professional: {
        architectName: "A. Architect",
        registrationBody: "ARCON",
        registrationNumber: "USER-ENTERED-123"
      },
      responsibility: { checkedBy: "Reviewer A" }
    }
  });

  assert.equal(result.practice.name, "Example Architects");
  assert.equal(result.practice.email, "studio@example.com");
  assert.equal(result.professional.architectName, "A. Architect");
  assert.equal(result.professional.registrationNumber, "USER-ENTERED-123");
  assert.equal(result.responsibility.checkedBy, "Reviewer A");
  assert.equal(result.responsibility.approvedBy, "UNSPECIFIED");
  assert.equal(result.branding.showAfriCADAttribution, false);
});

test("does not invent missing professional or project information", () => {
  const result = createAfriCADTitleBlock();

  assert.equal(result.practice.name, "UNSPECIFIED");
  assert.equal(result.professional.registrationNumber, "UNSPECIFIED");
  assert.equal(result.responsibility.approvedBy, "UNSPECIFIED");
  assert.equal(result.drawing.status, "UNVERIFIED");
});

test("rejects invalid title block input", () => {
  assert.throws(
    () => createAfriCADTitleBlock({ titleBlock: [] }),
    /AFRICAD_TITLE_BLOCK_INPUT_INVALID/
  );
});
