import test from "node:test";
import assert from "node:assert/strict";
import Matcher from "./AfriDebugPatternMatcher.js";

test("matcher excludes unverified historical cases", () => {
  const result = Matcher.match("database connection timeout", [
    { issue: "database connection timeout", verified: false },
    { issue: "database connection timeout", verified: true, resolution: "Restore the connection pool" }
  ]);
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].verified, true);
});

test("matcher returns no corroboration for unverified-only cases", () => {
  const result = Matcher.match("database connection timeout", [
    { issue: "database connection timeout", verified: false }
  ]);
  assert.equal(result.matches.length, 0);
  assert.equal(result.confidence, "NONE");
});

test("matcher returns no matches for an empty issue", () => {
  const result = Matcher.match("", [
    { issue: "database connection timeout", verified: true }
  ]);
  assert.equal(result.matches.length, 0);
  assert.equal(result.confidence, "NONE");
});
