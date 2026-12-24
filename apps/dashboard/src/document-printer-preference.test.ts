import { expect, it, onTestFinished } from "vitest";
import {
  readRefundDrawer,
  readDocumentPrinter,
  rememberDocumentPrinter,
} from "./document-printer-preference.js";

it("keeps the last refund drawer separate from receipts when cash comes from no drawer", () => {
  onTestFinished(() => {
    rememberDocumentPrinter("drawer", "");
    rememberDocumentPrinter("receipt", "");
  });
  rememberDocumentPrinter("receipt", "office");
  rememberDocumentPrinter("drawer", "bar");
  rememberDocumentPrinter("drawer", "none");
  expect(readDocumentPrinter("drawer")).toBe("bar");
  expect(readDocumentPrinter("receipt")).toBe("office");
});

it("only preselects a remembered drawer that the box still offers", () => {
  onTestFinished(() => rememberDocumentPrinter("drawer", ""));
  const bar = { id: "bar", name: "Bar" };
  rememberDocumentPrinter("drawer", "");
  expect(readRefundDrawer([bar])).toBeNull();
  rememberDocumentPrinter("drawer", "bar");
  expect(readRefundDrawer([{ id: "side", name: "Side" }])).toBeNull();
  expect(readRefundDrawer([bar])).toBe("bar");
});
