import { afterEach, expect, it, vi, describe } from "vitest";
import { PaymentsApi } from "../api/payments-api.js";
import { setLocale } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { ReaderCheckDialog } from "./reader-check-dialog.js";
import "./reader-check-dialog.js";

const route = "/management-api/payments/readers/r-1/check";
const running = { state: "running", startedAt: "2026-12-26T14:00:00Z" };
const finished = { ...running, state: "finished", charge: "confirmed", refund: "confirmed" };
const idle = { state: "idle" };

const refusal = (el: ReaderCheckDialog) =>
  el.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector(".footer > [data-error]")
    ?.textContent;

async function open(request: ConstructorParameters<typeof PaymentsApi>[0]) {
  setLocale("en-GB");
  const { el } = await mountWidget<ReaderCheckDialog>("dashboard-reader-check-dialog", {
    api: new PaymentsApi(request),
    reader: { id: "r-1", name: "Bar" },
  });
  const button = (key: string) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=" + key + "]");
  const shows = (words: string) =>
    vi.waitFor(() => expect(el.shadowRoot?.textContent).toContain(words), { timeout: 3500 });
  return { el, button, shows };
}

describe("Prepare reader", () => {
  afterEach(cleanupWidgets);

  it("names the failed read and shows loading shapes on retry", async () => {
    const { el, shows } = await open(
      vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockReturnValue(new Promise(() => {})),
    );
    await shows("The reader test could not be loaded.");
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector(".read-list-shapes")).not.toBeNull(),
    );
  });

  it("only reads on open and cancel", async () => {
    const request = vi.fn().mockResolvedValue(idle);
    const { button, shows } = await open(request);
    await shows(
      "This charges €1.00 to the card you tap on Bar, then refunds it. SumUp may keep a fee.",
    );
    button("close")!.click();
    expect(request.mock.calls).toEqual([[route, "GET"]]);
  });

  it("ignores a late response from a closed window when reopened", async () => {
    let reply!: (result: typeof running) => void;
    const pending = new Promise<typeof running>((resolve) => {
      reply = resolve;
    });
    const request = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(finished);
    const first = await open(request);
    const closed = new Promise<void>((resolve) =>
      first.el.addEventListener("reader-check-close", () => resolve(), { once: true }),
    );
    first.button("close")!.click();
    await closed;
    first.el.remove();
    const second = await open(request);
    await second.shows("Bar works.");
    reply(running);
    await pending;
    await first.el.updateComplete;
    expect(first.el.shadowRoot!.textContent).not.toContain("Tap your card");
    expect(request.mock.calls).toEqual([
      [route, "GET"],
      [route, "GET"],
    ]);
  });

  it("sends one confirmation and follows the charge and refund", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(idle)
      .mockResolvedValueOnce(running)
      .mockResolvedValueOnce({ ...running, charged: true })
      .mockResolvedValue(finished);
    const { button, shows, el } = await open(request);
    await shows("Charge €1.00");
    button("charge")!.click();
    button("charge")!.click();
    await shows("Tap your card on Bar.");
    expect(el.shadowRoot!.querySelector("wt-dialog")?.getAttribute("heading")).toBe("Testing Bar");
    await shows("Refunding €1.00…");
    await shows("Bar works.");
    expect(request.mock.calls).toEqual([
      [route, "GET"],
      [route, "POST", { confirmed: true }],
      [route, "GET", undefined, { passive: true }],
      [route, "GET", undefined, { passive: true }],
    ]);
    button("again")!.click();
    await shows("Charge €1.00");
    expect(request).toHaveBeenCalledTimes(4);
  });

  it.each([
    [
      { ...finished, refund: "not_confirmed", transactionCode: "ABC123" },
      "SumUp has not confirmed the refund.",
      ["€1.00", "ABC123"],
    ],
    [{ ...finished, refund: "not_confirmed" }, "SumUp has not confirmed the refund.", ["€1.00"]],
    [
      { ...finished, charge: "not_confirmed", refund: "not_attempted" },
      "If it went through, it has not been refunded.",
      [],
    ],
    [{ ...finished, charge: "refused", refund: "not_attempted" }, "Nothing was charged.", []],
    [
      { ...finished, charge: "refused", refund: "not_attempted", cause: "unreachable" },
      "SumUp could not be reached.",
      [],
    ],
    [finished, "Bar works.", ["€1.00", "€1.00"]],
  ] as const)("reopens %s without another charge", async (result, words, values) => {
    const request = vi.fn().mockResolvedValue(result);
    const { el, shows, button } = await open(request);
    await shows(words);
    if ("transactionCode" in result)
      expect(el.shadowRoot!.textContent).toContain("SumUp transaction");
    if (result.charge === "refused")
      expect(el.shadowRoot!.querySelector("dashboard-status-dot")?.getAttribute("tone")).toBe(
        "danger",
      );
    expect(button("again")!.getAttribute("variant")).toBe(
      result.charge === "refused" ? "primary" : "secondary",
    );
    const rows = [...el.shadowRoot!.querySelectorAll("dd")].map((row) => row.textContent?.trim());
    expect(rows.slice(0, -1)).toEqual(values);
    expect(rows.at(-1)).toBeTruthy();
    expect(request.mock.calls).toEqual([[route, "GET"]]);
  });

  it.each(["connection.failed", "server.internal"])(
    "reads after %s and retries only the read",
    async (code) => {
      const request = vi
        .fn()
        .mockResolvedValueOnce(idle)
        .mockRejectedValueOnce({ code })
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(finished);
      const { el, shows, button } = await open(request);
      await shows("Charge €1.00");
      button("charge")!.click();
      await shows("Try again");
      el.shadowRoot!.querySelector<HTMLElement>(".first-read-notice wt-button")!.click();
      await shows("Bar works.");
      expect(request.mock.calls.map((call) => call[1])).toEqual(["GET", "POST", "GET", "GET"]);
    },
  );

  it("keeps keyboard focus in the window across steps", async () => {
    const request = vi.fn().mockResolvedValueOnce(finished).mockResolvedValue(running);
    const { button, shows, el } = await open(request);
    await shows("Bar works.");
    button("again")!.focus();
    button("again")!.click();
    await shows("Charge €1.00");
    expect(el.shadowRoot!.activeElement).toBe(button("close"));
    button("charge")!.focus();
    button("charge")!.click();
    await shows("Tap your card on Bar.");
    expect(el.shadowRoot!.activeElement).toBe(button("close"));
  });

  it.each([idle, finished])(
    "refuses a lost request when the old %s answer is unchanged",
    async (old) => {
      const request = vi
        .fn()
        .mockResolvedValueOnce(old)
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(old);
      const { button, shows, el } = await open(request);
      if (old.state === "finished") {
        await shows("Bar works.");
        button("again")!.click();
      }
      await shows("Charge €1.00");
      button("charge")!.click();
      await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(3));
      await el.updateComplete;
      expect(refusal(el)).toContain("Request unsuccessful, please try again.");
      expect(el.shadowRoot!.textContent).not.toContain("Bar works.");
    },
  );

  it.each([
    [true, "SumUp has not confirmed the refund."],
    [false, "SumUp has not confirmed the €1.00 charge."],
  ] as const)(
    "keeps the last known charge state after a restart, charged=%s",
    async (charged, words) => {
      const request = vi
        .fn()
        .mockResolvedValueOnce({ ...running, charged })
        .mockResolvedValue(idle);
      const { el, button } = await open(request);
      await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2), { timeout: 2500 });
      await el.updateComplete;
      expect(el.shadowRoot!.textContent).toContain(words);
      expect(button("charge")).toBeNull();
      expect(button("again")).not.toBeNull();
    },
  );

  it("follows a running test after a dropped read", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(running)
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue(finished);
    const { shows } = await open(request);
    await shows("Try again");
    await shows("Bar works.");
    expect(request.mock.calls.map((call) => call[1])).toEqual(["GET", "GET", "GET"]);
  });

  it("shows a refusal without posting again", async () => {
    const code = "reader.payment_in_progress";
    const request = vi
      .fn()
      .mockResolvedValueOnce(idle)
      .mockRejectedValueOnce({ code, status: 409 });
    const { button, shows, el } = await open(request);
    await shows("Charge €1.00");
    button("charge")!.click();
    await vi.waitFor(() => expect(refusal(el)).toContain(codeMessage(code)));
    expect(request).toHaveBeenCalledTimes(2);
  });
});
