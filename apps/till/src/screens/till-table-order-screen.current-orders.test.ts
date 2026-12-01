import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { userEvent } from "vitest/browser";
import {
  chooseSentServing,
  openSentDish,
  openSentMore,
  sentPanelFor,
} from "./till-table-order-screen.sent.test-helpers.js";
import { DraftStore } from "../state/draft-sync.js";
import { storedDish } from "./till-table-order-screen.sent-fallback.test-helpers.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import type { PartyBill } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { mount, resized } from "./till-table-order-screen.test-helpers.js";
import {
  croquettes,
  current,
  currentGroup,
  fired,
  fish,
  flan,
  groups,
  heldAt,
  laterHeldAt,
  now,
  orderGroup,
  row,
  salad,
  snoozed,
  steak,
  cake,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { openPartyMenu } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import {
  openSentRow,
  sentRowButton,
  sentServeButton,
  serveSentRow,
} from "../../test/open-sent-row.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

function bill(workingOrderId: string, status: PartyBill["status"]): PartyBill {
  return {
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    workingOrderId,
    revision: 0,
    invoiceType: "F2",
    recipient: null,
    partyId: "v1",
    label: null,
    billNumber: status === "abandoned" ? null : 1,
    billName: null,
    status,
    total: "10.00",
    outstanding: status === "open" ? "10.00" : "0.00",
    hasPayments: false,
    receiptAvailable: status === "settled",
  };
}

async function mountCurrent(over: Partial<TillTableOrderScreen> = {}) {
  return mount({ groups, currentOrders: current(), now, ...over });
}

async function mountSent(over: Partial<TillTableOrderScreen> & {} = {}) {
  const mounted = await mount({ groups, currentOrders: current(), now, ...over });
  await sentPanelFor(mounted.el);
  return mounted;
}

const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
/** Like `text`, but keeps the non-breaking spaces a time phrase holds. */
const words = (node: Element) => node.textContent!.replace(/[ \t\n\r]+/g, " ").trim();
const q = (el: TillTableOrderScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement & { disabled?: boolean }>(selector);
const all = (el: TillTableOrderScreen, selector: string) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>(selector),
];
const sq = (el: TillTableOrderScreen, selector: string) =>
  el
    .shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!
    .shadowRoot!.querySelector<HTMLElement & { disabled?: boolean }>(selector);
async function closeSentDish(el: TillTableOrderScreen) {
  const dialog = q(el, "[data-sent-line-dialog]")!;
  const closed = new Promise<void>((resolve) =>
    dialog.addEventListener("wt-close", () => resolve(), { once: true }),
  );
  await userEvent.click(q(el, "[data-sent-line-close]")!);
  await closed;
  await el.updateComplete;
}

/** Another bill's dish as its row reads it: quantity, then name. */
function companionWords(el: TillTableOrderScreen, lineId: string) {
  const row = sq(el, `[data-companion="${lineId}"]`)!;
  return `${text(row.querySelector(".row-qty")!)} ${text(row.querySelector(".row-name")!)}`;
}

function capture(el: TillTableOrderScreen, type: string): CustomEvent[] {
  const events: CustomEvent[] = [];
  el.addEventListener(type, (event) => events.push(event as CustomEvent));
  return events;
}

describe("Current orders and Sent service", () => {
  it("shows a table round as waiting for payment until it is sent", async () => {
    const waiting = row("l-waiting", "Bravas", "1.000", {
      released: false,
      firedAt: null,
      kitchen: null,
    });
    const snapshot = { ...current(), groups: [], ungrouped: [waiting] };
    const { el } = await mountSent({ tablePayFirst: true, currentOrders: snapshot });
    expect(text(sq(el, "[data-section-title]")!)).toContain("Waiting for payment");
    expect(text(sq(el, "[data-sent-panel] > h2")!)).toBe("Saved dishes");
    const waitingSection = sq(el, "[data-section-title]")!.closest("section")!;
    expect(text(waitingSection)).toContain("Bravas");
    expect.soft(text(waitingSection)).not.toContain(t("table.group_held"));
    expect.soft(waitingSection.querySelector("[data-serve-all]")).toBeNull();

    el.currentOrders = { ...snapshot, ungrouped: [row("l-waiting", "Bravas", "1.000")] };
    await el.updateComplete;
    await sentPanelFor(el);
    expect(text(sq(el, "[data-section-title]")!)).not.toContain("Waiting for payment");
    expect(sq(el, "[data-serve-all]")).not.toBeNull();
    expect(text(sq(el, "[data-sent-panel] > h2")!)).toBe(t("table.sent_title"));
  });

  it("keeps held groups in sequence and separates this bill's fired and served rows", async () => {
    const { el } = await mountSent();
    const panel = await sentPanelFor(el);
    expect(text(sq(el, "[data-sent-panel] > h2")!)).toBe(t("table.sent_title"));
    const shown = [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-held-group]")];
    expect(shown.map((group) => group.dataset.heldGroup)).toEqual(["g3", "g4"]);
    expect(
      shown.map((group) =>
        [...group.querySelectorAll<HTMLElement>("[data-held-line]")].map(
          (line) => line.dataset.heldLine,
        ),
      ),
    ).toEqual([["l-flan"], ["l-tarta"]]);
    expect(
      [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-sent-section]")].map((section) => [
        section.dataset.sentSection,
        [...section.querySelectorAll<HTMLElement>("[data-fired-line]")].map(
          (line) => line.dataset.firedLine,
        ),
      ]),
    ).toEqual([
      ["g1", ["l-beer", "l-bravas", "l-croq"]],
      ["g2", ["l-fish", "l-steak"]],
      ["g3", []],
      ["g4", []],
      ["", ["l-coffee"]],
    ]);
    expect(
      [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-served-line]")].map(
        (line) => line.dataset.servedLine,
      ),
    ).toEqual(["l-salad"]);
    expect(text(sq(el, '[data-fired-line="l-croq"] .row-more')!)).toBe(
      t("table.row_served_of").replace("{served}", "2").replace("{quantity}", "4"),
    );
    expect(text(sq(el, '[data-sent-section="g4"] [data-section-title]')!)).toContain(
      t("table.group_held"),
    );
    expect(sq(el, '[data-held-line="l-tarta"] .row-more')).toBeNull();
    expect(panel.shadowRoot!.querySelector("[data-group-summary]")).toBeNull();
    expect(panel.shadowRoot!.querySelector('[data-fired-line="l-pulpo"]')).toBeNull();
    el.orderId = "wo-check";
    await el.updateComplete;
    await sentPanelFor(el);
    expect(sq(el, '[data-fired-line="l-pulpo"]')).not.toBeNull();
    expect(sq(el, '[data-fired-line="l-croq"]')).toBeNull();
  });

  describe("the sent dish window says when its group was sent and by whom", () => {
    const clock = (iso: string) =>
      new Intl.DateTimeFormat(currentLocale(), {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(iso));
    const sentOf = async (el: TillTableOrderScreen) => {
      const facts: (string | null)[] = [];
      for (const [lineId, kind] of [
        ["l-beer", "fired"],
        ["l-fish", "fired"],
        ["l-flan", "held"],
        ["l-tarta", "held"],
      ] as const) {
        await openSentDish(el, lineId, kind);
        const fact = q(el, "[data-sent-line-origin]");
        facts.push(fact === null ? null : text(fact));
        await closeSentDish(el);
      }
      return facts;
    };
    // Group 1's sent time differs from its fired time, so showing the one for the other fails.
    const sentBeforeFired = "2026-09-28T19:45:00.000Z";
    const mountSent = () =>
      mount({
        groups,
        now,
        currentOrders: current({
          groups: current().groups.map((group) =>
            group.id === "g1" ? { ...group, sentAt: sentBeforeFired } : group,
          ),
        }),
      });

    it("in English: fired groups say Sent, held ones Held, and a sender with no name is left out", async () => {
      const { el } = await mountSent();
      expect(await sentOf(el)).toEqual([
        `Sent ${clock(sentBeforeFired)} by Luis`,
        `Sent ${clock(fired)}`,
        `Held ${clock(heldAt)} by Ana`,
        `Held ${clock(laterHeldAt)}`,
      ]);
    });

    it("in Spanish", async () => {
      setLocale("es");
      const { el } = await mountSent();
      expect(await sentOf(el)).toEqual([
        `Enviado a las ${clock(sentBeforeFired)} por Luis`,
        `Enviado a las ${clock(fired)}`,
        `En espera desde las ${clock(heldAt)}, por Ana`,
        `En espera desde las ${clock(laterHeldAt)}`,
      ]);
    });
  });

  it("says of each row only what was recorded, and how much of a partly served one is served", async () => {
    const { el } = await mountSent();
    const state = async (lineId: string, kind: "fired" | "served" = "fired") => {
      await openSentDish(el, lineId, kind);
      return words(q(el, "[data-sent-line-status]")!);
    };
    const ago = t("table.group_fired_ago").replace("{n}", "25");
    expect(await state("l-croq")).toBe(ago);
    expect(q(el, "[data-sent-line-served]")?.textContent?.trim() ?? null).toBe(
      t("table.row_served_of").replace("{served}", "2").replace("{quantity}", "4"),
    );
    await closeSentDish(el);
    for (const [id, kind, wanted] of [
      ["l-salad", "served", t("table.row_served")],
      ["l-beer", "fired", t("table.group_ready")],
      ["l-bravas", "fired", t("table.group_ready")],
      ["l-fish", "fired", t("table.row_preparing")],
      ["l-steak", "fired", ""],
    ] as const) {
      expect(await state(id, kind)).toBe(wanted);
      if (id === "l-salad" || id === "l-beer") expect(q(el, "[data-sent-line-served]")).toBeNull();
      await closeSentDish(el);
    }
    el.orderId = "wo-check";
    await el.updateComplete;
    expect(await state("l-pulpo")).toBe(ago);
    expect(text(q(el, "[data-sent-line-dialog]")!)).not.toContain(t("table.group_ready"));
  });

  it("shows a dish's extras and note with it, and a held row offers no Mark served", async () => {
    const { el } = await mountSent({
      currentOrders: current({
        groups: [currentGroup("g3", 3, "held", [{ ...flan, note: "no sugar" }])],
      }),
    });
    const flanPanel = await sentPanelFor(el);
    const flanRow = sq(el, '[data-held-line="l-flan"]')!;
    expect(text(flanRow.querySelector(".row-qty")!)).toBe("2");
    expect(text(flanRow.querySelector(".row-name")!)).toBe("Flan");
    expect(text(flanRow)).toContain("Cream ×2");
    expect(text(flanRow)).toContain("no sugar");
    expect(await openSentRow(flanPanel, "l-flan", "held")).toBe(flanRow);
    expect(flanRow.querySelector("[data-sent-serve]")).toBeNull();
    expect(sq(el, '[data-sent-row="l-cream"]')).toBeNull();
    await openSentDish(el, "l-flan", "held");
    expect(q(el, "[data-sent-line-serve]")).toBeNull();
    await openSentMore(el);
    expect(q(el, "[data-sent-line-fire]")).not.toBeNull();
    expect(q(el, "[data-move-line]")).toBeNull();
    expect(q(el, "[data-split-group-line]")).toBeNull();
  });

  it("offers Mark served on a dish and not on its extras, which are served with it", async () => {
    const burger = row("l-burger", "Burger", "1.000", {
      netAmount: "4.00",
      extras: [
        {
          lineId: "l-bacon",
          name: "Bacon",
          quantity: "2.000",
          netAmount: "2.00",
          unitPriceGross: "1.00",
          priceQuantity: "1.000",
        },
      ],
    });
    const { el } = await mountSent({
      currentOrders: current({ groups: [currentGroup("g1", 1, "fired", [burger])], ungrouped: [] }),
    });
    const panel = await sentPanelFor(el);
    expect(
      [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-sent-row]")].map(
        (button) => button.dataset.sentRow,
      ),
    ).toEqual(["l-burger"]);
    expect(sq(el, '[data-fired-line="l-bacon"]')).toBeNull();
    expect(text(sq(el, '[data-fired-line="l-burger"]')!)).toContain("Bacon ×2");
    const serves = capture(el, "serve-lines");
    await serveSentRow(panel, "l-burger", "one");
    expect(serves.map((event) => event.detail)).toEqual([
      { items: [{ lineId: "l-burger", quantity: "1" }] },
    ]);
  });

  it("marks a row of one served at once, naming the dish on the control", async () => {
    const { el } = await mountSent();
    const serves = capture(el, "serve-lines");
    await openSentDish(el, "l-beer");
    const serve = q(el, "[data-sent-line-serve]")!;
    expect(serve.getAttribute("aria-label")).toBe(`${t("table.serve")} · Beer`);
    serve.click();
    expect(serves.map((event) => [event.detail, event.bubbles, event.composed])).toEqual([
      [{ items: [{ lineId: "l-beer", quantity: "1" }] }, true, true],
    ]);
    expect(q(el, "[data-serve-dialog]")!.hasAttribute("open")).toBe(false);
  });

  it("asks how many of a row of more than one to mark served, from one to what is left, and sends that many", async () => {
    const whole = row("l-croq", "Croquetas", "4.000");
    const { el } = await mountSent({
      currentOrders: current({ groups: [currentGroup("g1", 1, "fired", [whole])] }),
    });
    const serves = capture(el, "serve-lines");
    await chooseSentServing(el, "l-croq");
    await el.updateComplete;
    expect(serves).toEqual([]);
    const dialog = q(el, "[data-serve-dialog]")!;
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(text(dialog)).toContain("Croquetas ×4");
    const count = () => text(q(el, "[data-serve-count]")!);
    expect(count()).toBe("4");
    expect(q(el, "[data-serve-inc]")!.disabled).toBe(true);
    q(el, "[data-serve-dec]")!.click();
    await el.updateComplete;
    q(el, "[data-serve-dec]")!.click();
    await el.updateComplete;
    expect(count()).toBe("2");
    q(el, "[data-serve-inc]")!.click();
    await el.updateComplete;
    q(el, "[data-serve-dec]")!.click();
    await el.updateComplete;
    expect(text(q(el, "[data-serve-confirm]")!)).toBe(t("table.serve_n").replace("{n}", "2"));
    q(el, "[data-serve-confirm]")!.click();
    await el.updateComplete;
    expect(serves.map((event) => event.detail)).toEqual([
      { items: [{ lineId: "l-croq", quantity: "2" }] },
    ]);
    expect(dialog.hasAttribute("open")).toBe(false);
  });

  it("marks a millilitre line served in full without asking for a count", async () => {
    const measured = row("l-juice", "Juice", "250.000", {
      countsWholePortions: false,
      unitPrecision: 0,
    });
    const { el } = await mountSent({
      currentOrders: current({ groups: [currentGroup("g1", 1, "fired", [measured])] }),
    });
    const serves = capture(el, "serve-lines");
    await chooseSentServing(el, "l-juice");
    expect(serves.map((event) => event.detail)).toEqual([
      { items: [{ lineId: "l-juice", quantity: "250" }] },
    ]);
    expect(q(el, "[data-serve-dialog]")!.hasAttribute("open")).toBe(false);
  });

  it("offers what is left of a partly served row, and never less than one", async () => {
    const { el } = await mountSent();
    const serves = capture(el, "serve-lines");
    await chooseSentServing(el, "l-croq");
    await el.updateComplete;
    expect(text(q(el, "[data-serve-dialog]")!)).toContain(
      t("table.row_served_of").replace("{served}", "2").replace("{quantity}", "4"),
    );
    expect(text(q(el, "[data-serve-count]")!)).toBe("2");
    q(el, "[data-serve-dec]")!.click();
    await el.updateComplete;
    expect(q(el, "[data-serve-dec]")!.disabled).toBe(true);
    expect(text(q(el, "[data-serve-confirm]")!)).toBe(t("table.serve_n_one"));
    q(el, "[data-serve-dismiss]")!.click();
    await el.updateComplete;
    expect(serves).toEqual([]);
    expect(q(el, "[data-serve-dialog]")!.hasAttribute("open")).toBe(false);
  });

  it("serves a weighed row whole, as there are no units to count", async () => {
    const previous = currentLocale();
    setLocale("es-ES");
    try {
      const ham = row("l-jamon", "Jamón", "0.250", { unitPrecision: 3 });
      const { el } = await mountSent({
        currentOrders: current({ groups: [currentGroup("g1", 1, "fired", [ham])] }),
      });
      await openSentDish(el, "l-jamon");
      expect(text(q(el, "[data-sent-line-dialog] .move-dish")!)).toContain(`${ham.name} ×0,25`);
      await closeSentDish(el);
      const serves = capture(el, "serve-lines");
      await chooseSentServing(el, "l-jamon");
      expect(serves.map((event) => event.detail)).toEqual([
        { items: [{ lineId: "l-jamon", quantity: "0.25" }] },
      ]);
    } finally {
      setLocale(previous);
    }
  });

  it("takes back what was marked served: a row of one at once, more than one asking how many", async () => {
    const { el } = await mountSent();
    const undos = capture(el, "unserve-lines");
    await openSentDish(el, "l-beer");
    expect(q(el, "[data-sent-line-unserve]")).toBeNull();
    await userEvent.click(q(el, "[data-sent-line-close]")!);
    await openSentDish(el, "l-salad", "served");
    await openSentMore(el);
    const undoSalad = q(el, "[data-sent-line-unserve]")!;
    expect(undoSalad.getAttribute("aria-label")).toBe(`${t("table.unserve")} · Salad`);
    undoSalad.click();
    expect(undos.map((event) => event.detail)).toEqual([
      { items: [{ lineId: "l-salad", quantity: "1" }] },
    ]);
    expect(
      (await openSentRow(await sentPanelFor(el), "l-salad", "served")).querySelector(
        "[data-sent-serve]",
      ),
    ).toBeNull();

    await chooseSentServing(el, "l-croq", true);
    await el.updateComplete;
    expect(text(q(el, "[data-serve-count]")!)).toBe("2");
    expect(q(el, "[data-serve-inc]")!.disabled).toBe(true);
    q(el, "[data-serve-dec]")!.click();
    await el.updateComplete;
    expect(text(q(el, "[data-serve-confirm]")!)).toBe(t("table.unserve_n").replace("{n}", "1"));
    q(el, "[data-serve-confirm]")!.click();
    expect(undos.map((event) => event.detail)).toEqual([
      { items: [{ lineId: "l-salad", quantity: "1" }] },
      { items: [{ lineId: "l-croq", quantity: "1" }] },
    ]);
  });

  it("All served marks this bill's released remainders, excluding served and still held food", async () => {
    const withheld = { ...fish, released: false, kitchen: null };
    const { el } = await mountSent({
      currentOrders: current({
        groups: [
          currentGroup("g1", 1, "fired", [croquettes, salad]),
          // One line sits in one group, so group 2's served dish is a line of its own.
          currentGroup("g2", 2, "fired", [{ ...salad, lineId: "l-salad-2" }]),
          currentGroup("g3", 3, "fired", [steak, withheld]),
          currentGroup("g4", 4, "held", [cake]),
        ],
      }),
      groups: [
        orderGroup("g1", 1, "fired"),
        orderGroup("g2", 2, "fired"),
        orderGroup("g3", 3, "fired"),
        orderGroup("g4", 4, "held"),
      ],
    });
    await sentPanelFor(el);
    const serves = capture(el, "serve-lines");
    expect(sq(el, '[data-sent-section="g4"] [data-serve-all]')).toBeNull();
    expect(sq(el, '[data-sent-section="g2"] [data-serve-all]')!.disabled).toBe(true);
    for (const id of ["g1", "g2", "g3", ""]) {
      const serve = sq(el, `[data-sent-section="${id}"] [data-serve-all]`)!;
      expect(text(serve)).toBe(t("table.serve_group"));
      await userEvent.click(serve);
    }
    expect(serves.map((event) => event.detail)).toEqual([
      { items: [{ lineId: "l-croq", quantity: "2" }] },
      { items: [{ lineId: "l-steak", quantity: "1" }] },
      { items: [{ lineId: "l-coffee", quantity: "1" }] },
    ]);
    await openSentDish(el, "l-salad", "served");
    expect(text(q(el, "[data-sent-line-status]")!)).toBe(t("table.row_served"));
    await closeSentDish(el);
    expect(
      (await openSentRow(await sentPanelFor(el), "l-fish")).querySelector("[data-sent-serve]"),
    ).toBeNull();
    await openSentDish(el, "l-fish");
    expect(text(q(el, "[data-sent-line-status]")!)).toBe(t("table.group_held"));
    expect(q(el, "[data-sent-line-serve]")).toBeNull();
  });

  it("keeps an open dish window when a retained serve action meets an unreleased component", async () => {
    const { el } = await mountSent();
    await openSentDish(el, "l-beer");
    const serve = q(el, "[data-sent-line-serve]")!;
    const serves = capture(el, "serve-lines");
    el.currentOrders = current({
      groups: [
        currentGroup("g1", 1, "fired", [row("l-beer", "Beer", "1.000", { released: false })]),
      ],
    });
    serve.click();
    await el.updateComplete;
    expect(serves).toEqual([]);
    expect(q(el, "[data-sent-line-dialog]")!.hasAttribute("open")).toBe(true);
    expect(q(el, "[data-sent-line-serve]")).toBeNull();
  });

  it("refreshes an open dish's group facts and removes them when its group no longer contains it", async () => {
    const { el } = await mountSent();
    await openSentDish(el, "l-beer");
    const clock = (value: string) =>
      new Intl.DateTimeFormat(currentLocale(), {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(value));
    const origin = () => text(q(el, "[data-sent-line-origin]")!);
    expect(origin()).toBe(`Sent ${clock(fired)} by Luis`);
    el.currentOrders = current({
      groups: [
        currentGroup("changed", 8, "fired", [row("l-beer", "Beer", "1.000")], {
          sentAt: heldAt,
          sentBy: "Ana $& $'",
        }),
      ],
    });
    await el.updateComplete;
    expect(origin()).toBe(`Sent ${clock(heldAt)} by Ana $& $'`);
    el.currentOrders = current({
      groups: [currentGroup("unrelated", 9, "held", [flan])],
      ungrouped: [row("l-beer", "Beer", "1.000")],
    });
    await el.updateComplete;
    expect(q(el, "[data-sent-line-origin]")).toBeNull();
    expect(q(el, "[data-sent-line-dialog]")!.hasAttribute("open")).toBe(true);
  });

  it("keeps another bill's held dish read-only rather than moving or splitting its charge", async () => {
    const steaks = row("l-steak", "Steak", "2.000", {
      workingOrderId: "wo-check",
      released: false,
      kitchen: null,
    });
    const { el } = await mountCurrent({
      currentOrders: current({ groups: [currentGroup("g3", 3, "held", [steaks, flan])] }),
      bills: [bill("wo-4", "open"), { ...bill("wo-check", "open"), billNumber: 2 }],
    });
    const moves = capture(el, "move-group-line");
    const splits = capture(el, "split-group-line");
    await sentPanelFor(el);
    expect(companionWords(el, "l-steak")).toBe("2 Steak");
    expect(all(el, "[data-split-group-line]").map((b) => b.dataset.splitGroupLine)).toEqual([]);
    expect(q(el, '[data-move-line="l-steak"]')).toBeNull();
    expect(q(el, "[data-move-dialog]")).toBeNull();
    expect(moves).toEqual([]);
    expect(splits).toEqual([]);
    const panel = await sentPanelFor(el);
    const companion = panel.shadowRoot!.querySelector('[data-companion="l-steak"]')!;
    expect(
      `${text(companion.querySelector(".row-qty")!)} ${text(companion.querySelector(".row-name")!)}`,
    ).toBe("2 Steak");
    expect(companion.querySelector("button, wt-button, wt-row-actions, input")).toBeNull();
  });

  it("Sent keeps other bills as read-only companions and keeps Recall absent on this open bill", async () => {
    const held = { released: false, kitchen: null };
    const onCheck = row("l-check", "Steak", "2.000", { ...held, workingOrderId: "wo-check" });
    const onPaid = row("l-paid", "Steak", "2.000", { ...held, workingOrderId: "wo-paid" });
    const unlisted = row("l-unlisted", "Steak", "2.000", { ...held, workingOrderId: "wo-gone" });
    const onShown = row("l-shown", "Steak", "2.000", { ...held, workingOrderId: "wo-4" });
    const { el } = await mountCurrent({
      lines: [{ ...storedDish, id: "l-shown", name: "Steak", groupId: "g3" }],
      currentOrders: current({
        groups: [currentGroup("g3", 3, "held", [onCheck, onPaid, unlisted, onShown])],
      }),
      bills: [bill("wo-check", "open"), { ...bill("wo-paid", "settled"), billNumber: 2 }],
    });
    const offered = (selector: string, attribute: string) =>
      all(el, selector).map((button) => button.getAttribute(attribute));
    expect(offered("[data-move-line]", "data-move-line")).toEqual([]);
    expect(offered("[data-split-group-line]", "data-split-group-line")).toEqual([]);
    await sentPanelFor(el);
    expect(companionWords(el, "l-paid")).toBe("2 Steak");
    const panel = await sentPanelFor(el);
    expect(
      [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-companion]")].map(
        (row) => row.dataset.companion,
      ),
    ).toEqual(["l-check", "l-paid", "l-unlisted"]);
    await openSentDish(el, "l-shown", "held");
    await openSentMore(el);
  });

  it("says the sent orders could not be read, where Sent would be", async () => {
    const { el } = await mountSent({ currentOrders: null, currentOrdersUnread: true });
    expect(text(q(el, "[data-sent-orders] [data-sent-unread]")!)).toBe(
      t("table.current_orders_unread"),
    );
    const none = await mountSent({ groups: [], currentOrders: null, currentOrdersUnread: true });
    expect(q(none.el, "[data-sent-unread]")).not.toBeNull();
    el.currentOrdersUnread = false;
    await el.updateComplete;
    expect(q(el, "[data-sent-unread]")).toBeNull();
  });

  it("includes rows in no group in Fired, with Mark served and no invented group", async () => {
    const { el } = await mountSent({ groups: [], currentOrders: current({ groups: [] }) });
    expect(await sentServeButton(await sentPanelFor(el), "l-coffee", "one")).not.toBeNull();
    expect(sq(el, "[data-held-group]")).toBeNull();
    await openSentDish(el, "l-coffee");
    expect(q(el, "[data-sent-line-origin]")).toBeNull();
  });

  it("is absent when the party has neither groups nor rows in no group", async () => {
    const { el } = await mountSent({
      groups: [],
      currentOrders: current({ groups: [], ungrouped: [], reminder: null }),
    });
    expect(sq(el, "[data-sent-panel]")).toBeNull();
  });

  it("offers no serving while a group command runs", async () => {
    const { el } = await mountSent();
    await sentPanelFor(el);
    await openSentDish(el, "l-salad", "served");
    await openSentMore(el);
    const serves = capture(el, "serve-lines");
    const undoes = capture(el, "unserve-lines");
    el.groupCommandBusy = true;
    await el.updateComplete;
    const panel = await sentPanelFor(el);
    const croq = sentRowButton(panel, "l-croq");
    croq.click();
    await panel.updateComplete;
    expect(croq.getAttribute("aria-expanded")).toBe("true");
    const croqServes = [
      ...croq.closest("li")!.querySelectorAll<HTMLButtonElement>("[data-sent-serve]"),
    ];
    expect(croqServes.length).toBeGreaterThan(0);
    for (const serve of croqServes) expect(serve.disabled).toBe(true);
    for (const selector of ["[data-serve-all]", "[data-reminder-snooze]", "[data-reminder-fire]"])
      expect(sq(el, selector)!.disabled, selector).toBe(true);
    expect(q(el, "[data-sent-line-unserve]")!.disabled).toBe(true);
    for (const serve of croqServes) serve.click();
    sq(el, "[data-serve-all]")!.click();
    q(el, "[data-sent-line-unserve]")!.click();
    expect(serves).toEqual([]);
    expect(undoes).toEqual([]);
  });

  it("without Current orders, keeps this bill's rows read-only in Sent", async () => {
    const lines: TabLine[] = [
      {
        changesAfterSending: "held-or-waiting",
        stationId: null,
        movable: false,
        id: "l-beer",
        groupId: "g1",
        lineNo: 1,
        name: "Beer",
        productId: "beer",
        quantity: "0.750",
        unitPrecision: 3,
        unitPriceGross: "3.00",
        servedAt: null,
        courseId: null,
        sentAt: fired,
        firedAt: fired,
        state: "queued",
        note: null,
        listId: null,
        menuItemId: null,
        parentProductId: null,
      },
    ];
    const { el } = await mountSent({
      currentOrders: null,
      lines,
      groups: [{ ...orderGroup("g1", 1, "fired"), lineIds: ["l-beer"] }],
    });
    expect(text(q(el, '[data-sent-fallback-line="l-beer"]')!)).toContain("Beer ×0.75");
    expect(q(el, "[data-serve-row]")).toBeNull();
    expect(q(el, "[data-serve-group]")).toBeNull();
    expect(q(el, "[data-group-summary]")).toBeNull();
    expect(q(el, "[data-sent-fallback] wt-button")).toBeNull();
    const previous = currentLocale();
    setLocale("es-ES");
    try {
      el.requestUpdate();
      await el.updateComplete;
      expect(text(q(el, '[data-sent-fallback-line="l-beer"]')!)).toContain("Beer ×0,75");
    } finally {
      setLocale(previous);
    }
  });
});

