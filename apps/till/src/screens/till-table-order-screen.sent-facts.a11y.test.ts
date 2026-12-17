import { actionSheetPart } from "@waitron/ui/src/test-helpers.js";
import { formatMoney } from "@waitron/shared";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import {
  croquettes,
  current,
  currentGroup,
  flan,
  now,
  orderGroup,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { resized } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import "../till-app.js";
import { openSentDetails, sentFacts } from "../../test/open-sent-row.js";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});

describe.each(["en", "es"] as const)("Sent dish facts in %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s theme", (theme) => {
    it.each([360, 390, 1280])(
      "keeps the unit price, service state and quantities readable at %i",
      async (width) => {
        await page.viewport(width, 1000);
        expect(window.innerWidth).toBe(width);
        setLocale(locale);
        const sentAt = "2026-09-28T19:45:00.000Z";
        const { el, host } = await mountWidget<TillTableOrderScreen>(
          "till-table-order-screen",
          {
            orderId: "wo-4",
            draftStore: width === 1280 ? new DraftStore() : null,
            groups: [orderGroup("g1", 1, "fired"), orderGroup("g3", 3, "held")],
            currentOrders: current({
              groups: [
                currentGroup("g1", 1, "fired", [{ ...croquettes, takenBy: "David" }], { sentAt }),
                currentGroup("g3", 3, "held", [{ ...flan, takenBy: "David", note: "no sugar" }]),
              ],
              ungrouped: [],
              reminder: null,
            }),
            now,
          },
          theme,
        );
        host.style.width = "100%";
        await resized(el);
        const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
        await panel.updateComplete;
        for (const kind of ["fired", "held"] as const) {
          const clock = new Intl.DateTimeFormat(currentLocale(), {
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
          }).format(new Date(sentAt));
          const id = kind === "fired" ? "l-croq" : "l-flan";
          const more = await openSentDetails(panel, id);
          await el.updateComplete;
          const facts = sentFacts(panel);
          await facts.updateComplete;
          const subtitle = facts.shadowRoot!.querySelector<HTMLElement>('[part="subtitle"]')!;
          const words = subtitle.textContent!.trim();
          expect(words).toContain(formatMoney(kind === "fired" ? "2.00" : "3.00", currentLocale()));
          expect(words).toContain(
            kind === "fired"
              ? `${t("table.group_sent_unnamed").replace("{time}", clock)} · ${t("table.taken_by").replace("{name}", "David")}`
              : `${t("table.group_held")} · ${t("table.taken_by").replace("{name}", "David")}`,
          );
          expect(subtitle.checkVisibility()).toBe(true);
          expect(subtitle.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
          expect(subtitle.getBoundingClientRect().right).toBeLessThanOrEqual(width);
          expect(facts.shadowRoot!.querySelector('[part="caption"]')).toBeNull();
          expect(facts.querySelector("wt-stepper")!.value).toBe(2);
          const servedOf = t("table.row_served_of");
          if (kind === "fired") {
            const count = servedOf.replace("{served}", "2").replace("{quantity}", "4");
            expect(words).toContain(count);
            const end = subtitle.lastElementChild ?? subtitle.lastChild!;
            const range = document.createRange();
            range.selectNodeContents(end);
            if (end instanceof Text) range.setStart(end, end.length - count.length);
            expect(range.toString()).toBe(count);
            expect(range.getClientRects()).toHaveLength(1);
          } else {
            const between = servedOf.slice(
              servedOf.indexOf("{served}") + "{served}".length,
              servedOf.indexOf("{quantity}"),
            );
            expect(words).not.toContain(between);
            expect(facts.textContent).toContain("no sugar");
            expect(panel.shadowRoot!.querySelector("li[data-open] [data-sent-serve]")).toBeNull();
          }
          const token = (property: string) => {
            const probe = host.appendChild(document.createElement("span"));
            probe.style.cssText = property;
            const style = getComputedStyle(probe);
            const value = { color: style.color, weight: style.fontWeight };
            probe.remove();
            return value;
          };
          const cancel = panel.shadowRoot!.querySelector<HTMLElement>(
            "li[data-open] [data-sent-line-void]",
          )!;
          const cancelRow = cancel.querySelector<LitElement>("wt-menu-row")!;
          await cancelRow.updateComplete;
          const danger = token("color: var(--wt-color-danger)").color;
          expect(getComputedStyle(cancelRow.shadowRoot!.querySelector(".label")!).color).toBe(
            danger,
          );
          expect(getComputedStyle(cancel.querySelector("wt-icon")!).color).toBe(danger);
          if (kind === "held") {
            const label = facts.querySelector("strong")!;
            expect(label.textContent).toBe(t("table.sent_note") + ":");
            expect(getComputedStyle(label).fontWeight).toBe(
              token("font-weight: var(--wt-font-weight-medium)").weight,
            );
            expect(getComputedStyle(label).fontWeight).toBe("500");
            expect(getComputedStyle(label).color).toBe(token("color: var(--wt-color-text)").color);
          }
          const action = panel.shadowRoot!.querySelector<HTMLElement>(
            "li[data-open] [data-sent-action]",
          )!;
          expect(action.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
          expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
          await expectNoA11yViolations(host);
          const native = actionSheetPart(more.shadowRoot!, "sheet");
          expect(native.checkVisibility()).toBe(true);
          expect(native.getBoundingClientRect().width).toBeGreaterThan(0);
          await page.screenshot({
            element: native,
            path: `__screenshots__/a773-sent-facts-${locale}-${theme}-${width}-${kind}.png`,
          });
          await userEvent.keyboard("{Escape}");
          await expect.poll(() => native.checkVisibility()).toBe(false);
          await el.updateComplete;
        }
      },
    );
  });
});
