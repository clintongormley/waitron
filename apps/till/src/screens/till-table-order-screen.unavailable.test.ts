import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanupWidgets, textRects, resizeTestWindow } from "../widgets/test-helpers.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { en } from "../i18n/strings.js";
import type { OrderLine } from "../state/working-order.js";
import type { SubmitDraftDetail, TillTableOrderScreen } from "./till-table-order-screen.js";
import {
  beer,
  draftRow,
  draftRowLabel,
  draftRows,
  flan,
  mount,
  openDraftLine,
  resized,
  rows,
  showView,
  store,
} from "./till-table-order-screen.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

/** A dish the table's menu no longer offers, rebuilt from the server with no name and no unit. */
const standIn = (quantity: string): OrderLine => ({
  product: {
    ...beer,
    id: "gone",
    menuItemId: "offer-gone",
    name: "",
    available: false,
    unit: {
      staffName: "",
      staffAbbreviation: "",
      id: "",
      name: {},
      abbreviation: {},
      precision: 3,
      hardwareUnit: null,
    },
  },
  quantity,
  notOffered: true,
  blocked: "removed",
});

/** A 1280 px screen whose draft holds `lines`. */
async function holding(lines: OrderLine[], over: Partial<TillTableOrderScreen> = {}) {
  const mounted = await mount(over);
  await resizeTestWindow(1280);
  mounted.host.style.width = "1280px";
  await resized(mounted.el);
  store(mounted.el).loadFrom(store(mounted.el).id, lines);
  await settled(mounted.el);
  submissions.set(mounted.el, []);
  mounted.el.addEventListener("submit-draft", (event) =>
    submissions.get(mounted.el)!.push((event as CustomEvent<SubmitDraftDetail>).detail),
  );
  return mounted;
}

async function settled(el: TillTableOrderScreen): Promise<void> {
  await el.updateComplete;
  for (const basket of el.shadowRoot!.querySelectorAll<
    HTMLElement & { updateComplete: Promise<unknown> }
  >("till-basket"))
    await basket.updateComplete;
}

/** The text of each shown draft row, as its basket renders it. */
const rowTexts = (el: TillTableOrderScreen) =>
  draftRows(el.shadowRoot!).map((row) => {
    const markers = [...row.querySelectorAll(".row-name .not-offered")].map(
      (each) => each.textContent,
    );
    return [draftRowLabel(row), ...markers].join(" | ");
  });
const removeButton = (el: TillTableOrderScreen, index: number) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-flag-remove="${index}"]`);
const keepButton = (el: TillTableOrderScreen, index: number) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-flag-keep="${index}"]`);
const submissions = new WeakMap<TillTableOrderScreen, SubmitDraftDetail[]>();
const rowWarningText = (el: TillTableOrderScreen) => rowTexts(el).join(" ");
async function press(el: TillTableOrderScreen, action: string): Promise<void> {
  if (action === "fire-all") {
    for (const button of el.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-select]"))
      button.click();
    // Side by side Fire is drawn once the ticks are.
    await el.updateComplete;
  }
  const next = action === "fire-all" || action === "send-selected" ? "fire-selected" : action;
  el.shadowRoot!.querySelector<HTMLElement>(`[data-draft-action="${next}"]`)!.click();
  await settled(el);
}
async function confirmed(el: TillTableOrderScreen): Promise<SubmitDraftDetail> {
  return submissions.get(el)!.at(-1)!;
}

