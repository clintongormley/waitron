import { expect, it } from "vitest";
import { readPrintArea } from "@waitron/printing";
import { renderSavedKitchenPrintDocument } from "./kitchen-ticket-document.js";
import { printedLines } from "./testing/decode-ticket.js";

const paper = { paperWidth: "58mm", resolution: "203dpi" } as const;

const versionOne = {
  version: 1,
  builder: "kitchen_ticket",
  timeZone: "Europe/Madrid",
  parts: [
    {
      scope: "station",
      locale: "en-GB",
      stationName: "Kitchen",
      tableLabel: "Window table",
      orderNumber: "24",
      firedAt: "2026-12-11T09:05:00.000Z",
      reprintedAt: "2026-12-11T09:14:00.000Z",
      items: [{ qty: 1, name: "Pumpkin soup", note: "Warm bowl with a spoon and a small plate" }],
    },
  ],
};

it("lays out saved version 1 paper with its original times, language and note", () => {
  const bytes = renderSavedKitchenPrintDocument(versionOne, paper)!;
  expect(readPrintArea(bytes)?.widthDots).toBe(384);
  expect(printedLines(bytes)).toEqual([
    "*** REPRINT 10:14 ***",
    "Window table · Order 24  10:05",
    "Kitchen",
    "Pumpkin soup × 1",
    "  * Warm bowl with a spoon and",
    "    a small plate",
    "",
  ]);
});

it("leaves stored bytes to the caller when it cannot read the document", () => {
  expect(renderSavedKitchenPrintDocument({ ...versionOne, version: 2 }, paper)).toBeUndefined();
  expect(
    renderSavedKitchenPrintDocument({ ...versionOne, parts: undefined }, paper, new Date()),
  ).toBeUndefined();
  expect(renderSavedKitchenPrintDocument({ ...versionOne, parts: [] }, paper)).toBeUndefined();
});
