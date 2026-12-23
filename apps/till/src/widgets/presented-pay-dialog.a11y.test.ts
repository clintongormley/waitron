import { pressCashFoot } from "../../test/cash-pay.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./presented-pay-dialog.js";
import type { TillPresentedPayDialog } from "./presented-pay-dialog.js";
import type { DeviceEquipment, EquipmentItem, RoleEquipment } from "../api/device-session-api.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("es-ES"));

const item = (id: string, name: string, extra: Partial<EquipmentItem> = {}): EquipmentItem => ({
  id,
  name,
  portable: false,
  available: true,
  busy: false,
  heldBy: null,
  ...extra,
});
const READER_2 = item("r2", "Reader 2", { portable: true, provider: "sumup" });
const BAR_PRINTER = item("p1", "Bar");
const role = (name: RoleEquipment["role"], chosen: EquipmentItem): RoleEquipment => ({
  role: name,
  selection: "item",
  chosenId: chosen.id,
  resolved: { id: chosen.id, name: chosen.name, available: true, provider: chosen.provider },
  chosen,
  default: null,
  choices: [chosen],
});
const equipment: DeviceEquipment = {
  roles: [role("receipt", BAR_PRINTER), role("card_terminal", READER_2)],
};

const pressed = async (el: TillPresentedPayDialog, selector: string) => {
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
  await el.updateComplete;
};

const backgrounds = new Map<string, string>();

const footBackgrounds = new Map<string, string>();
const noticeBackgrounds = new Map<string, string>();
const tableBackgrounds = new Map<string, string>();

