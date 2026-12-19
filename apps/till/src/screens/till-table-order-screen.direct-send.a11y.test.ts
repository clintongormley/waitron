import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtButton } from "@waitron/ui";
import { setLocale } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  pressTick,
} from "../widgets/test-helpers.js";
import { beer, flan, menuOf, resized, showView } from "./till-table-order-screen.test-helpers.js";
import type { SubmitDraftDetail, TillTableOrderScreen } from "./till-table-order-screen.js";
import { usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

const fill = (button: WtButton) =>
  getComputedStyle(button.shadowRoot!.querySelector("button")!).backgroundColor;
afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});
describe.each(["en", "es"] as const)("direct actions %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([390, 1280])("selection, native controls and direct sending at %i", async (width) => {
      await page.viewport(width, 1500);
      setLocale(locale);
      const draft = new DraftStore();
      draft.addProduct(beer, "2");
      draft.addProduct(flan, "1");
      const { el, host } = await mountWidget<TillTableOrderScreen>(
        "till-table-order-screen",
        { draftStore: draft, products: [beer, flan], menus: menuOf([beer, flan]), orderId: "bill" },
        theme,
      );
      host.style.width = "100%";
      await resized(el);
      if (width === 390) await showView(el, "order");
      const button = (selector: string) => el.shadowRoot!.querySelector<WtButton>(selector);
      const expectTapTarget = (control: WtButton) => {
        const box = control.shadowRoot!.querySelector("button")!.getBoundingClientRect();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width);
      };
      const ticked = async () => {
        await pressTick(el.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="1"]')!);
        await el.updateComplete;
      };
      // The first ticked row starts selecting: the selection foot takes the foot's place.
      expect(el.wide).toBe(width === 1280);
      expect(button('[data-draft-action="fire-selected"]')).toBeNull();
      expect(button("[data-draft-move]")).toBeNull();
      const send = button('[data-draft-action="send-all"]')!;
      await send.updateComplete;
      expect(send.textContent!.trim()).toBe(locale === "en" ? "Send 3" : "Enviar 3");
      expectTapTarget(send);
      await expectNoA11yViolations(host);
      await ticked();
      const fire = button('[data-draft-action="fire-selected"]')!;
      const move = button("[data-draft-move]")!;
      const bin = button("[data-selected-bin]")!;
      expect(button('[data-draft-action="send-all"]')).toBeNull();
      await Promise.all([fire.updateComplete, bin.updateComplete, move.updateComplete]);
      expect(fire.textContent!.trim()).toBe(locale === "en" ? "Send 1 now" : "Enviar 1 ya");
      expect(move.textContent!.trim()).toBe(locale === "en" ? "Move" : "Mover");
      for (const button of [fire, bin, move]) expectTapTarget(button);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      await Promise.all([fire.updateComplete, move.updateComplete]);
      expect(fire.shadowRoot!.querySelector("button")!.disabled).toBe(false);
      expect(fire.variant).toBe("primary");
      expect(fill(move)).toBe(fill(bin));
      expect(fill(fire)).not.toBe(fill(move));
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!,
        path: `__screenshots__/a773-direct-send-${locale}-${theme}-${width}.png`,
      });
      const submitted: SubmitDraftDetail[] = [];
      el.addEventListener("submit-draft", (event) =>
        submitted.push((event as CustomEvent<SubmitDraftDetail>).detail),
      );
      await userEvent.click(fire);
      expect(submitted).toHaveLength(1);
      expect(submitted[0]!.sent).toEqual([draft.lines[1]]);
      expect(submitted[0]!.groups).toEqual([{ release: "fire", lineIndexes: [0] }]);
      expect(el.shadowRoot!.querySelector("[data-draft-preview]")).toBeNull();
    });
  });
});
