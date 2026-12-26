import { readRefundDrawer, rememberRefundDrawer } from "@waitron/ui";
import { expect, it, onTestFinished } from "vitest";
import { readDocumentPrinter, rememberDocumentPrinter } from "./document-printer-preference.js";

it("keeps the last refund drawer separate from receipts when cash comes from no drawer", () => {
  onTestFinished(() => {
    rememberRefundDrawer("");
    rememberDocumentPrinter("receipt", "");
  });
  rememberDocumentPrinter("receipt", "office");
  rememberRefundDrawer("bar");
  rememberRefundDrawer("none");
  expect(readRefundDrawer([{ id: "bar", name: "Bar" }])).toBe("bar");
  expect(readDocumentPrinter("receipt")).toBe("office");
});

it("only preselects a remembered drawer that the box still offers", () => {
  onTestFinished(() => rememberRefundDrawer(""));
  const bar = { id: "bar", name: "Bar" };
  rememberRefundDrawer("");
  expect(readRefundDrawer([bar])).toBeNull();
  rememberRefundDrawer("bar");
  expect(readRefundDrawer([{ id: "side", name: "Side" }])).toBeNull();
  expect(readRefundDrawer([bar])).toBe("bar");
});
