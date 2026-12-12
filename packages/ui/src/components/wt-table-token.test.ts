import { afterEach, describe, expect, test } from "vitest";
import { cleanup, host, mount } from "../test-helpers.js";
import type { FloorTable } from "../floor.js";
import "./wt-table-token.js";
import type { TableTokenLabels } from "./wt-table-token.js";

afterEach(cleanup);

function table(overrides: Partial<FloorTable> = {}): FloorTable {
  return {
    id: "t1",
    label: "4",
    seats: 4,
    state: "free",
    pendingToServe: 0,
    status: null,
    ...overrides,
  };
}

/** How many lines a mark's words take. */
function wordLines(mark: HTMLElement): number {
  const range = document.createRange();
  const words = [...mark.childNodes].find(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "",
  )!;
  range.selectNodeContents(words);
  return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
}

async function mountToken(
  t: FloorTable,
  labels?: TableTokenLabels,
  reducedMotion?: boolean,
): Promise<HTMLElement> {
  const el = (await mount("<wt-table-token></wt-table-token>")) as HTMLElement & {
    table: FloorTable;
    badgeLabels?: TableTokenLabels;
    reducedMotion?: boolean;
    updateComplete: Promise<unknown>;
  };
  el.table = t;
  if (labels) el.badgeLabels = labels;
  if (reducedMotion !== undefined) el.reducedMotion = reducedMotion;
  await el.updateComplete;
  return el;
}

test("renders the table label", async () => {
  const el = await mountToken(table({ label: "12" }));
  expect(el.shadowRoot!.querySelector(".label")?.textContent?.trim()).toBe("12");
});

test("names the party seated there under the table's label, and nothing for a table with none", async () => {
  const named = await mountToken(table({ state: "open-tab", partyName: "Ann" }));
  const unnamed = await mountToken(table({ state: "open-tab" }));
  expect(named.shadowRoot!.querySelector("[data-party-name]")?.textContent?.trim()).toBe("Ann");
  expect(unnamed.shadowRoot!.querySelector("[data-party-name]")).toBeNull();
});

test("a party's name wider than the token stays on one line, cut short with an ellipsis", async () => {
  const short = await mountToken(table({ state: "open-tab", partyName: "Ann" }));
  const el = await mountToken(table({ state: "open-tab", partyName: "Terrace 10, 11" }));
  short.style.width = "80px";
  el.style.width = "80px";
  const oneLine = short.shadowRoot!.querySelector<HTMLElement>("[data-party-name]")!;
  const name = el.shadowRoot!.querySelector<HTMLElement>("[data-party-name]")!;
  const card = el.shadowRoot!.querySelector<HTMLElement>(".card")!;
  expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
  expect(name.offsetHeight).toBe(oneLine.offsetHeight);
  expect(getComputedStyle(name).textOverflow).toBe("ellipsis");
  expect(getComputedStyle(name).overflow).toBe("hidden");
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
  expect(name.textContent).toBe("Terrace 10, 11");
});

test("the party's name paints from the small-font and bold-weight tokens", async () => {
  const el = await mountToken(table({ state: "open-tab", partyName: "Ann" }));
  host.style.setProperty("--wt-font-size-sm", "11px");
  host.style.setProperty("--wt-font-weight-bold", "300");
  const name = el.shadowRoot!.querySelector<HTMLElement>("[data-party-name]")!;
  expect(getComputedStyle(name).fontSize).toBe("11px");
  expect(getComputedStyle(name).fontWeight).toBe("300");
});

test("carries the FP-1 state class so its accent colour matches the list card", async () => {
  const el = await mountToken(table({ state: "open-tab" }));
  expect(el.shadowRoot!.querySelector(".card")?.classList.contains("state-open-tab")).toBe(true);
});

test("shows an open tab's running total with the euro sign", async () => {
  const el = await mountToken(table({ state: "open-tab", tabTotal: "47.50" }));
  const total = el.shadowRoot!.querySelector(".occupancy .total");
  expect(total?.textContent?.trim()).toBe("47.50 €");
});

