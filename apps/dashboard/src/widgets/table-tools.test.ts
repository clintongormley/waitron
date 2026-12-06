import { expect, it } from "vitest";
import { showsTableTools } from "./table-tools.js";

it("offers a table's search, filters and column chooser only past eight rows", () => {
  expect(showsTableTools(8)).toBe(false);
  expect(showsTableTools(9)).toBe(true);
});
