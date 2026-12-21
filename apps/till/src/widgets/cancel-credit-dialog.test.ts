import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtFormActions } from "@waitron/ui";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./cancel-credit-dialog.js";
import type { TillCancelCreditDialog } from "./cancel-credit-dialog.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});
beforeEach(() => setLocale("en"));

async function mount(over: Partial<TillCancelCreditDialog> = {}) {
  const { el } = await mountWidget<TillCancelCreditDialog>("till-cancel-credit-dialog", {
    invoiceNumber: "A/12",
    ...over,
  });
  return el;
}

const root = (el: TillCancelCreditDialog) => el.shadowRoot!;
const text = (node: Element | null) => (node?.textContent ?? "").replace(/[ \n\t]+/g, " ").trim();
const reason = (el: TillCancelCreditDialog) =>
  root(el).querySelector<HTMLElement & { error: string; required: boolean }>(
    'wt-input[name="reason"]',
  );
const actions = (el: TillCancelCreditDialog) =>
  root(el).querySelector<WtFormActions>("wt-form-actions")!;
const confirm = (el: TillCancelCreditDialog) =>
  root(el).querySelector<HTMLElement & { disabled: boolean; loading: boolean }>(
    "[data-cancel-credit-confirm]",
  )!;

async function press(el: TillCancelCreditDialog): Promise<void> {
  confirm(el).click();
  await el.updateComplete;
}

function capture<T>(el: TillCancelCreditDialog, type: string): T[] {
  const seen: T[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent<T>).detail));
  return seen;
}

describe("till-cancel-credit-dialog: refusals", () => {
  it.each([
    "working_order.not_placed",
    "series.no_corrective_for_node",
    "device.unauthorized",
    "sale.correction_exceeds_total",
    "sale.correction_not_whole",
    "fiscal.original_unanswered",
    "fiscal.original_refused",
    "server.internal",
    "some.unmapped_code",
  ])("says %s in the shared message for its code, beside no field", async (code) => {
    const el = await mount({ refusal: { code } });

    expect(actions(el).error).toBe(codeMessage(code));
    expect(reason(el)).toBeNull();
  });

  it("while a request is out, holds the action and cannot be dismissed", async () => {
    const el = await mount({ busy: true });

    expect(confirm(el).loading).toBe(true);
    expect(confirm(el).disabled).toBe(true);
    expect(
      root(el).querySelector<HTMLElement & { dismissible: boolean }>("wt-dialog")!.dismissible,
    ).toBe(false);
    expect(
      root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-cancel-credit-close]")!
        .disabled,
    ).toBe(true);
  });

  it("Cancel asks to close", async () => {
    const el = await mount();
    const closed = capture(el, "cancel-credit-close");

    root(el).querySelector<HTMLElement>("[data-cancel-credit-close]")!.click();

    expect(closed).toHaveLength(1);
  });
});

describe("till-cancel-credit-dialog: dismissing", () => {
  it("asks to close when the dialog itself is dismissed", async () => {
    const el = await mount();
    const closed = capture(el, "cancel-credit-close");

    root(el).querySelector("wt-dialog")!.dispatchEvent(new CustomEvent("wt-close"));

    expect(closed).toHaveLength(1);
  });
});

describe("till-cancel-credit-dialog: done", () => {
  it.each(["ca-ES", "ca-ES-valencia"])(
    "localizes the keep and finish buttons when reopening a bill in %s",
    async (language) => {
      setLocale(language);
      const el = await mount();
      const keep = text(root(el).querySelector("[data-cancel-credit-close]"));
      expect(keep).toBe(t("cancel_credit.keep", language));
      expect(keep).not.toBe(t("cancel_credit.keep", "en-GB"));
      el.done = { corrective: null };
      await el.updateComplete;
      const finish = text(root(el).querySelector("[data-cancel-credit-finished]"));
      expect(finish).toBe(t("cancel_credit.done_action", language));
      expect(finish).not.toBe(t("cancel_credit.done_action", "en-GB"));
    },
  );

  it("says the bill is reopened, offers only Done, and asks for no reason", async () => {
    const el = await mount({ done: { corrective: "R/3" } });
    const closed = capture(el, "cancel-credit-close");

    expect(text(root(el).querySelector("[data-cancel-credit-done]"))).toBe(
      "Receipt cancelled and the bill reopened. Move each guest's dishes to their own bill, then print each one.",
    );
    expect(reason(el)).toBeNull();
    expect(root(el).querySelector("[data-cancel-credit-confirm]")).toBeNull();
    root(el).querySelector<HTMLElement>("[data-cancel-credit-finished]")!.click();
    expect(closed).toHaveLength(1);
  });

  it("puts Done in the shared actions row", async () => {
    const el = await mount({ done: { corrective: "R/3" } });

    expect(root(el).querySelector("wt-form-actions [data-cancel-credit-finished]")).not.toBeNull();
  });
});

