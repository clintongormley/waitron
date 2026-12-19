import { expect, it } from "vitest";
import { readFont } from "./font-picker.js";

it("loads the selected face under the family supplied by the editor", async () => {
  const url = new URL("../assets/google-sans-medium-latin.woff2", import.meta.url);
  const file = new File([await (await fetch(url)).arrayBuffer()], "Venue.woff2");
  const result = await readFont(file, (hash) => `font-${hash}`);
  if ("error" in result) throw new Error(result.error);
  const expected = "4d71eed21cc1dc806f17ef26749c5376980b27bed7996c0546de5a9e54688b81";
  expect(result.hash).toBe(expected);
  expect(result.face.status).toBe("loaded");
  expect(result.face.family).toBe(`font-${expected}`);
});
