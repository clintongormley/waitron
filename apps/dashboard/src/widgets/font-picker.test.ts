import { expect, it } from "vitest";
import { readFont } from "./font-picker.js";

it("loads the selected face under the family supplied by the editor", async () => {
  const url = new URL("../assets/google-sans-medium-latin.woff2", import.meta.url);
  const file = new File([await (await fetch(url)).arrayBuffer()], "Venue.woff2");
  const result = await readFont(file, (hash) => `font-${hash}`);
  if ("error" in result) throw new Error(result.error);
  expect(result.face.status).toBe("loaded");
  expect(result.face.family).toBe(`font-${result.hash}`);
});