it.each(["en-GB", "es"])(
  "an invoice cancellation clock refusal describes the refused operation in %s",
  async (locale) => {
    setLocale(locale);
    const el = await mount({ refusal: { code: "clock.unusable" } });
    expect(actions(el).error).toBe(
      locale === "en-GB"
        ? "Can't be recorded: the box's clock is wrong."
        : codeMessage("clock.unusable", locale),
    );
  },
);

describe("till-cancel-credit-dialog: Reopen bill", () => {
  const served = { lineId: "l-1", dishName: "Steak", quantity: "1", released: true };
  const two = { lineId: "l-2", dishName: "Beer", quantity: "2", released: true };
  const held = { lineId: "l-3", dishName: "Cake", quantity: "1", released: false };
  const unservedBox = (el: TillCancelCreditDialog) =>
    root(el).querySelector("[data-split-unserved]");
  const markServed = (el: TillCancelCreditDialog) =>
    root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-split-mark-served]");

  it("says only that it cancels the receipt and reopens the bill, and asks for no reason", async () => {
    const el = await mount();

    expect(text(root(el).querySelector("[data-cancel-credit-scope]"))).toBe(
      "This cancels the existing receipt and reopens the bill.",
    );
    expect(reason(el)).toBeNull();
    expect(text(confirm(el))).toBe("Reopen bill");
    expect(text(root(el).querySelector("[data-cancel-credit-close]"))).toBe("Keep the bill");
    expect(root(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!.heading).toBe(
      "Reopen bill",
    );
    expect(confirm(el).disabled).toBe(false);
  });

  it("says the same of a receipt whose number it was not given", async () => {
    const el = await mount({ invoiceNumber: null });

    expect(text(root(el).querySelector("[data-cancel-credit-scope]"))).toBe(
      "This cancels the existing receipt and reopens the bill.",
    );

    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(text(root(el).querySelector("[data-cancel-credit-scope]"))).toBe(
      "Esto anula el ticket y reabre la cuenta.",
    );
  });

  it("says nothing of an approver's PIN, which a split never asks for", async () => {
    const el = await mount();

    expect(root(el).querySelector("[data-cancel-credit-next]")).toBeNull();
    expect(text(root(el).querySelector(".body"))).not.toContain("PIN");
  });

  it.each([
    [390, 844],
    [740, 360],
  ] as const)(
    "at %i×%i a refused Reopen bill leaves what it will do in sight above the refusal",
    async (width, height) => {
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(414, 896));
      setLocale("es-ES");
      const el = await mount({ refusal: { code: "storage.disk_full" } });
      await expect.poll(() => formMessageOf(actions(el))).not.toBeNull();
      const line = (await formMessageOf(actions(el)))!;
      expect(line.getAttribute("role")).toBe("alert");
      expect(line.textContent!.trim()).toBe(actions(el).error);
      expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        root(el).querySelector("[data-cancel-credit-scope]")!.getBoundingClientRect().bottom,
      );
      expect(line.scrollHeight).toBeLessThanOrEqual(line.clientHeight);
      for (const button of actions(el).querySelectorAll("wt-button"))
        expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          button.getBoundingClientRect().top,
        );
    },
  );

  it("says a reopen refused for Take payments as the payment refusals do, in English and Spanish", async () => {
    const refusal = { code: "authorization.not_permitted", permission: "payment.take" };
    const el = await mount({ refusal });

    expect(actions(el).error).toBe("You don't have permission to take payments");

    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(actions(el).error).toBe("No tienes permiso para cobrar");
  });

  it("says only that the request failed when a reopen is refused for another permission", async () => {
    const el = await mount({
      refusal: { code: "authorization.not_permitted", permission: "sale.rectify" },
    });

    expect(actions(el).error).toBe("Request unsuccessful, please try again.");
  });

  it("continues at once, and closes with nothing to keep", async () => {
    const el = await mount();
    const continued = capture(el, "cancel-credit-continue");
    const closed = capture(el, "cancel-credit-close");

    await press(el);
    root(el).querySelector<HTMLElement>("[data-cancel-credit-close]")!.click();

    expect(continued).toEqual([{}]);
    expect(closed).toHaveLength(1);
  });

  it("lists the dishes not marked served, and Mark served asks to serve those the kitchen has", async () => {
    const el = await mount({
      refusal: { code: "bill.unserved_dishes", dishes: [served, two] },
      canMarkServed: true,
    });
    const asked = capture(el, "split-mark-served");

    expect(text(unservedBox(el)!.querySelector(".form-message[role=alert] span"))).toBe(
      "Some dishes on this bill are not marked served, so it cannot be reopened yet.",
    );
    expect([...root(el).querySelectorAll("[data-unserved-dish]")].map(text)).toEqual([
      "Steak",
      "Beer\u00a0×\u00a02",
    ]);
    expect(actions(el).error).toBe("");
    markServed(el)!.click();
    expect(asked).toEqual([
      {
        items: [
          { lineId: "l-1", quantity: "1" },
          { lineId: "l-2", quantity: "2" },
        ],
      },
    ]);
  });

  it("marks a held dish, tells staff to fire its group first, and offers Mark served only for the others", async () => {
    const el = await mount({
      refusal: { code: "bill.unserved_dishes", dishes: [served, held] },
      canMarkServed: true,
    });
    const asked = capture(el, "split-mark-served");

    expect(text(unservedBox(el))).toContain(
      "Some dishes on this bill are still on hold, so the bill cannot be reopened yet.",
    );
    expect([...root(el).querySelectorAll("[data-unserved-dish]")].map(text)).toEqual([
      "Steak",
      "Cake — held",
    ]);
    markServed(el)!.click();
    expect(asked).toEqual([{ items: [{ lineId: "l-1", quantity: "1" }] }]);
  });

  it.each([false, true])("names the hold when every dish is held (Pay: %s)", async (forPayment) => {
    const el = await mount({
      forPayment,
      refusal: { code: "bill.unserved_dishes", dishes: [held] },
      canMarkServed: true,
    });

    expect(text(unservedBox(el))).toContain(t("split.unserved_held"));
    expect(markServed(el)).toBeNull();
  });

  it("on a device that cannot mark dishes served, explains the refusal and leaves Mark served unavailable", async () => {
    const el = await mount({
      refusal: { code: "bill.unserved_dishes", dishes: [served, held] },
      canMarkServed: false,
    });

    expect(text(unservedBox(el))).toContain(
      "Some dishes on this bill are not marked served, so it cannot be reopened yet. This device cannot mark dishes served.",
    );
    expect(text(unservedBox(el))).not.toContain(t("split.unserved_held"));
    expect([...root(el).querySelectorAll("[data-unserved-dish]")].map(text)).toEqual([
      "Steak",
      "Cake — held",
    ]);
    expect(markServed(el)).toBeNull();
  });

  const stopButton = (el: TillCancelCreditDialog) =>
    root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-split-stop-unserved]");
  const stopNote = (el: TillCancelCreditDialog) =>
    root(el).querySelector("[data-split-unserved-stop]");

  it.each(["en", "es"] as const)(
    "when the dishes can be stopped, offers Stop these dishes and reopen beside Mark served, in %s",
    async (locale) => {
      setLocale(locale);
      try {
        const el = await mount({
          refusal: { code: "bill.unserved_dishes", dishes: [served, held], canStop: true },
          canMarkServed: true,
        });

        expect(text(unservedBox(el)!.querySelector(".form-message[role=alert] span"))).toBe(
          t("split.unserved_held"),
        );
        expect(text(stopNote(el))).toBe(t("split.unserved_stop"));
        const line = unservedBox(el)!.querySelector(".form-message")!;
        expect(
          line.compareDocumentPosition(unservedBox(el)!.querySelector("ul")!) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(
          markServed(el)!.getBoundingClientRect().top - line.getBoundingClientRect().bottom,
        ).toBe(8);
        expect(stopButton(el)!.nextElementSibling).toBe(stopNote(el));
        expect(markServed(el)!.getAttribute("size")).toBe("md");
        expect(stopButton(el)!.getAttribute("size")).toBe("md");
        expect(text(stopButton(el))).toBe(t("split.stop_unserved"));
        expect(markServed(el)).not.toBeNull();
        expect(actions(el).error).toBe("");
      } finally {
        setLocale("en");
      }
    },
  );

  it("says the stop words in English and Spanish", () => {
    expect(t("split.stop_unserved")).toBe("Stop these dishes and reopen");
    expect(t("split.unserved_stop")).toBe(
      "Stopping leaves a dish the kitchen started or finished on the bill, charged.",
    );
    setLocale("es");
    try {
      expect(t("split.stop_unserved")).toBe("Parar estos platos y reabrir");
      expect(t("split.unserved_stop")).toBe(
        "Al parar, un plato que la cocina empezó o terminó se queda en la cuenta y se cobra.",
      );
    } finally {
      setLocale("en");
    }
  });

  it("offers the stop on a device that cannot mark dishes served", async () => {
    const el = await mount({
      refusal: { code: "bill.unserved_dishes", dishes: [served], canStop: true },
      canMarkServed: false,
    });

    expect(text(unservedBox(el)!.querySelector(".form-message[role=alert] span"))).toBe(
      t("split.unserved_no_mark"),
    );
    expect(stopButton(el)).not.toBeNull();
    expect(markServed(el)).toBeNull();
  });

  it.each([false, undefined])(
    "with canStop %s, offers no stop and says nothing of it",
    async (canStop) => {
      const el = await mount({
        refusal: { code: "bill.unserved_dishes", dishes: [served], canStop },
        canMarkServed: true,
      });

      expect(unservedBox(el)).not.toBeNull();
      expect(stopButton(el)).toBeNull();
      expect(stopNote(el)).toBeNull();
      expect(text(unservedBox(el))).not.toContain(t("split.stop_unserved"));
    },
  );

  it("while the dishes not served are listed, holds Reopen bill and leaves Mark served and the stop to press", async () => {
    const el = await mount({
      refusal: { code: "bill.unserved_dishes", dishes: [served], canStop: true },
      canMarkServed: true,
    });
    const continued = capture(el, "cancel-credit-continue");

    expect(confirm(el).disabled).toBe(true);
    expect(markServed(el)!.disabled).toBe(false);
    expect(stopButton(el)!.disabled).toBe(false);
    confirm(el).click();
    expect(continued).toEqual([]);
  });

  it("Stop these dishes and reopen asks for the reopen with the dishes stopped, once", async () => {
    const el = await mount({
      refusal: { code: "bill.unserved_dishes", dishes: [served], canStop: true },
      canMarkServed: true,
    });
    const continued = capture(el, "cancel-credit-continue");
    const asked = capture(el, "split-mark-served");

    stopButton(el)!.click();
    el.busy = true;
    await el.updateComplete;
    expect(stopButton(el)!.disabled).toBe(true);
    stopButton(el)!.click();

    expect(continued).toEqual([{ stopUnserved: true }]);
    expect(asked).toEqual([]);
  });

  it.each(["sale.correction_unsupported", "working_order.not_placed"])(
    "says %s in its own sentence above the action",
    async (code) => {
      const el = await mount({ refusal: { code } });

      expect(actions(el).error).toBe(codeMessage(code));
      expect(actions(el).error).not.toBe(codeMessage("some.unmapped_code"));
      expect(unservedBox(el)).toBeNull();
    },
  );

  it("says the dishes are not served even when the refusal lists none", async () => {
    const el = await mount({ refusal: { code: "bill.unserved_dishes" } });

    expect(actions(el).error).toBe(t("split.unserved"));
    expect(unservedBox(el)).toBeNull();
  });

  it.each([
    ["bill.left_unpaid", "This bill was recorded as left unpaid, so its guests have gone."],
    ["bill.not_at_table", "Only a table's bill can be reopened."],
    ["bill.not_issued", "This bill has no receipt yet."],
    ["order.payment_in_flight", "A card payment on this bill is pending."],
    ["network", "Reopen bill got no answer, so it may have been done."],
    [
      "bill.payments_received",
      "This bill holds a payment, so it cannot be cancelled and credited.",
    ],
    ["authorization.not_permitted", "Request unsuccessful, please try again."],
  ])("words %s for a split, not for a cancel", async (code, sentence) => {
    const el = await mount({ refusal: { code } });

    expect(actions(el).error).toBe(sentence);
  });

  it.each(["R/3", null])(
    "says the receipt is cancelled and what to do next, whatever corrective was read (%s)",
    async (corrective) => {
      const el = await mount({ done: { corrective } });

      expect(text(root(el).querySelector("[data-cancel-credit-done]"))).toBe(
        "Receipt cancelled and the bill reopened. Move each guest's dishes to their own bill, then print each one.",
      );
    },
  );

  it.each(["R/3", null])(
    "says a bill whose receipt was already cancelled opened no new bill, whatever corrective was read (%s)",
    async (corrective) => {
      const el = await mount({
        done: { corrective, creditedElsewhere: true },
      });

      expect(text(root(el).querySelector("[data-cancel-credit-done]"))).toBe(
        "This bill's receipt was already cancelled on another device.",
      );
    },
  );

  it("speaks Spanish", async () => {
    setLocale("es");
    const el = await mount({
      refusal: { code: "bill.unserved_dishes", dishes: [served] },
      canMarkServed: true,
    });

    expect(text(unservedBox(el)!.querySelector(".form-message[role=alert] span"))).toBe(
      "Algunos platos de esta cuenta no están marcados como servidos, así que aún no se puede reabrir.",
    );
    expect(text(confirm(el))).toBe("Reabrir cuenta");
    expect(root(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!.heading).toBe(
      "Reabrir cuenta",
    );
  });

  it.each([
    ["bill.left_unpaid", "Esta cuenta se registró como no pagada: los clientes se han ido."],
    ["bill.not_at_table", "Solo se puede reabrir la cuenta de una mesa."],
    ["bill.not_issued", "Esta cuenta aún no tiene ticket."],
    ["order.payment_in_flight", "Hay un pago con tarjeta pendiente en esta cuenta."],
    ["network", "Reabrir cuenta no obtuvo respuesta, así que puede que se haya hecho."],
  ])("words %s in Spanish", async (code, sentence) => {
    setLocale("es");
    const el = await mount({ refusal: { code } });

    expect(actions(el).error).toBe(sentence);
  });

  it("speaks Spanish for a held dish, a device that cannot mark served, a part-paid bill, and what was done", async () => {
    setLocale("es");
    const el = await mount({
      refusal: { code: "bill.unserved_dishes", dishes: [served, held] },
      canMarkServed: true,
    });

    expect(text(unservedBox(el))).toContain(
      "Algunos platos de esta cuenta siguen en espera, así que aún no se puede reabrir.",
    );
    expect([...root(el).querySelectorAll("[data-unserved-dish]")].map(text)).toEqual([
      "Steak",
      "Cake — en espera",
    ]);

    el.canMarkServed = false;
    await el.updateComplete;
    expect(text(unservedBox(el))).toContain(
      "Algunos platos de esta cuenta no están marcados como servidos, así que aún no se puede reabrir. Este dispositivo no puede marcar platos como servidos.",
    );

    el.done = { corrective: "R/3" };
    await el.updateComplete;
    expect(text(root(el).querySelector("[data-cancel-credit-done]"))).toBe(
      "Ticket anulado y cuenta reabierta. Pasa los platos de cada cliente a su propia cuenta y después imprime cada una.",
    );

    el.done = { corrective: "R/3", creditedElsewhere: true };
    await el.updateComplete;
    expect(text(root(el).querySelector("[data-cancel-credit-done]"))).toBe(
      "El ticket de esta cuenta ya se anuló en otro dispositivo.",
    );
  });
});

