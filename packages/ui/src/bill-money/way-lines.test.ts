import { focusFirstInvalid } from "../interactive.js";
import { expect, it, vi } from "vitest";
import { adoptStyles, html, render } from "lit";
import { outsideNote } from "./outside-note.js";
import { refundChoices, refundLines, wayLines, wayLinesStyles } from "./way-lines.js";

const cash = { id: "cash", name: "Cash", most: "12.00", choose: vi.fn() };
const card = { id: "card", name: "Card", detail: "Terminal", most: "7.50", choose: vi.fn() };

it("shows a single available method as text without a choice", () => {
  const root = document.createElement("div");
  render(wayLines([cash], cash.id, "en-GB"), root);
  expect(root.querySelector("p[data-way=cash]")?.textContent).toBe("Cash");
  expect(root.querySelector("[data-way-detail]")).toBeNull();
  render(wayLines([{ ...cash, detail: "Paid by guests" }], cash.id, "en-GB"), root);
  expect(root.querySelector("[data-way-detail]")?.textContent).toBe("Paid by guests");
  expect(root.querySelector("wt-choice-tile")).toBeNull();
});

it("names the group and shows the selected method and each limit", () => {
  const root = document.createElement("div");
  render(wayLines([cash, card], card.id, "en-GB"), root);
  expect(root.querySelector("fieldset.choice[data-how]")?.getAttribute("aria-label")).toBe(
    "Refund method",
  );
  const tiles = root.querySelectorAll("wt-choice-tile");
  expect(tiles).toHaveLength(2);
  expect(tiles[0]).toMatchObject({
    label: "Cash",
    hint: "up to €12.00",
    selected: false,
    disabled: false,
  });
  expect(tiles[0]!.querySelector("[slot=detail]")).toBeNull();
  expect(tiles[1]).toMatchObject({ label: "Card", hint: "up to €7.50", selected: true });
  expect(tiles[1]!.querySelector("[slot=detail]")?.textContent).toBe("Terminal");
  tiles[0]!.click();
  expect(cash.choose).toHaveBeenCalledOnce();
});

it("keeps a sole refused method visible with its reason and ignores clicks", () => {
  const root = document.createElement("div");
  render(wayLines([{ ...card, reason: "Unavailable" }], "", "en-GB"), root);
  expect(root.querySelector("[data-way-reason=card]")?.textContent).toBe("Unavailable");
  const tile = root.querySelector("wt-choice-tile")!;
  expect(tile.disabled).toBe(true);
  tile.dispatchEvent(new MouseEvent("click"));
  expect(card.choose).not.toHaveBeenCalled();
});

it("keeps the custom group name and blocks both methods during submission", () => {
  const root = document.createElement("div");
  const choose = vi.fn();
  render(
    wayLines(
      [
        { ...cash, choose },
        { ...card, choose },
      ],
      cash.id,
      "en-GB",
      { busy: true, label: "Return to" },
    ),
    root,
  );
  expect(root.querySelector("fieldset")?.getAttribute("aria-label")).toBe("Return to");
  for (const tile of root.querySelectorAll("wt-choice-tile")) {
    expect(tile.disabled).toBe(true);
    tile.dispatchEvent(new MouseEvent("click"));
  }
  expect(choose).not.toHaveBeenCalled();
});

