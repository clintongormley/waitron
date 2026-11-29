import { describe, expect, it, vi } from "vitest";
import { definitelyRefused, PayInvoiceHold, withinLimit } from "./pay-invoice-hold.js";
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

/** One Pay window at a time, for bill wo-4; `read` answers each read again in turn. */
function hostOf(read: () => Promise<boolean>) {
  let open: BillPaying | null = { id: 1, billId: "wo-4", busy: false } as BillPaying;
  return {
    shown: () => open,
    close: () => (open = null),
    reopen: (hold: PayInvoiceHold, id: number, billId = "wo-4") =>
      (open = hold.opened({ id, billId, busy: false } as BillPaying)),
    host: {
      current: () => open,
      show: (next: BillPaying) => (open = next),
      read: vi.fn(read),
    },
  };
}

/** Reads again that answer when told, in any order. */
function heldReads() {
  const answers: Array<(read: boolean) => void> = [];
  return {
    read: () => new Promise<boolean>((yes) => answers.push(yes)),
    answer: (index: number, read: boolean) => answers[index]!(read),
  };
}

describe("PayInvoiceHold", () => {
  it("keeps Pay held until the last of its overlapping writes ends", async () => {
    const { shown, host } = hostOf(async () => true);
    const hold = new PayInvoiceHold(host);
    const first = hold.start(1);
    const second = hold.start(1);
    await hold.end(first, false);
    expect(shown()!.invoiceHold).toBe("writing");
    await hold.end(second, false);
    expect(shown()!.invoiceHold).toBeUndefined();
  });

  it("reads again after a write that may have reached the box, and says when the read fails", async () => {
    const { shown, host } = hostOf(async () => false);
    const hold = new PayInvoiceHold(host);
    await hold.end(hold.start(1), true);
    expect(host.read).toHaveBeenCalledOnce();
    expect(shown()!.invoiceHold).toBe("failed");
  });

  it("leaves a newer write's hold when an older read again answers", async () => {
    let answer!: (read: boolean) => void;
    const { shown, host } = hostOf(() => new Promise((yes) => (answer = yes)));
    const hold = new PayInvoiceHold(host);
    const reading = hold.reread("wo-4");
    hold.start(1);
    answer(true);
    await reading;
    expect(shown()!.invoiceHold).toBe("writing");
  });

  it("keeps reading when a refused write ends while an earlier write's read again is out", async () => {
    const reads = heldReads();
    const { shown, host } = hostOf(reads.read);
    const hold = new PayInvoiceHold(host);
    const first = hold.end(hold.start(1), true);
    await hold.end(hold.start(1), false);
    expect(shown()!.invoiceHold).toBe("reading");

    reads.answer(0, true);
    await first;
    expect(shown()!.invoiceHold).toBeUndefined();
  });

  it("lets only the latest read again settle Pay", async () => {
    const reads = heldReads();
    const { shown, host } = hostOf(reads.read);
    const hold = new PayInvoiceHold(host);
    const first = hold.end(hold.start(1), true);
    const second = hold.end(hold.start(1), true);
    reads.answer(0, true);
    await first;
    expect(shown()!.invoiceHold).toBe("reading");

    reads.answer(1, false);
    await second;
    expect(shown()!.invoiceHold).toBe("failed");
  });

  it("starts a new Pay window for the same bill failed until a read again succeeds", async () => {
    let read = false;
    const { shown, close, reopen, host } = hostOf(async () => read);
    const hold = new PayInvoiceHold(host);
    await hold.end(hold.start(1), true);
    close();
    reopen(hold, 2);
    expect(shown()!.invoiceHold).toBe("failed");

    read = true;
    await hold.reread("wo-4");
    expect(shown()!.invoiceHold).toBeUndefined();
    close();
    reopen(hold, 3);
    expect(shown()!.invoiceHold).toBeUndefined();
  });

  it("marks the bill failed when Pay closed before an unanswered write ended", async () => {
    const { shown, close, reopen, host } = hostOf(async () => true);
    const hold = new PayInvoiceHold(host);
    const turn = hold.start(1);
    close();
    await hold.end(turn, true);
    expect(host.read).not.toHaveBeenCalled();
    reopen(hold, 2);
    expect(shown()!.invoiceHold).toBe("failed");
  });

  it("holds a window opened while another window's write for its bill runs as reading, which can close, and lets it go at the write's end", async () => {
    const { shown, close, reopen, host } = hostOf(async () => true);
    const hold = new PayInvoiceHold(host);
    const turn = hold.start(1);
    close();
    reopen(hold, 2);
    expect(shown()!.invoiceHold).toBe("reading");
    await hold.end(turn, false);
    expect(shown()!.invoiceHold).toBeUndefined();
  });

  it("leaves no window reading once the read it waited for answered during a later write", async () => {
    const reads = heldReads();
    const { shown, close, reopen, host } = hostOf(reads.read);
    const hold = new PayInvoiceHold(host);
    const first = hold.end(hold.start(1), true);
    const turn = hold.start(1);
    close();
    reopen(hold, 2);
    reads.answer(0, true);
    await first;
    await hold.end(turn, false);
    expect(shown()!.invoiceHold).toBeUndefined();
  });
});

