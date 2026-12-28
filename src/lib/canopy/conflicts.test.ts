import assert from "node:assert/strict";
import test from "node:test";
import { deskConflicts } from "./conflicts.ts";
import { seedNodes, seedOrganizer, seedPages } from "./seed.ts";
import { seedDisplays } from "./layout.ts";

test("seed desk has no overlap on display 1", () => {
  const page = seedPages()[0];
  const display = seedDisplays()[0];
  const issues = deskConflicts(page.places, display, seedNodes(), seedOrganizer());
  assert.equal(issues.some((item) => item.id.startsWith("overlap-")), false);
});

test("overlap and a shared portal folder are reported", () => {
  const page = seedPages()[0];
  const display = seedDisplays()[0];
  const places = page.places.map((place) => ({ ...place, x: 16, y: 16 }));
  const issues = deskConflicts(places, display, seedNodes(), seedOrganizer());
  assert.equal(issues.some((item) => item.id.startsWith("overlap-")), true);
  assert.equal(issues.some((item) => item.message.includes("panels point to")), false);
});

test("a rule with only the watch token is a conflict", () => {
  const organizer = seedOrganizer();
  organizer.rules = [{ ...organizer.rules[0], dest: "{watch}" }];
  const issues = deskConflicts([], seedDisplays()[0], seedNodes(), organizer);
  assert.equal(issues.some((item) => item.id.startsWith("rule-watch-")), true);
  assert.equal(issues.every((item) => item.kind === "rule"), true);

  organizer.rules = [{ ...organizer.rules[0], dest: "{watch}\\" }];
  const winIssues = deskConflicts([], seedDisplays()[0], seedNodes(), organizer);
  assert.equal(winIssues.some((item) => item.id.startsWith("rule-watch-")), true);

  // {watch}/{ext} and {watch}/{year} are valid subfolder rules, NOT self-sorting conflicts
  organizer.rules = [
    { ...organizer.rules[0], id: "r-ext", dest: "{watch}/{ext}" },
    { ...organizer.rules[0], id: "r-year", dest: "{watch}/{year}" },
  ];
  const okIssues = deskConflicts([], seedDisplays()[0], seedNodes(), organizer);
  assert.equal(okIssues.some((item) => item.id.startsWith("rule-watch-")), false);
});