describe("till-cancel-credit-dialog: a full invoice naming a customer", () => {
  const scope = (el: TillCancelCreditDialog) =>
    text(root(el).querySelector("[data-cancel-credit-scope]"));
  const done = (el: TillCancelCreditDialog) =>
    text(root(el).querySelector("[data-cancel-credit-done]"));

  it("Reopen bill says the reopened bill and the bills its dishes move to start as full invoices to the customer", async () => {
    const el = await mount({ customer: "Acme SL" });

    expect(scope(el)).toBe(
      "This cancels the invoice to Acme SL and reopens the bill. The reopened bill, and each new bill you move its dishes to, starts as a full invoice to Acme SL.",
    );
    expect(root(el).querySelector("[data-cancel-credit-next]")).toBeNull();

    el.done = { corrective: "FR/4" };
    await el.updateComplete;
    expect(done(el)).toBe(
      "The invoice to Acme SL is cancelled and the bill reopened. Cancellation invoice FR/4.",
    );

    el.done = { corrective: null };
    await el.updateComplete;
    expect(done(el)).toBe("The invoice to Acme SL is cancelled and the bill reopened.");

    el.done = { corrective: "FR/4", creditedElsewhere: true };
    await el.updateComplete;
    expect(done(el)).toBe("This bill's invoice was already cancelled on another device.");
  });

  it("speaks Spanish", async () => {
    setLocale("es");
    const split = await mount({ customer: "Acme SL" });
    expect(scope(split)).toBe(
      "Esto anula la factura a Acme SL y reabre la cuenta. La cuenta reabierta, y cada cuenta nueva a la que muevas sus platos, empieza como factura completa a Acme SL.",
    );
    split.done = { corrective: "FR/4" };
    await split.updateComplete;
    expect(done(split)).toBe(
      "Se ha anulado la factura a Acme SL y se ha reabierto la cuenta. Factura de anulación FR/4.",
    );
    split.done = { corrective: null };
    await split.updateComplete;
    expect(done(split)).toBe("Se ha anulado la factura a Acme SL y se ha reabierto la cuenta.");
    split.done = { corrective: "FR/4", creditedElsewhere: true };
    await split.updateComplete;
    expect(done(split)).toBe("La factura de esta cuenta ya se anuló en otro dispositivo.");
  });

  it("a customer name holding $& is shown as typed", async () => {
    const el = await mount({
      customer: "A$&B SL",
      done: { corrective: "FR/4" },
    });

    expect(done(el)).toBe(
      "The invoice to A$&B SL is cancelled and the bill reopened. Cancellation invoice FR/4.",
    );
  });

  it("a receipt, naming no customer, keeps its own words", async () => {
    const split = await mount({ customer: null });
    expect(scope(split)).toBe(t("split.scope"));
    split.done = { corrective: "R/3" };
    await split.updateComplete;
    expect(done(split)).toBe(t("split.done"));
  });
});