describe("PayInvoiceHold with writes on more than one bill or overlapping on one", () => {
  it("marks a bill failed when its unanswered write ends while a write on another bill runs", async () => {
    const { shown, close, reopen, host } = hostOf(async () => true);
    const hold = new PayInvoiceHold(host);
    const onX = hold.start(1);
    close();
    reopen(hold, 2, "wo-5");
    const onY = hold.start(2);
    await hold.end(onX, true);
    expect(host.read).not.toHaveBeenCalled();
    await hold.end(onY, false);
    close();

    reopen(hold, 3);
    expect(shown()!.invoiceHold).toBe("failed");
    await hold.reread("wo-4");
    expect(host.read).toHaveBeenCalledWith("wo-4");
    expect(shown()!.invoiceHold).toBeUndefined();
  });

  it("reads again when a refused write ends after an overlapping unanswered one", async () => {
    const reads = heldReads();
    const { shown, host } = hostOf(reads.read);
    const hold = new PayInvoiceHold(host);
    const first = hold.start(1);
    const second = hold.start(1);
    await hold.end(first, true);
    expect(shown()!.invoiceHold).toBe("writing");
    const ending = hold.end(second, false);
    expect(shown()!.invoiceHold).toBe("reading");
    expect(host.read).toHaveBeenCalledOnce();

    reads.answer(0, true);
    await ending;
    expect(shown()!.invoiceHold).toBeUndefined();
  });

  it("keeps Pay held while an earlier write still runs after a later one was refused", async () => {
    const { shown, host } = hostOf(async () => true);
    const hold = new PayInvoiceHold(host);
    const first = hold.start(1);
    const second = hold.start(1);
    await hold.end(second, false);
    expect(shown()!.invoiceHold).not.toBeUndefined();

    await hold.end(first, true);
    expect(host.read).toHaveBeenCalledOnce();
    expect(shown()!.invoiceHold).toBeUndefined();
  });

  it("takes a second end of the same write as nothing", async () => {
    const { host } = hostOf(async () => true);
    const hold = new PayInvoiceHold(host);
    const turn = hold.start(1);
    await hold.end(turn, true);
    await hold.end(turn, true);
    expect(host.read).toHaveBeenCalledOnce();
  });
});

describe("withinLimit", () => {
  it("answers undefined for work still unanswered at the limit, and the work's answer before it", async () => {
    expect(await withinLimit(new Promise(() => {}), 5)).toBeUndefined();
    expect(await withinLimit(Promise.resolve("read"), 5)).toBe("read");
  });
});
