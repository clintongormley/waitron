import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decimal, formatMoney } from "@waitron/shared";
import { DraftStore } from "../state/draft-sync.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import type { TillTenderPay } from "../widgets/tender-pay.js";
import { beer, mount, resized } from "./till-table-order-screen.test-helpers.js";
import {
  storedDish,
  storedExtra,
  storedServed,
} from "./till-table-order-screen.sent-fallback.test-helpers.js";
import { footerBill, mountFooter } from "./till-table-order-screen.panel-footer.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const stored = [storedDish, storedExtra, storedServed];
const fresh = {
  product: beer,
  quantity: "2",
  extras: [{ listId: "extras", productId: "sauce", name: "Sauce", quantity: 1, price: "0.25" }],
};

it.each(["en", "es"] as const)(
  "shows the stored amount plus fresh unsent dishes and extras (%s)",
  async (locale) => {
    setLocale(locale);
    const draft = new DraftStore();
    draft.appendLines([fresh]);
    const { el } = await mount({ lines: stored, draftStore: draft });
    el.style.width = "1280px";
    await resized(el);
    const total = el.shadowRoot!.querySelector<HTMLElement>("[data-order-total]");
    expect(total, "the panel has a total without opening the drawer").not.toBeNull();
    expect(total!.checkVisibility()).toBe(true);
    expect(total!.textContent!.trim()).toBe(formatMoney(decimal("16.50"), locale));
    draft.clear();
    await el.updateComplete;
    expect(total!.textContent!.trim()).toBe(formatMoney(decimal("10.00"), locale));
    el.lines = [storedServed];
    await el.updateComplete;
    expect(total!.textContent!.trim()).toBe(formatMoney(decimal("2.00"), locale));
  },
);

it("includes a colleague's saved fresh food including extras", async () => {
  const draft = new DraftStore();
  draft.lockEdits();
  const { el } = await mount({
    lines: stored,
    draftStore: draft,
    otherDrafts: [
      { id: "other", revision: 2, ownerName: "Ana", takenFromYou: false, lines: [fresh] },
    ],
  });
  const total = el.shadowRoot!.querySelector("[data-order-total]");
  expect(total).not.toBeNull();
  expect(total!.textContent!.trim()).toBe("€16.50");
  el.otherDrafts = [];
  await el.updateComplete;
  expect(total!.textContent!.trim()).toBe("€10.00");
});

it("shows an empty bill's zero total and its first unsent estimate", async () => {
  const draft = new DraftStore();
  const { el } = await mount({ draftStore: draft });
  const total = el.shadowRoot!.querySelector("[data-order-total]");
  expect(total).not.toBeNull();
  expect(total!.textContent!.trim()).toBe("€0.00");
  draft.appendLines([fresh]);
  await el.updateComplete;
  expect(total!.textContent!.trim()).toBe("€6.50");
});

it("keeps the separate local recovery candidate out of the displayed bill amount", async () => {
  const { el } = await mount({
    lines: stored,
    retainedDraft: {
      personId: "me",
      partyId: "party",
      billId: "wo-4",
      base: { billId: "wo-4", editorVersion: 2, draftId: "draft", draftRevision: 3 },
      localGeneration: 4,
      lines: [fresh],
    },
  });
  const total = el.shadowRoot!.querySelector("[data-order-total]");
  expect(total).not.toBeNull();
  expect(total!.textContent!.trim()).toBe("€10.00");
  expect(el.shadowRoot!.querySelectorAll("[data-candidate-line]")).toHaveLength(1);
});

describe("an open bill's total is the box's figure", () => {
  it("shows the bill's total when it was read at the lines' revision", async () => {
    const { el } = await mountFooter({ revision: 7, bills: [{ ...footerBill, total: "8.00" }] });
    const total = el.shadowRoot!.querySelector("[data-order-total]");
    expect(total!.textContent!.trim()).toBe("€8.00");
  });

  it("shows the lines' sum while the bill was read at another revision", async () => {
    const { el } = await mountFooter({ revision: 6, bills: [{ ...footerBill, total: "8.00" }] });
    const total = el.shadowRoot!.querySelector("[data-order-total]");
    expect(total!.textContent!.trim()).toBe("€10.00");
  });

  it("follows a bills read that lands after the lines read", async () => {
    const { el } = await mountFooter({ revision: 7, bills: [] });
    const total = el.shadowRoot!.querySelector("[data-order-total]");
    expect(total!.textContent!.trim()).toBe("€10.00");
    el.bills = [{ ...footerBill, total: "8.00" }];
    await el.updateComplete;
    expect(total!.textContent!.trim()).toBe("€8.00");
  });

  const zeroBill = { ...footerBill, total: "0.00", outstanding: "0.00" };
  const tenderOf = (el: HTMLElement) =>
    el.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay");

  it("charges the box's zero in the embedded tender", async () => {
    const { el } = await mountFooter({ revision: 7, bills: [zeroBill] });
    expect(tenderOf(el)!.store.total).toBe("0.00");
  });

  it("offers the Pay sheet, not a tender charging the lines, while a zero bill's revision differs", async () => {
    const { el } = await mountFooter({ revision: 8, bills: [zeroBill] });
    expect(tenderOf(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();
    el.revision = 7;
    await el.updateComplete;
    expect(tenderOf(el)!.store.total).toBe("0.00");
  });

  it("keeps the tender's guest count through a bills read that changes nothing it charges", async () => {
    const { el } = await mountFooter({ revision: 7, bills: [zeroBill] });
    const guests = () =>
      tenderOf(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
        '[name="guests"]',
      )!;
    await guests().updateComplete;
    expect(guests().value).toBe("3");
    guests().shadowRoot!.querySelector<HTMLElement>('button[data-step="1"]')!.click();
    await tenderOf(el)!.updateComplete;
    expect(guests().value).toBe("4");
    el.bills = [{ ...zeroBill }];
    await el.updateComplete;
    await tenderOf(el)!.updateComplete;
    expect(guests().value).toBe("4");
    el.lines = [...el.lines];
    await el.updateComplete;
    await tenderOf(el)!.updateComplete;
    expect(guests().value, "a lines read starts the tender again, as it always has").toBe("3");
  });
});