test("writes an open tab's total as its locale writes euros", async () => {
  const el = (await mountToken(table({ state: "open-tab", tabTotal: "47.50" }))) as HTMLElement & {
    locale: string;
    updateComplete: Promise<unknown>;
  };
  const total = () => el.shadowRoot!.querySelector(".occupancy .total")?.textContent;
  el.locale = "es";
  await el.updateComplete;
  expect(total()).toBe("47,50\u00a0€");
  el.locale = "en";
  await el.updateComplete;
  expect(total()).toBe("€47.50");
});

test("a free table shows no tab total", async () => {
  const el = await mountToken(table({ state: "free" }));
  expect(el.shadowRoot!.querySelector(".total")).toBeNull();
});

test("an open tab with no total yet shows no total line", async () => {
  const el = await mountToken(table({ state: "open-tab", tabTotal: null }));
  expect(el.shadowRoot!.querySelector(".total")).toBeNull();
});

test("a delivery-pending table shows no tab total", async () => {
  const el = await mountToken(table({ state: "delivery-pending" }));
  expect(el.shadowRoot!.querySelector(".total")).toBeNull();
});

test("shows no running total for a table that is not on an open tab, whatever total it carries", async () => {
  // A settled table can still arrive carrying its last total; the running total belongs to the open
  // tab alone, so showing it would tell staff the table still owes money.
  const free = await mountToken(table({ state: "free", tabTotal: "47.50" }));
  const delivery = await mountToken(table({ state: "delivery-pending", tabTotal: "47.50" }));
  expect(free.shadowRoot!.querySelector(".total")).toBeNull();
  expect(delivery.shadowRoot!.querySelector(".total")).toBeNull();
});

test("shows the to-serve badge with its count only when something is pending", async () => {
  const pending = await mountToken(table({ pendingToServe: 3 }), { toServe: "por servir" });
  const badge = pending.shadowRoot!.querySelector(".badge.to-serve");
  expect(badge?.textContent?.replace(/\s+/g, " ").trim()).toBe("3 por servir");

  const none = await mountToken(table({ pendingToServe: 0 }));
  expect(none.shadowRoot!.querySelector(".badge.to-serve")).toBeNull();
});

test("shows the status badge with the colour it is given", async () => {
  const el = await mountToken(
    table({ status: { id: "s1", label: "Reservada", color: "rgb(10, 20, 30)" } }),
  );
  const badge = el.shadowRoot!.querySelector<HTMLElement>(".badge.status")!;
  const dot = badge.querySelector<HTMLElement>(".dot")!;
  expect(badge.textContent?.trim()).toBe("Reservada");
  expect(badge.style.borderColor).toBe("rgb(10, 20, 30)");
  expect(dot.style.background).toBe("rgb(10, 20, 30)");
});

test("shows the reserved chip (label + time) only when a reservation time is set", async () => {
  const reserved = await mountToken(table({ reservedTime: "20:30" }), { reserved: "Reservada" });
  const chip = reserved.shadowRoot!.querySelector(".badge.reserved");
  expect(chip?.textContent?.replace(/\s+/g, " ").trim()).toBe("Reservada 20:30");

  const none = await mountToken(table({ reservedTime: null }));
  expect(none.shadowRoot!.querySelector(".badge.reserved")).toBeNull();
});

