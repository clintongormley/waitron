import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { parseFinishCancellations } from "./finish-party-input.js";

const cancellation = (change: Record<string, unknown>) => ({
  lineId: randomUUID(),
  quantity: "1",
  expectedBillRevision: 1,
  ...change,
});

it.each([
  ["a cancellation that is not an object", ["line"], "cancellations"],
  ["a cancellation that is a list", [[]], "cancellations"],
  ["a quantity that is not text", [cancellation({ quantity: 1 })], "quantity"],
  [
    "a started flag that is not true or false",
    [cancellation({ preparationStarted: "yes" })],
    "preparationStarted",
  ],
  [
    "a refund handoff that is not true or false",
    [cancellation({ refundHandoff: 1 })],
    "refundHandoff",
  ],
  ["a note that is not text", [cancellation({ note: 5 })], "note"],
  ["a note over 500 characters", [cancellation({ note: "x".repeat(501) })], "note"],
])("refuses %s, naming the field", (_name, cancellations, field) => {
  expect(() => parseFinishCancellations({ submissionId: randomUUID(), cancellations })).toThrow(
    expect.objectContaining({ code: "management.request_invalid", params: { field } }),
  );
});

it("refuses a Counter collection naming a bill that is not an object", () => {
  expect(() =>
    parseFinishCancellations({ submissionId: randomUUID(), collect: { bills: ["bill"] } }),
  ).toThrow(
    expect.objectContaining({ code: "management.request_invalid", params: { field: "collect" } }),
  );
});

it("takes a note of exactly 500 characters, going on to check the cancellation's context", () => {
  const cancellations = [cancellation({ note: "x".repeat(500) })];
  expect(() => parseFinishCancellations({ submissionId: randomUUID(), cancellations })).toThrow(
    expect.objectContaining({ params: { field: "expectedContext" } }),
  );
});