describe("the release reminder in Sent", () => {
  const reminder = (el: TillTableOrderScreen) => sq(el, "[data-group-reminder]");

  it("keeps a due reminder only in Sent when the table menu is open", async () => {
    const { el } = await mountSent();
    await openPartyMenu(el);
    expect(sq(el, "[data-reminder-snooze]")).not.toBeNull();
    expect(sq(el, "[data-reminder-fire]")).not.toBeNull();
    expect(q(el, "[data-reminder-snooze]")).toBeNull();
    expect(q(el, "[data-reminder-fire]")).toBeNull();
  });

  it("names the due course and offers Snooze and Fire on its group", async () => {
    const orders = current();
    const { el } = await mountSent({
      currentOrders: { ...orders, reminder: { ...orders.reminder!, courseName: "Desserts" } },
    });
    expect(reminder(el)!.dataset.groupReminder).toBe("due");
    expect(text(reminder(el)!.querySelector("span")!)).toBe("Fire the desserts · 0 min");
    const snoozeTop = sq(el, "[data-reminder-snooze]")!.getBoundingClientRect().top;
    const fireButton = sq(el, "[data-reminder-fire]")!;
    expect(text(fireButton)).toBe("Fire");
    expect(fireButton.getBoundingClientRect().top).toBe(snoozeTop);
    expect(sq(el, '[data-group-fire="g3"]')).toBeNull();
    const heading = sq(
      el,
      '[data-sent-section="g3"] wt-course-heading',
    ) as HTMLElementTagNameMap["wt-course-heading"];
    await heading.updateComplete;
    expect(text(heading.shadowRoot!.querySelector(".mark.held")!)).toBe("held · fire later");
    expect(sq(el, '[data-group-fire="g4"]')).not.toBeNull();
    const snoozes = capture(el, "snooze-group");
    const fires = capture(el, "fire-group");
    const snooze = sq(el, "[data-reminder-snooze]")!;
    expect(text(snooze)).toBe(t("table.reminder_snooze").replace("{n}", "5"));
    snooze.click();
    expect(snoozes.map((event) => [event.detail, event.composed])).toEqual([
      [{ groupId: "g3", minutes: 5 }, true],
    ]);
    sq(el, "[data-reminder-fire]")!.click();
    await el.updateComplete;
    expect(fires).toEqual([]);
    expect(q(el, "[data-fire-dialog]")!.hasAttribute("open")).toBe(true);
    q(el, "[data-fire-confirm]")!.click();
    expect(fires.map((event) => event.detail)).toEqual([{ groupId: "g3" }]);
    await el.updateComplete;
    expect(sq(el, '[data-group-fire="g4"]')).not.toBeNull();
  });

  it("offers Snooze and confirmed Fire where the kitchen fires", async () => {
    const { el } = await mountSent({});
    expect(sq(el, "[data-reminder-snooze]")).not.toBeNull();
    expect(sq(el, "[data-reminder-fire]")).not.toBeNull();
  });

  it("says when a reminder not yet due will be, with nothing to press", async () => {
    const { el } = await mountSent({ now: now - 5 * 60_000 });
    const time = new Intl.DateTimeFormat(currentLocale(), {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(now));
    expect(reminder(el)!.dataset.groupReminder).toBe("waiting");
    expect(text(reminder(el)!.querySelector("span")!)).toBe(
      `${t("table.group_n").replace("{n}", "3")} · ${t("table.reminder_at").replace("{time}", time)}`,
    );
    expect(sq(el, "[data-reminder-snooze]")).toBeNull();
    expect(sq(el, "[data-reminder-fire]")).toBeNull();
    await sentPanelFor(el);
    expect(sq(el, '[data-group-fire="g3"]')).not.toBeNull();
  });

  it("shows the held group without a time while the work before it is not all served", async () => {
    const { el } = await mountSent({
      currentOrders: current({ reminder: { groupId: "g3", dueAt: null } }),
    });
    expect(reminder(el)).toBeNull();
    expect(sq(el, "[data-reminder-snooze]")).toBeNull();
  });

  it("shows no reminder when the party has none", async () => {
    const { el } = await mountSent({ currentOrders: current({ reminder: null }) });
    expect(sq(el, "[data-group-reminder]")).toBeNull();
  });

  it("offers Clear snooze beside Snooze on a due reminder that was snoozed", async () => {
    const { el } = await mountSent({ currentOrders: snoozed() });
    expect(reminder(el)!.dataset.groupReminder).toBe("due");
    const clear = reminder(el)!.querySelector<HTMLElement>("[data-reminder-unsnooze]")!;
    expect(text(clear)).toBe(t("table.reminder_clear_snooze"));
    expect(clear.getAttribute("aria-label")).toBe(
      `${t("table.reminder_clear_snooze")} · ${t("table.group_n").replace("{n}", "3")}`,
    );
    expect(reminder(el)!.querySelector("[data-reminder-snooze]")).not.toBeNull();
    const clears = capture(el, "unsnooze-group");
    clear.click();
    expect(clears.map((event) => [event.detail, event.composed])).toEqual([
      [{ groupId: "g3" }, true],
    ]);
  });

  it("says when a snoozed reminder not yet due will be, with Clear snooze beside it", async () => {
    const { el } = await mountSent({ currentOrders: snoozed(), now: now - 5 * 60_000 });
    const time = new Intl.DateTimeFormat(currentLocale(), {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(now));
    expect(reminder(el)!.dataset.groupReminder).toBe("waiting");
    expect(text(reminder(el)!.querySelector("span")!)).toBe(
      `${t("table.group_n").replace("{n}", "3")} · ${t("table.reminder_at").replace("{time}", time)}`,
    );
    const clear = reminder(el)!.querySelector<HTMLElement>("[data-reminder-unsnooze]")!;
    expect(text(clear)).toBe(t("table.reminder_clear_snooze"));
    expect(sq(el, "[data-reminder-snooze]")).toBeNull();
  });

  it.each([
    ["due", now],
    ["not yet due", now - 5 * 60_000],
  ])("offers no Clear snooze on a %s reminder nobody snoozed", async (_state, at) => {
    const { el } = await mountSent({ now: at });
    expect(reminder(el)).not.toBeNull();
    expect(sq(el, "[data-reminder-unsnooze]")).toBeNull();
  });

  it("offers no Clear snooze while the snoozed group's reminder has no time", async () => {
    const { el } = await mountSent({ currentOrders: snoozed(null) });
    expect(reminder(el)).toBeNull();
    expect(sq(el, "[data-reminder-unsnooze]")).toBeNull();
  });

  it("disables Clear snooze while a group command is under way", async () => {
    const { el } = await mountSent({ currentOrders: snoozed(), groupCommandBusy: true });
    expect(sq(el, "[data-reminder-unsnooze]")!.disabled).toBe(true);
  });

  describe("on the screen's own clock", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("shows Snooze and Fire when the reminder falls due while the screen is open", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      vi.setSystemTime(now - 60_000);
      const { el } = await mountSent({ now: undefined });
      expect(reminder(el)!.dataset.groupReminder).toBe("waiting");
      await vi.advanceTimersByTimeAsync(60_000);
      await el.updateComplete;
      await el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!.updateComplete;
      expect(reminder(el)!.dataset.groupReminder).toBe("due");
      expect(sq(el, "[data-reminder-snooze]")).not.toBeNull();
      expect(text(reminder(el)!)).toContain("· 0 min");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(text(reminder(el)!)).toContain("· 1 min");
    });

    it.each([
      ["cannot be read", "not a time"],
      ["is beyond the longest timer a browser keeps", "2100-01-01T00:00:00.000Z"],
    ])("does not keep redrawing for a reminder time that %s", async (_why, dueAt) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      vi.setSystemTime(now);
      const { el } = await mountSent({
        now: undefined,
        currentOrders: current({ reminder: { groupId: "g3", dueAt } }),
      });
      // The width watch reports on its first frame, setting `wide` even when unchanged.
      await resized(el);
      const panel = await sentPanelFor(el);
      const redraws = vi.spyOn(panel, "requestUpdate");
      await vi.advanceTimersByTimeAsync(1_000);
      expect(redraws).not.toHaveBeenCalled();
      expect(sq(el, "[data-reminder-snooze]")).toBeNull();
    });

    it("shows Snooze and Fire on coming back to the page after the reminder fell due", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      vi.setSystemTime(now - 60_000);
      const { el } = await mountSent({ now: undefined });
      const parent = el.parentElement!;
      el.remove();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(reminder(el)!.dataset.groupReminder).toBe("waiting");
      parent.append(el);
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      await el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!.updateComplete;
      expect(reminder(el)!.dataset.groupReminder).toBe("due");
    });
  });
});

