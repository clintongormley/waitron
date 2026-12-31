import "./refund-waiting.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget, PHONE_FONT, usePhoneFont } from "./test-helpers.js";
import type { TillRefundWaiting } from "./refund-waiting.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const refund = {
  id: "refund-2",
  state: "pending",
  appliedAmount: "8.00",
  tipAmount: "0.50",
  provider: "sumup",
  sentAt: "2026-12-30T21:14:00Z",
  lastLookupAt: "2026-12-30T21:15:00Z",
  lastLookupAnswer: "none",
} as const;

async function show(change: Partial<TillRefundWaiting["refund"]> = {}) {
  const count = vi.fn(),
    check = vi.fn();
  const { el } = await mountWidget<TillRefundWaiting>("till-refund-waiting", {
    refund: { ...refund, ...change },
    count,
    check,
  });
  const button = (label: string) =>
    [...el.shadowRoot!.querySelectorAll("wt-button")].find((b) => b.textContent.trim() === label);
  return { el, count, check, button };
}

it.each(["en", "es"])("fills the phone notice with the refund choices in %s", async (locale) => {
  try {
    setLocale(locale);
    await usePhoneFont();
    const { el } = await show();
    el.style.width = "350px";
    await document.fonts.ready;
    expect(getComputedStyle(el.shadowRoot!.querySelector("wt-button")!).fontFamily).toBe(
      PHONE_FONT,
    );
    const [check, count] = [...el.shadowRoot!.querySelectorAll("wt-button")].map((button) =>
      button.getBoundingClientRect(),
    );
    const row = el.shadowRoot!.querySelector(".ask-actions")!.getBoundingClientRect();
    expect(check!.left).toBe(row.left);
    expect(count!.right).toBe(row.right);
    if (locale === "es") {
      expect(count!.top).toBeGreaterThan(check!.bottom);
      expect(count!.left).toBe(row.left);
      expect(check!.right).toBe(row.right);
    } else expect(count!.top).toBe(check!.top);
  } finally {
    setLocale("en");
  }
});

it("warns about the full amount twice before recording the named refund, and Cancel leaves it alone", async () => {
  const { el, count, button } = await show();
  expect(el.shadowRoot?.textContent ?? "").toContain("SumUp does not show the refund yet.");
  button("Count as not refunded")!.click();
  await el.updateComplete;
  const sheet = el.shadowRoot!.querySelector("wt-step-sheet")!;
  expect(sheet.ariaLabel).toBe("Count €8.50 as not refunded?");
  expect(sheet.textContent).toContain("the guest gets €8.50 twice.");
  button("Cancel")!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-step-sheet")).toBeNull();
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(button("Count as not refunded"));
  expect(count).not.toHaveBeenCalled();
  button("Count as not refunded")!.click();
  await el.updateComplete;
  const confirm = el.shadowRoot!.querySelector("wt-form-actions wt-button[variant=primary]")!;
  (confirm as HTMLElement).click();
  (confirm as HTMLElement).click();
  expect(count).toHaveBeenCalledExactlyOnceWith("refund-2", undefined);
});

it.each([
  ["pending", "SumUp is still making the refund."],
  ["ambiguous", "SumUp did not say whether the refund was made."],
] as const)("allows only a fresh check for %s", async (lastLookupAnswer, title) => {
  const { el, check, button } = await show({ lastLookupAnswer });
  expect(el.shadowRoot?.textContent ?? "").toContain(title);
  expect(button("Count as not refunded")).toBeUndefined();
  button("Check again")!.click();
  button("Check again")!.click();
  expect(check).toHaveBeenCalledExactlyOnceWith("refund-2");
});

it("updates the live answer in View payments even when SumUp repeats it in the same minute", async () => {
  const { el, button } = await show({ lastLookupAnswer: "pending" });
  el.inHistory = true;
  await el.updateComplete;
  const region = el.shadowRoot!.querySelector("[role=status]")!;
  const again = button("Check again")!;
  again.focus();
  for (let attempt = 0; attempt < 2; attempt++) {
    const replies: string[] = [];
    const observer = new MutationObserver((changes) => {
      for (const change of changes)
        for (const node of change.addedNodes) replies.push(node.textContent ?? "");
    });
    observer.observe(region, { childList: true, subtree: true });
    try {
      again.click();
      await expect.poll(() => replies.join("")).toContain("SumUp is still making the refund.");
      expect(el.shadowRoot!.activeElement).toBe(again);
    } finally {
      observer.disconnect();
    }
  }
});

it("reports an unanswered check, permits retry and shows the new answer", async () => {
  const { el, check, button } = await show({ lastLookupAnswer: "unreachable" });
  expect(el.shadowRoot?.textContent ?? "").toContain("SumUp cannot be reached.");
  expect(el.shadowRoot!.textContent).toContain("Last tried");
  check.mockRejectedValueOnce(new Error("offline"));
  button("Check again")!.click();
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("The box did not answer"));
  el.refund = refund;
  await el.updateComplete;
  button("Check again")!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain("SumUp still does not show the refund."),
  );
  expect(el.shadowRoot!.textContent).not.toContain("The box did not answer");
});

it("asks for approval before submitting a count without the refund right", async () => {
  const { el, count, button } = await show();
  el.approval = { authorizers: [], error: null };
  await el.updateComplete;
  expect(button("Count as not refunded")).toBeDefined();
  button("Count as not refunded")!.click();
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("wt-form-actions wt-button[variant=primary]")!.click();
  await el.updateComplete;
  expect(count).not.toHaveBeenCalled();
  expect(el.shadowRoot!.textContent).toContain("Refund of €8.50 · Count as not refunded");
  const proof = { personId: "manager", pin: "1234" };
  el.shadowRoot!.querySelector("till-supervisor-override-dialog")!.dispatchEvent(
    new CustomEvent("override-confirm", { bubbles: true, detail: proof }),
  );
  expect(count).toHaveBeenCalledExactlyOnceWith("refund-2", proof);
});