describe("the fire-due chip", () => {
  const chip = (el: HTMLElement) => el.shadowRoot!.querySelector<HTMLElement>("[data-fire-due]");

  test("shows the consumer's words in the badges when the party's reminder is due", async () => {
    const el = await mountToken(table({ state: "open-tab", fireDue: true }), {
      fireDue: "Fire now",
    });
    expect(chip(el)!.textContent!.trim()).toBe("Fire now");
    expect(chip(el)!.closest(".badges")).not.toBeNull();
    expect(chip(el)!.hasAttribute("aria-hidden")).toBe(false);
  });

  test("shows no chip when the reminder is not due or the table carries no word of one", async () => {
    const labels = { fireDue: "Time to fire" };
    const notDue = await mountToken(table({ state: "open-tab", fireDue: false }), labels);
    const absent = await mountToken(table({ state: "open-tab" }), labels);
    expect(chip(notDue)).toBeNull();
    expect(chip(absent)).toBeNull();
  });

  test("is a decorative mark, still drawn, when the consumer gives no words", async () => {
    const el = await mountToken(table({ state: "open-tab", fireDue: true }));
    expect(chip(el)!.textContent!.trim()).toBe("");
    expect(chip(el)!.getAttribute("aria-hidden")).toBe("true");
  });

  test("paints its words on the warning and on-warning tokens", async () => {
    const el = await mountToken(table({ state: "open-tab", fireDue: true }), {
      fireDue: "Time to fire",
    });
    host.style.setProperty("--wt-color-warning", "rgb(4, 5, 6)");
    host.style.setProperty("--wt-color-on-warning", "rgb(13, 14, 15)");
    host.style.setProperty("--wt-color-surface-raised", "rgb(7, 8, 9)");
    host.style.setProperty("--wt-color-text", "rgb(10, 11, 12)");
    const style = getComputedStyle(chip(el)!);
    expect(style.backgroundColor).toBe("rgb(4, 5, 6)");
    expect(style.borderTopColor).toBe("rgb(4, 5, 6)");
    expect(style.borderTopStyle).toBe("solid");
    expect(style.color).toBe("rgb(13, 14, 15)");
  });

  test("draws the fire icon before its words, labelled or not", async () => {
    const labelled = await mountToken(table({ state: "open-tab", fireDue: true }), {
      fireDue: "Time to fire",
    });
    const unlabelled = await mountToken(table({ state: "open-tab", fireDue: true }));
    for (const el of [labelled, unlabelled]) {
      const icon = chip(el)!.firstElementChild as
        (HTMLElement & { updateComplete: Promise<unknown> }) | null;
      expect(icon?.matches("wt-icon[name=floor-fire]")).toBe(true);
      await icon!.updateComplete;
      expect(icon!.shadowRoot!.querySelector("svg path")).not.toBeNull();
    }
    expect(chip(labelled)!.textContent!.trim()).toBe("Time to fire");
  });

  test("keeps its icon at full size when its words wrap", async () => {
    const el = await mountToken(table({ state: "open-tab", fireDue: true }), {
      fireDue: "Time to fire",
    });
    el.style.width = "60px";
    expect(wordLines(chip(el)!)).toBeGreaterThan(1);
    const icon = chip(el)!.querySelector("wt-icon")!.getBoundingClientRect();
    expect(icon.width).toBe(icon.height);
  });

  test("paints its icon in its words' on-warning colour", async () => {
    const el = await mountToken(table({ state: "open-tab", fireDue: true }), {
      fireDue: "Time to fire",
    });
    host.style.setProperty("--wt-color-on-warning", "rgb(13, 14, 15)");
    host.style.setProperty("--wt-color-text", "rgb(10, 11, 12)");
    const icon = chip(el)!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "wt-icon",
    )!;
    await icon.updateComplete;
    expect(getComputedStyle(icon.shadowRoot!.querySelector("svg")!).fill).toBe("rgb(13, 14, 15)");
  });

  test("spaces the fire icon from its words by the smallest spacing token", async () => {
    const el = await mountToken(table({ state: "open-tab", fireDue: true }), {
      fireDue: "Time to fire",
    });
    host.style.setProperty("--wt-space-1", "7px");
    expect(getComputedStyle(chip(el)!).columnGap).toBe("7px");
  });
});