describe("held-line move editing observation", () => {
  it("switches to the fresh draft bill and refuses a local Move after its edit observation changes", async () => {
    const own = { billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null };
    const source = {
      billId: "wo-check",
      editorVersion: 7,
      draftId: "draft-check",
      draftRevision: 3,
    };
    const { el } = await mountCurrent({
      orderId: "wo-4",
      billEdit: own,
      billEdits: [own, source],
      bills: [bill("wo-4", "open"), { ...bill("wo-check", "open"), billNumber: 2 }],
      currentOrders: current({
        groups: [
          currentGroup("g3", 3, "held", [
            row("other-line", "Other bill dish", "2.000", {
              workingOrderId: "wo-check",
              released: false,
            }),
          ]),
        ],
      }),
    });
    const events = capture(el, "move-group-line");
    const sends = capture(el, "submit-draft");
    expect(q(el, '[data-move-line="other-line"]')).toBeNull();
    el.orderId = "wo-check";
    el.billEdit = source;
    const draft = new DraftStore();
    draft.loadFrom("draft-check", [
      {
        product: {
          id: "other-product",
          name: "Other bill dish",
          menuItemId: undefined,
          pricingUnit: "each",
          unitPrice: "2.00",
          category: null,
          allergens: null,
        },
        quantity: "2.000",
        draftLineId: "other-line",
        place: { kind: "fire" },
      },
    ]);
    el.draftStore = draft;
    await el.updateComplete;
    await sentPanelFor(el);
    const select = q(el, '[data-draft-select="0"]');
    expect(select, "switching to its open bill keeps the fresh dish editable").not.toBeNull();
    await userEvent.click(select!);
    await el.updateComplete;
    await userEvent.click(q(el, "[data-draft-move]")!);
    await el.updateComplete;
    const target = q(el, '[data-draft-move-to="join:g4"]')!;
    el.billEdits = [own, { ...source, editorVersion: 9, draftRevision: 5 }];
    el.billEdit = { ...source, editorVersion: 9, draftRevision: 5 };
    target.click();
    expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
    expect(draft.lines[0]!.quantity).toBe("2.000");
    expect(draft.lines[0]!.draftLineId).toBe("other-line");
    expect(sends).toEqual([]);
    expect(events).toEqual([]);
  });
});

