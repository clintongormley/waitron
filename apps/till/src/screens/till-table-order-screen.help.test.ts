import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setHelpMode } from "@waitron/ui";
import type { WtHelpTooltip } from "@waitron/ui";
import { cleanupWidgets, expectNoA11yViolations } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { helpBadgeLabel, helpEn, helpEs } from "../i18n/help-strings.js";
import type { SubmitDraftDetail, TillTableOrderScreen } from "./till-table-order-screen.js";
import {
  beer,
  flan,
  mount,
  resized,
  showView,
  store,
  tickToSelect,
  cancelSelecting,
} from "./till-table-order-screen.test-helpers.js";
import { usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

let locale = currentLocale();
let viewport = { width: 0, height: 0 };
beforeEach(async () => {
  locale = currentLocale();
  viewport = { width: window.innerWidth, height: window.innerHeight };
  setLocale("en");
  await page.viewport(1280, 900);
});
afterEach(async () => {
  setHelpMode(false);
  cleanupWidgets();
  setLocale(locale);
  await page.viewport(viewport.width, viewport.height);
});

async function mountWithLines(over: Partial<TillTableOrderScreen> = {}, theme?: "light" | "dark") {
  const mounted = await mount(over);
  if (theme !== undefined) mounted.host.setAttribute("data-theme", theme);
  // The till's shell sets the badge's size; a screen mounted alone takes the dashboard's.
  mounted.host.style.setProperty("--wt-help-badge-target", "32px");
  mounted.host.style.setProperty("--wt-help-badge-size", "24px");
  mounted.host.style.width = "100%";
  store(mounted.el).addProduct(beer, "2");
  store(mounted.el).addProduct(flan, "1");
  await mounted.el.updateComplete;
  await resized(mounted.el);
  await showView(mounted.el, "order", { ifShown: true });
  return mounted;
}

const footBar = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-order-foot-bar]")!;
const send = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!;
const badge = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<WtHelpTooltip>(
    `wt-help-tooltip[aria-label="${helpBadgeLabel(t("action.send"))}"]`,
  );
const isOpen = (tip: WtHelpTooltip) =>
  tip.shadowRoot!.querySelector<HTMLElement>("[popover]")!.matches(":popover-open");

async function helpOn(el: TillTableOrderScreen): Promise<WtHelpTooltip> {
  setHelpMode(true);
  const tip = badge(el)!;
  await tip.updateComplete;
  return tip;
}

/** The badge hangs over Send's end, its own end on the foot's end so it stays inside the window
 * or the column, centred on the foot's top edge. */
function expectOnSend(el: TillTableOrderScreen, tip: WtHelpTooltip): void {
  const at = tip.getBoundingClientRect();
  const corner = send(el).getBoundingClientRect();
  const foot = footBar(el).getBoundingClientRect();
  expect(at.width).toBeGreaterThan(0);
  expect(Math.abs(at.right - foot.right)).toBeLessThanOrEqual(0.5);
  expect(at.left).toBeLessThan(corner.right);
  expect(at.right).toBeGreaterThan(corner.right);
  expect(at.top + at.height / 2).toBeCloseTo(foot.top, 0);
}

