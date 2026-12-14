import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatMoney } from "@waitron/shared";
import { cleanupWidgets, mountWidget, panelBackButton } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./unpaid-departure-dialog.js";
import type { DepartingBill, TillUnpaidDepartureDialog } from "./unpaid-departure-dialog.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

const bill: DepartingBill = {
  workingOrderId: "wo-4",
  name: "4 · Bill 1",
  outstanding: "14.00",
};

async function mount(over: Partial<TillUnpaidDepartureDialog> = {}) {
  const { el } = await mountWidget<TillUnpaidDepartureDialog>("till-unpaid-departure-dialog", {
    bill,
    ...over,
  });
  return el;
}

const root = (el: TillUnpaidDepartureDialog) => el.shadowRoot!;
const text = (node: Element | null) => (node?.textContent ?? "").replace(/[ \n\t]+/g, " ").trim();
const money = (amount: string) => formatMoney(amount, currentLocale());
const reason = (el: TillUnpaidDepartureDialog) =>
  root(el).querySelector<HTMLElement & { error: string; required: boolean }>(
    'wt-input[name="reason"]',
  )!;
const message = (el: TillUnpaidDepartureDialog) => text(root(el).querySelector("[data-error]"));
const back = (el: TillUnpaidDepartureDialog) =>
  panelBackButton(root(el).querySelector("wt-top-bar")!) as HTMLButtonElement;
const confirm = (el: TillUnpaidDepartureDialog) =>
  root(el).querySelector<HTMLElement & { disabled: boolean; loading: boolean }>(
    "[data-departure-confirm]",
  )!;

async function type(el: TillUnpaidDepartureDialog, value: string): Promise<void> {
  const input = reason(el).shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

async function press(el: TillUnpaidDepartureDialog): Promise<void> {
  confirm(el).click();
  await el.updateComplete;
}

function capture<T>(el: TillUnpaidDepartureDialog, type: string): T[] {
  const seen: T[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent<T>).detail));
  return seen;
}

describe("till-unpaid-departure-dialog: what it will do", () => {
  it("shows the selected bill and its unpaid amount", async () => {
    const el = await mount();

    const rows = [...root(el).querySelectorAll("[data-departure-bill]")].map(text);
    expect(rows).toEqual([`4 · Bill 1 ${money("14.00")}`]);
    expect(text(root(el).querySelector("[data-departure-total]"))).toBe(
      `${t("departure.left_unpaid")} ${money("14.00")}`,
    );
    expect(text(root(el).querySelector("[data-departure-scope]"))).toBe(t("departure.scope"));
    expect(text(confirm(el))).toBe(t("departure.confirm").replace("{amount}", money("14.00")));
  });

  it("says a supervisor or manager may be asked to approve it next", async () => {
    const el = await mount();

    expect(text(root(el).querySelector("[data-departure-next]"))).toBe(
      t("departure.approval_next"),
    );
  });

  it("shows the unpaid amount and reason field in Galician", async () => {
    setLocale("gl-ES");
    const el = await mount();
    expect(text(confirm(el))).toBe(`Rexistra ${money("14.00")} sen pagar`);
    expect(text(root(el).querySelector("[data-departure-next]"))).toContain("no seguinte paso");
    await press(el);
    expect(reason(el).error).toBe("Indica o motivo");
  });

  it("speaks Spanish", async () => {
    setLocale("es");
    const el = await mount();

    expect(text(root(el).querySelector("[data-departure-scope]"))).toBe(
      "Esta cuenta queda registrada sin pagar. Se detiene su comida pendiente de servir; las demás cuentas conservan la suya. No se imprime ticket. La mesa sigue abierta mientras otros comensales sigan comiendo o tengan cuentas pendientes de cerrar.",
    );
    expect(text(confirm(el))).toBe(`Registrar ${money("14.00")} sin pagar`);
  });
});

describe("till-unpaid-departure-dialog: the reason", () => {
  it("sends the reason typed, trimmed", async () => {
    const el = await mount();
    const asked = capture<{ reason: string }>(el, "unpaid-departure-continue");

    await type(el, "  Left while we cleared the terrace ");
    await press(el);

    expect(asked).toEqual([{ reason: "Left while we cleared the terrace" }]);
  });

  it("marks the reason required, says so under the field, and sends nothing", async () => {
    const el = await mount();
    const asked = capture(el, "unpaid-departure-continue");

    expect(reason(el).required).toBe(true);
    await type(el, "   ");
    await press(el);

    expect(asked).toEqual([]);
    expect(reason(el).error).toBe(t("departure.reason_invalid"));
    expect(message(el)).toBe("");
    expect(confirm(el).disabled).toBe(true);
    await type(el, "x".repeat(501));
    expect(reason(el).error).toBe(t("departure.reason_long"));
    await type(el, "Ran off");
    expect(reason(el).error).toBe("");
    expect(message(el)).toBe("");
    expect(confirm(el).disabled).toBe(false);
  });

  it("continues on Enter in the reason", async () => {
    const el = await mount();
    const asked = capture(el, "unpaid-departure-continue");
    await type(el, "Ran off");

    reason(el)
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await el.updateComplete;

    expect(asked).toEqual([{ reason: "Ran off" }]);
  });
});

describe("till-unpaid-departure-dialog: refusals", () => {
  it.each(["unpaid_departure.unfired_dishes"])(
    "says %s in its own sentence above the action, beside no field",
    async (code) => {
      const el = await mount({ refusal: { code } });

      expect(message(el)).toBe(codeMessage(code));
      expect(reason(el).error).toBe("");
    },
  );

  it("puts a refusal of the reason beside the reason, until it is changed", async () => {
    const el = await mount();
    await type(el, "Left quietly");
    confirm(el).focus();
    expect(root(el).activeElement).toBe(confirm(el));
    el.refusal = { code: "management.request_invalid", field: "reason" };
    await el.updateComplete;

    const field = reason(el);
    expect(field.error).toBe(codeMessage("management.request_invalid"));
    await expect
      .poll(() => field.shadowRoot!.activeElement)
      .toBe(field.shadowRoot!.querySelector("input"));
    expect(message(el)).toBe("");
    await type(el, "Ran off");
    expect(reason(el).error).toBe("");
    expect(message(el)).toBe("");
  });

  it("says a card payment is in progress for order.payment_in_flight, beside no field", async () => {
    const el = await mount({ refusal: { code: "order.payment_in_flight" } });

    expect(message(el)).toBe(t("sale.payment_in_flight"));
    expect(reason(el).error).toBe("");
  });

  it("says a departure that got no answer may have been recorded", async () => {
    const el = await mount({ refusal: { code: "network" } });

    expect(message(el)).toBe(t("departure.unconfirmed"));
  });

  it("says who can approve it could not be read", async () => {
    const el = await mount({ refusal: { code: "approvers" } });

    expect(message(el)).toBe(t("departure.approvers_failed"));
  });

  it("while a request is out, holds the action and cannot be dismissed", async () => {
    const el = await mount({ busy: true });

    expect(confirm(el).loading).toBe(true);
    expect(confirm(el).disabled).toBe(true);
    expect(
      root(el).querySelector<HTMLElement & { dismissible: boolean }>("wt-dialog")!.dismissible,
    ).toBe(false);
    expect(back(el).disabled).toBe(true);
  });

  it("Back asks to close", async () => {
    const el = await mount();
    const closed = capture(el, "unpaid-departure-close");

    const didClose = new Promise<void>((resolve) =>
      el.addEventListener("unpaid-departure-close", () => resolve(), { once: true }),
    );
    back(el).click();
    await didClose;

    expect(closed).toHaveLength(1);
  });
});