describe("till-table-order-screen: a draft line that cannot be sold now", () => {
  it("flags a line the server alone says cannot be sold, in words, and offers Remove and Keep", async () => {
    const { el } = await holding([
      { product: beer, quantity: "2", unavailableOnServer: true },
      { product: flan, quantity: "1" },
    ]);

    await openDraftLine(el, 0);
    expect(rowTexts(el)).toEqual([`Beer ×2 | ${t("basket.blocked.server")}`, "Flan ×1"]);
    expect(removeButton(el, 0)!.textContent!.trim()).toBe(t("action.remove"));
    expect(removeButton(el, 0)!.getAttribute("aria-label")).toBe(`${t("action.remove")} · Beer`);
    expect(keepButton(el, 0)!.getAttribute("aria-label")).toBe(`${t("table.flag_keep")} · Beer`);
    expect(removeButton(el, 1)).toBeNull();
    expect(keepButton(el, 1)).toBeNull();
  });

  it("flags a line the till's own check marks, with the reason it knows", async () => {
    const { el } = await holding([
      { product: beer, quantity: "1" },
      { product: flan, quantity: "1", blocked: "unavailable" },
    ]);

    await openDraftLine(el, 1);
    expect(rowTexts(el)).toEqual(["Beer ×1", `Flan ×1 | ${t("basket.blocked.unavailable")}`]);
    expect(removeButton(el, 1)).not.toBeNull();
    expect(keepButton(el, 1)).not.toBeNull();
  });

  it("gives Remove and Keep a tap target of 44 px each way", async () => {
    const { el } = await holding([{ product: beer, quantity: "1", unavailableOnServer: true }]);
    await openDraftLine(el, 0);
    for (const button of [removeButton(el, 0)!, keepButton(el, 0)!]) {
      const box = button.getBoundingClientRect();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });

  it("takes the line out of the draft on Remove", async () => {
    const { el } = await holding([
      { product: beer, quantity: "1" },
      { product: flan, quantity: "1", blocked: "unavailable" },
    ]);

    await openDraftLine(el, 1);
    removeButton(el, 1)!.click();
    await settled(el);

    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(store(el).dirty).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("#draft-title"));
  });

  it("keeps the line in the draft, still flagged, on Keep, and says it stays", async () => {
    const { el } = await holding([{ product: beer, quantity: "1", unavailableOnServer: true }]);

    await openDraftLine(el, 0);
    keepButton(el, 0)!.click();
    await settled(el);

    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(rowTexts(el)).toEqual([`Beer ×1 | ${t("basket.blocked.server")}`]);
    expect(removeButton(el, 0)).toBeNull();
    expect(keepButton(el, 0)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-flag-kept]")!.textContent!.trim()).toBe(
      t("table.flag_kept"),
    );
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("[data-flag-kept]"));
  });

  it("keeps Remove and Keep off while a send is out", async () => {
    const { el } = await holding([{ product: beer, quantity: "1", unavailableOnServer: true }]);
    await openDraftLine(el, 0);
    const off = () =>
      [removeButton(el, 0)!, keepButton(el, 0)!].map(
        (button) => (button as HTMLElement & { disabled: boolean }).disabled,
      );
    expect(off()).toEqual([false, false]);

    store(el).sending = true;
    await settled(el);

    expect(off()).toEqual([true, true]);
  });

  it("keeps Remove and Keep off while a take-over is out", async () => {
    const { el } = await holding([{ product: beer, quantity: "1", unavailableOnServer: true }], {
      otherDrafts: [
        {
          id: "draft-alex",
          revision: 1,
          ownerName: "Alex",
          takenFromYou: false,
          lines: [{ product: flan, quantity: "1" }],
        },
      ],
    });
    el.shadowRoot!.querySelector<HTMLElement>("[data-take-over]")!.click();
    await settled(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-take-over-confirm]")!.click();
    await settled(el);

    for (const button of [removeButton(el, 0)!, keepButton(el, 0)!])
      expect((button as HTMLElement & { disabled: boolean }).disabled).toBe(true);
  });

  it("drops the flag, and the choice, once the line can be sold again", async () => {
    const { el } = await holding([{ product: flan, quantity: "1", blocked: "unavailable" }]);

    store(el).setBlocked([undefined]);
    await settled(el);

    expect(rowTexts(el)).toEqual(["Flan ×1"]);
    expect(removeButton(el, 0)).toBeNull();
  });
});

