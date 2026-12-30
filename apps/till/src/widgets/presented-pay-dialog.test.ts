import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import {
  cleanupWidgets,
  focusThroughTurns,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  resetPage,
  resizeVisibleArea,
  textRects,
} from "./test-helpers.js";
import { es } from "../i18n/strings.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { wholeTabErrorOf } from "../state/sale-refusals.js";
import { errorText } from "./counter-error-message.js";
import { payRefusalOf, refusalText } from "./pay-refusal.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { EMPTY_REQUIRED, type WtFormActions } from "@waitron/ui";
import "./presented-pay-dialog.js";
import {
  SECOND_READER,
  THIRD_READER,
  twoReaderEquipment as equipmentWith,
} from "../../test/pay-equipment-fixtures.js";
import type { PresentedPayDetail, TillPresentedPayDialog } from "./presented-pay-dialog.js";
import {
  cashFoot,
  cashFootButtonTops,
  cashKeypad,
  cashScreen,
  cashTiles,
  deepActive,
  expectCashRoomGivenUp,
  pressCashFoot,
  pressCashKeys,
} from "../../test/cash-pay.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";

usePressClock();

afterEach(cleanupWidgets);
beforeEach(() => setLocale("es"));

async function mount(over: Partial<TillPresentedPayDialog> = {}) {
  const { el } = await mountWidget<TillPresentedPayDialog>("till-presented-pay-dialog", {
    open: true,
    amount: "62.40",
    tableName: "Table 4",
    takesCash: true,
    capabilities: ["integrated-card-payment", "hand-keyed-card-payment", "print-receipt"],
    equipment: equipmentWith(SECOND_READER),
    ...over,
  });
  return el;
}

const root = (el: TillPresentedPayDialog) => el.shadowRoot!;
const text = (node: Element | ShadowRoot | null) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const money = (amount: string) => formatMoney(amount, currentLocale()).replace(/\s+/g, " ");
const field = (el: TillPresentedPayDialog, name: string) =>
  root(el).querySelector<HTMLElement & { error: string; required: boolean; value: string }>(
    `[name="${name}"]`,
  );
const actions = (el: TillPresentedPayDialog) =>
  root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!;
const charge = (el: TillPresentedPayDialog) =>
  root(el).querySelector<HTMLElement & { disabled: boolean; loading: boolean }>(
    "[data-pay-continue], [data-quiet-pay-card]",
  )!;
const row = (el: TillPresentedPayDialog) => root(el).querySelector("till-device-sheet");
const opened = (el: TillPresentedPayDialog) =>
  row(el)
    ?.shadowRoot?.querySelector("wt-row-actions")
    ?.shadowRoot?.querySelector('[part="trigger"]')
    ?.getAttribute("aria-expanded") === "true";
