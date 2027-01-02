import { expectButtonEdges } from "../widgets/button-row.test-helpers.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  pickerCancel,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import {
  beer,
  flan,
  menuOf,
  openDraftLine,
  products,
  resized,
  showView,
} from "./till-table-order-screen.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)(
  "till-table-order-screen a11y: a draft line that cannot be sold now (%s theme)",
  (theme) => {
    async function flaggedDraft(width: number) {
      await resizeTestWindow(width);
      const draftStore = new DraftStore();
      draftStore.loadFrom(draftStore.id, [
        { product: beer, quantity: "2", unavailableOnServer: true },
        { product: flan, quantity: "1", blocked: "unavailable" },
        { product: beer, quantity: "1", noMerge: true },
      ]);
      const mounted = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        {
          products,
          menus: menuOf(products),
          lines: [],
          orderId: "wo-4",
          draftStore,
        },
        theme,
      );
      mounted.host.style.width = `${width}px`;
      await resized(mounted.el);
      await settled(mounted.el);
      return mounted;
    }

    async function settled(el: TillTableOrderScreen): Promise<void> {
      await el.updateComplete;
      for (const basket of el.shadowRoot!.querySelectorAll<
        HTMLElement & { updateComplete: Promise<unknown> }
      >("till-basket"))
        await basket.updateComplete;
      await new Promise((resolve) => setTimeout(resolve, 0));
      await el.updateComplete;
    }

    async function closeDish(el: TillTableOrderScreen, picker: Parameters<typeof pickerCancel>[0]) {
      const basket = (picker.getRootNode() as ShadowRoot).host;
      const sheet = basket.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
        "wt-row-actions[data-draft-dish-sheet]",
      )!;
      pickerCancel(picker).click();
      await expect.poll(() => picker.isConnected).toBe(false);
      expect(sheet.hasAttribute("data-open")).toBe(false);
      await settled(el);
    }

    function mustShow(el: TillTableOrderScreen, selector: string): void {
      if (!el.shadowRoot!.querySelector(selector)?.checkVisibility())
        throw new Error(`the scan must include ${selector}`);
    }

    it("has no violations beside browsing, with Remove and Keep in each flagged row's panel", async () => {
      const { el, host } = await flaggedDraft(1280);
      const picker = await openDraftLine(el, 0);
      mustShow(el, '[data-flag-remove="0"]');
      await expectNoA11yViolations(host);
      await closeDish(el, picker);
      await openDraftLine(el, 1);
      mustShow(el, '[data-flag-keep="1"]');
      expectButtonEdges(el.shadowRoot!.querySelector('[data-flag-keep="1"]')!);
      await expectNoA11yViolations(host);
    });

    it("has no violations on Order at phone width, once a line is kept", async () => {
      const { el, host } = await flaggedDraft(390);
      await showView(el, "order", { scripted: true });
      await settled(el);
      const picker = await openDraftLine(el, 0);
      el.shadowRoot!.querySelector<HTMLElement>('[data-flag-keep="0"]')!.click();
      await settled(el);
      mustShow(el, "[data-flag-kept]");
      await expectNoA11yViolations(host);
      await closeDish(el, picker);
      await openDraftLine(el, 1);
      mustShow(el, '[data-flag-remove="1"]');
      await expectNoA11yViolations(host);
    });

    it("has no violations after direct Send leaves named warnings in the order", async () => {
      const { el, host } = await flaggedDraft(1280);
      el.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!.click();
      await settled(el);
      mustShow(el, "[data-flag-warning]");
      await expectNoA11yViolations(host);
    });
  },
);
