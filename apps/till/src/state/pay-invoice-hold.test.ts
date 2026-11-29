import { describe, expect, it, vi } from "vitest";
import { definitelyRefused, PayInvoiceHold } from "./pay-invoice-hold.js";
import type { BillPaying } from "./table-pay-quote.js";

describe("definitelyRefused", () => {
  it.each([
    ["a refusal code", { code: "invoice.choice_locked", status: 409 }, true],
    ["no answer", new TypeError("Failed to fetch"), false],
    ["a request limit", new DOMException("stopped", "AbortError"), false],
    ["server.internal", { code: "server.internal", status: 500 }, false],
    ["nothing", undefined, false],
  ])("reads %s as %s", (_, error, refused) => {
    expect(definitelyRefused(error)).toBe(refused);
  });
});

describe("PayInvoiceHold", () => {
  function hostOf(read: () => Promise<boolean>) {
    let open: BillPaying | null = { id: 1, busy: false } as BillPaying;
    return {
      shown: () => open,
      close: () => (open = null),
      host: {
        now: (id: number) => (open?.id === id ? open : null),
        show: (next: BillPaying) => (open = next),
        read: vi.fn(read),
      },
    };
  }

  it("lets only the latest write's end release Pay", async () => {
    const { shown, host } = hostOf(async () => true);
    const hold = new PayInvoiceHold(host);
    const first = hold.start(1);
    const second = hold.start(1);
    await hold.end(1, first, false);
    expect(shown()!.invoiceHold).toBe("writing");
    await hold.end(1, second, false);
    expect(shown()!.invoiceHold).toBeUndefined();
  });

  it("reads again after a write that may have reached the box, and says when the read fails", async () => {
    const { shown, host } = hostOf(async () => false);
    const hold = new PayInvoiceHold(host);
    await hold.end(1, hold.start(1), true);
    expect(host.read).toHaveBeenCalledOnce();
    expect(shown()!.invoiceHold).toBe("failed");
  });

  it("leaves a newer write's hold when an older read again answers", async () => {
    let answer!: (read: boolean) => void;
    const { shown, host } = hostOf(() => new Promise((yes) => (answer = yes)));
    const hold = new PayInvoiceHold(host);
    const reading = hold.reread(1);
    hold.start(1);
    answer(true);
    await reading;
    expect(shown()!.invoiceHold).toBe("writing");
  });
});