describe("Reopen bill's question at phone width and with a table named", () => {
  const heading = (el: TillCancelCreditDialog) =>
    root(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!.heading;
  const stacked = (el: TillCancelCreditDialog) => actions(el).hasAttribute("stacked");

  it("stacks Keep the bill above Reopen bill at phone width", async () => {
    await page.viewport(390, 844);
    try {
      const el = await mount();
      expect(stacked(el)).toBe(true);
      const keep = root(el).querySelector("[data-cancel-credit-close]")!.getBoundingClientRect();
      const reopen = confirm(el).getBoundingClientRect();
      expect(keep.bottom).toBeLessThanOrEqual(reopen.top);
      expect(keep.width).toBe(reopen.width);
    } finally {
      await page.viewport(1280, 720);
    }
  });

  it("fills the phone's width whatever the language's words", async () => {
    await page.viewport(390, 844);
    try {
      const windowWidth = async (placeName: string) => {
        const el = await mount({ placeName });
        const dialog = root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
        const widths = [
          dialog.getBoundingClientRect().width,
          parseFloat(getComputedStyle(dialog).maxWidth),
        ];
        cleanupWidgets();
        return widths;
      };
      const [english, widest] = await windowWidth(t("find_bill.reopen_counter"));
      setLocale("es");
      const [spanish] = await windowWidth(t("find_bill.reopen_counter"));
      expect(english).toBe(widest);
      expect(spanish).toBe(widest);
    } finally {
      await page.viewport(1280, 720);
    }
  });

  it("keeps its body inside a window docked beside the order at phone width", async () => {
    await page.viewport(390, 844);
    try {
      const el = await mount({ panelInset: 120 });
      const dialog = root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
      const body = root(el).querySelector(".body")!.getBoundingClientRect();
      expect(body.right).toBeLessThanOrEqual(dialog.getBoundingClientRect().right);
    } finally {
      await page.viewport(1280, 720);
    }
  });

  it("keeps its buttons side by side above phone width", async () => {
    await page.viewport(1280, 720);
    const el = await mount();
    expect(stacked(el)).toBe(false);
  });

  it("names the table it reopens at, and keeps Reopen bill with no table named", async () => {
    const named = await mount({ placeName: "Table 2" });
    expect(heading(named)).toBe("Reopen bill at Table 2");
    cleanupWidgets();
    const plain = await mount();
    expect(heading(plain)).toBe("Reopen bill");
    setLocale("es");
    const spanish = await mount({ placeName: "Table 3" });
    expect(heading(spanish)).toBe("Reabrir cuenta en Table 3");
  });
});
