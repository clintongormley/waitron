import { actionSheetPart } from "@waitron/ui/src/test-helpers.js";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtRowActions } from "@waitron/ui";
import { setLocale } from "../i18n/t.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./till-table-order-screen.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import {
  closePartyMenu,
  openPartyMenu,
  openTableMenu,
  partyBill,
  switcherParty,
} from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { mountFooter } from "./till-table-order-screen.panel-footer.test-helpers.js";
import { beer, leaveMenuSheet, resized } from "./till-table-order-screen.test-helpers.js";
import { DraftStore } from "../state/draft-sync.js";
import { payUnsent } from "../widgets/refusal-box.test-helpers.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const withEditor: TableParty = {
  ...switcherParty,
  unsentDrafts: [
    {
      billId: "wo-2",
      billNumber: 2,
      ownerId: "p-ana",
      ownerName: "Ana",
      lineCount: 3,
      savedAt: "2026-10-31T10:00:00.000Z",
    },
  ],
};

const states: [string, PartyBill[], string | undefined, TableParty, boolean, string?][] = [
  ["one bill", [partyBill("wo-1", 1, "38.50")], "wo-1", switcherParty, false],
  ["one bill, + New bill out", [partyBill("wo-1", 1, "38.50")], "wo-1", switcherParty, true],
  [
    "three bills, a paid row and an editor row",
    [
      partyBill("wo-1", 1, "67.00"),
      partyBill("wo-2", 2, "54.00", { billName: "Clint" }),
      partyBill("wo-3", 3, "0.00", { status: "settled", total: "12.00" }),
    ],
    "wo-2",
    withEditor,
    false,
  ],
  ["no bill shown", [], undefined, switcherParty, false],
  [
    "Bill 2 marked as holding the signed-in person's unsent dishes",
    [partyBill("wo-1", 1, "67.00"), partyBill("wo-2", 2, "54.00", { billName: "Clint" })],
    "wo-1",
    withEditor,
    false,
    "p-ana",
  ],
];

describe.each(["light", "dark"] as const)("the bill switcher in the %s theme", (theme) => {
  describe.each(states)("%s", (_name, bills, orderId, party, newBillBusy, personId = "") => {
    it.each(["closed", "open"] as const)("is accessible %s", async (state) => {
      const { el } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        { products: [], lines: [], orderId, party, bills, newBillBusy, personId },
        theme,
      );
      await leaveMenuSheet(el);
      const switcher = el.shadowRoot!.querySelector<WtRowActions>("[data-bill-switcher]");
      const action =
        switcher ??
        el.shadowRoot!.querySelector<WtRowActions>("[data-table-menu], [data-party-menu]")!;
      expect(switcher !== null).toBe(bills.length >= 2);
      expect(action.querySelector("[data-bill-row-unsent-mark]") !== null).toBe(personId !== "");
      if (state === "open") {
        if (switcher) switcher.show();
        else if (action.hasAttribute("data-table-menu")) await openTableMenu(el);
        else await openPartyMenu(el);
        await action.updateComplete;
        expect(
          action.shadowRoot!.querySelector<HTMLElement>("[popover]")!.matches(":popover-open"),
        ).toBe(true);
      }
      await expectNoA11yViolations(action);
    });
  });
});

const menuStates: [string, PartyBill[], string | undefined, TableParty | null][] = [
  [
    "an open owing bill at two tables, with Full invoice",
    [partyBill("wo-1", 1, "10.00"), partyBill("wo-2", 2, "54.00", { billName: "Clint" })],
    "wo-2",
    { ...switcherParty, tableIds: ["t4", "t5"] },
  ],
  [
    "a paid bill with a receipt",
    [partyBill("wo-1", 1, "0.00", { status: "settled", receiptAvailable: true })],
    "wo-1",
    switcherParty,
  ],
  ["no bill shown", [], undefined, switcherParty],
  ["no party", [], "wo-9", null],
];