it("matches each refund to its card by id and caps it at the smaller of the request and offer", () => {
  const root = document.createElement("div");
  const offers = [
    { method: "card", paymentId: "a", maximum: "12.00", available: true },
    { method: "card", paymentId: "b", maximum: "2.50", available: true },
    { method: "cash", maximum: "9.00", available: false, reason: { code: "closed" } },
    { method: "outside_waitron", paymentId: "b", maximum: "4.00", available: true },
  ] as const;
  const choose = vi.fn();
  render(
    refundChoices(offers, [{ id: "b" }, { id: "a", cardLast4: "0007" }], {
      locale: "en-GB",
      chosen: "a",
      requested: "5.00",
      choose,
      detail: (offer) => offer.method,
      reason: (code) => "Refused " + code,
    }),
    root,
  );
  const tiles = root.querySelectorAll("wt-choice-tile");
  expect(tiles[0]).toMatchObject({
    label: "Card ending 0007",
    hint: "up to €5.00",
    selected: true,
  });
  expect(tiles[1]).toMatchObject({ label: "Card", hint: "up to €2.50" });
  expect(tiles[2]).toMatchObject({ label: "Cash", disabled: true });
  expect(tiles[3]).toMatchObject({ label: "Outside Waitron", hint: "up to €4.00" });
  expect(tiles[3]!.dataset.way).toBe("outside_waitron");
  expect(root.querySelector("[data-way-reason=cash]")?.textContent).toBe("Refused closed");
  tiles[1]!.click();
  expect(choose).toHaveBeenCalledWith(offers[1]);
});

it("draws the note under Outside Waitron, one of several ways or the only one", () => {
  const root = document.createElement("div");
  const offer = (method: "cash" | "outside_waitron") =>
    ({ method, maximum: "9.00", available: true }) as const;
  const outside = offer("outside_waitron");
  for (const offers of [[outside], [offer("cash"), outside, offer("cash")]]) {
    const afterOutside = outsideNote({ locale: "eu-ES", value: "TX1", change: vi.fn() });
    const options = { locale: "eu-ES", chosen: outside.method, choose: vi.fn(), reason: String };
    render(refundChoices(offers, [], { ...options, afterOutside }), root);
    const note = root.querySelector("wt-input")!;
    expect(note).toMatchObject({ name: "outside-note", label: "Oharra", value: "TX1" });
    expect(note.previousElementSibling).toHaveProperty("dataset.way", outside.method);
  }
});

it("marks every missing refund choice and focuses the first available method", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  try {
    host.style.setProperty("--wt-color-danger", "rgb(11, 12, 13)");
    const root = host.attachShadow({ mode: "open" });
    adoptStyles(root, [wayLinesStyles]);
    const rows = [{ ...cash, reason: "Unavailable" }, card];
    const draw = (chosen: string) =>
      render(
        wayLines(rows, chosen, "en-GB", { invalid: !chosen, requiredLabel: "Required" }),
        root,
      );
    draw("");
    const group = root.querySelector("fieldset")!;
    expect(group.getAttribute("aria-invalid")).toBe("true");
    expect(group.getAttribute("aria-description")).toBe("Required");
    const tiles = root.querySelectorAll("wt-choice-tile");
    expect(await focusFirstInvalid(root)).toBe(tiles[1]);
    for (const tile of tiles) {
      const button = tile.shadowRoot!.querySelector("button")!;
      expect(getComputedStyle(button).borderTopColor).toBe("rgb(11, 12, 13)");
      expect(getComputedStyle(button).color).not.toBe("rgb(11, 12, 13)");
    }
    expect(root.textContent?.trim()).toBe("UnavailableTerminal");
    draw(card.id);
    expect(group.hasAttribute("aria-invalid")).toBe(false);
    expect(await focusFirstInvalid(root)).toBeNull();
  } finally {
    host.remove();
  }
});
it("marks a missing whole-refund choice for screen readers without showing limits or an error line", () => {
  const root = document.createElement("div");
  const outside = { id: "outside_waitron", name: "Outside Waitron", choose: vi.fn() };
  render(wayLines([cash, outside], "", "en-GB", { invalid: true }), root);
  const group = root.querySelector("fieldset")!;
  expect(group.getAttribute("aria-invalid")).toBe("true");
  expect(group.getAttribute("aria-description")).toBe("Choose where the money comes from.");
  expect(group.textContent?.trim()).toBe("");
  expect(root.querySelectorAll("wt-choice-tile")[1]!.hint).toBe("");
});