describe("till-table-order-screen: sending a draft with a flagged line", () => {
  it("leaves the flagged line out of the foot's Send, retaining its named row warning", async () => {
    const { el } = await holding([
      { product: beer, quantity: "2", unavailableOnServer: true },
      { product: flan, quantity: "1" },
    ]);

    await press(el, "send-all");

    expect(el.shadowRoot!.querySelector("[data-draft-preview]")).toBeNull();
    expect(rowWarningText(el)).toContain(`Beer ×2 | ${t("basket.blocked.server")}`);
    const sent = await confirmed(el);
    expect(sent.sent.map((line) => line.product.name)).toEqual(["Flan"]);
    expect(sent.groups).toEqual([{ release: "fire", lineIndexes: [0] }]);
  });

  it("leaves it out of Fire all now the same way", async () => {
    const { el } = await holding([
      { product: beer, quantity: "1" },
      { product: flan, quantity: "1", blocked: "unavailable" },
    ]);

    await press(el, "fire-all");

    expect(rowWarningText(el)).toContain(`Flan ×1 | ${t("basket.blocked.unavailable")}`);
    expect((await confirmed(el)).sent.map((line) => line.product.name)).toEqual(["Beer"]);
  });

  it("leaves a ticked flagged line out of Send selected", async () => {
    const { el } = await holding([
      { product: beer, quantity: "1", unavailableOnServer: true },
      { product: flan, quantity: "1" },
    ]);
    for (const index of [0, 1])
      el.shadowRoot!.querySelector<HTMLElement>(`[data-draft-select="${index}"]`)!.click();
    await settled(el);

    await press(el, "send-selected");

    expect(rowWarningText(el)).toContain(`Beer ×1 | ${t("basket.blocked.server")}`);
    expect((await confirmed(el)).sent.map((line) => line.product.name)).toEqual(["Flan"]);
  });

  it("keeps the excluded dish's name, count and warning in its own row", async () => {
    const { el } = await holding([
      { product: beer, quantity: "2", unavailableOnServer: true },
      { product: flan, quantity: "1" },
    ]);

    await press(el, "send-all");

    expect(draftRowLabel(draftRow(el, 0)!)).toBe("Beer ×2");
    expect(el.shadowRoot!.querySelector("[data-flag-warning]")).not.toBeNull();
  });

  it("retains each warning rather than hiding four excluded dishes behind a summary", async () => {
    const { el } = await holding([
      ...["1", "2", "3", "4"].map((quantity) => ({
        product: beer,
        quantity,
        noMerge: true as const,
        unavailableOnServer: true as const,
      })),
      { product: flan, quantity: "1" },
    ]);

    await press(el, "fire-all");

    expect(el.shadowRoot!.querySelectorAll("[data-flag-warning]")).toHaveLength(4);
    expect((await confirmed(el)).sent.map((line) => line.product.name)).toEqual(["Flan"]);
  });

  it("sends nothing when every line is flagged, and says why, with no Confirm", async () => {
    const { el } = await holding([
      { product: beer, quantity: "1", unavailableOnServer: true },
      { product: flan, quantity: "1", blocked: "unavailable" },
    ]);

    await press(el, "send-all");

    expect(rowTexts(el)).toEqual([
      `Beer ×1 | ${t("basket.blocked.server")}`,
      `Flan ×1 | ${t("basket.blocked.unavailable")}`,
    ]);
    expect(submissions.get(el)).toEqual([]);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        '[data-draft-action="send-all"]',
      )!.disabled,
    ).toBe(true);
  });
});

describe("till-table-order-screen: a dish no longer offered at all", () => {
  it("shows its quantity as the server holds it, and counts a whole quantity on the menu sheet's Order foot by its count", async () => {
    const { el, host } = await mount();
    host.style.width = "390px";
    await resized(el);
    store(el).loadFrom(store(el).id, [{ product: beer, quantity: "1" }, standIn("2")]);
    await settled(el);
    await showView(el, "menu");
    expect(
      el
        .shadowRoot!.querySelector("[data-menu-foot-new]")!
        .textContent!.replace(/\s+/g, " ")
        .trim(),
    ).toMatch(/^3 new · /);
    await showView(el, "order");

    const shownRows = draftRows(el.shadowRoot!);
    expect(shownRows.map((row) => row.querySelector(".row-qty")!.textContent!.trim())).toEqual([
      "2",
      "1",
    ]);
    expect(draftRowLabel(shownRows[0]!).trim()).toBe("×2");
  });
});