describe("the signal chips", () => {
  const chips = (el: HTMLElement) => [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-chip]"),
  ];

  test("shows each chip's words in the badges, in the order given, keyed by the consumer", async () => {
    const el = await mountToken(
      table({
        state: "open-tab",
        chips: [
          { key: "ready", text: "Bar: 3 ready", tone: "success" },
          { key: "bill-requested", text: "Bill requested", tone: "primary-filled" },
        ],
      }),
    );
    expect(chips(el).map((chip) => [chip.dataset.chip, chip.textContent!.trim()])).toEqual([
      ["ready", "Bar: 3 ready"],
      ["bill-requested", "Bill requested"],
    ]);
    expect(chips(el).every((chip) => chip.closest(".badges") !== null)).toBe(true);
  });

  test("shows no chip for a table that carries none", async () => {
    const empty = await mountToken(table({ state: "open-tab", chips: [] }));
    const absent = await mountToken(table({ state: "open-tab" }));
    expect(chips(empty)).toEqual([]);
    expect(chips(absent)).toEqual([]);
  });

  test.each([
    ["success", "--wt-color-success"],
    ["primary", "--wt-color-primary"],
    ["warning", "--wt-color-warning"],
    ["danger", "--wt-color-danger"],
    ["muted", "--wt-color-text-muted"],
  ] as const)(
    "a %s chip paints its words on the neutral chip tokens with %s as its border",
    async (tone, token) => {
      const el = await mountToken(
        table({ state: "open-tab", chips: [{ key: "k", text: "Words", tone }] }),
      );
      host.style.setProperty(token, "rgb(4, 5, 6)");
      host.style.setProperty("--wt-color-surface-raised", "rgb(7, 8, 9)");
      host.style.setProperty("--wt-color-text", "rgb(10, 11, 12)");
      const style = getComputedStyle(chips(el)[0]!);
      expect(style.borderTopColor).toBe("rgb(4, 5, 6)");
      expect(style.borderTopStyle).toBe("solid");
      expect(style.backgroundColor).toBe("rgb(7, 8, 9)");
      expect(style.color).toBe("rgb(10, 11, 12)");
    },
  );

  test("draws a chip's icon before its words, and none for a chip without one", async () => {
    const el = await mountToken(
      table({
        state: "open-tab",
        chips: [
          { key: "held", text: "Held 2", tone: "muted", icon: "floor-held" },
          { key: "ready", text: "Bar: 1 ready", tone: "success" },
        ],
      }),
    );
    const [held, ready] = chips(el);
    const icon = held!.firstElementChild as
      (HTMLElement & { updateComplete: Promise<unknown> }) | null;
    expect(icon?.matches("wt-icon[name=floor-held]")).toBe(true);
    await icon!.updateComplete;
    expect(icon!.shadowRoot!.querySelector("svg path")).not.toBeNull();
    expect(ready!.querySelector("wt-icon")).toBeNull();
    expect(held!.textContent!.trim()).toBe("Held 2");
    host.style.setProperty("--wt-space-1", "7px");
    expect(getComputedStyle(held!).columnGap).toBe("7px");
  });

  test("keeps a chip's icon at full size when its words wrap", async () => {
    const el = await mountToken(
      table({
        state: "open-tab",
        chips: [{ key: "held", text: "Held 2 · fire in 4 min", tone: "muted", icon: "floor-held" }],
      }),
    );
    el.style.width = "90px";
    const [held] = chips(el);
    expect(wordLines(held!)).toBeGreaterThan(1);
    const icon = held!.querySelector("wt-icon")!.getBoundingClientRect();
    expect(icon.width).toBe(icon.height);
  });

  test("paints a chip's icon in the chip's own colour", async () => {
    const el = await mountToken(
      table({
        state: "open-tab",
        chips: [{ key: "k", text: "Words", tone: "primary-filled", icon: "floor-held" }],
      }),
    );
    host.style.setProperty("--wt-color-on-primary", "rgb(13, 14, 15)");
    host.style.setProperty("--wt-color-text", "rgb(10, 11, 12)");
    const icon = chips(el)[0]!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "wt-icon",
    )!;
    await icon.updateComplete;
    expect(getComputedStyle(icon.shadowRoot!.querySelector("svg")!).fill).toBe("rgb(13, 14, 15)");
  });

  test("a primary-filled chip paints on the primary and on-primary tokens", async () => {
    const el = await mountToken(
      table({ state: "open-tab", chips: [{ key: "k", text: "Words", tone: "primary-filled" }] }),
    );
    host.style.setProperty("--wt-color-primary", "rgb(4, 5, 6)");
    host.style.setProperty("--wt-color-on-primary", "rgb(10, 11, 12)");
    const style = getComputedStyle(chips(el)[0]!);
    expect(style.backgroundColor).toBe("rgb(4, 5, 6)");
    expect(style.borderTopColor).toBe("rgb(4, 5, 6)");
    expect(style.color).toBe("rgb(10, 11, 12)");
  });
});