it("closes confirmation when a fresh answer rules out counting, even if the answer later changes back", async () => {
  const { el, button } = await show();
  button("Count as not refunded")!.click();
  await el.updateComplete;
  el.refund = { ...refund, lastLookupAnswer: "ambiguous" };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-step-sheet")).toBeNull();
  el.refund = refund;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-step-sheet")).toBeNull();
});

it("shows a refused PIN to the approver inside the sheet", async () => {
  const { el, button, count } = await show();
  el.approval = { authorizers: [], error: null };
  count.mockRejectedValueOnce({ code: "pin.invalid" });
  button("Count as not refunded")!.click();
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("wt-form-actions wt-button[variant=primary]")!.click();
  await el.updateComplete;
  const pin = el.shadowRoot!.querySelector("till-supervisor-override-dialog")!;
  pin.dispatchEvent(
    new CustomEvent("override-confirm", {
      bubbles: true,
      detail: { personId: "manager", pin: "0000" },
    }),
  );
  await vi.waitFor(() =>
    expect(pin.error).toMatchObject({ code: "pin.invalid", personId: "manager" }),
  );
});

it("uses the full-size refund heading and keeps focus off the confirm button", async () => {
  const { el, button } = await show();
  button("Count as not refunded")!.click();
  await el.updateComplete;
  const sheet = el.shadowRoot!.querySelector("wt-step-sheet")!;
  expect(sheet.querySelector("h2[slot=heading]")?.textContent).toBe("Count €8.50 as not refunded?");
  expect(sheet.focusSheet).toBe(true);
});

it("does not apply an open decision to a different refund on the same bill", async () => {
  const { el, button } = await show();
  button("Count as not refunded")!.click();
  await el.updateComplete;
  el.refund = { ...refund, id: "refund-3" };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-step-sheet")).toBeNull();
});

it("reports a disconnected provider without inventing a last attempt", async () => {
  const { el, button } = await show({ lastLookupAt: undefined, lastLookupAnswer: undefined });
  expect(el.shadowRoot!.textContent).toContain("SumUp cannot be reached.");
  expect(el.shadowRoot!.textContent).toContain("The refund may have gone through.");
  expect(el.shadowRoot!.textContent).not.toContain("Last tried");
  expect(button("Count as not refunded")).toBeDefined();
});

it("check names the box's refusal instead of claiming the answer was lost", async () => {
  const { el, check, button } = await show();
  check.mockRejectedValueOnce({ code: "clock.unconfirmed" });
  button("Check again")!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain("waiting for its time to be confirmed"),
  );
});
it("says the approval list failed before Count was sent", async () => {
  const { el, count, button } = await show();
  el.askApproval = vi.fn().mockRejectedValue(new Error());
  button("Count as not refunded")!.click();
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("wt-form-actions wt-button[variant=primary]")!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain("Could not read who can approve this."),
  );
  expect(count).not.toHaveBeenCalled();
});
it("shows a lost approved count as uncertain", async () => {
  const { el, count, button } = await show();
  el.approval = { authorizers: [], error: null };
  count.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  button("Count as not refunded")!.click();
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("wt-form-actions wt-button[variant=primary]")!.click();
  await el.updateComplete;
  el.shadowRoot!.querySelector("till-supervisor-override-dialog")!.dispatchEvent(
    new CustomEvent("override-confirm", {
      bubbles: true,
      detail: { personId: "manager", pin: "1234" },
    }),
  );
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain("the change may have been saved"),
  );
});
it("does not claim SumUp is offline during an unanswered lookup", async () => {
  const { el } = await show();
  const previous = el.shadowRoot!.querySelector('[role="status"]')!.textContent;
  el.refund = { ...refund, lastLookupAnswer: null, lastLookupAt: "2026-12-30T21:16:00Z" };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector('[role="status"]')!.textContent).toBe(previous);
  expect(el.shadowRoot!.textContent).not.toContain("cannot be reached");
  expect(el.shadowRoot!.textContent).toContain("Check again");
  el.refund = { ...el.refund, id: "another" };
  await el.updateComplete;
  const fresh = el.shadowRoot!.querySelector('[role="status"]')?.textContent;
  expect(fresh).toContain("Checking…");
  expect(fresh).toContain("Check again");
  expect(fresh).not.toContain("Last checked");
  expect(fresh).not.toContain("Count as not refunded");
});

it("keeps an earlier check's date and time together on a narrow phone", async () => {
  const { el } = await show({ lastLookupAt: "2020-12-01T10:02:00Z" });
  el.timeZone = "Europe/Madrid";
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).toContain("\u00a011:02");
});

it("pairs the check time with its label", async () => {
  const { el } = await show();
  expect(el.shadowRoot!.textContent).toContain("Last checked\u00a0");
});

it("asks the PIN step before dismissing it", async () => {
  const { el, button } = await show();
  el.approval = { authorizers: [], error: null };
  button("Count as not refunded")!.click();
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("wt-form-actions wt-button[variant=primary]")!.click();
  await el.updateComplete;
  const pin = el.shadowRoot!.querySelector("till-supervisor-override-dialog")!;
  const leave = vi.spyOn(pin, "requestLeave").mockImplementation(() => {});
  el.shadowRoot!.querySelector("wt-step-sheet")!.dispatchEvent(
    new CustomEvent("wt-step-sheet-dismiss", { detail: { reason: "escape" } }),
  );
  await el.updateComplete;
  expect(leave).toHaveBeenCalledWith("escape", expect.any(Function));
  expect(pin.isConnected).toBe(true);
});