describe("till-table-order-screen: a flagged row's panel says what Remove and Keep do", () => {
  const why = (el: TillTableOrderScreen) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-flag-why]");

  it("names a sold-out dish above the two buttons, with the row's badge, and draws Remove in the danger colour", async () => {
    const { el } = await holding([{ product: flan, quantity: "1", blocked: "unavailable" }]);
    await openDraftLine(el, 0);
    await settled(el);

    const line = why(el)!;
    expect(line.checkVisibility()).toBe(true);
    expect(line.querySelector('[aria-hidden="true"]')!.textContent).toBe("⚠");
    expect(line.querySelector(".not-offered")!.textContent).toBe(t("basket.blocked.unavailable"));
    expect(line.textContent!.replace(/\s+/g, " ")).toContain(
      `${fill(t("table.flag_sold_out"), { dish: "Flan" })} ${t("table.flag_choices")}`,
    );
    const remove = removeButton(el, 0)!;
    expect(line.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const danger = document.createElement("span");
    danger.style.color = "var(--wt-color-danger)";
    el.shadowRoot!.append(danger);
    const text = getComputedStyle(remove.shadowRoot!.querySelector("button")!).color;
    expect(text).toBe(getComputedStyle(danger).color);
    expect(text).not.toBe(
      getComputedStyle(keepButton(el, 0)!.shadowRoot!.querySelector("button")!).color,
    );
    danger.remove();
  });

  it("starts the line's text 4 px in from the buttons' edge, where the panel's headings start their text", async () => {
    const { el } = await holding([{ product: flan, quantity: "1", blocked: "unavailable" }]);
    await openDraftLine(el, 0);
    await settled(el);
    const remove = removeButton(el, 0)!.getBoundingClientRect();
    const text = textRects(why(el)!)[0]!;
    const probe = document.createElement("div");
    probe.style.inlineSize = "var(--wt-space-1)";
    el.shadowRoot!.append(probe);
    const inset = probe.getBoundingClientRect().width;
    probe.remove();
    expect(inset).toBeGreaterThan(0);
    expect(text.left - remove.left).toBeCloseTo(inset, 0);
  });

  it("reads in Spanish", async () => {
    setLocale("es");
    const { el } = await holding([{ product: flan, quantity: "1", blocked: "unavailable" }]);
    await openDraftLine(el, 0);
    await settled(el);
    expect(why(el)!.textContent!.replace(/\s+/g, " ")).toContain(
      `${fill(t("table.flag_sold_out"), { dish: "Flan" })} ${t("table.flag_choices")}`,
    );
    expect(t("table.flag_choices")).not.toBe(en["table.flag_choices"]);
  });

  it("gives another flag's reason by the row's own badge, without the sold-out sentence", async () => {
    const { el } = await holding([{ product: beer, quantity: "2", unavailableOnServer: true }]);
    await openDraftLine(el, 0);
    await settled(el);
    const line = why(el)!;
    expect(line.querySelector(".not-offered")!.textContent).toBe(t("basket.blocked.server"));
    expect(line.textContent).toContain(t("table.flag_choices"));
    expect(line.textContent).not.toContain(fill(t("table.flag_sold_out"), { dish: "Beer" }));
  });

  it("goes with the buttons once Keep is chosen", async () => {
    const { el } = await holding([{ product: flan, quantity: "1", blocked: "unavailable" }]);
    await openDraftLine(el, 0);
    await settled(el);
    keepButton(el, 0)!.click();
    await settled(el);
    expect(why(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-flag-kept]")).not.toBeNull();
  });
});
