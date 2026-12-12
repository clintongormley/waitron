import { afterEach, describe, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { TableState } from "../api/floor-api.js";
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

const leftUnpaid: BillLookupRow = { ...debt, reopenElsewhere: { customer: null } };

const tableRow = (id: string, label: string, over: Partial<TableState> = {}): TableState => ({
  id,
  label,
  zoneId: "z1",
  state: "free",
  condition: "free",
  hasOpenTab: false,
  pendingDeliveries: 0,
  pendingToServe: 0,
  readyToServe: 0,
  timingBand: "fresh",
  nextReservation: null,
  today: null,
  signals: [],
  party: null,
  shortName: label,
  ...over,
});
const tables = [
  tableRow("t2", "Table 2"),
  tableRow("t6", "Table 6", { condition: "needs_clearing" }),
];

describe.each(["light", "dark"] as const)("Find a bill's Reopen bill a11y (%s theme)", (theme) => {
  it.each(["offered", "card-unanswered", "places", "no-tables", "refusal"] as const)(
    "%s has no violations",
    async (stage) => {
      const { el, host } = await mountWidget<TillFindBillDialog>(
        "till-find-bill-dialog",
        {
          bill: leftUnpaid,
          takesCash: true,
          reopen: {
            tables: stage === "no-tables" ? [] : tables,
            zones: [],
            refusal: null,
            counter: { closed: true },
          },
        },
        theme,
      );
      if (stage === "card-unanswered")
        Object.assign(el, { cardUnanswered: true, error: "find_bill.reader_unanswered" });
      else if (stage !== "offered") {
        el.shadowRoot!.querySelector<HTMLElement>("[data-reopen-bill]")!.click();
        await el.updateComplete;
        if (el.shadowRoot!.querySelector('[data-target="counter"]') === null)
          throw new Error("the scan must include The counter");
      }
      if (
        stage === "places" &&
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
          'wt-choice-tile[data-target="t6"]',
        )?.disabled !== true
      )
        throw new Error("the scan must include the table needing clearing");
      if (stage === "no-tables" && el.shadowRoot!.querySelector(".empty-read-message") === null)
        throw new Error("the scan must include the empty-list sentence");
      if (stage === "refusal") {
        el.reopen = { ...el.reopen, refusal: "party.out_of_date" };
        await el.updateComplete;
        const actions = el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
          "wt-form-actions",
        );
        if (el.shadowRoot!.querySelector("[data-reopen-bill]") === null || !actions?.error)
          throw new Error("the scan must include the window's body with the refusal's red line");
      }
      if (stage === "offered" && el.shadowRoot!.querySelector("[data-reopen-bill]") === null)
        throw new Error("the scan must include the Reopen bill tile");
      await el.updateComplete;
      if (
        stage === "card-unanswered" &&
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>("[data-reopen-bill]")
          ?.disabled !== true
      )
        throw new Error("the scan must include the greyed Reopen bill tile");
      await expectNoA11yViolations(host);
    },
  );
});