describe("the unsent-order mark", () => {
  const unsent = (el: HTMLElement) => el.shadowRoot!.querySelector<HTMLElement>("[data-unsent]");
  const shown = (el: HTMLElement) => {
    const mark = unsent(el)!;
    return {
      text: mark.textContent!.trim(),
      role: mark.getAttribute("role"),
      name: mark.getAttribute("aria-label"),
      hidden: mark.getAttribute("aria-hidden"),
    };
  };

  test("shows the consumer's label and names everyone with an unsent order to assistive technology", async () => {
    const el = await mountToken(table({ state: "open-tab", unsentDrafts: ["Alex", "Sam"] }), {
      unsent: "Sin enviar",
    });
    expect(shown(el)).toEqual({
      text: "Sin enviar",
      role: "img",
      name: "Sin enviar: Alex, Sam",
      hidden: null,
    });
  });

  test("is named by the label alone when nobody's name is known", async () => {
    const el = await mountToken(table({ state: "open-tab", unsentDrafts: [""] }), {
      unsent: "Unsent",
    });
    expect(shown(el).name).toBe("Unsent");
  });

  test("leaves out an unknown person's name beside a known one", async () => {
    const el = await mountToken(table({ state: "open-tab", unsentDrafts: ["", "Alex"] }), {
      unsent: "Unsent",
    });
    expect(shown(el).name).toBe("Unsent: Alex");
  });

  test("shows and is named by the names alone when the consumer gives no label", async () => {
    const el = await mountToken(table({ state: "open-tab", unsentDrafts: ["Alex"] }));
    expect(shown(el)).toEqual({ text: "Alex", role: "img", name: "Alex", hidden: null });
  });

  test("shows the names, as its accessible name says, when the consumer's label is empty", async () => {
    const el = await mountToken(table({ state: "open-tab", unsentDrafts: ["Alex"] }), {
      unsent: "",
    });
    expect(shown(el)).toEqual({ text: "Alex", role: "img", name: "Alex", hidden: null });
  });

  test("is decorative when it has neither a label nor a name to give", async () => {
    const el = await mountToken(table({ state: "open-tab", unsentDrafts: [""] }));
    expect(shown(el)).toEqual({ text: "", role: null, name: null, hidden: "true" });
  });

  test("shows no mark when nobody has an unsent order", async () => {
    const empty = await mountToken(table({ state: "open-tab", unsentDrafts: [] }), {
      unsent: "Unsent",
    });
    const absent = await mountToken(table({ state: "open-tab" }), { unsent: "Unsent" });
    expect(unsent(empty)).toBeNull();
    expect(unsent(absent)).toBeNull();
  });

  test("hangs off the token's edge, so the token is no taller with it", async () => {
    const labels = { unsent: "Sin enviar" };
    const plain = await mountToken(table({ state: "open-tab", tabTotal: "12.00" }), labels);
    const marked = await mountToken(
      table({ state: "open-tab", tabTotal: "12.00", unsentDrafts: ["Alexandra", "Samantha"] }),
      labels,
    );
    const height = (el: HTMLElement) => el.shadowRoot!.querySelector(".card")!.clientHeight;
    expect(height(marked)).toBe(height(plain));
  });

  test("keeps its words on one line on a token narrower than they are", async () => {
    const markHeight = async (label: string) => {
      const el = await mountToken(table({ state: "open-tab", unsentDrafts: ["Alex"] }), {
        unsent: label,
      });
      el.style.width = "60px";
      return unsent(el)!.getBoundingClientRect().height;
    };
    expect(await markHeight("Sin enviar todavía")).toBe(await markHeight("Sin"));
  });

  test("the mark's border paints from the warning token", async () => {
    const el = await mountToken(table({ state: "open-tab", unsentDrafts: ["Alex"] }));
    host.style.setProperty("--wt-color-warning", "rgb(4, 5, 6)");
    const mark = unsent(el)!;
    expect(getComputedStyle(mark).borderTopColor).toBe("rgb(4, 5, 6)");
    expect(getComputedStyle(mark).borderTopStyle).toBe("dashed");
  });

  test("the mark's background and text paint from the raised-surface and text tokens", async () => {
    const el = await mountToken(table({ state: "open-tab", unsentDrafts: ["Alex"] }));
    host.style.setProperty("--wt-color-surface-raised", "rgb(7, 8, 9)");
    host.style.setProperty("--wt-color-text", "rgb(10, 11, 12)");
    const mark = unsent(el)!;
    expect(getComputedStyle(mark).backgroundColor).toBe("rgb(7, 8, 9)");
    expect(getComputedStyle(mark).color).toBe("rgb(10, 11, 12)");
  });
});