const tender = (el: TillPresentedPayDialog, method: string) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-quiet-pay-${method}]`);
const methods = (el: TillPresentedPayDialog) =>
  ["card", "cash", "manual"].filter((method) => tender(el, method) !== null);
const back = (el: TillPresentedPayDialog) =>
  root(el)
    .querySelector("wt-top-bar")!
    .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));

async function type(el: TillPresentedPayDialog, name: string, value: string): Promise<void> {
  const input = field(el, name)!.shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

async function pick(el: TillPresentedPayDialog, method: string): Promise<void> {
  await userEvent.click(tender(el, method)!);
  await el.updateComplete;
}

async function take(el: TillPresentedPayDialog): Promise<void> {
  charge(el).click();
  await el.updateComplete;
}

function capture<T>(el: TillPresentedPayDialog, type: string): T[] {
  const seen: T[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent<T>).detail));
  return seen;
}

describe("till-presented-pay-dialog: what it shows", () => {
  it("shows the whole bill on Pay, with the table as Back", async () => {
    const el = await mount();

    expect(root(el).querySelector('input[name="way"]')).toBeNull();
    expect(root(el).querySelector("[data-pay-way]")).toBeNull();
    expect(root(el).querySelector("wt-top-bar")!.heading).toBe(t("action.pay"));
    expect(root(el).querySelector("wt-top-bar")!.backLabel).toBe("Table 4");
    expect(text(root(el).querySelector("[data-quiet-pay-amount]"))).toBe(money("62.40"));
  });

  it("is closed while open is false", async () => {
    const el = await mount({ open: false });
    expect(root(el).querySelector<HTMLElement & { open: boolean }>("wt-dialog")!.open).toBe(false);
  });

  it("titles itself Pay, naming no part, without a table name", async () => {
    const el = await mount({ tableName: "" });
    expect(root(el).querySelector("wt-top-bar")!.heading).toBe(t("action.pay"));
  });

  it.each([
    [true, true, true, ["card", "cash", "manual"]],
    [false, true, true, ["cash", "manual"]],
    [true, false, false, ["card"]],
    [false, false, true, ["manual"]],
  ] as const)(
    "offers the methods the profile allows (card %s, cash %s, other %s)",
    async (takesReaderCard, takesCash, takesManualCard, shown) => {
      const el = await mount({
        takesCash,
        capabilities: [
          ...(takesReaderCard ? ["integrated-card-payment" as const] : []),
          ...(takesManualCard ? ["hand-keyed-card-payment" as const] : []),
        ],
      });
      expect(methods(el)).toEqual(shown);
    },
  );

  it("with no method offered, says so without offering a tender", async () => {
    const el = await mount({ takesCash: false, capabilities: [] });
    expect(text(root(el).querySelector("[data-pay-no-method]"))).toBe(t("bill_pay.no_method"));
    expect(methods(el)).toEqual([]);
  });

  it("drops a tender the profile stops offering", async () => {
    const el = await mount();
    el.capabilities = ["hand-keyed-card-payment"];
    await el.updateComplete;
    expect(methods(el)).toEqual(["cash", "manual"]);
  });

  it("returns from another machine when the profile stops offering it", async () => {
    const el = await mount();
    await pick(el, "manual");
    el.capabilities = ["integrated-card-payment"];
    await el.updateComplete;
    expect(field(el, "externalRef")).toBeNull();
    expect(methods(el)).toEqual(["card", "cash"]);
  });
});

describe("till-presented-pay-dialog: by card on the reader", () => {
  it("waits for the demo reader's No answer choice before sending the whole payment", async () => {
    const el = await mount({ fixedReader: { name: t("card.instant_simulator") } });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");

    await take(el);
    expect(paid).toEqual([]);
    const waiting = root(el).querySelector("till-card-waiting")!;
    await waiting.updateComplete;
    const spinner = waiting.shadowRoot!.querySelector("wt-spinner")!;
    await spinner.updateComplete;
    expect(getComputedStyle(spinner.shadowRoot!.querySelector(".ring")!).animationPlayState).toBe(
      "paused",
    );
    await page
      .elementLocator(el)
      .getByRole("button", { name: t("card.simulation_attempting") })
      .click();
    expect(paid).toEqual([{ method: "card", simulationOutcome: "attempting" }]);
  });

  it("Cancel on the demo reader keeps the refusal shown and its link, until an outcome is chosen", async () => {
    const el = await mount({
      fixedReader: { name: t("card.instant_simulator") },
      refusal: { code: "sif.allocation_invalid", recoveryUrl: "/recovery/fiscal-conflict" },
    });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    const link = () => root(el).querySelector("[data-recovery]");
    const demo = async (button: string) => {
      const waiting = root(el).querySelector("till-card-waiting")!;
      await waiting.updateComplete;
      (root(el).querySelector<HTMLElement>(button) ??
        waiting.shadowRoot!.querySelector<HTMLElement>(button))!.click();
      await el.updateComplete;
    };
    expect(actions(el).error).toBe(t("recovery.issuance_stopped"));

    await take(el);
    await demo("[data-demo-reader-cancel]");

    expect(root(el).querySelector("till-card-waiting")).toBeNull();
    expect(actions(el).error).toBe(t("recovery.issuance_stopped"));
    expect(link()?.getAttribute("href")).toBe("/recovery/fiscal-conflict");
    expect(paid).toEqual([]);

    await take(el);
    await demo("[data-demo-reader-captured]");

    expect(paid).toEqual([{ method: "card", simulationOutcome: "captured" }]);
    expect(actions(el).error).toBe("");
    expect(link()).toBeNull();
  });

  it("retries an unanswered demo payment with its original choice", async () => {
    const el = await mount({ fixedReader: { name: t("card.instant_simulator") } });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    Object.assign(el, { pendingSimulationOutcome: "declined" });

    await take(el);

    expect(paid).toEqual([{ method: "card", simulationOutcome: "declined" }]);
    expect(root(el).querySelector("[data-demo-reader-captured]")).toBeNull();
  });

  it("Charge sends the outstanding amount to the chosen reader", async () => {
    const el = await mount();
    const paid = capture<PresentedPayDetail>(el, "presented-pay");

    expect(opened(el)).toBe(false);
    expect(text(charge(el))).toBe(`Cobrar ${money("62.40")}`);
    await take(el);
    expect(paid).toEqual([{ method: "card", readerId: "r2" }]);
  });

  it("charges the reader picked since", async () => {
    const el = await mount();
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    el.equipment = equipmentWith(THIRD_READER);
    await el.updateComplete;

    await take(el);
    expect(paid).toEqual([{ method: "card", readerId: "r3" }]);
  });

  it("warns that the earlier card may have gone through when Charge has no reader", async () => {
    const el = await mount({
      amount: "80.00",
      cardUnanswered: true,
      equipment: equipmentWith(null),
    });
    await expect.poll(() => opened(el)).toBe(true);
    row(el)!.hide();
    await expect.poll(() => opened(el)).toBe(false);
    pastEarlyPress();
    await pick(el, "card");
    expect(actions(el).error).toBe(t("bill_pay.reader_not_shown_unknown"));
    expect(charge(el).getAttribute("aria-description")).toBe(actions(el).error);
  });

  it("with no reader, opens the row and explains Charge after dismissal; cash needs no reader", async () => {
    const el = await mount({ equipment: equipmentWith(null) });
    const paid = capture(el, "presented-pay");

    await expect.poll(() => opened(el)).toBe(true);
    row(el)!.hide();
    await expect.poll(() => opened(el)).toBe(false);
    expect(charge(el).disabled).toBe(false);
    expect(charge(el)).toHaveProperty("unavailable", true);
    pastEarlyPress();
    await pick(el, "card");
    expect(actions(el).error).toBe(t("bill_pay.reader_not_shown"));
    expect(paid).toEqual([]);
    await pick(el, "cash");
    await type(el, "tendered", "70");
    expect(cashFoot(el).disabled).toBe(false);
    back(el);
    await el.updateComplete;
    expect(opened(el)).toBe(false);
  });

  it("before the equipment is read, disables Take payment on Card without opening the row", async () => {
    const el = await mount({ equipment: null });
    expect(charge(el).disabled).toBe(true);
    expect(opened(el)).toBe(false);

    el.equipment = equipmentWith(SECOND_READER);
    await el.updateComplete;
    expect(charge(el).disabled).toBe(false);
    expect(opened(el)).toBe(false);
  });

  it("leaves Cash in view if the device does not take reader payments", async () => {
    const el = await mount({ capabilities: ["print-receipt"], equipment: equipmentWith(null) });
    await new Promise(requestAnimationFrame);
    expect(opened(el)).toBe(false);
    expect(tender(el, "cash")!.disabled).toBe(false);
  });

  it("keeps the equipment sheet closed after the original Cash submission is resolved", async () => {
    const el = await mount({ equipment: equipmentWith(null) });
    await expect.poll(() => opened(el)).toBe(true);
    row(el)!.hide();
    await expect.poll(() => opened(el)).toBe(false);
    el.confirmation = { tender: { method: "cash", amount: "70.00" }, outstanding: "62.40" };
    await el.updateComplete;
    expect(row(el)).toBeNull();
    el.confirmation = undefined;
    await el.updateComplete;
    await new Promise(requestAnimationFrame);
    expect(opened(el)).toBe(false);
  });

  it("opens Equipment on returning to Pay when the reader went away during Cash", async () => {
    const el = await mount();
    await pick(el, "cash");
    el.equipment = equipmentWith(null);
    await el.updateComplete;
    expect(row(el)).toBeNull();

    back(el);
    await expect.poll(() => opened(el)).toBe(true);
    expect(charge(el)).toHaveProperty("unavailable", true);
  });

  it("opens the row when the reader goes while it is shown, and only the waiter closes it", async () => {
    const el = await mount();
    el.equipment = equipmentWith(null);
    await el.updateComplete;
    await expect.poll(() => opened(el)).toBe(true);

    el.equipment = equipmentWith(SECOND_READER);
    await el.updateComplete;
    await expect.poll(() => opened(el)).toBe(true);

    row(el)!.hide();
    await expect.poll(() => opened(el)).toBe(false);
  });

  it("keeps the row closed while the reader is being picked up by itself, then opens it only if none came", async () => {
    const picked = await mount({ equipment: equipmentWith(null), autoPicking: true });
    expect(opened(picked)).toBe(false);
    picked.equipment = equipmentWith(SECOND_READER);
    picked.autoPicking = false;
    await picked.updateComplete;
    expect(opened(picked)).toBe(false);
    picked.remove();

    const refused = await mount({ equipment: equipmentWith(null), autoPicking: true });
    expect(opened(refused)).toBe(false);
    refused.autoPicking = false;
    await refused.updateComplete;
    await expect.poll(() => opened(refused)).toBe(true);
  });

  it("starts the row closed again on each opening", async () => {
    const el = await mount({ equipment: equipmentWith(null) });
    await expect.poll(() => opened(el)).toBe(true);

    el.open = false;
    await el.updateComplete;
    el.equipment = equipmentWith(SECOND_READER);
    el.open = true;
    await el.updateComplete;
    expect(opened(el)).toBe(false);

    el.open = false;
    await el.updateComplete;
    el.equipment = equipmentWith(null);
    el.open = true;
    await el.updateComplete;
    await expect.poll(() => opened(el)).toBe(true);
  });

  it("on a practice venue uses the instant simulator before any equipment read", async () => {
    const el = await mount({ equipment: null, fixedReader: { name: "Instant simulator" } });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");

    expect(charge(el).disabled).toBe(false);
    expect(text(charge(el))).toBe(`Cobrar ${money("62.40")}`);
    await take(el);
    await page
      .elementLocator(el)
      .getByRole("button", { name: t("card.simulation_captured") })
      .click();
    expect(paid).toStrictEqual([{ method: "card", simulationOutcome: "captured" }]);
  });

  it("holds the charge and the Cash submission while an equipment change is out", async () => {
    const el = await mount({ equipmentBusy: true });
    const paid = capture(el, "presented-pay");
    expect(charge(el).disabled).toBe(true);
    await take(el);
    expect(paid).toEqual([]);
    tender(el, "cash")!.click();
    await el.updateComplete;
    await type(el, "tendered", "70");
    expect(cashFoot(el).disabled).toBe(true);
    await pressCashFoot(el);
    expect(paid).toEqual([]);
    el.equipmentBusy = false;
    await el.updateComplete;
    expect(cashFoot(el).disabled).toBe(false);
  });
});

describe("till-presented-pay-dialog: in cash and on another machine", () => {
  it("cash needs the cash handed over, at least the bill", async () => {
    const el = await mount();
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await pick(el, "cash");

    expect(text(cashFoot(el))).toBe("Cobrar");
    expect(cashFoot(el).disabled).toBe(false);
    await pressCashFoot(el);
    expect(paid).toEqual([]);

    await type(el, "tendered", "0");
    expect(cashFoot(el).disabled).toBe(true);
    await pressCashFoot(el);
    expect(paid).toEqual([]);
    await type(el, "tendered", "50");
    expect(field(el, "tendered")!.error).toBe(t("bill_pay.tendered_short"));
    expect(cashFoot(el).disabled).toBe(true);
    await type(el, "tendered", "70,00");
    expect(field(el, "tendered")!.error).toBe("");
    await pressCashFoot(el);
    expect(paid).toEqual([{ method: "cash", tendered: "70.00" }]);
  });

  it("Enter in the cash field takes the payment", async () => {
    const el = await mount({ capabilities: ["hand-keyed-card-payment"] });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await pick(el, "cash");
    await type(el, "tendered", "70");
    field(el, "tendered")!
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await el.updateComplete;
    expect(paid).toEqual([{ method: "cash", tendered: "70" }]);
  });

  it("Enter on the Cash screen's keypad sends nothing while the cash is short or empty", async () => {
    const el = await mount({ capabilities: ["hand-keyed-card-payment"] });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await pick(el, "cash");
    await expect.poll(deepActive).toBe(cashKeypad(el));
    const enter = async () => {
      pastEarlyPress();
      await userEvent.keyboard("{Enter}");
      await el.updateComplete;
    };
    await enter();
    expect(paid).toEqual([]);
    expect(cashKeypad(el)).not.toBeNull();
    await type(el, "tendered", "50");
    await enter();
    expect(field(el, "tendered")!.error).toBe(t("bill_pay.tendered_short"));
    expect(paid).toEqual([]);
  });

  it("with no amount yet, cash checks only the cash handed over", async () => {
    const el = await mount({ amount: "", capabilities: ["hand-keyed-card-payment"] });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await pick(el, "cash");
    await type(el, "tendered", "70");
    await pressCashFoot(el);
    expect(paid).toEqual([{ method: "cash", tendered: "70" }]);
  });

  it("takes exactly the bill in cash", async () => {
    const el = await mount({ capabilities: ["hand-keyed-card-payment"] });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await pick(el, "cash");
    await type(el, "tendered", "62,40");
    await pressCashFoot(el);
    expect(paid).toEqual([{ method: "cash", tendered: "62.40" }]);
  });

  it("offers no slip choice before paying", async () => {
    const el = await mount();
    await pick(el, "cash");
    expect(root(el).querySelector('[name="printSlip"]')).toBeNull();
    await type(el, "tendered", "70");
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await pressCashFoot(el);
    expect(paid).toEqual([{ method: "cash", tendered: "70" }]);
  });

  it("Other card machine needs no reader", async () => {
    const el = await mount({ equipment: null });
    await pick(el, "manual");
    expect(charge(el).disabled).toBe(false);
  });
});

describe("till-presented-pay-dialog: Other card machine is the shared screen", () => {
  const bbva = { id: "bbva", name: "BBVA", paysInto: "other" } as const;
  const sabadell = { id: "sabadell", name: "Sabadell", paysInto: "other" } as const;
  const venue = "presented-pay-machines";
  const picker = (el: TillPresentedPayDialog) =>
    root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      'wt-combobox[name="otherCardMachineId"]',
    );
  async function openOther() {
    localStorage.setItem(`waitron.otherCardMachine.${venue}`, bbva.id);
    onTestFinished(() => localStorage.removeItem(`waitron.otherCardMachine.${venue}`));
    const el = await mount({ otherCardMachines: [bbva, sabadell], otherCardMachineVenue: venue });
    await pick(el, "manual");
    return el;
  }

  it("does not ask staff to charge again after a late refusal without a manual card flag", async () => {
    const el = await openOther();
    await take(el);
    el.refusal = { code: "invoice.choice_changed" };
    await el.updateComplete;
    expect(root(el).querySelector(".other-card-steps")).toBeNull();
    expect(root(el).querySelector("[data-other-card-declined]")).toBeNull();
  });

  it("keeps the amount without asking for another charge during recording or after an invoice refusal", async () => {
    const el = await openOther();
    const screen = root(el);
    const recorded = () => {
      expect(screen.querySelector(".other-card-steps")).toBeNull();
      expect(screen.querySelector("[data-other-card-declined]")).toBeNull();
      expect(text(screen)).not.toContain(t("other_card.amount"));
      expect(text(screen.querySelector("[data-quiet-pay-amount]"))).toBe(money("62.40"));
      expect(screen.querySelector("[data-pay-continue]")).not.toBeNull();
    };
    expect(screen.querySelector(".other-card-steps")).not.toBeNull();
    await take(el);
    el.busy = true;
    await el.updateComplete;
    recorded();
    const code = "fiscal.taxpayer_domicile_missing";
    const error = wholeTabErrorOf({ code }, { manualCard: true });
    el.refusal = payRefusalOf(error, errorText(error, [], []));
    el.busy = false;
    await el.updateComplete;
    expect(actions(el).error).toContain(codeMessage(code));
    expect(actions(el).error).toContain(t("recovery.manual_card"));
    recorded();
    await type(el, "externalRef", "4821");
    recorded();
    picker(el)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: sabadell.id } }));
    await el.updateComplete;
    expect(picker(el)!.value).toBe(sabadell.id);
    recorded();
  });

  it("opens with the remembered machine and records it with the trimmed operation number", async () => {
    const el = await openOther();
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    expect(picker(el)!.value).toBe(bbva.id);
    pastEarlyPress();
    await userEvent.click(root(el).querySelector("[data-pay-continue]")!);
    await type(el, "externalRef", " 4821 ");
    pastEarlyPress();
    await userEvent.click(root(el).querySelector("[data-pay-continue]")!);
    expect(paid).toEqual([
      { method: "manual", otherCardMachineId: bbva.id },
      { method: "manual", externalRef: "4821", otherCardMachineId: bbva.id },
    ]);
  });

  it.each([
    [true, "connected_account"],
    [false, "other"],
  ] as const)(
    "with no machine listed and SumUp connected %s, records it as paid into %s",
    async (sumUpConnected, externalProvider) => {
      const el = await mount({ sumUpConnected });
      await pick(el, "manual");
      const paid = capture<PresentedPayDetail>(el, "presented-pay");
      pastEarlyPress();
      await userEvent.click(root(el).querySelector("[data-pay-continue]")!);
      expect(paid).toEqual([{ method: "manual", externalProvider }]);
    },
  );

  it("Enter in the operation number records it, and sends nothing while no machine is chosen", async () => {
    const enter = (el: TillPresentedPayDialog) =>
      field(el, "externalRef")!
        .shadowRoot!.querySelector("input")!
        .dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
        );
    const unchosen = await mount({ otherCardMachines: [bbva, sabadell] });
    await pick(unchosen, "manual");
    const none = capture<PresentedPayDetail>(unchosen, "presented-pay");
    await type(unchosen, "externalRef", "4821");
    pastEarlyPress();
    enter(unchosen);
    await unchosen.updateComplete;
    expect(none).toEqual([]);
    expect(picker(unchosen)!.error).toBe(EMPTY_REQUIRED);
    await expect.poll(() => root(unchosen).activeElement).toBe(picker(unchosen));
    expect(charge(unchosen).disabled).toBe(true);
    await userEvent.click(root(unchosen).querySelector("[data-other-card-declined]")!);
    await pick(unchosen, "manual");
    expect(picker(unchosen)!.error).toBe("");

    const el = await openOther();
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await type(el, "externalRef", "4821");
    enter(el);
    await el.updateComplete;
    expect(paid).toEqual([{ method: "manual", externalRef: "4821", otherCardMachineId: bbva.id }]);
  });

  it("shows a reader's pick-up notice", async () => {
    const el = await openOther();
    const picked = t("equipment.picked_up").replace("{item}", "Lector 3");
    el.notice = { message: picked, tone: "info" };
    await el.updateComplete;
    expect(picker(el)).not.toBeNull();
    expect(text(root(el).querySelector("[data-pay-notice]"))).toBe(picked);
  });

  it("keeps the reference when a sticker refusal reaches Other card machine", async () => {
    const el = await openOther();
    await type(el, "externalRef", "4821");
    el.notice = { message: "Reader busy", tone: "refusal" };
    await el.updateComplete;
    expect(text(root(el).querySelector(".other-card-actions .form-message[slot=message]"))).toBe(
      "Reader busy",
    );
    expect(field(el, "externalRef")!.value).toBe("4821");
  });

  it("a refusal naming the operation number shows on the screen's bottom line, and goes at the next request", async () => {
    const el = await mount({
      refusal: { code: "management.request_invalid", field: "externalRef" },
      otherCardMachines: [bbva],
    });
    await pick(el, "manual");
    expect(actions(el).error).toBe(codeMessage("management.request_invalid"));
    expect(field(el, "externalRef")!.error).toBe("");
    await take(el);
    expect(actions(el).error).toBe("");
  });

  it("It was declined returns to Pay and sends nothing", async () => {
    const el = await openOther();
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await userEvent.click(root(el).querySelector("[data-other-card-declined]")!);
    await el.updateComplete;
    expect(picker(el)).toBeNull();
    expect(methods(el)).toEqual(["card", "cash", "manual"]);
    expect(paid).toEqual([]);
  });

  it("a refusal that the bill changed leaves Other card machine once it is sent, with the message, and focuses Other card machine on Pay", async () => {
    const el = await openOther();
    await type(el, "externalRef", "op-7");
    el.busy = true;
    await el.updateComplete;
    el.refusal = { code: "bill.allocation_changed", manualCard: true };
    el.busy = false;
    await el.updateComplete;

    expect(picker(el)).toBeNull();
    expect(methods(el)).toEqual(["card", "cash", "manual"]);
    expect(actions(el).error).toBe(t("tender.owed_changed_manual_card"));
    await expect.poll(deepActive).toBe(tender(el, "manual")!.shadowRoot!.querySelector("button"));

    await pick(el, "manual");
    el.amount = "40.00";
    await el.updateComplete;
    expect(picker(el)!.value).toBe(bbva.id);
    expect(field(el, "externalRef")!.value).toBe("");
  });

  it("a refusal that the bill changed, said while the payment is still being sent, leaves Other card machine only once the send has ended", async () => {
    const el = await openOther();
    await type(el, "externalRef", "op-7");
    el.busy = true;
    await el.updateComplete;
    el.refusal = { code: "bill.allocation_changed", manualCard: true };
    await el.updateComplete;
    expect(picker(el)).not.toBeNull();

    el.busy = false;
    await el.updateComplete;
    expect(picker(el)).toBeNull();
    await expect.poll(deepActive).toBe(tender(el, "manual")!.shadowRoot!.querySelector("button"));
  });

  it("a refusal naming the machine clears the choice and marks the picker", async () => {
    const el = await openOther();
    el.refusal = { code: "management.request_invalid", field: "otherCardMachineId" };
    await el.updateComplete;
    expect(picker(el)!.value).toBe("");
    expect(picker(el)!.error).toBe(t("other_card.removed"));
    expect(root(el).querySelector<HTMLButtonElement>("[data-pay-continue]")!.disabled).toBe(true);
  });
});

describe("till-presented-pay-dialog: refusals, busy and closing", () => {
  it("a refusal that names no shown field shows above the action, and never disables it", async () => {
    const el = await mount({ refusal: { code: "order.payment_in_flight" } });
    expect(actions(el).error).toBe(codeMessage("order.payment_in_flight"));
    expect(charge(el).disabled).toBe(false);
  });

  it("a refusal naming the cash field shows under it, and goes once the field changes", async () => {
    const el = await mount({ capabilities: ["hand-keyed-card-payment"] });
    await pick(el, "cash");
    await type(el, "tendered", "70");
    el.refusal = { code: "management.request_invalid", field: "tendered" };
    await el.updateComplete;
    const cashActions = () =>
      root(el).querySelector<HTMLElement & { error: string }>("[data-cash-pay] wt-form-actions")!;
    expect(field(el, "tendered")!.error).toBe(codeMessage("management.request_invalid"));
    expect(cashActions().error).toBe("");

    await type(el, "tendered", "80");
    expect(field(el, "tendered")!.error).toBe("");
    expect(cashActions().error).toBe("");
  });

  it("a refusal naming a field not shown goes above the action", async () => {
    const el = await mount({
      refusal: { code: "management.request_invalid", field: "guestCount" },
    });
    expect(actions(el).error).toBe(codeMessage("management.request_invalid"));
  });

  it.each([
    ["sale.unconfirmed", "sale.unconfirmed"],
    ["sale.refused", "sale.refused"],
    ["bill.pay_with_bill_payments", "bill.pay_with_bill_payments"],
    ["declined", "bill_pay.card_declined"],
    ["network", "bill_pay.unconfirmed"],
  ] as const)("words the till's own refusal %s in its own sentence", async (code, key) => {
    const el = await mount({ refusal: { code } });
    expect(actions(el).error).toBe(t(key));
    expect(actions(el).error).not.toBe(codeMessage("no.such.code"));
  });

  it.each([
    [{ code: "storage.disk_full" }, "sale.disk_full"],
    [{ code: "storage.disk_full", manualCard: true }, "sale.disk_full_manual_card"],
    [{ code: "sale.charged_not_recorded", reason: "disk_full" }, "sale.charged_disk_full"],
  ] as const)("words a refusal %o as the till does: %s", async (refusal, key) => {
    const el = await mount({ refusal });
    expect(actions(el).error).toBe(t(key));
  });

  it("words a card charged but not recorded for another reason without naming the disk", async () => {
    const el = await mount({
      refusal: { code: "sale.charged_not_recorded", reason: "something_else" },
    });
    expect(actions(el).error).toBe(codeMessage("sale.charged_not_recorded"));
  });

  it("words a wrong clock with the date the box's clock reads", async () => {
    expect(currentLocale()).toBe("es");
    const el = await mount({
      refusal: { code: "clock.unusable", clockAt: "2001-01-01T11:00:00.000Z", offsetMinutes: 60 },
    });
    expect(actions(el).error).toBe(t("sale.clock_unusable").replace("{date}", "1 ene 2001"));
  });

  it("shows the box's wrong date while the time check is available", async () => {
    const el = await mount({
      checkTimeOffered: true,
      refusal: { code: "clock.unusable", clockAt: "2001-01-01T11:00:00.000Z", offsetMinutes: 60 },
    });
    expect(actions(el).error).toBe(t("sale.clock_unusable_check").replace("{date}", "1 ene 2001"));
  });

  it.each([
    [{ clockAt: "not a time", offsetMinutes: 60 }],
    [{ clockAt: "2001-01-01T11:00:00.000Z" }],
    [{ clockAt: "2001-01-01T11:00:00.000Z", offsetMinutes: Number.NaN }],
  ])(
    "words a wrong clock without a usable reading (%o) in the code's sentence",
    async (reading) => {
      const el = await mount({ refusal: { code: "clock.unusable", ...reading } });
      expect(actions(el).error).toBe(codeMessage("clock.unusable"));
    },
  );

  it.each([
    ["en-GB", "clock_unusable", "sale.charged_clock_unusable"],
    ["es", "clock_unusable", "sale.charged_clock_unusable"],
  ] as const)(
    "states why a charged payment could not be recorded in %s for %s",
    async (locale, reason, key) => {
      setLocale(locale);
      const el = await mount({ refusal: { code: "sale.charged_not_recorded", reason } });
      expect(actions(el).error).toBe(t(key));
      if (locale === "en-GB") {
        expect(actions(el).error).toContain("Card charged, but the payment is not recorded");
        expect(actions(el).error).toContain("does not charge the card again");
        expect(actions(el).error).not.toContain("press Pay");
      }
    },
  );

  it("words a person who may not take payments as the till does", async () => {
    const el = await mount({
      refusal: { code: "authorization.not_permitted", permission: "payment.take" },
    });
    expect(actions(el).error).toBe(t("take_payment.not_permitted"));
  });

  it("words a device not set up for the card reader as the till does", async () => {
    const el = await mount({ refusal: { code: "device.forbidden_action", action: "pay" } });
    expect(actions(el).error).toBe(t("card_reader.not_set_up"));
  });

  it("a new request clears the refusal shown", async () => {
    const el = await mount({ refusal: { code: "order.payment_in_flight" } });
    await take(el);
    expect(actions(el).error).toBe("");
  });

  it("while busy, Take payment is loading and nothing more is asked", async () => {
    const el = await mount({ busy: true });
    const paid = capture(el, "presented-pay");
    expect(charge(el).loading).toBe(true);
    expect(charge(el).disabled).toBe(true);
    await take(el);
    expect(paid).toEqual([]);
  });

  it("Close asks the app to close the sheet", async () => {
    const el = await mount();
    const closed = capture(el, "presented-pay-close");
    const shut = new Promise<void>((resolve) =>
      root(el)
        .querySelector("wt-dialog")!
        .addEventListener("wt-close", () => resolve(), {
          once: true,
        }),
    );
    back(el);
    await shut;
    expect(closed).toEqual([{}]);
  });

  it("asks nothing to close while a payment is sent", async () => {
    const el = await mount({ busy: true });
    const closed = capture(el, "presented-pay-close");
    root(el)
      .querySelector("wt-dialog")!
      .dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    expect(closed).toEqual([]);
  });

  it("speaks English too", async () => {
    setLocale("en");
    const el = await mount();
    expect(text(root(el).querySelector("wt-amount-block [slot=label]"))).toBe("To pay");
    expect(text(charge(el))).toBe(`Charge ${money("62.40")}`);
  });
});

describe("till-presented-pay-dialog: locked on a payment with no answer", () => {
  const cash = { tender: { method: "cash" as const, amount: "70.00" }, outstanding: "62.40" };
  const manual = {
    tender: { method: "card" as const, amount: "62.40", externalRef: "operation-17" },
    outstanding: "62.40",
  };
  const resend = (el: TillPresentedPayDialog) =>
    root(el).querySelector<HTMLElement & { disabled: boolean; loading: boolean }>(
      "[data-presented-pay-resend]",
    );
  const radios = (el: TillPresentedPayDialog) => [
    ...root(el).querySelectorAll<HTMLInputElement>('input[name="method"]'),
  ];

  it("shows the cash payment sent: its method alone, fixed, the bill, the cash and the change", async () => {
    const el = await mount({ confirmation: cash, amount: "62.40" });

    expect(radios(el).map((radio) => [radio.value, radio.checked])).toEqual([["cash", true]]);
    expect(root(el).querySelector<HTMLFieldSetElement>("[data-pay-method]")!.disabled).toBe(true);
    expect(text(root(el).querySelector("[data-presented-pay-balance] dd"))).toBe(money("62.40"));
    expect(text(root(el).querySelector("[data-pay-tendered] dd"))).toBe(money("70.00"));
    expect(text(root(el).querySelector("[data-pay-change] dd"))).toBe(money("7.60"));
    expect(field(el, "tendered")).toBeNull();
    expect(field(el, "externalRef")).toBeNull();
  });

  it("shows another machine's operation number, disabled", async () => {
    const el = await mount({ confirmation: manual });

    expect(radios(el).map((radio) => [radio.value, radio.checked])).toEqual([["manual", true]]);
    const ref = root(el).querySelector<HTMLElement & { value: string; disabled: boolean }>(
      '[name="externalRef"]',
    )!;
    expect(ref.value).toBe("operation-17");
    expect(ref.disabled).toBe(true);
    expect(root(el).querySelector("[data-pay-tendered]")).toBeNull();
  });

  it("names the listed machine the payment was sent on", async () => {
    const el = await mount({
      confirmation: { ...manual, tender: { ...manual.tender, otherCardMachineId: "bbva" } },
      otherCardMachines: [{ id: "bbva", name: "BBVA", paysInto: "other" }],
    });
    expect(text(root(el).querySelector("[data-outside-card-details]"))).toBe("BBVA");
  });

  it("names the original method even when the profile no longer offers it", async () => {
    const el = await mount({ confirmation: cash, takesCash: false });
    expect(radios(el).map((radio) => radio.value)).toEqual(["cash"]);
  });

  it("draws no reader and printer row, no Take payment, and says the payment is unconfirmed", async () => {
    const el = await mount({ confirmation: cash });

    expect(row(el)).toBeNull();
    expect(charge(el)).toBeNull();
    expect(text(root(el).querySelector('[role="status"]'))).toBe(t("sale.unconfirmed"));
    expect(text(resend(el))).toBe(t("action.confirm_payment"));
    expect(resend(el)!.disabled).toBe(false);
    el.boxOffline = true;
    await el.updateComplete;
    expect(resend(el)!.disabled).toBe(false);
  });

  it("its one action asks to send the payment again, and nothing else", async () => {
    const el = await mount({ confirmation: cash });
    const again = capture(el, "presented-pay-resend");
    const paid = capture(el, "presented-pay");

    resend(el)!.click();
    await el.updateComplete;
    expect(again).toEqual([{}]);
    expect(paid).toEqual([]);
  });

  it("while busy, the action is loading, asks nothing, and the status line steps aside", async () => {
    const el = await mount({ confirmation: cash, busy: true });
    const again = capture(el, "presented-pay-resend");

    expect(resend(el)!.loading).toBe(true);
    expect(resend(el)!.disabled).toBe(true);
    expect(root(el).querySelector('[role="status"]')).toBeNull();
    resend(el)!.click();
    await el.updateComplete;
    expect(again).toEqual([]);
  });

  it("a refusal shows above the action, even one naming a field, and never disables it", async () => {
    const el = await mount({
      confirmation: cash,
      refusal: { code: "order.payment_in_flight", field: "tendered" },
    });
    expect(actions(el).error).toBe(codeMessage("order.payment_in_flight"));
    expect(resend(el)!.disabled).toBe(false);
  });

  it("unlocks on the first method offered, with nothing typed, once the payment is let go", async () => {
    const el = await mount({ confirmation: manual });
    el.confirmation = undefined;
    await el.updateComplete;

    expect(methods(el)).toEqual(["card", "cash", "manual"]);
    expect(root(el).querySelector("[data-pay-method]")).toBeNull();
    expect(resend(el)).toBeNull();
    expect(charge(el)).not.toBeNull();
    expect(row(el)).not.toBeNull();
    await pick(el, "manual");
    expect(field(el, "externalRef")!.value).toBe("");
  });

  it("let go on a refusal naming its machine, opens Other card machine on the sent operation number with the picker marked", async () => {
    const machines = [
      { id: "bbva", name: "BBVA", paysInto: "other" },
      { id: "sabadell", name: "Sabadell", paysInto: "other" },
    ] as const;
    const el = await mount({
      confirmation: { ...manual, tender: { ...manual.tender, otherCardMachineId: "bbva" } },
      otherCardMachines: machines,
    });
    Object.assign(el, {
      confirmation: undefined,
      refusal: { code: "management.request_invalid", field: "otherCardMachineId" },
    });
    await el.updateComplete;

    expect(resend(el)).toBeNull();
    const picker = root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox")!;
    expect(picker.value).toBe("");
    expect(picker.error).toBe(t("other_card.removed"));
    expect(field(el, "externalRef")!.value).toBe("operation-17");
    expect(charge(el).disabled).toBe(true);
  });

  it("let go on another refusal, returns to Pay", async () => {
    const el = await mount({ confirmation: manual });
    Object.assign(el, { confirmation: undefined, refusal: { code: "order.payment_in_flight" } });
    await el.updateComplete;
    expect(methods(el)).toEqual(["card", "cash", "manual"]);
    expect(root(el).querySelector("wt-combobox")).toBeNull();
  });

  it("another machine's form stays up while its payment is sent; with no answer it locks", async () => {
    const el = await mount();
    await pick(el, "manual");
    await type(el, "externalRef", "operation-17");
    await take(el);
    Object.assign(el, { busy: true, confirmation: manual });
    await el.updateComplete;
    expect(resend(el)).toBeNull();
    expect(charge(el).loading).toBe(true);
    expect(field(el, "externalRef")!.value).toBe("operation-17");
    expect(field(el, "externalRef")).toHaveProperty("disabled", true);

    el.busy = false;
    await el.updateComplete;
    expect(charge(el)).toBeNull();
    expect(resend(el)!.disabled).toBe(false);

    el.busy = true;
    await el.updateComplete;
    expect(charge(el)).toBeNull();
    expect(resend(el)!.loading).toBe(true);
  });
});

describe("till-presented-pay-dialog: the card at the table (A796)", () => {
  const waiting = (el: TillPresentedPayDialog) => root(el).querySelector("till-card-waiting");
  const inWaiting = (el: TillPresentedPayDialog, selector: string) =>
    text(waiting(el)?.shadowRoot?.querySelector(selector) ?? null);
  afterEach(() => {
    vi.useRealTimers();
  });

  async function sent() {
    const el = await mount();
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    vi.useFakeTimers();
    await take(el);
    el.busy = true;
    await el.updateComplete;
    await waiting(el)?.updateComplete;
    return { el, paid };
  }

  it("shows the same panel while the card is at the reader, naming the reader it was sent to", async () => {
    const { el } = await sent();

    expect(inWaiting(el, "[data-pay-collecting]")).toBe(es["bill_pay.waiting_prompt"]);
    expect(inWaiting(el, "[data-pay-waiting-amount]")).toBe(money("62.40"));
    expect(root(el).querySelector("wt-dialog")!.fullScreen).toBe(true);
    expect(inWaiting(el, "[data-pay-waiting-reader]")).toBe("Lector 2");
    expect(root(el).querySelector("wt-button")).toBeNull();

    el.equipment = equipmentWith(THIRD_READER);
    await el.updateComplete;
    await vi.advanceTimersByTimeAsync(12_000);
    await waiting(el)!.updateComplete;
    expect(inWaiting(el, "[data-pay-waiting-reader]")).toBe("Lector 2");
    expect(inWaiting(el, "[data-pay-waiting-since]")).toBe(
      t("bill_pay.waiting_since").replace("{time}", "0:12"),
    );
  });

  it("stops its clock when the send ends, and when the sheet goes", async () => {
    const { el } = await sent();
    expect(vi.getTimerCount()).toBe(1);
    el.busy = false;
    await el.updateComplete;
    expect(waiting(el)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    const again = await sent();
    again.el.remove();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("after a decline, offers Try again and retries on the phone's reader now", async () => {
    const { el, paid } = await sent();
    el.equipment = equipmentWith(THIRD_READER);
    el.busy = false;
    el.refusal = { code: "declined" };
    await el.updateComplete;

    expect(actions(el).error).toBe(t("bill_pay.card_declined"));
    expect(text(charge(el))).toBe(es["bill_pay.retry"]);
    await take(el);
    expect(paid).toEqual([
      { method: "card", readerId: "r2" },
      { method: "card", readerId: "r3" },
    ]);
  });

  it("shows a tap's notice under the panel while the card is at the reader", async () => {
    const { el } = await sent();
    el.notice = { message: t("equipment.picked_up").replace("{item}", "Lector 3"), tone: "info" };
    await el.updateComplete;

    expect(waiting(el)).not.toBeNull();
    expect(text(root(el).querySelector("[data-pay-notice]"))).toBe(
      t("equipment.picked_up").replace("{item}", "Lector 3"),
    );
  });

  it("a cash payment out shows no panel", async () => {
    const el = await mount();
    await pick(el, "cash");
    await type(el, "tendered", "70");
    await pressCashFoot(el);
    el.busy = true;
    await el.updateComplete;
    expect(waiting(el)).toBeNull();
    expect(cashFoot(el).loading).toBe(true);
  });
});

describe("till-presented-pay-dialog: the buttons stay in view at the sheet's foot", () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await page.viewport(1280, 900);
  });

  const tall = () => ({
    readerReason: t("bill_pay.reader_not_held_unknown"),
    readerHint: t("bill_pay.reader_not_held"),
    notice: { message: t("bill_pay.reader_not_held"), tone: "info" as const },
    refusal: { code: "order.payment_in_flight" },
  });

  it("keeps the offered payment choices in view when the visible area shortens", async () => {
    await page.viewport(390, 844);
    const resize = resizeVisibleArea();
    const el = await mount({ canPayInParts: true, deferredOffered: { state: "offered" } });
    el.parentElement!.removeAttribute("data-wt-theme-root");
    const panel = root(el).querySelector("wt-full-screen-panel[data-quiet-pay]")!;
    const body = panel.shadowRoot!.querySelector("[part=body]")!;
    const content = panel.querySelector(".quiet-pay-content")!;
    const shortHeight = panel.clientHeight - body.clientHeight + content.clientHeight - 8;
    resize(shortHeight);
    await expect.poll(() => body.scrollHeight - body.clientHeight).toBe(0);
    expect(
      panel.querySelector("[data-pay-deferred]")!.getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(body.getBoundingClientRect().bottom);
    expect(charge(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(shortHeight);
  });

  /** With the body at its top, `selector` sits inside the dialog's visible box, in a row the
   * dialog shows in its footer, and the body scrolls when `scrolls`. */
  async function expectInView(
    el: TillPresentedPayDialog,
    selector: string,
    scrolls = true,
  ): Promise<void> {
    const dialog = root(el).querySelector("wt-dialog")!;
    await dialog.updateComplete;
    const native = dialog.shadowRoot!.querySelector("dialog")!;
    const body = dialog.shadowRoot!.querySelector<HTMLElement>(".body")!;
    expect(window.innerWidth).toBe(390);
    if (scrolls) expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    body.scrollTop = 0;
    const target = root(el).querySelector<HTMLElement>(selector)!;
    const box = target.getBoundingClientRect();
    const frame = native.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(frame.top);
    expect(box.bottom).toBeLessThanOrEqual(frame.bottom);
    expect(target.closest("wt-form-actions")!.assignedSlot?.name).toBe("footer");
  }

  it("keeps Charge at the foot under a refusal on a short phone", async () => {
    await page.viewport(390, 568);
    const el = await mount(tall());
    const dialog = root(el).querySelector("wt-dialog")!;
    await dialog.updateComplete;
    const panel = root(el).querySelector("wt-full-screen-panel")!;
    expect(charge(el).closest("[slot=footer]")?.assignedSlot?.name).toBe("footer");
    expect(charge(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(
      panel.getBoundingClientRect().bottom,
    );
  });

  // At 900 the locked sheet's body fits; at 568, a first iPhone SE's height, it overflows by more
  // than its padding, so a row left in the body ends below the sheet.
  it("the locked sheet's Confirm payment, under a refusal in Spanish, on a short phone", async () => {
    await page.viewport(390, 568);
    const el = await mount({
      ...tall(),
      confirmation: {
        tender: { method: "card", amount: "62.40", externalRef: "A-1" },
        outstanding: "62.40",
      },
    });

    await expectInView(el, "[data-presented-pay-resend]");
  });
});

describe("till-presented-pay-dialog: Defer payment", () => {
  const deferred = (el: TillPresentedPayDialog) =>
    root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-pay-deferred]");

  it("offers Defer payment and emits presented-pay-deferred", async () => {
    const el = await mount({ deferredOffered: { state: "offered" } });
    const pressed = capture<unknown>(el, "presented-pay-deferred");

    expect(text(deferred(el))).toBe(es["deferred_close.title"]);
    expect(deferred(el)!.disabled).toBe(false);
    expect(root(el).querySelector("[data-pay-deferred-reason]")).toBeNull();
    deferred(el)!.click();
    await el.updateComplete;
    expect(pressed).toEqual([{}]);
  });

  it("offers it with no cash or card method", async () => {
    const el = await mount({
      capabilities: [],
      takesCash: false,
      deferredOffered: { state: "offered" },
    });
    const pressed = capture<unknown>(el, "presented-pay-deferred");
    deferred(el)!.click();
    await el.updateComplete;
    expect(pressed).toEqual([{}]);
  });

  it("shows it switched off with the reason, and emits nothing", async () => {
    const el = await mount({
      deferredOffered: { state: "off", reason: "deferred_close.payment_unconfirmed" },
    });
    const pressed = capture<unknown>(el, "presented-pay-deferred");
    const said = t("deferred_close.payment_unconfirmed");

    expect(deferred(el)!.disabled).toBe(true);
    expect(text(root(el).querySelector("[data-pay-deferred-reason]"))).toBe(said);
    expect(deferred(el)!.getAttribute("aria-description")).toBe(said);
    deferred(el)!.click();
    await el.updateComplete;
    expect(pressed).toEqual([]);
  });

  it("says once that a payment could not be confirmed when Pay's red line says it too", async () => {
    const said = t("deferred_close.payment_unconfirmed");
    const el = await mount({
      readerOnly: true,
      deferredOffered: { state: "off", reason: "deferred_close.payment_unconfirmed" },
    });

    expect(root(el).querySelector("wt-form-actions")!.error).toBe(said);
    expect(root(el).querySelector("[data-pay-deferred-reason]")).toBeNull();
    expect(deferred(el)!.disabled).toBe(true);
    expect(deferred(el)!.getAttribute("aria-description")).toBe(said);

    el.refusal = { code: "card_timeout" };
    await el.updateComplete;
    expect(root(el).querySelector("wt-form-actions")!.error).not.toContain(said);
    expect(text(root(el).querySelector("[data-pay-deferred-reason]"))).toBe(said);
  });

  it("is not shown when hidden, and is switched off while a payment is being taken", async () => {
    expect(deferred(await mount())).toBeNull();
    expect(deferred(await mount({ deferredOffered: { state: "hidden" } }))).toBeNull();
    const busy = await mount({ deferredOffered: { state: "offered" }, busy: true });
    const pressed = capture<unknown>(busy, "presented-pay-deferred");
    expect(deferred(busy)!.disabled).toBe(true);
    deferred(busy)!.click();
    await busy.updateComplete;
    expect(pressed).toEqual([]);
  });
});

describe("till-presented-pay-dialog: while a card payment is unconfirmed", () => {
  const said = () => t("deferred_close.payment_unconfirmed");
  const recovery = (el: TillPresentedPayDialog) =>
    root(el).querySelector<HTMLAnchorElement>("[data-recovery]");

  it("shows Cash and Other card machine greyed, saying why, and Check again ready to press", async () => {
    const el = await mount({ readerOnly: true, refusal: { code: "card_timeout" } });

    expect(methods(el)).toEqual(["card", "cash", "manual"]);
    for (const method of ["cash", "manual"]) {
      expect(tender(el, method)!.unavailable).toBe(true);
      expect(tender(el, method)!.getAttribute("aria-description")).toBe(said());
    }
    expect(tender(el, "card")!.unavailable).toBe(false);
    expect(charge(el).disabled).toBe(false);
  });

  it.each(["cash", "manual"])(
    "a tap on greyed %s opens nothing, sends nothing and says what failed",
    async (method) => {
      const el = await mount({ readerOnly: true, refusal: { code: "card_timeout" } });
      const sent = capture<unknown>(el, "presented-pay");
      expect(actions(el).error).not.toContain(said());

      await pick(el, method);

      expect(root(el).querySelector("[data-cash-pay]")).toBeNull();
      expect(field(el, "externalRef")).toBeNull();
      expect(sent).toEqual([]);
      expect(actions(el).error).toBe(said());
      expect(recovery(el)).toBeNull();
      expect(text(charge(el))).toBe(t("bill_pay.recheck"));
    },
  );

  it("a tap after the box did not answer Check again says only that the payment could not be confirmed", async () => {
    const el = await mount({ readerOnly: true, refusal: { code: "sale.unconfirmed" } });
    expect(actions(el).error).toBe(t("sale.unconfirmed"));

    await pick(el, "cash");

    expect(actions(el).error).toBe(said());
  });

  it.each([
    { code: "sale.charged_not_recorded", reason: "disk_full", recoveryUrl: "/box-status" },
    { code: "clock.unconfirmed" },
    { code: "card_reader.not_set_up", text: t("card_reader.not_set_up") },
  ])(
    "a tap over the refusal $code keeps it and its link, and adds that the payment could not be confirmed",
    async (refusal) => {
      const el = await mount({
        readerOnly: true,
        refusal,
        deferredOffered: { state: "off", reason: "deferred_close.payment_unconfirmed" },
      });
      const sent = capture<unknown>(el, "presented-pay");
      const link = recovery(el)?.getAttribute("href");
      expect(actions(el).error).toBe(refusalText(refusal));

      for (const method of ["cash", "manual"]) await pick(el, method);

      expect(actions(el).error).toBe(`${refusalText(refusal)} ${said()}`);
      expect(recovery(el)?.getAttribute("href")).toBe(link);
      expect(root(el).querySelector("[data-pay-deferred-reason]")).toBeNull();
      expect(root(el).querySelector("[data-cash-pay]")).toBeNull();
      expect(sent).toEqual([]);
    },
  );

  it("after a tap over another refusal, Check again refused another way says only that", async () => {
    const el = await mount({ readerOnly: true, refusal: { code: "clock.unconfirmed" } });
    await pick(el, "cash");

    await take(el);
    expect(actions(el).error).toBe(said());
    el.busy = true;
    await el.updateComplete;
    el.busy = false;
    el.refusal = { code: "bill.allocation_changed" };
    await el.updateComplete;

    expect(actions(el).error).toBe(refusalText({ code: "bill.allocation_changed" }));
  });

  it("the same refusal object returning after Check again is said alone", async () => {
    const refusal = { code: "clock.unconfirmed" };
    const el = await mount({ readerOnly: true, refusal });
    await pick(el, "cash");
    expect(actions(el).error).toBe(`${refusalText(refusal)} ${said()}`);

    await take(el);
    el.busy = true;
    el.refusal = null;
    await el.updateComplete;
    el.busy = false;
    el.refusal = refusal;
    await el.updateComplete;

    expect(actions(el).error).toBe(refusalText(refusal));
  });

  it("says only what failed once more when Check again gets no answer again after a tap", async () => {
    const el = await mount({ readerOnly: true, refusal: { code: "card_timeout" } });
    await pick(el, "cash");

    await take(el);
    el.busy = true;
    await el.updateComplete;
    el.busy = false;
    el.refusal = { code: "card_timeout" };
    await el.updateComplete;

    expect(actions(el).error).toBe(refusalText({ code: "card_timeout" }));
  });

  it("says once what failed after a tap, with Defer payment switched off for it", async () => {
    const el = await mount({
      readerOnly: true,
      refusal: { code: "card_timeout" },
      deferredOffered: { state: "off", reason: "deferred_close.payment_unconfirmed" },
    });
    expect(text(root(el).querySelector("[data-pay-deferred-reason]"))).toBe(said());

    await pick(el, "manual");

    expect(actions(el).error).toBe(said());
    expect(root(el).querySelector("[data-pay-deferred-reason]")).toBeNull();
  });

  it("says why only once when the red line already says it", async () => {
    const el = await mount({ readerOnly: true });

    await pick(el, "cash");

    expect(actions(el).error).toBe(said());
  });

  it("labels the reader button Check again without the charge icon until the card is answered", async () => {
    const el = await mount({ readerOnly: true, refusal: { code: "card_timeout" } });
    const sent = capture<PresentedPayDetail>(el, "presented-pay");

    expect(text(charge(el))).toBe(es["bill_pay.recheck"]);
    expect(charge(el).getAttribute("variant")).toBe("primary");
    expect(charge(el).querySelector("wt-icon")).toBeNull();
    await take(el);
    expect(sent).toEqual([{ method: "card", readerId: "r2" }]);

    el.refusal = null;
    await el.updateComplete;
    expect(text(charge(el))).toBe(es["bill_pay.recheck"]);
    setLocale("en-GB");
    el.requestUpdate();
    await el.updateComplete;
    expect(text(charge(el))).toBe("Check again");

    el.readerOnly = false;
    el.refusal = { code: "declined" };
    await el.updateComplete;
    expect(text(charge(el))).toBe("Try again");
    el.refusal = null;
    await el.updateComplete;
    expect(text(charge(el))).toBe(`Charge ${money("62.40")}`);
  });

  it.each([
    { over: "card_timeout", refusal: { code: "card_timeout" } },
    { over: "no refusal", refusal: null },
    {
      over: "sale.charged_not_recorded",
      refusal: { code: "sale.charged_not_recorded" },
    },
  ])("shows Check again, no link and no manager over $over", async ({ refusal }) => {
    const el = await mount({ readerOnly: true, refusal });
    expect(recovery(el)).toBeNull();
    expect(actions(el).error).toBe(refusal === null ? said() : refusalText(refusal));
    expect(text(charge(el))).toBe(t("bill_pay.recheck"));
    expect(charge(el).disabled).toBe(false);
  });

  it("shows Check again, not Try again, and no link while the Demo card reader's payment waits for its answer", async () => {
    const el = await mount({
      readerOnly: true,
      fixedReader: { name: t("card.instant_simulator") },
      pendingSimulationOutcome: "attempting",
    });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");

    expect(text(charge(el))).toBe(t("bill_pay.recheck"));
    expect(recovery(el)).toBeNull();
    await take(el);
    expect(paid).toEqual([{ method: "card", simulationOutcome: "attempting" }]);
  });

  it("keeps Open recovery beside Check again when a refusal names a recovery page", async () => {
    const el = await mount({
      readerOnly: true,
      refusal: { code: "sif.allocation_invalid", recoveryUrl: "/recovery/fiscal-conflict" },
    });

    expect(text(charge(el))).toBe(t("bill_pay.recheck"));
    expect(recovery(el)?.getAttribute("href")).toBe("/recovery/fiscal-conflict");
    expect(text(recovery(el))).toBe(t("recovery.open"));
  });

  /** What the red line says, as a person reads it. */
  const line = (el: TillPresentedPayDialog) =>
    text(actions(el).shadowRoot!.querySelector('[role="alert"]'));
  /** Whether the red line shows whole, as the shared form message, above the foot's buttons. */
  const drawnAsLine = async (el: TillPresentedPayDialog) => {
    const drawn = await formMessageOf(actions(el) as unknown as WtFormActions);
    const buttons = [...root(el).querySelectorAll("wt-foot-button-bar wt-button")];
    return (
      drawn !== null &&
      drawn.querySelector("[data-danger-icon]") !== null &&
      text(drawn) === line(el) &&
      buttons.length > 0 &&
      buttons.every(
        (button) => drawn.getBoundingClientRect().bottom <= button.getBoundingClientRect().top,
      )
    );
  };

  it("keeps Check again and the unconfirmed message when the check has no outcome", async () => {
    const el = await mount({ readerOnly: true, refusal: null });
    expect(line(el)).toBe(said());
    expect(actions(el).error).toBe(said());
    expect(await drawnAsLine(el)).toBe(true);
    expect(text(charge(el))).toBe(t("bill_pay.recheck"));
    expect(recovery(el)).toBeNull();
  });

  const noReader = {
    roles: equipmentWith(null).roles.map((role) =>
      role.role === "card_terminal" ? { ...role, choices: [] } : role,
    ),
  };
  const busyReaders = {
    roles: equipmentWith(null).roles.map((role) =>
      role.role === "card_terminal"
        ? { ...role, choices: role.choices.map((choice) => ({ ...choice, busy: true })) }
        : role,
    ),
  };
  it("leaves the manager out where a reader can still be picked for Check again", async () => {
    const el = await mount({ readerOnly: true, equipment: equipmentWith(null) });

    expect(tender(el, "card")!.disabled).toBe(true);
    expect(line(el)).toBe(said());
  });

  it.each([
    {
      device: "may not take cards on a reader",
      over: { capabilities: ["hand-keyed-card-payment"] },
    },
    { device: "has no reader it can pick", over: { equipment: noReader } },
    { device: "has only readers in use elsewhere", over: { equipment: busyReaders } },
  ] as { device: string; over: Partial<TillPresentedPayDialog> }[])(
    "asks for a manager alone, with no link, where the device $device, so Check again cannot be pressed",
    async ({ over }) => {
      const el = await mount({ readerOnly: true, ...over });
      if (over.equipment === noReader) {
        await new Promise(requestAnimationFrame);
        expect(opened(el)).toBe(false);
      }

      const card = tender(el, "card");
      expect(card === null || card.disabled).toBe(true);
      expect(recovery(el)).toBeNull();
      expect(line(el)).toBe(`${said()} ${t("bill_pay.manager_finalises")}`);
      expect(actions(el).error).toBe(`${said()} ${t("bill_pay.manager_finalises")}`);
      expect(await drawnAsLine(el)).toBe(true);
    },
  );

  it.each([
    { device: "a reader", over: {} },
    { device: "no reader it can pick", over: { equipment: noReader } },
  ] as { device: string; over: Partial<TillPresentedPayDialog> }[])(
    "leaves the manager out, on a device with $device, for a card the box has yet to record",
    async ({ over }) => {
      const el = await mount({
        readerOnly: true,
        recordedLater: true,
        ...over,
      });

      expect(line(el)).toBe(said());
    },
  );

  it("leaves the manager out over a refusal that names a recovery page", async () => {
    const refusal = { code: "sif.allocation_invalid", recoveryUrl: "/recovery/fiscal-conflict" };
    const el = await mount({ readerOnly: true, refusal });

    expect(line(el)).toBe(refusalText(refusal));
    expect(recovery(el)?.getAttribute("href")).toBe("/recovery/fiscal-conflict");
  });

  it("keeps every way to pay and no link once the card is answered", async () => {
    const el = await mount({ readerOnly: true });
    el.readerOnly = false;
    await el.updateComplete;

    expect(tender(el, "cash")!.unavailable).toBe(false);
    expect(tender(el, "manual")!.unavailable).toBe(false);
    expect(recovery(el)).toBeNull();
    await pick(el, "cash");
    expect(root(el).querySelector("[data-cash-pay]")).not.toBeNull();
  });

  it("still says the reader is not set up when the till has no reader", async () => {
    const el = await mount({ readerOnly: true, capabilities: ["hand-keyed-card-payment"] });

    expect(text(root(el).querySelector("[data-pay-no-method]"))).toBe(t("card_reader.not_set_up"));
    expect(tender(el, "cash")!.unavailable).toBe(true);
  });
});

describe("till-presented-pay-dialog: the Cash screen", () => {
  async function openCash(el: TillPresentedPayDialog): Promise<void> {
    await pick(el, "cash");
    await el.updateComplete;
  }

  it.each([
    [844, 390, true],
    [390, 844, false],
    [1024, 768, false],
  ])("draws Cash's keys at %i×%i compact: %s", async (w, h, compact) => {
    await page.viewport(w, h);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount({ amount: "80.52" });
    await openCash(el);
    const keys = root(el)
      .querySelector("till-numeric-pad")!
      .shadowRoot!.querySelectorAll("[data-key]");
    const heights = [...keys].map((key) => key.getBoundingClientRect().height);

    if (compact) expect(heights).toEqual(Array(12).fill(46));
    else expect(Math.min(...heights)).toBeGreaterThanOrEqual(62);
  });

  const keyBoxes = (el: TillPresentedPayDialog) =>
    [...root(el).querySelector("till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]")].map(
      (key) => key.getBoundingClientRect(),
    );
  const footTop = (el: TillPresentedPayDialog) =>
    root(el).querySelector("[data-cash-pay] [slot=footer]")!.getBoundingClientRect().top;
  /** Lets Cash fit its keys above the foot, a step a frame, until two frames change nothing. */
  const settled = async (el: TillPresentedPayDialog) => {
    const layout = () =>
      JSON.stringify([
        keyBoxes(el),
        root(el).querySelector(".cash-pay")?.hasAttribute("data-crowded"),
      ]);
    let last = "";
    for (let round = 0; round < 12; round += 1) {
      await el.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (layout() === last) return;
      last = layout();
    }
  };

  it.each([
    [844, 390, null],
    [390, 667, null],
    [1024, 768, null],
    [1024, 768, "clock.unconfirmed"],
  ] as const)(
    "keeps every key above the foot at %i×%i with short cash, or under a refusal the foot's buttons in place and every key and the change in reach (refusal above the foot: %s)",
    async (w, h, code) => {
      await page.viewport(w, h);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount({ amount: "80.52" });
      await openCash(el);
      await pressCashKeys(el, ["5", "0"]);
      await pressCashFoot(el);
      expect(field(el, "tendered")!.error).toBe(t("bill_pay.tendered_short"));
      await settled(el);
      const without = keyBoxes(el).map((key) => key.toJSON());
      const buttonsAt = cashFootButtonTops(el);
      if (code !== null) {
        el.refusal = { code };
        await el.updateComplete;
        expect(
          root(el).querySelector<HTMLElement & { error: string }>(
            "[data-cash-pay] wt-form-actions",
          )!.error,
        ).toBe(refusalText({ code }));
        await settled(el);
      }

      if (code !== null) {
        await expectCashRoomGivenUp(el, buttonsAt);
        return;
      }
      expect(Math.max(...keyBoxes(el).map((key) => key.bottom))).toBeLessThanOrEqual(footTop(el));
      expect(keyBoxes(el).map((key) => key.toJSON())).toEqual(without);
    },
  );

  it("keeps the same reader notice spacing on Pay and Cash at tablet width", async () => {
    await page.viewport(1024, 768);
    onTestFinished(() => page.viewport(414, 896));
    const el = await mount({ notice: { message: t("bill_pay.reader_not_held"), tone: "info" } });
    const padding = () =>
      getComputedStyle(root(el).querySelector("[data-pay-notice]")!).paddingBlock;
    const onPay = padding();
    await openCash(el);
    await settled(el);
    expect(padding()).toBe(onPay);
  });

  it.each(["notice", "notice in phone font", "refusal"] as const)(
    "keeps Cash's full-size keys at 390×844 while a notice shows, its foot's buttons and every key in reach while a refusal shows, and the keys' size and spacing when either clears (%s)",
    async (shown) => {
      await page.viewport(390, 844);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount({ amount: "80.52" });
      if (shown === "notice in phone font") {
        const font = await loadPhoneFont();
        onTestFinished(() => void document.fonts.delete(font));
        el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      }
      await openCash(el);
      const heights = () => keyBoxes(el).map(({ height }) => height);
      const padShape = () => {
        const keys = keyBoxes(el);
        return keys.map(({ top, height }) => ({ top: top - keys[0]!.top, height }));
      };
      const show = async (on: boolean) => {
        if (shown !== "refusal")
          el.notice = on ? { message: t("bill_pay.reader_not_held"), tone: "info" } : null;
        else el.refusal = on ? { code: "clock.unconfirmed" } : null;
        await el.updateComplete;
      };
      const showing = () =>
        root(el).querySelector("[data-cash-pay] [data-pay-notice]") !== null ||
        root(el).querySelector<HTMLElement & { error: string }>("[data-cash-pay] wt-form-actions")!
          .error !== "";
      expect(Math.min(...heights())).toBeGreaterThanOrEqual(62);
      const buttonsAt = cashFootButtonTops(el);

      await show(true);
      await settled(el);
      expect(showing()).toBe(true);
      if (shown !== "refusal") {
        expect(Math.min(...heights())).toBeGreaterThanOrEqual(62);
        expect(Math.max(...keyBoxes(el).map((key) => key.bottom))).toBeLessThanOrEqual(footTop(el));
      } else await expectCashRoomGivenUp(el, buttonsAt);
      await pressCashKeys(el, ["1", "0", "0"]);
      const before = padShape();
      await show(false);
      await settled(el);

      expect(showing()).toBe(false);
      expect(padShape()).toEqual(before);
    },
  );

  it.each([
    [667, 375],
    [568, 320],
  ])(
    "keeps the change's label on one line at %i×%i in Spanish in a phone's font under a refusal, with the foot's buttons in place and every key and the change in reach above the foot",
    async (w, h) => {
      const font = await loadPhoneFont();
      onTestFinished(() => void document.fonts.delete(font));
      await page.viewport(w, h);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount({ amount: "80.52" });
      el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
      await openCash(el);
      await pressCashKeys(el, ["1", "0", "0"]);
      await settled(el);
      const buttonsAt = cashFootButtonTops(el);
      el.refusal = { code: "bill.allocation_changed" };
      await el.updateComplete;
      expect(
        root(el).querySelector<HTMLElement & { error: string }>("[data-cash-pay] wt-form-actions")!
          .error,
      ).toBe(refusalText({ code: "bill.allocation_changed" }));
      const change = root(el).querySelector("[data-cash-change]")!;
      expect(text(change)).toBe(`${t("bill_pay.change")} ${money("19.48")}`);
      const label = change.querySelector("span")!;
      expect(getComputedStyle(label).fontFamily).toBe(PHONE_FONT);

      await settled(el);
      await expectCashRoomGivenUp(el, buttonsAt);
      expect(new Set(textRects(label).map((line) => Math.round(line.top))).size).toBe(1);
    },
  );

  it("Cash opens the screen at the bill's amount, with nothing chosen", async () => {
    const el = await mount({ amount: "80.52", billName: "Bill 1" });
    await openCash(el);

    expect(
      root(el).querySelector<HTMLElement & { fullScreen: boolean }>("wt-dialog")!.fullScreen,
    ).toBe(true);
    const bar = root(el).querySelector<
      HTMLElement & { heading: string; subtitle: string; backLabel: string }
    >("[data-cash-pay] wt-top-bar")!;
    expect([bar.heading, bar.subtitle, bar.backLabel]).toEqual([
      t("tender.cash"),
      "Bill 1",
      t("action.pay"),
    ]);
    expect(text(root(el).querySelector("[data-quiet-pay-amount]"))).toBe(money("80.52"));
    expect(cashTiles(el).map((each) => each.label.replace(/\s+/g, " "))).toEqual([
      t("bill_pay.cash_exact"),
      "85 €",
      "90 €",
      "100 €",
    ]);
    expect(cashTiles(el).some((each) => each.selected)).toBe(false);
    expect(text(root(el).querySelector("[data-cash-change]"))).toBe(`${t("bill_pay.change")} –`);
    expect(cashFoot(el).disabled).toBe(false);
    expect(root(el).querySelector('input[name="method"]')).toBeNull();
  });

  it("refuses €50 for €80.52 on the screen and takes nothing", async () => {
    const el = await mount({ amount: "80.52" });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await openCash(el);
    await pressCashKeys(el, ["5", "0"]);

    await pressCashFoot(el);
    expect(field(el, "tendered")!.error).toBe(t("bill_pay.tendered_short"));
    expect(
      root(el).querySelector<HTMLElement & { error: string }>("[data-cash-pay] wt-form-actions")!
        .error,
    ).toBe("");
    expect(text(root(el).querySelector("[data-cash-change]"))).toBe(`${t("bill_pay.change")} –`);
    expect(cashFoot(el).disabled).toBe(true);
    cashFoot(el).click();
    await el.updateComplete;
    expect(paid).toEqual([]);
  });

  it("€90 shows the change and one press takes it with the cash handed over", async () => {
    const el = await mount({ amount: "80.52" });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await openCash(el);
    cashTiles(el)
      .find((each) => each.label.replace(/\s+/g, " ") === "90 €")!
      .click();
    await el.updateComplete;

    expect(text(root(el).querySelector("[data-cash-change]"))).toBe(
      `${t("bill_pay.change")} ${money("9.48")}`,
    );
    expect(text(cashFoot(el))).toBe(
      t("bill_pay.cash_took")
        .replace("{tendered}", money("90.00"))
        .replace("{change}", money("9.48")),
    );
    expect(cashFoot(el).disabled).toBe(false);
    cashFoot(el).click();
    await el.updateComplete;
    expect(paid).toEqual([{ method: "cash", tendered: "90.00" }]);
  });

  it("a press that lands before the keypad's change is drawn checks the cash it sends", async () => {
    const el = await mount({ amount: "80.52" });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await openCash(el);
    await pressCashKeys(el, ["9", "0"]);
    expect(cashFoot(el).disabled).toBe(false);

    const pad = root(el).querySelector("till-numeric-pad")!;
    pad.shadowRoot!.querySelector<HTMLElement>('[data-key="backspace"]')!.click();
    cashFoot(el).click();
    await el.updateComplete;
    expect(paid).toEqual([]);
    expect(field(el, "tendered")!.error).toBe(t("bill_pay.tendered_short"));
  });

  it("Exact reads no change and takes the bill's amount", async () => {
    const el = await mount({ amount: "80.52" });
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await openCash(el);
    cashTiles(el)[0]!.click();
    await el.updateComplete;

    expect(text(cashFoot(el))).toBe(
      t("bill_pay.cash_took_exact").replace("{tendered}", money("80.52")),
    );
    cashFoot(el).click();
    await el.updateComplete;
    expect(paid).toEqual([{ method: "cash", tendered: "80.52" }]);
  });

  it("Cash opens by keyboard without sending a payment", async () => {
    const el = await mount();
    const paid = capture(el, "presented-pay");
    tender(el, "cash")!.shadowRoot!.querySelector("button")!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => cashScreen(el)).not.toBeNull();
    expect(paid).toEqual([]);
  });

  it("after a declined card, Cash can still be taken", async () => {
    const el = await mount({ refusal: { code: "declined" } });
    const paid = capture(el, "presented-pay");
    await openCash(el);
    await type(el, "tendered", "70");
    expect(cashFoot(el).disabled).toBe(false);
    await pressCashFoot(el);
    expect(paid).toEqual([{ method: "cash", tendered: "70" }]);
  });

  it("a stale Cash button opens nothing while another method is being sent", async () => {
    const el = await mount();
    const cash = tender(el, "cash")!;
    await pick(el, "manual");
    el.busy = true;
    await el.updateComplete;
    cash.click();
    el.busy = false;
    await el.updateComplete;
    expect(cashScreen(el)).toBeNull();
    expect(field(el, "externalRef")).not.toBeNull();
  });

  it("a tap on the word Cash on the locked sheet opens nothing, then or once unlocked", async () => {
    const el = await mount({
      confirmation: { tender: { method: "cash", amount: "70.00" }, outstanding: "62.40" },
    });
    root(el)
      .querySelector('input[name="method"][value="cash"]')!
      .nextElementSibling!.dispatchEvent(
        new MouseEvent("click", { detail: 1, bubbles: true, composed: true }),
      );
    el.confirmation = undefined;
    await el.updateComplete;
    expect(cashScreen(el)).toBeNull();
  });

  it("closes when the profile stops taking cash and nothing else is offered", async () => {
    const el = await mount({ capabilities: [] });
    await pick(el, "cash");
    await type(el, "tendered", "90");
    el.takesCash = false;
    await el.updateComplete;

    expect(cashScreen(el)).toBeNull();
    expect(text(root(el).querySelector("[data-pay-no-method]"))).toBe(t("bill_pay.no_method"));
    expect(methods(el)).toEqual([]);
  });

  it("stays while a cash payment is out, even if the profile stops taking cash", async () => {
    const el = await mount();
    const paid = capture<PresentedPayDetail>(el, "presented-pay");
    await pick(el, "cash");
    await type(el, "tendered", "90");
    await pressCashFoot(el);
    expect(paid).toEqual([{ method: "cash", tendered: "90" }]);
    el.busy = true;
    await el.updateComplete;
    el.takesCash = false;
    await el.updateComplete;
    expect(cashScreen(el)).not.toBeNull();
    expect(cashFoot(el).loading).toBe(true);

    el.busy = false;
    await el.updateComplete;
    expect(cashScreen(el)).toBeNull();
    expect(tender(el, "card")!.disabled).toBe(false);
  });

  it("Back returns to Pay with its three tenders", async () => {
    const el = await mount({ amount: "80.52" });
    await openCash(el);
    root(el)
      .querySelector("[data-cash-pay] wt-top-bar")!
      .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
    await el.updateComplete;

    expect(cashScreen(el)).toBeNull();
    expect(methods(el)).toEqual(["card", "cash", "manual"]);
  });

  it("Cash stays up while its payment is sent; with no answer it gives way to the locked sheet", async () => {
    const el = await mount();
    await openCash(el);
    await pressCashKeys(el, ["7", "0"]);
    cashFoot(el).shadowRoot!.querySelector("button")!.focus();
    await pressCashFoot(el);
    const sent = { tender: { method: "cash" as const, amount: "70" }, outstanding: "62.40" };
    Object.assign(el, { busy: true, confirmation: sent });
    await el.updateComplete;
    expect(cashScreen(el)).not.toBeNull();
    expect(cashFoot(el).loading).toBe(true);

    el.busy = false;
    await el.updateComplete;
    expect(cashScreen(el)).toBeNull();
    expect(root(el).querySelector("[data-presented-pay-resend]")).not.toBeNull();
    const close = root(el).querySelector("wt-button[data-presented-pay-close]")!;
    await expect.poll(deepActive).toBe(close.shadowRoot!.querySelector("button"));

    el.busy = true;
    await el.updateComplete;
    expect(cashScreen(el)).toBeNull();
    expect(root(el).querySelector("[data-presented-pay-resend]")).not.toBeNull();
  });
});

describe("till-presented-pay-dialog: turning the phone", () => {
  for (const [turned, from, to] of [
    ["upright to sideways", [390, 844], [844, 390]],
    ["sideways to upright", [844, 390], [390, 844]],
  ] as const) {
    for (const [button, method, capabilities] of [
      ["Charge", "card", undefined],
      ["Cash", "cash", undefined],
      ["Card for the other card machine", "manual", ["hand-keyed-card-payment"]],
    ] as const) {
      it(`keeps focus on ${button} when the phone turns ${turned} and back`, async () => {
        await pageAt(from[0], from[1]);
        onTestFinished(resetPage);
        const el = await mount(capabilities ? { capabilities: [...capabilities] } : {});
        const turns = await focusThroughTurns(el, `data-quiet-pay-${method}`, [to, from]);
        expect(turns).toEqual([true, true, true]);
      });
    }
  }
});