describe.each(["light", "dark"] as const)("till-presented-pay-dialog a11y (%s theme)", (theme) => {
  const mount = (over: Partial<TillPresentedPayDialog> = {}) =>
    mountWidget<TillPresentedPayDialog>(
      "till-presented-pay-dialog",
      {
        open: true,
        amount: "62.40",
        tableName: "Table 4",
        takesCash: true,
        capabilities: ["integrated-card-payment", "hand-keyed-card-payment", "print-receipt"],
        equipment,
        ...over,
      },
      theme,
    );

  it("has no violations by card on the reader the row names", async () => {
    const { host } = await mount();
    await expectNoA11yViolations(host);
  });

  it("has no violations on the Cash screen with a short amount marked", async () => {
    const { el, host } = await mount();
    await userEvent.click(el.shadowRoot!.querySelector("[data-quiet-pay-cash]")!);
    await el.updateComplete;
    const pad = el.shadowRoot!.querySelector("[data-cash-pay] till-numeric-pad")!;
    for (const key of ["5", "0"]) {
      pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
      await el.updateComplete;
    }
    await pressCashFoot(el);
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>('[name="tendered"]')!.error,
    ).toBe(t("bill_pay.tendered_short"));
    await expectNoA11yViolations(host);
  });

  it("has no violations with no reader and the row opened manually", async () => {
    const { el, host } = await mount({ equipment: { roles: [role("receipt", BAR_PRINTER)] } });
    const row = el.shadowRoot!.querySelector("till-device-sheet")!;
    const trigger = row
      .shadowRoot!.querySelector("wt-row-actions")!
      .shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!;
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await page
      .getByRole("button", { name: trigger.getAttribute("aria-label")!, exact: true })
      .click();
    await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("true");
    await expectNoA11yViolations(host);
  });

  it("has no violations on Other card machine with a refusal above the action", async () => {
    const { el, host } = await mount({
      refusal: { code: "order.payment_in_flight" },
    });
    await pressed(el, "[data-quiet-pay-manual]");
    await expectNoA11yViolations(host);
  });

  it("has no violations offering Defer payment, and with it switched off", async () => {
    const { el, host } = await mount({ deferredOffered: { state: "offered" } });
    await expectNoA11yViolations(host);
    el.deferredOffered = { state: "off", reason: "deferred_close.payment_unconfirmed" };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-pay-deferred-reason]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations while a card payment is unconfirmed, and after a tap on greyed Cash", async () => {
    const { el, host } = await mount({ readerOnly: true, refusal: { code: "card_timeout" } });
    const shown = el.shadowRoot!;
    expect(shown.querySelector("[data-quiet-pay-card]")!.textContent!.trim()).toBe(
      t("bill_pay.recheck"),
    );
    for (const way of ["cash", "manual"])
      expect(
        shown.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-quiet-pay-${way}]`)!
          .unavailable,
      ).toBe(true);
    expect(shown.querySelector("[data-recovery]")).toBeNull();
    await expectNoA11yViolations(host);
    await pressed(el, "[data-quiet-pay-cash]");
    expect(shown.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error).toBe(
      t("deferred_close.payment_unconfirmed"),
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations with no method offered", async () => {
    const { host } = await mount({
      takesCash: false,
      capabilities: [],
    });
    await expectNoA11yViolations(host);
  });

  it("has no violations locked on cash sent with no answer", async () => {
    const { host } = await mount({
      confirmation: { tender: { method: "cash", amount: "70.00" }, outstanding: "62.40" },
    });
    await expectNoA11yViolations(host);
  });

  it("has no violations locked on another machine with a refusal", async () => {
    const { host } = await mount({
      confirmation: {
        tender: { method: "card", amount: "62.40", externalRef: "operation-17" },
        outstanding: "62.40",
      },
      refusal: { code: "order.payment_in_flight" },
    });
    await expectNoA11yViolations(host);
  });

  it("has no violations with a tap's notice above the row, and a refusal on the locked sheet", async () => {
    const picked = await mount({
      notice: { message: t("equipment.picked_up").replace("{item}", "Reader 3"), tone: "info" },
    });
    expect(picked.el.shadowRoot!.querySelector("[data-pay-notice]")).not.toBeNull();
    await expectNoA11yViolations(picked.host);
    cleanupWidgets();
    const locked = await mount({
      notice: { message: codeMessage("device.equipment_held"), tone: "refusal" },
      confirmation: { tender: { method: "cash", amount: "70.00" }, outstanding: "62.40" },
    });
    expect(
      locked.el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector(".footer .form-message")?.textContent,
    ).toContain(codeMessage("device.equipment_held"));
    await expectNoA11yViolations(locked.host);
  });

  it.each([
    ["form", 390],
    ["form", 1280],
    ["locked", 390],
    ["locked", 1280],
  ] as const)("looks right with a tap's notice, %s, at %i px", async (view, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const { el } = await mount(
        view === "form"
          ? {
              notice: {
                message: t("equipment.picked_up").replace("{item}", "Reader 3"),
                tone: "info",
              },
            }
          : {
              notice: { message: codeMessage("device.equipment_held"), tone: "refusal" },
              confirmation: { tender: { method: "cash", amount: "70.00" }, outstanding: "62.40" },
            },
      );
      const panel = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      noticeBackgrounds.set(`${view}-${theme}-${width}`, background);
      if (theme === "dark") {
        const light = noticeBackgrounds.get(`${view}-light-${width}`);
        expect(light, "run the light case first").toBeDefined();
        expect(background).not.toBe(light);
      }
      const shot = `__screenshots__/look/a796-notice-presented-${view}-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-notice-presented-${view}-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const line =
        view === "locked"
          ? panel.querySelector(".footer .form-message")!
          : el.shadowRoot!.querySelector<HTMLElement>("[data-pay-notice]")!;
      const shown = line.getBoundingClientRect();
      await commands.writeFile(
        `src/widgets/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          noticeWidth: shown.width,
          noticeRight: box.right - shown.right,
          noticeColor: getComputedStyle(line).color,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it.each([390, 1280])("looks right locked at %i px", async (width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const { el } = await mount({
        confirmation: {
          tender: { method: "cash", amount: "70.00" },
          outstanding: "62.40",
        },
      });
      const panel = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      backgrounds.set(`locked-${theme}-${width}`, background);
      if (theme === "dark") {
        const light = backgrounds.get(`locked-light-${width}`);
        expect(light, "run the light case first").toBeDefined();
        expect(background).not.toBe(light);
      }
      const shot = `__screenshots__/look/a796-presented-locked-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-presented-locked-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const action = el.shadowRoot!.querySelector<HTMLElement>("[data-presented-pay-resend]")!;
      const actionBox = action.getBoundingClientRect();
      await commands.writeFile(
        `src/widgets/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          actionRight: box.right - actionBox.right,
          actionLeft: actionBox.left - box.left,
          actionText: action.textContent!.replace(/\s+/g, " ").trim(),
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  /** Take payment pressed on Reader 2 and the card out at the reader; declined, the reader
   * answered. */
  async function atTheTable(state: "waiting" | "declined") {
    const mounted = await mount();
    const { el } = mounted;
    await pressed(el, "[data-quiet-pay-card]");
    el.busy = true;
    await el.updateComplete;
    if (state === "declined") {
      el.busy = false;
      el.refusal = { code: "declined" };
      await el.updateComplete;
    }
    return mounted;
  }

  it.each(["waiting", "declined"] as const)(
    "has no violations with the card at the table, %s",
    async (state) => {
      const { host, el } = await atTheTable(state);
      expect(el.shadowRoot!.querySelector("till-card-waiting") !== null).toBe(state === "waiting");
      await expectNoA11yViolations(host);
    },
  );

  it.each([
    ["waiting", 390],
    ["waiting", 1280],
    ["declined", 390],
    ["declined", 1280],
  ] as const)("looks right with the card at the table, %s, at %i px", async (state, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const { el } = await atTheTable(state);
      const panel = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      tableBackgrounds.set(`${theme}-${state}-${width}`, background);
      if (theme === "dark") {
        const light = tableBackgrounds.get(`light-${state}-${width}`);
        expect(light, "run the light case first").toBeDefined();
        expect(background).not.toBe(light);
      }
      const shot = `__screenshots__/look/a796-presented-card-at-table-${state}-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-presented-card-at-table-${state}-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const shown = (
        state === "waiting"
          ? el.shadowRoot!.querySelector<HTMLElement>("till-card-waiting")!
          : el.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!
      ).getBoundingClientRect();
      await commands.writeFile(
        `src/widgets/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          shownLeft: shown.left - box.left,
          shownRight: box.right - shown.right,
          shownWidth: shown.width,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it.each([390, 1280])("looks right at %i px", async (width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const { el } = await mount();
      const panel = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      backgrounds.set(`${theme}-${width}`, background);
      if (theme === "dark") {
        const light = backgrounds.get(`light-${width}`);
        expect(light, "run the light case first").toBeDefined();
        expect(background).not.toBe(light);
      }
      const shot = `__screenshots__/look/a796-presented-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-presented-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const action = el.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!;
      const pressedBox = action.getBoundingClientRect();
      await commands.writeFile(
        `src/widgets/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          actionRight: box.right - pressedBox.right,
          actionText: action.textContent!.replace(/\s+/g, " ").trim(),
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  const tall = (): Partial<TillPresentedPayDialog> => ({
    readerReason: t("bill_pay.reader_not_held_unknown"),
    readerHint: t("bill_pay.reader_not_held"),
    refusal: { code: "order.payment_in_flight" },
  });

  const footViews: Record<
    string,
    {
      setup: () => Promise<{ el: TillPresentedPayDialog }>;
      button: string | null;
      /** A view built from tall() is shown on a short screen, so its body has to scroll. */
      tall?: true;
    }
  > = {
    locked: {
      setup: () =>
        mount({
          ...tall(),
          notice: { message: t("bill_pay.reader_not_held"), tone: "info" },
          confirmation: {
            tender: { method: "card", amount: "62.40", externalRef: "A-1" },
            outstanding: "62.40",
          },
        }),
      button: "[data-presented-pay-resend]",
      tall: true,
    },
    "card-waiting": {
      setup: async () => {
        const mounted = await mount();
        await pressed(mounted.el, "[data-quiet-pay-card]");
        mounted.el.busy = true;
        await mounted.el.updateComplete;
        expect(mounted.el.shadowRoot!.querySelector("till-card-waiting")).not.toBeNull();
        return mounted;
      },
      button: null,
    },
  };

  it.each(Object.keys(footViews))(
    "looks right with the buttons at the sheet's foot: %s at 390 px",
    async (view) => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const tallView = footViews[view]!.tall === true;
      await page.viewport(390, tallView ? 480 : 900);
      try {
        expect(window.innerWidth).toBe(390);
        const { el } = await footViews[view]!.setup();
        const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
        await dialog.updateComplete;
        const panel = dialog.shadowRoot!.querySelector<HTMLElement>("dialog")!;
        const background = getComputedStyle(panel).backgroundColor;
        footBackgrounds.set(`${theme}-${view}`, background);
        if (theme === "dark") {
          const light = footBackgrounds.get(`light-${view}`);
          expect(light, "run the light case first").toBeDefined();
          expect(background).not.toBe(light);
        }
        const box = panel.getBoundingClientRect();
        const body = dialog.shadowRoot!.querySelector<HTMLElement>(".body")!;
        const selector = footViews[view]!.button;
        const shown =
          selector === null ? null : el.shadowRoot!.querySelector<HTMLElement>(selector)!;
        const button = shown?.getBoundingClientRect();
        const bodyScrolls = body.scrollHeight > body.clientHeight;
        const buttonInFooter = shown?.closest("wt-form-actions")?.assignedSlot?.name === "footer";
        const shot = `__screenshots__/look/a796-26f-presented-${view}-${theme}-390`;
        await page.screenshot({
          element: panel,
          path: `__screenshots__/look/a796-26f-presented-${view}-${theme}-390.png`,
        });
        await commands.writeFile(
          `src/widgets/${shot}.json`,
          JSON.stringify({
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            panelWidth: box.width,
            panelTop: box.top,
            panelBottom: box.bottom,
            bodyScrolls,
            buttonInFooter,
            buttonTop: button?.top ?? null,
            buttonBottom: button?.bottom ?? null,
            footerMessages: dialog.shadowRoot!.querySelectorAll(".footer > [data-error]").length,
            background,
          }),
        );
        if (tallView) {
          expect(bodyScrolls).toBe(true);
          expect(buttonInFooter).toBe(true);
          expect(button!.bottom).toBeLessThanOrEqual(box.bottom);
        }
      } finally {
        await page.viewport(viewport.width, viewport.height);
      }
    },
  );
});
