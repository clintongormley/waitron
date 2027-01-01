import { afterEach, describe, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import "./find-bill-dialog.js";
import type { TillFindBillDialog } from "./find-bill-dialog.js";

const debt: BillLookupRow = {
  workingOrderId: "wo-1",
  orderNumber: 12,
  label: "Birthday",
  partyName: "Familia Ruiz",
  tables: ["Table 4"],
  invoiceNumber: "A/12",
  openedAt: "2026-10-01T18:00:00.000Z",
  departedAt: "2026-10-01T21:30:00.000Z",
  status: "left_without_paying",
  stillOwed: "30.00",
};

afterEach(cleanupWidgets);
describe.each(["light", "dark"] as const)("Selected bill collection a11y (%s theme)", (theme) => {
  it.each(["pay", "loading", "refusal", "unconfirmed", "reader-only", "neither"] as const)(
    "%s has no violations",
    async (stage) => {
      const { el, host } = await mountWidget<TillFindBillDialog>(
        "till-find-bill-dialog",
        {
          bill: debt,
          takesCash: stage !== "reader-only" && stage !== "neither",
          takesManualCard: stage !== "reader-only" && stage !== "neither",
          takesReaderCard: stage !== "neither",
        },
        theme,
      );
      if (stage === "unconfirmed") {
        el.unconfirmed = true;
        el.error = "sale.unconfirmed";
      }
      if (stage === "loading") el.busy = true;
      if (stage === "refusal") el.error = "sale.unconfirmed";
      await el.updateComplete;
      await expectNoA11yViolations(host);
    },
  );
});

const leftUnpaid: BillLookupRow = { ...debt, reopens: true };

describe.each(["light", "dark"] as const)("Find a bill's Reopen bill a11y (%s theme)", (theme) => {
  it.each(["offered", "card-unanswered", "reopening", "refusal"] as const)(
    "%s has no violations",
    async (stage) => {
      const { el, host } = await mountWidget<TillFindBillDialog>(
        "till-find-bill-dialog",
        {
          bill: leftUnpaid,
          takesCash: true,
          reopen: {
            busy: stage === "reopening",
            failure: stage === "refusal" ? "Not reopened." : "",
            press() {},
          },
        },
        theme,
      );
      if (stage === "card-unanswered")
        Object.assign(el, { cardUnanswered: true, error: "find_bill.reader_unanswered" });
      el.busy = stage === "reopening";
      await el.updateComplete;
      const tile =
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>("[data-reopen-bill]");
      const greyed = stage === "card-unanswered" || stage === "reopening";
      if (tile?.disabled !== greyed) throw new Error("the scan must include the Reopen bill tile");
      const actions = el.shadowRoot!.querySelector("wt-form-actions");
      if (stage === "refusal" && actions?.error !== "Not reopened.")
        throw new Error("the scan must include the refusal's red line");
      await expectNoA11yViolations(host);
    },
  );
});
