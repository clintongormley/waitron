import { expect, it } from "vitest";
import type { BillEditExpected } from "../api/order-types.js";
import { billEditChanged, billEditsChanged } from "./bill-edit-changed.js";

const edit: BillEditExpected = {
  billId: "bill-a",
  editorVersion: 3,
  draftId: "draft-a",
  draftRevision: 2,
};

it("reads a fresh copy of the same edit as unchanged", () => {
  expect(billEditChanged({ ...edit }, edit)).toBe(false);
});

it.each([
  ["bill", { billId: "bill-b" }],
  ["editor version", { editorVersion: 4 }],
  ["draft", { draftId: "draft-b" }],
  ["draft revision", { draftRevision: 3 }],
] as const)("reads a different %s as changed", (_, difference) => {
  expect(billEditChanged({ ...edit, ...difference }, edit)).toBe(true);
});

it("reads an edit appearing or going away as changed, and no edit twice as unchanged", () => {
  expect(billEditChanged(edit, null)).toBe(true);
  expect(billEditChanged(edit, undefined)).toBe(true);
  expect(billEditChanged(null, edit)).toBe(true);
  expect(billEditChanged(null, undefined)).toBe(true);
  expect(billEditChanged(null, null)).toBe(false);
});

it("reads a list as changed when its length or any one edit changes", () => {
  const other = { ...edit, billId: "bill-b" };
  expect(billEditsChanged([{ ...edit }, { ...other }], [edit, other])).toBe(false);
  expect(billEditsChanged([edit, other], undefined)).toBe(true);
  expect(billEditsChanged([], undefined)).toBe(true);
  expect(billEditsChanged([edit], [edit, other])).toBe(true);
  expect(billEditsChanged([edit, { ...other, draftRevision: 9 }], [edit, other])).toBe(true);
});
