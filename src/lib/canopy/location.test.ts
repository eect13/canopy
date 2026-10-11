import assert from "node:assert/strict";
import test from "node:test";
import { useCanopy } from "./store.ts";

test("a typed folder is stored and a disk path is not copied into the sample desk", () => {
  const page = useCanopy.getState().pages[0];
  const portal = page.places.find((place) => place.kind === "portal");
  assert.ok(portal);
  useCanopy.getState().setLocation(portal.id, "Downloads/Taxes");
  const opened = useCanopy.getState().pages[0].places.find((place) => place.id === portal.id);
  assert.equal(opened?.location, "Downloads/Taxes");
  assert.equal(opened?.title, "Taxes");
  assert.ok(opened?.rootId);

  useCanopy.getState().setLocation(portal.id, "C:\\Users\\Me\\Desktop");
  const disk = useCanopy.getState().pages[0].places.find((place) => place.id === portal.id);
  assert.equal(disk?.location, "C:\\Users\\Me\\Desktop");
  assert.equal(disk?.rootId, null);
  assert.match(useCanopy.getState().status, /Windows/);

  const saved = JSON.parse(useCanopy.getState().exportSnapshot()) as Record<string, unknown>;
  assert.equal("widgetMode" in saved, false);
});
