import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import { mountThemed } from "../a11y-helpers.js";
import type { WtAnswerRow } from "./wt-answer-row.js";
import "./wt-answer-row.js";

afterEach(cleanup);

const button = (el: Element) => el.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
const part = (el: Element, name: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[part~="${name}"]`);

async function row(attributes: string) {
  const el = (await mount(`<wt-answer-row ${attributes}></wt-answer-row>`)) as WtAnswerRow;
  const clicks: Event[] = [];
  el.addEventListener("click", (event) => clicks.push(event));
  return { el, clicks };
}

describe("a whole-row button", () => {
  it("identifies a payment with a decorative icon and shows a tick or a chevron", async () => {
    const { el } = await row('payment-icon="card" label="Card ending 0817" description="Paid €25"');
    await expect
      .element(page.getByRole("button", { name: "Card ending 0817 Paid €25", exact: true }))
      .toBeVisible();
    expect(part(el, "icon")?.getAttribute("name")).toBe("card");
    expect(part(el, "icon")?.getAttribute("aria-hidden")).toBe("true");
    const symbol = part(el, "icon")!.shadowRoot!.querySelector("svg")!;
    const drawnWidth =
      (symbol.querySelector("path")!.getBBox().width * symbol.getBoundingClientRect().width) / 16;
    expect(drawnWidth).toBeGreaterThanOrEqual(26);
    expect(part(el, "chevron")?.getAttribute("name")).toBe("chevron-right");
    expect(part(el, "check")).toBeNull();

    el.current = true;
    await el.updateComplete;
    expect(button(el).getAttribute("aria-current")).toBe("true");
    expect(part(el, "check")?.getAttribute("name")).toBe("check");
    expect(part(el, "chevron")).toBeNull();
    expect(getComputedStyle(button(el)).borderTopWidth).toBe("2px");
  });

  it("an answer that opens a step draws a chevron after its amount, on a bordered surface", async () => {
    const { el, clicks } = await row(
      'opens label="Full invoice F/3" description="Booking" amount="€1,000.00"',
    );
    expect(part(el, "chevron")?.getAttribute("name")).toBe("chevron-right");
    expect(part(el, "chevron")?.getAttribute("aria-hidden")).toBe("true");
    expect(part(el, "end")!.lastElementChild).toBe(part(el, "chevron"));
    const drawn = getComputedStyle(button(el));
    expect([drawn.borderTopStyle, drawn.borderTopWidth]).toEqual(["solid", "1px"]);
    expect(drawn.borderTopLeftRadius).not.toBe("0px");
    await userEvent.click(button(el));
    expect(clicks).toHaveLength(1);

    el.opens = false;
    await el.updateComplete;
    expect(part(el, "chevron")).toBeNull();
    expect(getComputedStyle(button(el)).borderTopStyle).toBe("none");
  });

  it("is one button named by its label, description and amount, firing the native click", async () => {
    const { el, clicks } = await row('label="Started" description="Charge it" amount="€7.80"');
    const found = page.getByRole("button", { name: "Started Charge it €7.80", exact: true });
    await expect.element(found).toBeVisible();
    expect(el.shadowRoot!.querySelectorAll("button")).toHaveLength(1);
    await userEvent.click(el);
    expect(clicks).toHaveLength(1);
    expect(clicks[0]!.composed).toBe(true);
    el.focus();
    expect(el.shadowRoot!.activeElement).toBe(button(el));
    await userEvent.keyboard("{Enter}");
    expect(clicks).toHaveLength(2);
  });

  it("puts the label over the description at the start, and the amount at the end across both lines", async () => {
    const { el } = await row('label="Started" description="Charge it" amount="€7.80"');
    const label = part(el, "label")!.getBoundingClientRect();
    const description = part(el, "description")!.getBoundingClientRect();
    const end = part(el, "end")!.getBoundingClientRect();
    expect(description.top).toBeGreaterThanOrEqual(label.bottom);
    expect(label.left).toBe(description.left);
    expect(end.left).toBeGreaterThan(Math.max(label.right, description.right));
    expect(end.top).toBeLessThan(description.top);
    expect(end.bottom).toBeGreaterThan(label.bottom);
    expect(Math.abs(end.right - (el.getBoundingClientRect().right - 20))).toBeLessThan(1);
  });

  const middle = (box: DOMRect) => (box.top + box.bottom) / 2;

  it.each([
    ['label="Take it off the bill" amount="−€17.50"', "label"],
    ['label="Take it off the bill" mark="Manager"', "label"],
    ['label="Started" description="Charge it" amount="€7.80"', "description"],
  ])("centres the words and the end on the row's middle: %s", async (attributes, last) => {
    const { el } = await row(attributes);
    const words = part(el, "label")!.getBoundingClientRect();
    words.height = part(el, last)!.getBoundingClientRect().bottom - words.top;
    const rowMiddle = middle(button(el).getBoundingClientRect());
    expect(Math.abs(middle(words) - rowMiddle)).toBeLessThan(1);
    expect(Math.abs(middle(part(el, "end")!.getBoundingClientRect()) - rowMiddle)).toBeLessThan(1);
  });

  it("draws no description, amount or mark it was not given", async () => {
    const { el } = await row('label="Entry error"');
    expect(part(el, "description")).toBeNull();
    expect(part(el, "amount")).toBeNull();
    expect(part(el, "mark")).toBeNull();
    expect(part(el, "check")).toBeNull();
    expect(el.getBoundingClientRect().height).toBe(60);
  });

  it("draws the mark as a pill at the end, read as part of the name", async () => {
    const { el } = await row('label="Manager special" description="Anything" mark="Manager"');
    expect(part(el, "mark")!.textContent!.trim()).toBe("Manager");
    await expect
      .element(page.getByRole("button", { name: "Manager special Anything Manager" }))
      .toBeVisible();
  });
});

describe("a long unbroken word", () => {
  it("breaks the label and description and keeps the amount at the end, inside a 320px box", async () => {
    const { el } = await row(
      'label="Croquettesofibericohamwithhomemadebechamelandmore" description="Cookedwithgreatcarebythewholekitchenteam" amount="€15.60" current',
    );
    host.style.width = "320px";
    const box = el.getBoundingClientRect();
    expect(box.width).toBe(320);
    for (const name of ["label", "description"])
      expect(part(el, name)!.getBoundingClientRect().right, name).toBeLessThanOrEqual(
        part(el, "amount")!.getBoundingClientRect().left,
      );
    expect(part(el, "amount")!.getBoundingClientRect().right).toBeLessThanOrEqual(box.right);
    expect(part(el, "check")!.getBoundingClientRect().right).toBeLessThanOrEqual(box.right);
    expect(button(el).scrollWidth).toBeLessThanOrEqual(button(el).clientWidth);
  });
});

describe("current", () => {
  it("marks the current answer with a tick at the end and aria-current, still taking a tap", async () => {
    const { el, clicks } = await row('label="Kitchen" description="Making it now" current');
    const check = part(el, "check")!;
    expect([check.localName, check.getAttribute("name"), check.getAttribute("size")]).toEqual([
      "wt-icon",
      "check",
      "lg",
    ]);
    expect(check.textContent).toBe("");
    expect(check.getAttribute("aria-hidden")).toBe("true");
    expect(button(el).getAttribute("aria-current")).toBe("true");
    expect(button(el).hasAttribute("aria-pressed")).toBe(false);
    await userEvent.click(el);
    expect(clicks).toHaveLength(1);
    el.current = false;
    await el.updateComplete;
    expect(part(el, "check")).toBeNull();
    expect(button(el).hasAttribute("aria-current")).toBe(false);
  });
});

describe("chevron", () => {
  it("draws a chevron at the end, centred across both lines, hidden from the row's name", async () => {
    const { el, clicks } = await row(
      'label="Complaint" description="Free or a percentage" chevron',
    );
    const chevron = part(el, "chevron")!;
    expect([
      chevron.localName,
      chevron.getAttribute("name"),
      chevron.getAttribute("size"),
      chevron.getAttribute("aria-hidden"),
    ]).toEqual(["wt-icon", "chevron-right", "lg", "true"]);
    await expect
      .element(page.getByRole("button", { name: "Complaint Free or a percentage", exact: true }))
      .toBeVisible();
    const end = part(el, "end")!.getBoundingClientRect();
    const words = part(el, "label")!.getBoundingClientRect();
    const description = part(el, "description")!.getBoundingClientRect();
    expect(end.left).toBeGreaterThan(Math.max(words.right, description.right));
    expect(Math.abs(end.right - (el.getBoundingClientRect().right - 20))).toBeLessThan(1);
    expect(
      Math.abs((end.top + end.bottom) / 2 - (words.top + description.bottom) / 2),
    ).toBeLessThan(1);
    await userEvent.click(el);
    expect(clicks).toHaveLength(1);
  });

  it("draws none unless asked, and gives way to the spinner while busy", async () => {
    const { el } = await row('label="Burnt dish" description="Free"');
    expect(part(el, "chevron")).toBeNull();
    expect(part(el, "end")).toBeNull();
    el.chevron = true;
    el.busy = true;
    await el.updateComplete;
    expect(part(el, "chevron")).toBeNull();
    expect(part(el, "spinner")).not.toBeNull();
  });

  describe("in a list where some answers have one", () => {
    const amountRight = (el: Element) => part(el, "amount")!.getBoundingClientRect().right;

    it("counts an answer that opens a step as one with a chevron, drawn the same size", async () => {
      const box = (await mount(
        `<div style="width: 360px">
          <wt-answer-row label="Not started yet" amount="−€3.20"></wt-answer-row>
          <wt-answer-row label="Full invoice F/3" amount="€1,000.00" opens></wt-answer-row>
          <wt-answer-row label="Started, don't charge" amount="−€3.20" chevron></wt-answer-row>
        </div>`,
      )) as HTMLElement;
      const [plain, opens, chevron] = [...box.querySelectorAll("wt-answer-row")] as WtAnswerRow[];
      await Promise.all([plain, opens, chevron].map((each) => each!.updateComplete));
      expect(Math.abs(amountRight(opens!) - amountRight(plain!))).toBeLessThan(3);
      expect(Math.abs(amountRight(opens!) - amountRight(chevron!))).toBeLessThan(3);
      expect(part(opens!, "chevron")!.getAttribute("size")).toBe("lg");
      chevron!.chevron = false;
      await Promise.all([plain, opens, chevron].map((each) => each!.updateComplete));
      expect(Math.abs(amountRight(opens!) - amountRight(plain!))).toBeLessThan(3);
    });

    async function list() {
      const box = (await mount(
        `<div style="width: 360px">
          <wt-answer-row label="Not started yet" description="Cancel it" amount="−€3.20"></wt-answer-row>
          <wt-answer-row label="Started, still charge" amount="€0.00" chevron></wt-answer-row>
          <wt-answer-row label="Started, don't charge" amount="−€3.20" chevron></wt-answer-row>
        </div>`,
      )) as HTMLElement;
      const rows = [...box.querySelectorAll("wt-answer-row")];
      await Promise.all(rows.map((each) => each.updateComplete));
      return { box, rows: rows as [WtAnswerRow, WtAnswerRow, WtAnswerRow] };
    }

    it("keeps a chevron's room at the end of an answer with none, so every amount lines up", async () => {
      const { rows } = await list();
      const [plain, charged, free] = rows;
      expect(part(plain, "chevron")).toBeNull();
      expect(amountRight(plain)).toBeCloseTo(amountRight(charged), 0);
      expect(amountRight(plain)).toBeCloseTo(amountRight(free), 0);
      expect(amountRight(plain)).toBeLessThan(plain.getBoundingClientRect().right - 20 - 16);
      await expect
        .element(
          page.getByRole("button", { name: "Not started yet Cancel it −€3.20", exact: true }),
        )
        .toBeVisible();
    });

    it("gives the room back once no answer in the list has a chevron, and takes it again when one does", async () => {
      const { rows } = await list();
      const [plain, charged, free] = rows;
      charged.chevron = false;
      free.chevron = false;
      await Promise.all(rows.map((each) => each.updateComplete));
      const edge = plain.getBoundingClientRect().right - 20;
      for (const each of rows) expect(amountRight(each)).toBeCloseTo(edge, 0);
      free.chevron = true;
      await Promise.all(rows.map((each) => each.updateComplete));
      expect(amountRight(plain)).toBeCloseTo(amountRight(free), 0);
      expect(amountRight(charged)).toBeCloseTo(amountRight(free), 0);
      expect(amountRight(plain)).toBeLessThan(edge - 16);
    });

    it("gives the room back once the answer with the chevron leaves the list, and takes it for one that joins", async () => {
      const { box, rows } = await list();
      const [plain, charged, free] = rows;
      charged.remove();
      free.remove();
      charged.chevron = false;
      await Promise.all([plain.updateComplete, charged.updateComplete]);
      const edge = plain.getBoundingClientRect().right - 20;
      expect(amountRight(plain)).toBeCloseTo(edge, 0);
      box.append(free);
      await Promise.all([plain.updateComplete, free.updateComplete]);
      expect(amountRight(plain)).toBeCloseTo(amountRight(free), 0);
      expect(amountRight(plain)).toBeLessThan(edge - 16);
    });

    it("keeps no room for a hidden answer's chevron, and keeps it again once that answer shows", async () => {
      const { rows } = await list();
      const [plain, charged, free] = rows;
      charged.toggleAttribute("hidden", true);
      free.hidden = true;
      await Promise.all(rows.map((each) => each.updateComplete));
      const edge = plain.getBoundingClientRect().right - 20;
      expect(amountRight(plain)).toBeCloseTo(edge, 0);
      charged.toggleAttribute("hidden", false);
      await Promise.all(rows.map((each) => each.updateComplete));
      expect(amountRight(plain)).toBeCloseTo(amountRight(charged), 0);
      expect(amountRight(plain)).toBeLessThan(edge - 16);
      charged.hidden = true;
      await Promise.all(rows.map((each) => each.updateComplete));
      expect(amountRight(plain)).toBeCloseTo(edge, 0);
    });

    it("keeps each amount where it was while its answer is busy", async () => {
      const { rows } = await list();
      const idle = rows.map(amountRight);
      for (const each of rows) each.busy = true;
      await Promise.all(rows.map((each) => each.updateComplete));
      for (const each of rows) expect(part(each, "spinner")).not.toBeNull();
      expect(rows.map(amountRight)).toEqual(idle);
      const { el } = await row('label="Elsewhere" amount="€1.00" busy');
      const spinnerRight = part(el, "spinner")!.getBoundingClientRect().right;
      expect(spinnerRight).toBeCloseTo(el.getBoundingClientRect().right - 20, 0);
    });

    it("leaves an answer in another list as it is", async () => {
      await list();
      const { el } = await row('label="Elsewhere" amount="€1.00"');
      expect(amountRight(el)).toBeCloseTo(el.getBoundingClientRect().right - 20, 0);
    });
  });
});

describe("busy and disabled", () => {
  it("while busy shows a spinner, marks the button aria-busy and lets no tap or key through", async () => {
    const { el, clicks } = await row('label="Kitchen" amount="€7.80" busy');
    expect(button(el).getAttribute("aria-busy")).toBe("true");
    expect(part(el, "spinner")).not.toBeNull();
    await userEvent.click(el);
    button(el).focus();
    await userEvent.keyboard("{Enter}");
    el.click();
    expect(clicks).toEqual([]);
    el.busy = false;
    await el.updateComplete;
    expect(button(el).hasAttribute("aria-busy")).toBe(false);
    expect(part(el, "spinner")).toBeNull();
    await userEvent.click(el);
    expect(clicks).toHaveLength(1);
  });

  it("takes no click from a Space press begun while busy and released after; a fresh press clicks", async () => {
    const { el, clicks } = await row('label="Kitchen" amount="€7.80" busy');
    button(el).focus();
    await userEvent.keyboard("{ >}");
    el.busy = false;
    await el.updateComplete;
    await userEvent.keyboard("{/ }");
    expect(clicks).toEqual([]);
    await userEvent.keyboard(" ");
    expect(clicks).toHaveLength(1);
  });

  it("disabled, is a disabled button that takes no tap", async () => {
    const { el, clicks } = await row('label="Kitchen" disabled');
    expect(button(el).disabled).toBe(true);
    await userEvent.click(el, { force: true });
    el.click();
    expect(clicks).toEqual([]);
  });
});

it("draws a line under each answer and none above", async () => {
  await mount(
    '<div><wt-answer-row label="Kitchen"></wt-answer-row><wt-answer-row label="Bar"></wt-answer-row></div>',
  );
  const rows = [...host.querySelectorAll<WtAnswerRow>("wt-answer-row")];
  await Promise.all(rows.map((each) => each.updateComplete));
  const [first, last] = rows.map((each) => getComputedStyle(button(each)));
  expect([first!.borderTopStyle, first!.borderBottomStyle, first!.borderBottomWidth]).toEqual([
    "none",
    "solid",
    "1px",
  ]);
  expect(last!.borderTopStyle).toBe("none");
  expect(last!.borderBottomColor).toBe(first!.borderBottomColor);
  expect(first!.minHeight).toBe(last!.minHeight);
});

describe.each(["light", "dark"] as const)("painted from tokens (%s theme)", (theme) => {
  it("draws the line under, the words, the amount, the mark and the tick from tokens", async () => {
    const el = (await mountThemed(
      '<wt-answer-row label="Started" description="Charge it" amount="€7.80" mark="Manager" current></wt-answer-row>',
      theme,
    )) as WtAnswerRow;
    const probe = document.createElement("span");
    host.append(probe);
    const read = (token: string) => {
      probe.style.color = `var(${token})`;
      return getComputedStyle(probe).color;
    };
    const muted = read("--wt-color-text-muted");
    const text = read("--wt-color-text");

    host.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-color-sheet-pill", "rgb(4, 5, 6)");
    host.style.setProperty("--wt-menu-row-padding-start", "21px");
    host.style.setProperty("--wt-menu-row-label-size", "17px");
    host.style.setProperty("--wt-font-size-sm", "11px");

    const row = getComputedStyle(button(el));
    expect([row.borderBottomStyle, row.borderBottomWidth, row.borderBottomColor]).toEqual([
      "solid",
      "1px",
      "rgb(1, 2, 3)",
    ]);
    expect(row.borderTopStyle).toBe("none");
    expect([row.paddingTop, row.paddingLeft, row.paddingRight]).toEqual(["8px", "21px", "21px"]);
    expect([row.display, row.gridTemplateColumns.split(" ").length]).toEqual(["grid", 2]);
    expect([row.rowGap, row.columnGap, row.minHeight]).toEqual(["2px", "12px", "60px"]);
    const label = getComputedStyle(part(el, "label")!);
    expect([label.fontSize, label.fontWeight, label.color]).toEqual(["17px", "600", text]);
    const description = getComputedStyle(part(el, "description")!);
    expect([description.fontSize, description.color]).toEqual(["12.5px", muted]);
    const amount = getComputedStyle(part(el, "amount")!);
    expect([amount.fontSize, amount.fontVariantNumeric, amount.color]).toEqual([
      "15px",
      "tabular-nums",
      text,
    ]);
    const mark = getComputedStyle(part(el, "mark")!);
    expect([mark.backgroundColor, mark.color, mark.fontSize, mark.fontWeight]).toEqual([
      "rgb(4, 5, 6)",
      text,
      "11px",
      "600",
    ]);
    expect([mark.paddingTop, mark.paddingLeft, mark.borderTopLeftRadius]).toEqual([
      "2px",
      "8px",
      "9999px",
    ]);
    host.style.setProperty("--wt-color-primary", "rgb(10, 11, 12)");
    expect(getComputedStyle(part(el, "check")!).color).toBe("rgb(10, 11, 12)");
  });

  it("draws its chevron in the muted text colour", async () => {
    const el = (await mountThemed(
      '<wt-answer-row label="Complaint" chevron></wt-answer-row>',
      theme,
    )) as WtAnswerRow;
    host.style.setProperty("--wt-color-text-muted", "rgb(13, 14, 15)");
    expect(getComputedStyle(part(el, "chevron")!).color).toBe("rgb(13, 14, 15)");
  });

  it("fills its mark in a colour that stands out from the sheet it sits in", async () => {
    const el = (await mountThemed(
      '<wt-answer-row label="Manager special" mark="Manager"></wt-answer-row>',
      theme,
    )) as WtAnswerRow;
    const probe = document.createElement("span");
    host.append(probe);
    probe.style.color = "var(--wt-color-surface)";
    expect(getComputedStyle(part(el, "mark")!).backgroundColor).not.toBe(
      getComputedStyle(probe).color,
    );
  });

  it("draws a danger answer's label in the danger colour", async () => {
    const el = (await mountThemed(
      '<wt-answer-row label="Cancel" tone="danger"></wt-answer-row>',
      theme,
    )) as WtAnswerRow;
    host.style.setProperty("--wt-color-danger", "rgb(7, 8, 9)");
    expect(getComputedStyle(part(el, "label")!).color).toBe("rgb(7, 8, 9)");
  });
});