test("renders the covers count, with an optional localisable suffix", async () => {
  const bare = await mountToken(table({ seats: 6 }));
  expect(bare.shadowRoot!.querySelector(".capacity")?.textContent?.trim()).toBe("6");

  const suffixed = await mountToken(table({ seats: 6 }), { covers: "plazas" });
  expect(
    suffixed.shadowRoot!.querySelector(".capacity")?.textContent?.replace(/\s+/g, " ").trim(),
  ).toBe("6 plazas");
});

test("omits the covers line when seats are unknown", async () => {
  const el = await mountToken(table({ seats: null }));
  expect(el.shadowRoot!.querySelector(".capacity")).toBeNull();
});

test("the state accent paints from the success token for a free table", async () => {
  const el = await mountToken(table({ state: "free" }));
  host.style.setProperty("--wt-color-success", "rgb(1, 2, 3)");
  const card = el.shadowRoot!.querySelector(".card")!;
  expect(getComputedStyle(card).borderLeftColor).toBe("rgb(1, 2, 3)");
});

/** Returns the undo. */
function stubReducedMotion(matches: boolean): () => void {
  const QUERY = "(prefers-reduced-motion: reduce)";
  const original = window.matchMedia.bind(window);
  window.matchMedia = ((query: string) =>
    query === QUERY
      ? ({ matches, media: QUERY } as MediaQueryList)
      : original(query)) as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

/** Every `wt-pulse-*` class anywhere in the token's shadow root. */
function pulseClasses(el: HTMLElement): string[] {
  return [...el.shadowRoot!.querySelectorAll("*")].flatMap((node) =>
    [...node.classList].filter((c) => c.startsWith("wt-pulse-")),
  );
}

describe("the outline ring", () => {
  test("renders no timing accent when timingBand is undefined (fresh) — occupancy accent untouched", async () => {
    const el = await mountToken(table({ state: "free" }));
    const card = el.shadowRoot!.querySelector(".card")!;
    expect(card.classList.contains("state-free")).toBe(true);
    expect(el.shadowRoot!.querySelector("[data-ring]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-forgotten]")).toBeNull();
  });

  test("renders a steady grey ring for a warm table, no pulse, no marker", async () => {
    const el = await mountToken(table({ timingBand: "warm" }), undefined, false);
    host.style.setProperty("--wt-color-field-line", "rgb(7, 8, 9)");
    const ring = el.shadowRoot!.querySelector('[data-ring="waiting"]')!;
    expect(getComputedStyle(ring).color).toBe("rgb(7, 8, 9)");
    expect(pulseClasses(el)).toEqual([]);
    expect(el.shadowRoot!.querySelector("[data-forgotten]")).toBeNull();
  });

  test("pulses slowly in amber for an overdue table, no marker", async () => {
    const el = await mountToken(table({ timingBand: "overdue" }), undefined, false);
    host.style.setProperty("--wt-color-warning", "rgb(4, 5, 6)");
    const ring = el.shadowRoot!.querySelector('[data-ring="overdue"]')!;
    expect(ring.classList.contains("wt-pulse-slow")).toBe(true);
    const [animation] = ring.getAnimations();
    animation!.pause();
    animation!.currentTime = 0;
    expect(getComputedStyle(ring).color).toBe("rgb(4, 5, 6)");
    expect(el.shadowRoot!.querySelector("[data-forgotten]")).toBeNull();
  });

  test("forgotten pulses fast when motion is allowed and shows the non-colour forgotten marker", async () => {
    const el = await mountToken(table({ timingBand: "forgotten" }), undefined, false);
    const ring = el.shadowRoot!.querySelector('[data-ring="forgotten"]')!;
    expect(ring.classList.contains("wt-pulse-fast")).toBe(true);
    expect(el.shadowRoot!.querySelector("[data-forgotten]")).not.toBeNull();
  });

  test("reduced motion: a forgotten token's ring stands still, its left edge turns wide, and it keeps the marker", async () => {
    const el = await mountToken(table({ timingBand: "forgotten" }), undefined, true);
    const card = el.shadowRoot!.querySelector(".card")!;
    expect(el.shadowRoot!.querySelector('[data-ring="forgotten"]')).not.toBeNull();
    expect(pulseClasses(el)).toEqual([]);
    expect(card.classList.contains("edge-forgotten")).toBe(true);
    // The marker is the non-colour tell, so reduced motion does not remove it.
    expect(el.shadowRoot!.querySelector("[data-forgotten]")).not.toBeNull();
  });

  test("an overdue table pulses slowly, never fast", async () => {
    const el = await mountToken(table({ timingBand: "overdue" }), undefined, false);
    const ring = el.shadowRoot!.querySelector('[data-ring="overdue"]')!;
    expect(ring.classList.contains("wt-pulse-slow")).toBe(true);
    expect(ring.classList.contains("wt-pulse-fast")).toBe(false);

    const reduced = await mountToken(table({ timingBand: "overdue" }), undefined, true);
    expect(reduced.shadowRoot!.querySelector('[data-ring="overdue"]')).not.toBeNull();
    expect(pulseClasses(reduced)).toEqual([]);
    expect(reduced.shadowRoot!.querySelector(".card")!.classList.contains("edge-forgotten")).toBe(
      false,
    );
  });

  test("coexists with the occupancy accent — a forgotten OPEN-TAB token keeps its state class and draws the forgotten ring", async () => {
    const el = await mountToken(table({ state: "open-tab", timingBand: "forgotten" }));
    const card = el.shadowRoot!.querySelector(".card")!;
    expect(card.classList.contains("state-open-tab")).toBe(true);
    expect(el.shadowRoot!.querySelector('[data-ring="forgotten"]')).not.toBeNull();
  });

  test("the forgotten marker is decorative (aria-hidden) with no consumer-supplied label", async () => {
    const el = await mountToken(table({ timingBand: "forgotten" }));
    const marker = el.shadowRoot!.querySelector("[data-forgotten]")!;
    expect(marker.getAttribute("aria-hidden")).toBe("true");
    expect(marker.hasAttribute("aria-label")).toBe(false);
    expect(marker.hasAttribute("role")).toBe(false);
  });

  test("the forgotten marker takes its accessible name from an app-supplied label, never hardcoded here", async () => {
    const el = await mountToken(table({ timingBand: "forgotten" }), { forgotten: "Olvidada" });
    const marker = el.shadowRoot!.querySelector("[data-forgotten]")!;
    expect(marker.getAttribute("role")).toBe("img");
    expect(marker.getAttribute("aria-label")).toBe("Olvidada");
    expect(marker.hasAttribute("aria-hidden")).toBe(false);
  });

  test("a fresh table carries no timing accent and no marker", async () => {
    const el = await mountToken(table({ timingBand: "fresh" }));
    expect(el.shadowRoot!.querySelector("[data-ring]")).toBeNull();
    expect(pulseClasses(el)).toEqual([]);
    expect(el.shadowRoot!.querySelector("[data-forgotten]")).toBeNull();
  });

  test("with nothing injected, the pulse follows the browser's own reduced-motion setting", async () => {
    const pulsesWhenMotionReduced = async (reduced: boolean) => {
      const restore = stubReducedMotion(reduced);
      try {
        const el = await mountToken(table({ timingBand: "forgotten" }));
        return el
          .shadowRoot!.querySelector('[data-ring="forgotten"]')!
          .classList.contains("wt-pulse-fast");
      } finally {
        restore();
      }
    };
    expect(await pulsesWhenMotionReduced(true)).toBe(false);
    expect(await pulsesWhenMotionReduced(false)).toBe(true);
  });

  test("rings a table whose reminder is due in amber, slowly", async () => {
    const el = await mountToken(table({ fireDue: true }), undefined, false);
    host.style.setProperty("--wt-color-warning", "rgb(19, 20, 21)");
    const ring = el.shadowRoot!.querySelector('[data-ring="fire"]')!;
    expect(ring.classList.contains("wt-pulse-slow")).toBe(true);
    const [animation] = ring.getAnimations();
    animation!.pause();
    animation!.currentTime = 0;
    expect(getComputedStyle(ring).color).toBe("rgb(19, 20, 21)");

    const reduced = await mountToken(table({ fireDue: true }), undefined, true);
    expect(reduced.shadowRoot!.querySelector('[data-ring="fire"]')).not.toBeNull();
    expect(pulseClasses(reduced)).toEqual([]);
    expect(reduced.shadowRoot!.querySelector(".card")!.classList.contains("edge-forgotten")).toBe(
      false,
    );
  });

  test("draws one ring, the most urgent", async () => {
    const ringsOf = async (overrides: Partial<FloorTable>) => {
      const el = await mountToken(table(overrides), undefined, false);
      return [...el.shadowRoot!.querySelectorAll("[data-ring]")].map((r) =>
        r.getAttribute("data-ring"),
      );
    };
    expect(await ringsOf({ timingBand: "forgotten", fireDue: true })).toEqual(["forgotten"]);
    expect(await ringsOf({ timingBand: "warm", fireDue: true })).toEqual(["fire"]);
    expect(await ringsOf({ timingBand: "overdue", fireDue: true })).toEqual(["overdue"]);
  });

  test("under reduced motion a forgotten table's left edge is wide and red", async () => {
    const leftEdge = async (reducedMotion: boolean) => {
      const el = await mountToken(
        table({ state: "open-tab", timingBand: "forgotten" }),
        undefined,
        reducedMotion,
      );
      host.style.setProperty("--wt-color-danger", "rgb(1, 2, 3)");
      host.style.setProperty("--wt-space-3", "9px");
      host.style.setProperty("--wt-color-primary", "rgb(4, 5, 6)");
      host.style.setProperty("--wt-space-1", "3px");
      const card = getComputedStyle(el.shadowRoot!.querySelector(".card")!);
      return [card.borderLeftColor, card.borderLeftWidth];
    };
    expect(await leftEdge(true)).toEqual(["rgb(1, 2, 3)", "9px"]);
    expect(await leftEdge(false)).toEqual(["rgb(4, 5, 6)", "3px"]);
  });

  test("paints Reserved on the map's reserved tokens", async () => {
    const el = await mountToken(table({ reservedTime: "20:30" }), { reserved: "Reserved" });
    host.style.setProperty("--wt-color-table-reserved", "rgb(7, 8, 9)");
    host.style.setProperty("--wt-color-on-table-reserved", "rgb(10, 11, 12)");
    host.style.setProperty("--wt-color-surface-raised", "rgb(13, 14, 15)");
    host.style.setProperty("--wt-color-text", "rgb(16, 17, 18)");
    const chip = getComputedStyle(el.shadowRoot!.querySelector(".badge.reserved")!);
    expect(chip.backgroundColor).toBe("rgb(7, 8, 9)");
    expect(chip.borderTopColor).toBe("rgb(7, 8, 9)");
    expect(chip.color).toBe("rgb(10, 11, 12)");
  });
});

test("shows the table's seats with the covers suffix", async () => {
  const el = await mountToken({ ...table(), seats: 6 }, { covers: "pax" });
  expect(el.shadowRoot!.querySelector(".capacity")?.textContent?.replace(/\s+/g, " ").trim()).toBe(
    "6 pax",
  );
});

test("the tray token is a rounded rectangle painted from the medium-radius token", async () => {
  const el = await mountToken(table({ seats: 6 }));
  host.style.setProperty("--wt-radius-md", "13px");
  expect(getComputedStyle(el.shadowRoot!.querySelector(".card")!).borderTopLeftRadius).toBe("13px");
});