it("keeps a field below its method even when that is the only method", () => {
  const root = document.createElement("div");
  const outside = {
    id: "outside_waitron",
    name: "Outside Waitron",
    choose: vi.fn(),
    field: html`<input />`,
  };
  for (const rows of [[outside], [outside, cash]]) {
    render(wayLines(rows, outside.id, "en-GB"), root);
    expect(root.querySelector("[data-way=outside_waitron] + input")).not.toBeNull();
  }
});

it("puts completed refunds under the original choice once, including a card no longer offered", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2025-01-02T23:30:00Z"));
    const root = document.createElement("section");
    const refund = {
      state: "completed",
      appliedAmount: "2.00",
      tipAmount: "0.50",
      createdAt: "2025-01-02T10:00:00Z",
      completedAt: "2025-01-02T12:00:00Z",
    } as const;
    const kept = {
      ...refund,
      appliedAmount: "0.00",
      tipAmount: "1.25",
      keptTipAmount: "1.25",
      completedAt: "2025-01-03T00:14:00Z",
    };
    const payments = [
      {
        id: "a",
        method: "card",
        cardLast4: "1234",
        refunds: [
          kept,
          { ...refund, method: "cash" },
          { ...refund, state: "failed" },
          { ...refund, state: "pending" },
        ],
      },
      { id: "b", method: "card", cardLast4: "3456", refunds: [refund] },
      {
        id: "c",
        method: "cash",
        refunds: [
          { ...refund, method: "outside_waitron", completedAt: null },
          { ...refund, appliedAmount: "3.00" },
        ],
      },
    ] as const;
    const offers = [
      { method: "cash", available: true, maximum: "5.00" },
      { method: "card", paymentId: "a", available: true, maximum: "5.00" },
      { method: "outside_waitron", available: true, maximum: "5.00" },
    ] as const;
    const draw = (locale: string, start: number) =>
      render(
        refundChoices(offers.slice(start), payments, {
          locale,
          chosen: "a",
          choose: vi.fn(),
          reason: vi.fn(),
          history: { payments, timeZone: "Europe/Madrid" },
        }),
        root,
      );
    const lines = (way: string) =>
      [...root.querySelectorAll(`[data-way="${way}"] [data-refunded]`)].map((line) =>
        line.textContent!.replaceAll("\u00a0", " "),
      );
    draw("en-GB", 0);
    expect(root.querySelector("[data-refunded]")!.textContent).toContain("\u00a0·");
    expect(lines("a")).toEqual([
      "€2.50 refunded in cash · Yesterday 13:00",
      "€1.25 refunded · Today 01:14",
    ]);
    expect(lines("cash")).toEqual([
      "€2.50 refunded outside Waitron · Yesterday 11:00",
      "€2.50 refunded on card 3456 · Yesterday 13:00",
      "€3.50 refunded · Yesterday 13:00",
    ]);
    expect(lines("outside_waitron")).toEqual([]);
    draw("en-GB", 2);
    expect(lines("outside_waitron")).toHaveLength(5);
    expect(lines("outside_waitron")).toContain("€3.50 refunded in cash · Yesterday 13:00");
    draw("es-ES", 1);
    expect(lines("a")[1]).toContain("01:14");
  } finally {
    vi.useRealTimers();
  }
});

it.each(["cash", "outside_waitron"] as const)(
  "says a booking's payment paid by %s was refunded in cash",
  (method) => {
    const at = "2025-01-02T10:00:00Z";
    const money = { appliedAmount: "2.00", tipAmount: "0.00", createdAt: at, completedAt: at };
    const refunds = [{ ...money, state: "completed", method: "cash" } as const];
    const lines = (booking?: true) =>
      refundLines([{ id: "a", method, booking, refunds }], "en-GB").join();
    expect(lines(true)).toContain("€2.00 refunded in cash");
    if (method === "cash") expect(lines()).not.toContain("in cash");
  },
);
