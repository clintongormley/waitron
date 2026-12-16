import { sentDetailsButton } from "../../test/open-sent-row.js";
import { partyBill, switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page } from "vitest/browser";
import type { WtSelectingHeader } from "@waitron/ui";
import { DraftStore } from "../state/draft-sync.js";
import type { TillBasket } from "../widgets/basket.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { baskets, hold, pointer, open } from "./till-table-order-screen.drag.test-helpers.js";
import { beer, flan, resized, showView } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

afterEach(async () => {
  vi.useRealTimers();
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});

describe.each(["en", "es"] as const)("selecting new dishes %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([390, 1280])("is accessible while selecting at %i", async (width) => {
      await page.viewport(width, 1000);
      setLocale(locale);
      const draft = new DraftStore();
      draft.loadFrom("draft", [
        { product: beer, quantity: "2", place: { kind: "fire" } },
        { product: flan, quantity: "1", place: { kind: "new", slot: 1 } },
      ]);
      const { el, host } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        { draftStore: draft, products: [beer, flan], orderId: "wo-4" },
        theme,
      );
      await resized(el);
      await showView(el, "order", { ifShown: true });
      await baskets(el);
      const header = el.shadowRoot!.querySelector<WtSelectingHeader>("wt-selecting-header")!;
      await header.updateComplete;
      // Mounted, empty, before the first hold, so the first count is read out.
      const region = header.shadowRoot!.querySelector('[role="status"]');
      expect(region).not.toBeNull();
      expect(region!.textContent!.trim()).toBe("");
      const row = [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")]
        .find((basket) => basket.lineIndexes?.includes(0))!
        .shadowRoot!.querySelector<HTMLElement>('[data-draft-row="0"]')!;
      const at = await hold(row);
      pointer(window, "pointerup", at);
      vi.useRealTimers();
      row.click();
      await el.updateComplete;
      await baskets(el);
      await header.updateComplete;
      expect(header.open).toBe(true);
      expect(header.shadowRoot!.querySelector('[role="status"]')).toBe(region);
      expect(region!.textContent!.trim()).not.toBe("");
      await expectNoA11yViolations(host);
    });
  });
});

it("keeps the held dish selected after releasing a real press on a Spanish phone layout", async () => {
  await page.viewport(390, 844);
  setLocale("es");
  const { el, host } = await open("390px");
  el.party = switcherParty;
  el.bills = [partyBill("wo-4", 1, "38.50")];
  await el.updateComplete;
  const panel = el.shadowRoot!.querySelector("till-sent-orders")!;
  await sentDetailsButton(panel, "l-croq", "fired");
  await commands.mouseDownOn('[data-fired-line="l-croq"] [data-sent-row="l-croq"]');
  try {
    await expect.poll(() => el.sentSelection.active).toBe(true);
    await panel.updateComplete;
  } finally {
    await commands.mouseUp();
  }
  await el.updateComplete;
  expect(panel.shadowRoot!.querySelector("[data-sent-dish-sheet][data-open]")).toBeNull();
  expect([...el.sentSelection.picks]).toEqual(["l-croq"]);
  await expectNoA11yViolations(host);
});