describe("Order's help badge on the foot's Send", () => {
  it("with help on, the foot's Send has one badge that takes no room", async () => {
    const { el } = await mountWithLines();
    const off = footBar(el).getBoundingClientRect().toJSON();
    const sendOff = send(el).getBoundingClientRect().toJSON();
    const tip = await helpOn(el);
    expect(el.shadowRoot!.querySelectorAll("[data-order-foot-bar] wt-help-tooltip")).toHaveLength(
      1,
    );
    expectOnSend(el, tip);
    expect(footBar(el).getBoundingClientRect().toJSON()).toEqual(off);
    expect(send(el).getBoundingClientRect().toJSON()).toEqual(sendOff);
  });

  it.each([
    ["en", helpEn],
    ["es", helpEs],
  ] as const)("its box says what the foot's Send sends (%s)", async (lang, text) => {
    setLocale(lang);
    const { el } = await mountWithLines();
    const tip = await helpOn(el);
    expect(tip.mode).toBe("help-mode");
    expect(tip.textContent).toBe(text["help.order.send"]);
    await userEvent.click(tip.shadowRoot!.querySelector("button")!);
    expect(isOpen(tip)).toBe(true);
  });

  it.each([
    ["en", helpEn],
    ["es", helpEs],
  ] as const)(
    "its box links to the guide's section on taking an order on a phone (%s)",
    async (lang, text) => {
      setLocale(lang);
      const { el } = await mountWithLines();
      const tip = await helpOn(el);
      await userEvent.click(tip.shadowRoot!.querySelector("button")!);
      expect(isOpen(tip)).toBe(true);
      const link = tip.shadowRoot!.querySelector<HTMLAnchorElement>('[part="guide"]')!;
      expect(link.getAttribute("href")).toBe(`/help/${lang}/table-service#phone-order`);
      expect(link.textContent).toBe(text["help.guide_link"]);
    },
  );

  it.each([
    [
      "en",
      "Help: Send",
      "Hold a dish to choose some, then send just those now, move them or remove them.",
    ],
    // Spanish words are read from the string tables (the English-only rule).
    ["es", "", ""],
  ] as const)(
    "its box, named for Send, says a hold chooses some dishes (%s)",
    async (lang, english, englishHold) => {
      setLocale(lang);
      const name = lang === "en" ? english : helpBadgeLabel(t("action.send"));
      const hold = lang === "en" ? englishHold : helpEs["help.order.send"].split(". ").at(-1)!;
      if (lang === "es") {
        expect(name).not.toBe(english);
        expect(hold).not.toContain("Hold");
        expect(helpEs["help.order.send"].split(". ")).toHaveLength(2);
      }
      const { el } = await mountWithLines();
      setHelpMode(true);
      const tips = el.shadowRoot!.querySelectorAll<WtHelpTooltip>(
        "[data-order-foot-bar] wt-help-tooltip",
      );
      expect(tips).toHaveLength(1);
      const tip = tips[0]!;
      await tip.updateComplete;
      expect(tip.getAttribute("aria-label")).toBe(name);
      expect(tip.mode).toBe("help-mode");
      expect(tip.textContent!.endsWith(` ${hold}`)).toBe(true);
      await userEvent.click(tip.shadowRoot!.querySelector("button")!);
      expect(isOpen(tip)).toBe(true);
    },
  );

  it("the foot's Send still sends with help on", async () => {
    const { el } = await mountWithLines();
    await helpOn(el);
    const submitted = new Promise<SubmitDraftDetail>((resolve) =>
      el.addEventListener(
        "submit-draft",
        (event) => resolve((event as CustomEvent<SubmitDraftDetail>).detail),
        { once: true },
      ),
    );
    await userEvent.click(
      el.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    expect((await submitted).lines).toEqual([
      { menuItemId: "offer-beer", quantity: "2" },
      { menuItemId: "offer-flan", quantity: "1" },
    ]);
  });

  it("help off: no badge", async () => {
    const { el } = await mountWithLines();
    const tip = badge(el)!;
    await tip.updateComplete;
    expect(tip.getBoundingClientRect().width).toBe(0);
    expect(getComputedStyle(tip).display).toBe("none");
  });

  it("side by side with no row ticked, the badge hangs on the foot's Send", async () => {
    const { el } = await mountWithLines();
    expect(el.wide).toBe(true);
    const tip = await helpOn(el);
    expect(tip.textContent).toBe(helpEn["help.order.send"]);
    expect(tip.closest("[data-order-foot-bar]")).not.toBeNull();
    const send = el.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!;
    const at = tip.getBoundingClientRect();
    const corner = send.getBoundingClientRect();
    expect(at.width).toBeGreaterThan(0);
    expect(Math.abs(at.left + at.width / 2 - corner.right)).toBeLessThanOrEqual(at.width / 2);
    expect(at.top + at.height / 2).toBeCloseTo(
      el.shadowRoot!.querySelector("[data-order-foot-bar]")!.getBoundingClientRect().top,
      0,
    );
    expect(at.right).toBeLessThanOrEqual(window.innerWidth);
    await userEvent.click(tip.shadowRoot!.querySelector("button")!);
    expect(isOpen(tip)).toBe(true);
  });

  it("side by side, ticking a row starts selecting, whose foot has no badge; Cancel brings it back to the foot's Send", async () => {
    const { el } = await mountWithLines();
    setHelpMode(true);
    const badges = () =>
      el.shadowRoot!.querySelectorAll(
        `wt-help-tooltip[aria-label="${helpBadgeLabel(t("action.send"))}"]`,
      );
    expect(badges()).toHaveLength(1);
    await tickToSelect(el);
    expect(badges()).toHaveLength(0);
    await cancelSelecting(el);
    expect(badges()).toHaveLength(1);
    expect(badges()[0]!.closest("[data-order-foot-bar]")).not.toBeNull();
    expectOnSend(el, badges()[0] as WtHelpTooltip);
  });

  it("the handheld's embedded Order screen shows it too, inside the window", async () => {
    await page.viewport(390, 844);
    const { el } = await mountWithLines({ embedded: true, handheld: true });
    const tip = await helpOn(el);
    expectOnSend(el, tip);
    const at = tip.getBoundingClientRect();
    expect(at.left).toBeGreaterThanOrEqual(0);
    expect(at.right).toBeLessThanOrEqual(window.innerWidth);
  });
});

describe.each(["light", "dark"] as const)("Order's help badge a11y (%s theme)", (theme) => {
  it.each([390, 1280])("the foot's Send with help on at %i px has no violations", async (width) => {
    await page.viewport(width, 900);
    const { el, host } = await mountWithLines({}, theme);
    const tip = await helpOn(el);
    expect(tip.getBoundingClientRect().width).toBeGreaterThan(0);
    await expectNoA11yViolations(host);
  });

  it("the foot's badge side by side with no row ticked has no violations", async () => {
    const { el, host } = await mountWithLines({}, theme);
    const tip = await helpOn(el);
    expect(tip.getBoundingClientRect().width).toBeGreaterThan(0);
    await expectNoA11yViolations(host);
  });
});
