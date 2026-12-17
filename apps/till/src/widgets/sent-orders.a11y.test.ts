import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openSentDetails } from "../../test/open-sent-row.js";
import { setLocale } from "../i18n/t.js";
import {
  cake,
  coffee,
  current,
  currentGroup,
  flan,
  now,
} from "../screens/till-table-order-screen.current-orders.test-helpers.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { TillSentOrders } from "./sent-orders.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});
describe.each(["light", "dark"] as const)("Sent accessibility (%s)", (theme) => {
  const mount = (over: Partial<TillSentOrders> = {}) =>
    mountWidget<TillSentOrders>(
      "till-sent-orders",
      {
        scope: "visit",
        billId: "wo-4",
        now,
        snapshot: { scope: "visit", billId: "wo-4", current: current() },
        billLabels: new Map([["wo-check", "Bill 2"]]),
        ...over,
      },
      theme,
    );
  it("has no violations with every fired, held and served row in its section", async () => {
    const { el, host } = await mount();
    expect(el.shadowRoot!.querySelector("[data-held-line]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-served-line]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-fired-line]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
  it.each([
    ["fired", "l-croq", 2],
    ["served", "l-salad", 0],
  ] as const)("has no violations with an open %s row", async (kind, line, serves) => {
    const { el, host } = await mount();
    const li = el.shadowRoot!.querySelector<HTMLElement>(`[data-${kind}-line="${line}"]`)!;
    await expectNoA11yViolations(host);
    const sheet = await openSentDetails(el, line, kind);
    expect(li.hasAttribute("data-open")).toBe(true);
    expect(li.querySelectorAll("[data-sent-serve]")).toHaveLength(serves);
    expect(sheet.getAttribute("sheet-label")).toContain(kind === "fired" ? "Croquetas" : "Salad");
    await expectNoA11yViolations(host);
  });
  it("has no violations with a row unfolded and one of its portions open", async () => {
    const { el, host } = await mount();
    const root = el.shadowRoot!;
    root.querySelector<HTMLElement>('[data-sent-unfold="l-croq"]')!.click();
    await el.updateComplete;
    const portions = root.querySelectorAll<HTMLElement>("li[data-sent-portion]");
    expect(portions.length).toBeGreaterThan(1);
    await expectNoA11yViolations(host);
    const last = portions[portions.length - 1]!;
    last.querySelector<HTMLElement>("[data-sent-row]")!.click();
    await el.updateComplete;
    expect(last.querySelectorAll("[data-sent-serve]")).toHaveLength(1);
    await expectNoA11yViolations(host);
  });
  it("has no violations with the folded held dish sheet open", async () => {
    const { el, host } = await mount();
    const root = el.shadowRoot!;
    const li = root.querySelector<HTMLElement>(
      'li:not([data-sent-portion])[data-held-line="l-flan"]',
    )!;
    li.querySelector<HTMLElement>("[data-sent-row]")!.click();
    await el.updateComplete;
    expect(li.hasAttribute("data-open")).toBe(true);
    expect(li.querySelector("[data-sent-more]")?.getAttribute("sheet-label")).toBe(
      "Flan\u00a0×\u00a02",
    );
    expect(li.querySelectorAll("[data-sent-serve]")).toHaveLength(0);
    expect(root.querySelectorAll("li[data-sent-portion]")).toHaveLength(0);
    await expectNoA11yViolations(host);
  });
  it("has no violations for busy service, unknown reads and an empty bill", async () => {
    const { el, host } = await mount({ busy: true });
    await expectNoA11yViolations(host);
    el.snapshot = null;
    await el.updateComplete;
    await expectNoA11yViolations(host);
    el.snapshot = {
      scope: "visit",
      billId: "wo-4",
      current: current({ groups: [], ungrouped: [], reminder: null }),
    };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-sent-panel]")).toBeNull();
    await expectNoA11yViolations(host);
  });
  it("has no violations and keeps Fire and Serve all apart on a held heading with a released dish", async () => {
    const { el, host } = await mount({
      snapshot: {
        scope: "visit",
        billId: "wo-4",
        current: current({
          groups: [
            currentGroup("g3", 3, "held", [flan, { ...coffee, lineNo: 9 }]),
            currentGroup("g4", 4, "held", [cake]),
          ],
          ungrouped: [],
          reminder: null,
        }),
      },
    });
    const heading = el.shadowRoot!.querySelector("[data-sent-section=g3] wt-course-heading")!;
    const fire = heading.querySelector<HTMLElement>("[data-group-fire]")!;
    const serve = heading.querySelector<HTMLElement>("[data-serve-all]")!;
    await expectNoA11yViolations(host);
    const [a, b] = [fire.getBoundingClientRect(), serve.getBoundingClientRect()];
    expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBe(
      true,
    );
    for (const box of [a, b]) expect(box.height).toBeGreaterThanOrEqual(44);
  });
  it("uses inherited text/spacing tokens and keeps information targets at least 44px", async () => {
    const { el, host } = await mount();
    host.style.setProperty("--wt-color-text", "rgb(10, 20, 30)");
    host.style.setProperty("--wt-color-text-muted", "rgb(12, 34, 56)");
    host.style.setProperty("--wt-space-2", "9px");
    const row = el.shadowRoot!.querySelector<HTMLElement>("[data-fired-line]")!;
    const served = el.shadowRoot!.querySelector<HTMLElement>("[data-served]")!;
    expect(getComputedStyle(row).color).toBe("rgb(10, 20, 30)");
    expect(getComputedStyle(served).color).toBe("rgb(12, 34, 56)");
    expect(getComputedStyle(row.querySelector(".row-price")!).marginInlineStart).toBe("9px");
    const sheet = await openSentDetails(el, "l-croq", "fired");
    const buttons = [...sheet.querySelectorAll<HTMLElement>("[data-sent-serve]")];
    expect(buttons.map((button) => button.localName)).toEqual(["wt-button", "wt-button"]);
    for (const button of buttons) {
      expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
      expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
  });
});
