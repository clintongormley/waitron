import { payDishCheckbox, payDishStepper } from "../../test/bill-pay-app.js";
import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget, quantityButton } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./bill-pay-dialog.js";
import type { PayRequest, TillBillPayDialog } from "./bill-pay-dialog.js";
import type { TablePayQuoteRequest } from "../state/table-pay-quote.js";
import type { GuestBillView } from "../state/guest-bill.js";

class BillPayLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  takesCash = true;
  readerUnanswered = false;
  closes = 0;
  edits = 0;
  confirms = 0;
  requests: PayRequest[] = [];
  handheld = false;
  quiet = false;
  override render() {
    return html`<till-bill-pay-dialog
        .quiet=${this.quiet}
        .quoteContext=${this.quiet ? "table bill" : ""}
        .balance=${{ workingOrderId: "bill-1", status: "open", total: "30.00", received: "0.00", reserved: "0.00", outstanding: "30.00", tips: "0.00", payments: [] }}
        .way=${"contribution"}
        .amount=${"10.00"}
        .takesCash=${this.takesCash}
        .readerUnanswered=${this.readerUnanswered}
        .handheld=${this.handheld}
        .cardReader=${this.handheld ? "stripe_terminal" : "none"}
        .takesManualCard=${this.handheld}
        .takesReaderCard=${this.handheld}
        @bill-pay-close=${() => this.closes++}
        @bill-pay-edit=${() => this.edits++}
        @bill-pay-confirm=${() => this.confirms++}
        @bill-pay-preview=${(event: CustomEvent<PayRequest>) => this.requests.push(event.detail)}
      ></till-bill-pay-dialog
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("bill-pay-leave-test-app", BillPayLeaveApp);
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);
async function mount(props: Partial<BillPayLeaveApp> = {}) {
  const { el: app } = await mountWidget<BillPayLeaveApp>("bill-pay-leave-test-app", props);
  const form = app.shadowRoot!.querySelector("till-bill-pay-dialog")!;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { app, form };
}
function click(form: TillBillPayDialog, selector: string) {
  form.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
}
async function fill(form: TillBillPayDialog, name: string, value: string) {
  const field = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `[name=${name}]`,
  )!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  await userEvent.fill(page.elementLocator(input), value);
  await form.updateComplete;
  return input;
}
async function question(app: BillPayLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}
async function answer(app: BillPayLeaveApp, decision: "keep" | "discard") {
  const q = await question(app);
  q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
  await expect.poll(() => q.open).toBe(false);
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
for (const route of ["Close", "Escape"] as const) {
  it(`bill payment ${route} preserves edited cash until explicit Discard without taking payment`, async () => {
    const { app, form } = await mount();
    const input = await fill(form, "tendered", "20.00");
    if (route === "Close") click(form, "[data-pay-close]");
    else await userEvent.keyboard("{Escape}");
    expect((await question(app)).open).toBe(true);
    expect(app.closes).toBe(0);
    await answer(app, "keep");
    expect(input.value).toBe("20.00");
    expect((input.getRootNode() as ShadowRoot).activeElement).toBe(input);
    expect(unload()).toBe(true);
    if (route === "Close") click(form, "[data-pay-close]");
    else await userEvent.keyboard("{Escape}");
    await answer(app, "discard");
    await expect.poll(() => app.closes).toBe(1);
    expect(unload()).toBe(false);
    expect(app.requests).toEqual([]);
    expect(app.confirms).toBe(0);
  });
}
it("clean and normalized amount reverts close without a warning", async () => {
  const { app, form } = await mount();
  await fill(form, "amount", "10,0");
  expect(unload()).toBe(false);
  await fill(form, "amount", "12.00");
  expect(unload()).toBe(true);
  await fill(form, "amount", "10.00");
  expect(unload()).toBe(false);
  click(form, "[data-pay-close]");
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});
it("manual card references compare trimmed values and keep invalid money distinguishable", async () => {
  const { app, form } = await mount();
  click(form, "input[name=method][value=card]");
  await form.updateComplete;
  await fill(form, "externalRef", "  slip-9  ");
  click(form, "[data-pay-close]");
  expect((await question(app)).open).toBe(true);
  await answer(app, "keep");
  click(form, "[data-pay-continue]");
  await expect.poll(() => app.requests.length).toBe(1);
  expect(app.requests).toEqual([
    {
      choice: { kind: "contribution", amount: "10.00" },
      pay: { method: "card" },
      card: { entry: "manual", externalProvider: "other", externalRef: "slip-9" },
    },
  ]);
  expect((await question(app)).open).toBe(false);
  form.refusal = { code: "network" };
  await form.updateComplete;
  expect(unload()).toBe(true);
  await fill(form, "cardTip", "bad");
  click(form, "[data-pay-continue]");
  await form.updateComplete;
  expect(app.requests).toHaveLength(1);
  expect(unload()).toBe(true);
});
it("Escape from cash confirmation returns to Cash at once, keeping the cash typed", async () => {
  const { app, form } = await mount({ quiet: true });
  await openCash(form);
  const pad = form.shadowRoot!.querySelector("till-numeric-pad")!;
  await pad.updateComplete;
  pad.shadowRoot!.querySelector<HTMLElement>('[data-key="2"]')!.click();
  await form.updateComplete;
  await pad.updateComplete;
  pad.shadowRoot!.querySelector<HTMLElement>('[data-key="0"]')!.click();
  form.asked = {
    choice: { kind: "contribution", amount: "10.00" },
    pay: { method: "cash", tendered: "20.00" },
  };
  form.preview = {
    kind: "allocated",
    applied: "10.00",
    tip: "0.00",
    change: "10.00",
    charged: null,
  };
  await form.updateComplete;
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => app.edits).toBe(1);
  expect((await question(app)).open).toBe(false);
  form.asked = null;
  form.preview = null;
  await form.updateComplete;
  expect(form.shadowRoot!.querySelector('wt-price-input[name="tendered"]')).toHaveProperty(
    "value",
    "20",
  );
  expect(unload()).toBe(true);
  expect(app.confirms).toBe(0);
});
it("successful payment resets the entry baseline before subsequent reads", async () => {
  const { app, form } = await mount();
  await fill(form, "tendered", "20.00");
  expect(unload()).toBe(true);
  form.taken = { change: "10.00" };
  await form.updateComplete;
  expect(unload()).toBe(false);
  click(form, "[data-pay-close]");
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});
it("busy payment invalidates an old Discard and blocks dismissal while retaining refusal drafts", async () => {
  const { app, form } = await mount();
  await fill(form, "tendered", "20.00");
  click(form, "[data-pay-close]");
  const q = await question(app);
  expect(q.open).toBe(true);
  const old = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
  form.busy = true;
  await form.updateComplete;
  await expect.poll(() => q.open).toBe(false);
  old.click();
  await userEvent.keyboard("{Escape}");
  expect(app.closes).toBe(0);
  form.busy = false;
  form.refusal = { code: "network" };
  await form.updateComplete;
  expect(unload()).toBe(true);
  click(form, "[data-pay-close]");
  expect((await question(app)).open).toBe(true);
  await answer(app, "keep");
});
it("disconnect aborts dismissal and departed controls cannot preview or close", async () => {
  const { app, form } = await mount();
  await fill(form, "tendered", "20.00");
  click(form, "[data-pay-close]");
  const q = await question(app);
  expect(q.open).toBe(true);
  const oldContinue = form.shadowRoot!.querySelector<HTMLElement>("[data-pay-continue]")!;
  const oldClose = form.shadowRoot!.querySelector<HTMLElement>("[data-pay-close]")!;
  form.remove();
  await expect.poll(() => q.open).toBe(false);
  oldContinue.click();
  oldClose.click();
  expect(app.requests).toEqual([]);
  expect(app.closes).toBe(0);
  expect(unload()).toBe(false);
});

it("balance refresh retains raw entry and reconnect preserves its original baseline", async () => {
  const { app, form } = await mount();
  await fill(form, "amount", "bad");
  form.balance = { ...form.balance!, outstanding: "20.00", received: "10.00" };
  await form.updateComplete;
  expect(unload()).toBe(true);
  form.remove();
  expect(unload()).toBe(false);
  app.shadowRoot!.appendChild(form);
  await form.updateComplete;
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=amount]")!.value,
  ).toBe("bad");
  expect(unload()).toBe(true);
  await fill(form, "amount", "10.00");
  expect(unload()).toBe(false);
  click(form, "[data-pay-close]");
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});
it("accepted payment aborts an outstanding warning and makes its Discard inert", async () => {
  const { app, form } = await mount();
  await fill(form, "tendered", "20.00");
  click(form, "[data-pay-close]");
  const q = await question(app);
  expect(q.open).toBe(true);
  const old = q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
  form.taken = { change: "10.00" };
  await form.updateComplete;
  await expect.poll(() => q.open).toBe(false);
  old.click();
  expect(app.closes).toBe(0);
  expect(unload()).toBe(false);
  await fill(form, "amount", "15.00");
  expect(unload()).toBe(true);
});
it("clean confirmation Back preserves entered cash without an extra question", async () => {
  const { app, form } = await mount();
  await fill(form, "tendered", "20.00");
  click(form, "[data-pay-continue]");
  await expect.poll(() => app.requests.length).toBe(1);
  form.asked = app.requests[0]!;
  form.preview = {
    kind: "allocated",
    applied: "10.00",
    tip: "0.00",
    change: "10.00",
    charged: null,
  };
  await form.updateComplete;
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
  await answer(app, "keep");
  click(form, "[data-pay-back]");
  await expect.poll(() => app.edits).toBe(1);
  expect((await question(app)).open).toBe(false);
  expect(unload()).toBe(true);
  expect(app.confirms).toBe(0);
});
it("item units are protected and reverting the selection clears the warning", async () => {
  const { app, form } = await mount();
  form.lines = [
    { lineNo: 2, lineId: "line-2", name: "Beer", quantity: "3", total: "9.00", unitTotal: "3.00" },
  ];
  click(form, "input[name=way][value=items]");
  await form.updateComplete;
  payDishCheckbox(form, 2).click();
  await form.updateComplete;
  quantityButton(payDishStepper(form, 2)).click();
  await form.updateComplete;
  await fill(form, "tendered", "10.00");
  click(form, "[data-pay-close]");
  expect((await question(app)).open).toBe(true);
  await answer(app, "keep");
  click(form, "[data-pay-continue]");
  await expect.poll(() => app.requests.length).toBe(1);
  expect(app.requests).toEqual([
    {
      choice: { kind: "items", picks: [{ lineNo: 2, lineId: "line-2", units: 2 }] },
      pay: { method: "cash", tendered: "10.00" },
    },
  ]);
  click(form, "input[name=way][value=contribution]");
  await form.updateComplete;
  await fill(form, "tendered", "");
  expect(unload()).toBe(false);
});
it("untouched payment form Close stays exempt", async () => {
  const { app, form } = await mount();
  expect(unload()).toBe(false);
  click(form, "[data-pay-close]");
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
  expect(app.requests).toEqual([]);
  expect(app.confirms).toBe(0);
});
it("on a handheld opens unchanged on its default method, and a change of method is a change", async () => {
  const { form } = await mount({ handheld: true });
  expect(
    form.shadowRoot!.querySelector<HTMLInputElement>("input[name=method][value=card]")!.checked,
  ).toBe(true);
  expect(unload()).toBe(false);
  click(form, "input[name=method][value=manual]");
  await form.updateComplete;
  expect(unload()).toBe(true);
  click(form, "input[name=method][value=card]");
  await form.updateComplete;
  expect(unload()).toBe(false);
});

it("outside-card details alone protect the draft and normalized reverts are clean", async () => {
  const { form } = await mount({ takesCash: false });
  form.sumUpConnected = true;
  await form.updateComplete;
  expect(unload()).toBe(false);
  await fill(form, "externalMachine", " Spare ");
  expect(unload()).toBe(true);
  await fill(form, "externalMachine", "   ");
  expect(unload()).toBe(false);
  const providers = page
    .elementLocator(form)
    .getByRole("radiogroup", { name: t("tender.outside_source") });
  await providers.getByRole("radio", { name: t("tender.outside_other") }).click();
  await form.updateComplete;
  expect(unload()).toBe(true);
  await providers.getByRole("radio", { name: t("tender.outside_sumup") }).click();
  await form.updateComplete;
  expect(unload()).toBe(false);
});

async function pricePay(form: TillBillPayDialog) {
  const reads: TablePayQuoteRequest[] = [];
  form.addEventListener("bill-pay-quote", (event) =>
    reads.push((event as CustomEvent<TablePayQuoteRequest>).detail),
  );
  await expect.poll(() => reads.length).toBeGreaterThan(0);
  const figure = {
    kind: "allocated",
    applied: "10.00",
    tip: "0.00",
    change: null,
    charged: "10.00",
  };
  form.checkedQuote = {
    request: reads.at(-1)!,
    preview: figure,
    cash: figure,
    refusal: null,
    revisions: {},
  } as TillBillPayDialog["checkedQuote"];
  await form.updateComplete;
}

/** Pay's Cash screen, once the box has answered Pay's read. */
async function openCash(form: TillBillPayDialog) {
  await pricePay(form);
  click(form, "[data-quiet-pay-cash]");
  await form.updateComplete;
  expect(form.shadowRoot!.querySelector("[data-cash-pay]")).not.toBeNull();
}

it("opening Other card machine over clean Pay leaves the draft clean", async () => {
  const { form } = await mount({ handheld: true, quiet: true });
  await pricePay(form);
  expect(unload()).toBe(false);
  click(form, "[data-quiet-pay-manual]");
  await form.updateComplete;
  expect(form.shadowRoot!.querySelector("wt-input[name=externalRef]")).not.toBeNull();
  expect(unload()).toBe(false);
});

it.each(["clean", "edited"])(
  "Back from %s Other card machine preserves the Pay draft",
  async (state) => {
    const { app, form } = await mount({ handheld: true, quiet: true });
    await pricePay(form);
    await fill(form, "amount", "12.00");
    click(form, "[data-quiet-pay-manual]");
    await form.updateComplete;
    expect(form.shadowRoot!.querySelector("[name=externalRef]")).not.toBeNull();
    if (state === "edited") {
      await fill(form, "externalRef", "Other 17");
      await userEvent.keyboard("{Escape}");
      await expect.poll(async () => (await question(app)).open).toBe(true);
      await answer(app, "keep");
      expect(form.shadowRoot!.querySelector("wt-input[name=externalRef]")).toHaveProperty(
        "value",
        "Other 17",
      );
      await userEvent.keyboard("{Escape}");
      await answer(app, "discard");
    } else {
      await userEvent.keyboard("{Escape}");
    }
    await expect
      .poll(() => form.shadowRoot!.querySelector("[data-quiet-pay-manual]"))
      .not.toBeNull();
    expect((await question(app)).open).toBe(false);
    expect(app.closes).toBe(0);
    expect(form.shadowRoot!.querySelector("wt-price-input[name=amount]")).toHaveProperty(
      "value",
      "12.00",
    );
    click(form, "[data-quiet-pay-manual]");
    await form.updateComplete;
    expect(form.shadowRoot!.querySelector("wt-input[name=externalRef]")).toHaveProperty(
      "value",
      "",
    );
  },
);

it("on the Cash screen, counts a typed amount as unsaved", async () => {
  const { form } = await mount({ quiet: true });
  await openCash(form);
  expect(unload()).toBe(false);

  const pad = form.shadowRoot!.querySelector("till-numeric-pad")!;
  pad.shadowRoot!.querySelector<HTMLElement>('[data-key="2"]')!.click();
  await form.updateComplete;

  expect(unload()).toBe(true);
});

it("on the Cash screen, counts an amount chosen from a tile as unsaved", async () => {
  const { form } = await mount({ quiet: true });
  await openCash(form);
  expect(unload()).toBe(false);

  [...form.shadowRoot!.querySelectorAll<HTMLElement & { label: string }>("[data-cash-tile]")]
    .find((tile) => tile.label === "€15")!
    .click();
  await form.updateComplete;

  expect(unload()).toBe(true);
});

function cashBack(form: TillBillPayDialog): void {
  form
    .shadowRoot!.querySelector("[data-cash-pay] wt-top-bar")!
    .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
}

for (const route of ["Back", "Escape"] as const)
  for (const handheld of [false, true])
    it(`${route} from the Cash screen${handheld ? " of a handheld" : ""} leaves at once, forgetting chosen cash and taking nothing`, async () => {
      const { app, form } = await mount({ quiet: true, handheld });
      expect(unload()).toBe(false);
      await openCash(form);

      const tiles = () => [
        ...form.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
          "[data-cash-tile]",
        ),
      ];
      tiles()
        .find((tile) => tile.label === "€15")!
        .click();
      await form.updateComplete;
      expect(unload()).toBe(true);
      if (route === "Back") cashBack(form);
      else await userEvent.keyboard("{Escape}");

      await expect.poll(() => form.shadowRoot!.querySelector("[data-cash-pay]")).toBeNull();
      expect((await question(app)).open).toBe(false);
      expect(app.closes).toBe(0);
      expect(unload()).toBe(false);
      expect(app.requests).toEqual([]);
      expect(app.confirms).toBe(0);

      click(form, "[data-quiet-pay-cash]");
      await form.updateComplete;
      expect(tiles().length).toBeGreaterThan(0);
      expect(tiles().some((tile) => tile.selected)).toBe(false);
    });

it("a reader card left with no answer while Cash is open returns to Pay, which then closes with nothing to discard", async () => {
  const { app, form } = await mount({ quiet: true });
  await openCash(form);

  app.readerUnanswered = true;
  app.requestUpdate();
  await expect.poll(() => form.shadowRoot!.querySelector("[data-cash-pay]")).toBeNull();

  expect(unload()).toBe(false);
  form.shadowRoot!.querySelector("wt-top-bar")!.dispatchEvent(new CustomEvent("wt-back"));
  await expect.poll(() => app.closes).toBe(1);
});

it.each(["untouched", "typed"])(
  "Back from %s Cash preserves the edited Pay amount",
  async (cash) => {
    const { app, form } = await mount({ handheld: true, quiet: true });
    await fill(form, "amount", "12.00");
    await openCash(form);
    if (cash === "typed") {
      const pad = form.shadowRoot!.querySelector("till-numeric-pad")!;
      await pad.updateComplete;
      pad.shadowRoot!.querySelector<HTMLElement>('[data-key="2"]')!.click();
      await form.updateComplete;
    }
    cashBack(form);

    await expect.poll(() => form.shadowRoot!.querySelector("[data-cash-pay]")).toBeNull();
    expect((await question(app)).open).toBe(false);
    expect(form.shadowRoot!.querySelector("wt-price-input[name=amount]")).toHaveProperty(
      "value",
      "12.00",
    );
    expect(app.closes).toBe(0);
    expect(unload()).toBe(true);
  },
);

it("Escape with a locked Cash payment holds the tender without opening a discard question", async () => {
  const { app, form } = await mount({ quiet: true });
  await openCash(form);
  const chosen = () =>
    [
      ...form.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
        "[data-cash-tile]",
      ),
    ].find((tile) => tile.label === "€15");
  chosen()!.click();
  await form.updateComplete;
  form.confirmationLocked = true;
  await form.updateComplete;

  await form.shadowRoot!.querySelector("wt-dialog")!.requestClose("escape");

  expect((await question(app)).open).toBe(false);
  expect(app.closes).toBe(0);
  form.confirmationLocked = false;
  await form.updateComplete;
  expect(chosen()?.selected).toBe(true);
});

it("Escape closes an unanswered payment window whose ordinary form is clean", async () => {
  const { app, form } = await mount();
  form.confirmationLocked = true;
  await form.updateComplete;
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => app.closes).toBe(1);
  expect(app.confirms).toBe(0);
});

it("browser Back from Cash while the payment is being sent keeps Cash and leaves nothing", async () => {
  const { app, form } = await mount({ quiet: true });
  await openCash(form);
  form.busy = true;
  await form.updateComplete;
  let left = 0;

  expect(await form.requestPayChildBack("cash", () => void left++)).toBe("kept");
  expect([left, app.edits]).toEqual([0, 0]);
});

it("browser Back from Cash under an open confirmation goes back to the confirmation's own edit", async () => {
  const { app, form } = await mount({ quiet: true });
  await openCash(form);
  form.asked = {
    choice: { kind: "contribution", amount: "10.00" },
    pay: { method: "cash", tendered: "20.00" },
  };
  form.preview = {
    kind: "allocated",
    applied: "10.00",
    tip: "0.00",
    change: "10.00",
    charged: null,
  };
  await form.updateComplete;
  let left = 0;

  expect(await form.requestPayChildBack("cash", () => void left++)).toBe("kept");
  expect([left, app.edits]).toEqual([0, 1]);
});

it.each([
  ["on a phone", true],
  ["on a till that takes cash", false],
])("counts the tip the guest leaves on their bill as unsaved %s", async (_name, handheld) => {
  const { form } = await mount({ handheld, quiet: true });
  form.takesManualCard = true;
  const guestBill: GuestBillView = {
    venueName: "Casa Delgado",
    table: "4",
    shownAt: "2026-11-26T20:58:00.000Z",
    languages: ["en-GB"],
    language: "en-GB",
    rows: [],
    billDiscounts: [],
    total: "30.00",
    failed: false,
  };
  form.tipsEnabled = true;
  form.guestBill = guestBill;
  await form.updateComplete;
  const guest = form.shadowRoot!.querySelector("till-guest-bill")!;
  const tap = async (selector: string) => {
    await guest.updateComplete;
    guest
      .shadowRoot!.querySelector(selector)!
      .shadowRoot!.querySelector<HTMLElement>("button")!
      .click();
    await form.updateComplete;
  };
  expect(unload()).toBe(false);

  await tap("[data-guest-leave-tip]");
  await tap('[data-guest-tip="10"]');

  expect(unload()).toBe(true);
});

it("on the full Pay, a card tip left hidden when cash is chosen again is not unsaved", async () => {
  const { form } = await mount();
  form.tipsEnabled = true;
  await form.updateComplete;
  click(form, "input[name=method][value=card]");
  await form.updateComplete;
  await fill(form, "cardTip", "2.00");
  expect(unload()).toBe(true);

  click(form, "input[name=method][value=cash]");
  await form.updateComplete;

  expect(form.shadowRoot!.querySelector("[name=cardTip]")).toBeNull();
  expect(unload()).toBe(false);
});