describe.each(["light", "dark"] as const)("Table and bill actions in the %s theme", (theme) => {
  describe.each(menuStates)("%s", (_name, bills, orderId, party) => {
    it.each(["closed", "open"] as const)("is accessible %s", async (state) => {
      const line = {
        customerName: "Customer name",
        changesAfterSending: null,
        id: "line-1",
        name: "Beer",
        lineNo: 1,
        productId: "beer",
        quantity: "1.000",
        unitPrecision: 0,
        unitPriceGross: "3.00",
        stationId: null,
        movable: false,
        groupId: null,
        servedAt: null,
        courseId: null,
        sentAt: null,
        firedAt: null,
        state: null,
        note: null,
        listId: null,
        menuItemId: null,
        parentProductId: null,
      };
      const { el } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        { products: [], lines: [line], orderId, party, bills, fullInvoices: true },
        theme,
      );
      const billMenu = el.shadowRoot!.querySelector<WtRowActions>("[data-table-menu]");
      expect(billMenu !== null).toBe(party !== null && orderId !== undefined);
      for (const menu of [
        billMenu,
        el.shadowRoot!.querySelector<WtRowActions>("[data-party-menu]")!,
      ]) {
        if (menu === null) continue;
        if (state === "open") {
          if (menu === billMenu) await openTableMenu(el);
          else await openPartyMenu(el);
          expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
          const dialog = actionSheetPart(menu.shadowRoot!);
          expect(dialog.getAttribute("role")).toBe("dialog");
          if (menu.hasAttribute("data-party-menu") && billMenu) {
            expect(dialog.getAttribute("aria-label")).toBe(menu.querySelector("h2")!.textContent);
          } else {
            const heading = dialog.querySelector("h2")!;
            expect(dialog.getAttribute("aria-labelledby")).toBe(heading.id);
            expect(heading.textContent?.trim()).toBe(menu.sheetHeading);
          }
        }
        await expectNoA11yViolations(menu);
        if (state === "open" && menu.hasAttribute("data-party-menu")) await closePartyMenu(el);
        else menu.hide();
      }
    });
  });
});

describe.each(["light", "dark"] as const)("Bill actions at a phone's height, %s theme", (theme) => {
  it.each(["merge", "move-bill"])("is accessible while opening %s", async (action) => {
    await page.viewport(375, 667);
    try {
      const { el } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        {
          products: [],
          lines: [],
          orderId: "wo-2",
          party: { ...switcherParty, tableIds: ["t4", "t5"] },
          bills: [
            partyBill("wo-1", 1, "10.00"),
            partyBill("wo-2", 2, "54.00", { billName: "Clint" }),
          ],
          tables: [
            {
              id: "t6",
              label: "Table 6",
              shortName: "6",
              party: null,
              zoneId: null,
              signals: [],
              state: "free",
              hasOpenTab: false,
              condition: "needs_clearing",
              pendingDeliveries: 0,
              pendingToServe: 0,
              readyToServe: 0,
              timingBand: "fresh",
              nextReservation: null,
              today: null,
            },
          ],
          fullInvoices: true,
        },
        theme,
      );
      await leaveMenuSheet(el);
      const menu = el.shadowRoot!.querySelector<WtRowActions>("[data-table-menu]")!;
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      expect(popup.matches(":popover-open")).toBe(true);
      await expectNoA11yViolations(menu);

      await userEvent.click(menu.querySelector<HTMLElement>(`[data-action="${action}"]`)!);
      await el.updateComplete;
      const panel = el.shadowRoot!.querySelector<HTMLElement>("[data-action-panel]")!;
      await expect
        .poll(() => el.shadowRoot!.activeElement)
        .toBe(panel.querySelector("[data-action-heading]"));
      if (action === "move-bill") {
        const target = panel.querySelector('[data-target="t6"]')!;
        expect(target.shadowRoot!.querySelector("button")!.disabled).toBe(true);
      }
      await expectNoA11yViolations(panel);
    } finally {
      await page.viewport(1280, 900);
    }
  });
});

describe.each(["light", "dark"] as const)("A803 quiet Pay, %s theme", (theme) => {
  it.each([false, true])(
    "is accessible quiet, and with its sentence shown (handheld %s)",
    async (handheld) => {
      const draft = new DraftStore();
      draft.appendLines([{ product: beer, quantity: "1" }]);
      const { el, host } = await mountFooter(
        { draftStore: draft, handheld, fullInvoices: true },
        theme,
      );
      await resized(el);
      const pay = el.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!;
      expect(pay.getAttribute("variant")).toBe("secondary");
      expect(pay.hasAttribute("unavailable")).toBe(true);
      expect(pay.hasAttribute("disabled")).toBe(false);
      await expectNoA11yViolations(host);

      await userEvent.click(pay);
      await el.updateComplete;
      const alert = (await payUnsent())!;
      await expect.poll(() => alert.firstElementChild!.checkVisibility()).toBe(true);
      await expectNoA11yViolations(host);
    },
  );
});
