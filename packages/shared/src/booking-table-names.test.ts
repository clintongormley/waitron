import { expect, it } from "vitest";
import { bookingTableNames } from "./index.js";

it("keeps a removed table's name in booking order", () => {
  const tables = [
    { id: "window", name: "Window" },
    { id: null, name: "Garden" },
  ];
  expect(bookingTableNames(tables)).toBe("Window, Garden");
});

it("leaves an unassigned booking without a table name", () => {
  expect(bookingTableNames([])).toBeNull();
});