describe("A773 at the pass", () => {
  afterEach(() => setLocale("en"));

  it("says in the dish window and the Sent list that a dish waiting for the pass is at the pass", async () => {
    setLocale("es");
    const burger = row("l-burger", "Burger", "1.000", {
      firedAt: null,
      kitchen: {
        stationId: null,
        movable: false,
        state: "queued",
        firedAt: null,
        phase: "requested",
        requestedAt: "2026-09-28T20:10:00.000Z",
      },
    });
    const { el } = await mountSent({ currentOrders: current({ ungrouped: [burger] }) });
    const panel = await sentPanelFor(el);
    expect(
      text(panel.shadowRoot!.querySelector('[data-sent-section=""] [data-section-title]')!),
    ).toBe(es["table.at_the_pass"]);
    expect(panel.shadowRoot!.querySelector('[data-fired-line="l-burger"] .row-more')).toBeNull();
    const state = async (lineId: string, kind: "fired" | "held" = "fired") => {
      await openSentDish(el, lineId, kind);
      const said = words(q(el, "[data-sent-line-status]")!);
      await closeSentDish(el);
      return said;
    };
    expect(await state("l-burger")).toBe(es["table.at_the_pass"]);
    expect(await state("l-flan", "held")).toBe(es["table.group_held"]);
    expect(await state("l-croq")).toBe(es["table.group_fired_ago"].replace("{n}", "25"));
  });

  it("says a dish is at the pass while one of its kitchen items waits there, though its own has fired", async () => {
    const burger = row("l-burger", "Burger", "1.000", {
      firedAt: null,
      requestedAt: "2026-09-28T20:08:00.000Z",
      kitchen: {
        stationId: null,
        movable: false,
        state: "queued",
        firedAt: "2026-09-28T20:10:00.000Z",
        phase: "waiting",
        requestedAt: "2026-09-28T20:10:00.000Z",
      },
    });
    const { el } = await mountSent({ currentOrders: current({ ungrouped: [burger] }) });
    const panel = await sentPanelFor(el);
    expect(
      text(panel.shadowRoot!.querySelector('[data-sent-section=""] [data-section-title]')!),
    ).toBe(t("table.at_the_pass"));
    expect(panel.shadowRoot!.querySelector('[data-fired-line="l-burger"] .row-more')).toBeNull();
    await openSentDish(el, "l-burger", "fired");
    expect(text(q(el, "[data-sent-line-status]")!)).toBe(t("table.at_the_pass"));
  });

  it("says Held in the list and the dish window for a dish asked for whose extra was recalled", async () => {
    const burger = row("l-burger", "Burger", "1.000", {
      released: false,
      requestedAt: null,
      extras: [
        {
          lineId: "l-bacon",
          name: "Bacon",
          quantity: "1.000",
          netAmount: "1.00",
          unitPriceGross: "1.00",
          priceQuantity: "1.000",
        },
      ],
    });
    const { el } = await mountSent({ currentOrders: current({ ungrouped: [burger] }) });
    const panel = await sentPanelFor(el);
    const more = panel.shadowRoot!.querySelector('[data-fired-line="l-burger"] .row-more')!;
    expect(text(more)).toBe(`Bacon · ${t("table.group_held")}`);
    await openSentDish(el, "l-burger", "fired");
    expect(text(q(el, "[data-sent-line-status]")!)).toBe(t("table.group_held"));
  });
});
