import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { CALENDAR_COLOURS } from "@waitron/shared";
import { setLocale } from "@waitron/dashboard-kit";
import type { LeaveCoordinator } from "@waitron/ui";
import { cleanup, host, mount } from "@waitron/ui/src/test-helpers.js";
import type { PainterFrame } from "./painter-frame.js";
import type { PaintGrid } from "./paint-grid.js";
import { SEASON_TINT_TOKENS, SPECIAL_DAY_LINE } from "./season-tint.js";
import "./painter-frame.js";
import "./paint-grid.js";

afterEach(() => {
  cleanup();
  setLocale("en");
});

const MARKUP = `<button data-test="opener">Edit</button>
  <painter-frame heading="Winter week">
    <span slot="picker" data-test="picker">Winter · 1 Dec – 28 Feb</span>
    <a slot="link" href="#periods" data-test="link">Periods</a>
    <div slot="row" data-test="row">Paint: Breakfast · Lunch</div>
    <paint-grid data-test="content"></paint-grid>
  </painter-frame>`;

async function open(dirty = false) {
  await mount(MARKUP);
  const root = host;
  const frame = root.querySelector<PainterFrame>("painter-frame")!;
  const grid = root.querySelector<PaintGrid>("paint-grid")!;
  grid.columns = [
    { key: "mon", label: "Monday" },
    { key: "tue", label: "Tuesday" },
  ];
  grid.days = new Map([
    ["mon", []],
    ["tue", []],
  ]);
  grid.periods = [{ id: "lunch", name: "Lunch", colour: "green" }];
  grid.cutover = "06:00";
  grid.closedErases = true;
  frame.scope = { id: {} };
  frame.dirty = dirty;
  const opener = root.querySelector<HTMLButtonElement>("[data-test=opener]")!;
  opener.addEventListener("click", () => (frame.open = true));
  opener.focus();
  opener.click();
  await frame.updateComplete;
  await modal(frame).updateComplete;
  return {
    frame,
    opener,
    setDirty(value: boolean) {
      frame.dirty = value;
      return frame.updateComplete;
    },
  };
}
const modal = (frame: PainterFrame) =>
  frame.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>("wt-modal")!;
const part = <T extends Element = HTMLElement>(frame: PainterFrame, selector: string) =>
  frame.shadowRoot!.querySelector<T>(selector)!;
const save = (frame: PainterFrame) =>
  part<HTMLElementTagNameMap["wt-button"]>(frame, "[data-test=save]");
const cancel = (frame: PainterFrame) =>
  part<HTMLElementTagNameMap["wt-button"]>(frame, "[data-test=cancel]");
const dismiss = (frame: PainterFrame) =>
  part<HTMLElementTagNameMap["wt-button"]>(frame, "[data-test=dismiss]");
function closed(frame: PainterFrame) {
  return new Promise<void>((resolve) =>
    frame.addEventListener("painter-close", () => resolve(), { once: true }),
  );
}

test("opens as a modal dialog covering the page, named by its heading", async () => {
  const { frame } = await open();
  const dialog = modal(frame).shadowRoot!.querySelector("dialog")!;
  expect(dialog.open).toBe(true);
  expect(dialog.matches(":modal")).toBe(true);
  expect(modal(frame).size).toBe("full");
  expect(modal(frame).getAttribute("aria-label")).toBe("Winter week");
  expect(part(frame, "h2").textContent).toBe("Winter week");
});

test("the bar stays in view while the paint grid scrolls, and the grid fills the space under it", async () => {
  const old = [window.innerWidth, window.innerHeight];
  try {
    // Short enough that the day's hours cannot all show at once.
    await page.viewport(1280, 500);
    const { frame } = await open();
    const bar = part(frame, "header");
    const content = frame
      .querySelector<PaintGrid>("paint-grid")!
      .shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    const body = modal(frame).shadowRoot!.querySelector<HTMLElement>(".body")!;
    const before = bar.getBoundingClientRect();
    const box = frame.querySelector("paint-grid")!.getBoundingClientRect();
    const row = frame.querySelector<HTMLElement>("[data-test=row]")!.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(row.bottom - 1);
    expect(row.top).toBeGreaterThanOrEqual(before.bottom - 1);
    expect(box.height).toBeGreaterThan(0);
    expect(box.height, "the content box is bounded, not as tall as what it holds").toBeLessThan(
      window.innerHeight,
    );
    expect(
      Math.abs(box.bottom - part(frame, ".frame").getBoundingClientRect().bottom),
    ).toBeLessThan(1);
    expect(content.getBoundingClientRect().top).toBeGreaterThanOrEqual(box.top - 1);
    expect(Math.abs(content.getBoundingClientRect().bottom - box.bottom)).toBeLessThan(1);
    expect(content.scrollHeight).toBeGreaterThan(content.clientHeight);
    expect(body.scrollHeight, "the dialog body itself has nothing to scroll").toBe(
      body.clientHeight,
    );
    content.scrollTop = 150;
    expect(content.scrollTop).toBe(150);
    const after = bar.getBoundingClientRect();
    expect(after.top).toBe(before.top);
    expect(after.bottom).toBe(before.bottom);
    expect(after.top).toBeGreaterThanOrEqual(0);
  } finally {
    await page.viewport(old[0]!, old[1]!);
  }
});

test("a phone footer keeps the refusal above Save and both buttons below the scrolling grid", async () => {
  const previous = [window.innerWidth, window.innerHeight] as const;
  try {
    await page.viewport(390, 667);
    const { frame } = await open(true);
    frame.phoneFooter = true;
    frame.refusal = "Try saving again.";
    await frame.updateComplete;
    const grid = frame.querySelector("paint-grid")!;
    const scroll = grid.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    const before = save(frame).getBoundingClientRect();
    const error = part(frame, '[role="alert"]');
    expect(before.top).toBeGreaterThanOrEqual(grid.getBoundingClientRect().bottom);
    expect(before.top - error.getBoundingClientRect().bottom).toBe(12);
    expect(error.textContent).toBe("Try saving again.");
    expect(cancel(frame).getBoundingClientRect().top).toBe(before.top);
    expect(before.bottom).toBeLessThanOrEqual(window.innerHeight);
    scroll.scrollTop = 100;
    expect(scroll.scrollTop).toBe(100);
    expect(save(frame).getBoundingClientRect().top).toBe(before.top);
  } finally {
    await page.viewport(...previous);
  }
});

test("Save is quiet and disabled until the host's draft changed, and fires painter-save only then", async () => {
  const { frame, setDirty } = await open();
  const saves: Event[] = [];
  frame.addEventListener("painter-save", (event) => saves.push(event));
  expect(save(frame).variant).toBe("secondary");
  expect(save(frame).disabled).toBe(true);
  part(frame, "[data-test=save]").click();
  expect(saves).toHaveLength(0);
  await setDirty(true);
  expect(save(frame).variant).toBe("primary");
  expect(save(frame).disabled).toBe(false);
  save(frame).click();
  expect(saves).toHaveLength(1);
  expect(saves[0]!.bubbles && saves[0]!.composed).toBe(true);
});

test("while a save is in flight Save shows it, and nothing closes the frame", async () => {
  const { frame } = await open(true);
  const saves: Event[] = [];
  frame.addEventListener("painter-save", (event) => saves.push(event));
  frame.busy = true;
  await frame.updateComplete;
  expect(save(frame).loading).toBe(true);
  expect(cancel(frame).disabled).toBe(true);
  expect(dismiss(frame).disabled).toBe(true);
  save(frame).click();
  expect(saves).toHaveLength(0);
  expect(await modal(frame).requestClose("escape")).toBe(false);
  expect(frame.open).toBe(true);
});

test("while a save is in flight, ✕ and Cancel activated by script still leave the frame open", async () => {
  const { frame } = await open(true);
  const closes: Event[] = [];
  frame.addEventListener("painter-close", (event) => closes.push(event));
  frame.busy = true;
  await frame.updateComplete;
  dismiss(frame).click();
  cancel(frame).click();
  await frame.updateComplete;
  await modal(frame).updateComplete;
  expect(frame.open).toBe(true);
  expect(modal(frame).open).toBe(true);
  expect(closes).toHaveLength(0);
});

test("an Escape in the same moment a save starts, before the frame redraws, neither asks nor closes", async () => {
  const { frame } = await open(true);
  const asked: unknown[] = [];
  frame.coordinator = {
    request: async (request: unknown) => {
      asked.push(request);
      return "proceeded";
    },
  } as unknown as LeaveCoordinator;
  await frame.updateComplete;
  frame.busy = true;
  expect(modal(frame).dismissible).toBe(true);
  expect(await modal(frame).requestClose("escape")).toBe(false);
  await frame.updateComplete;
  expect(asked).toEqual([]);
  expect(frame.open).toBe(true);
  expect(modal(frame).open).toBe(true);
});

test("a refusal shows beside Save", async () => {
  const { frame } = await open(true);
  expect(frame.shadowRoot!.querySelector("[data-error]")).toBeNull();
  frame.refusal = "The change could not be saved.";
  await frame.updateComplete;
  const message = part(frame, "[data-error]");
  expect(message.matches("header > .form-message")).toBe(true);
  expect(message.getAttribute("role")).toBe("alert");
  expect(message.textContent?.trim()).toBe("The change could not be saved.");
  const said = message.getBoundingClientRect();
  const button = save(frame).getBoundingClientRect();
  expect(Math.abs(said.right - button.right)).toBeLessThan(1);
  expect(said.top).toBeGreaterThanOrEqual(button.bottom - 1);
});

describe("closing an unchanged frame", () => {
  test.each([
    ["the close button", (frame: PainterFrame) => dismiss(frame).click()],
    ["Cancel", (frame: PainterFrame) => cancel(frame).click()],
    [
      "Escape",
      async (frame: PainterFrame) => {
        cancel(frame).focus();
        await userEvent.keyboard("{Escape}");
      },
    ],
  ])("%s closes at once and hands focus back to the opener", async (_name, act) => {
    const { frame, opener } = await open();
    const close = closed(frame);
    await act(frame);
    await close;
    expect(frame.open).toBe(false);
    expect(document.activeElement).toBe(opener);
  });
});

test("the host closing the frame sends painter-close too", async () => {
  const { frame } = await open();
  const close = closed(frame);
  frame.open = false;
  await close;
  expect(modal(frame).shadowRoot!.querySelector("dialog")!.open).toBe(false);
});

/** Season names are the venue's own, so a heading can be longer than any bar's line. */
const LONG_HEADING = {
  en: "Summer high season with the terrace open week",
  es: "Semana de Temporada alta de verano con la terraza abierta",
};
describe.each(["en", "es"] as const)("the bar's width (%s)", (locale) => {
  test.each([390, 1280])("at %i px", async (width) => {
    const old = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(width, 800);
      setLocale(locale);
      const { frame } = await open();
      frame.heading = LONG_HEADING[locale];
      await frame.updateComplete;
      const required = [dismiss(frame), part(frame, "h2"), cancel(frame), save(frame)];
      for (const each of required) {
        const box = each.getBoundingClientRect();
        expect(box.width).toBeGreaterThan(0);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width + 1);
        expect(box.top).toBeGreaterThanOrEqual(0);
      }
      const title = part(frame, "h2");
      expect(title.scrollWidth, "the heading is not cut short").toBeLessThanOrEqual(
        title.clientWidth,
      );
      for (const name of ["picker", "link"]) {
        const box = frame.querySelector(`[data-test=${name}]`)!.getBoundingClientRect();
        const room = part(frame, `.${name}`).getBoundingClientRect();
        expect(box.width).toBeGreaterThan(0);
        expect(box.left).toBeGreaterThanOrEqual(room.left - 1);
        expect(box.right, `${name} fits its place in the bar`).toBeLessThanOrEqual(room.right + 1);
        expect(box.right).toBeLessThanOrEqual(width + 1);
      }
      const tops = [
        ...required,
        frame.querySelector("[data-test=picker]")!,
        frame.querySelector("[data-test=link]")!,
      ].map((each) => each.getBoundingClientRect());
      const sameLine = (a: DOMRect, b: DOMRect) => a.top < b.bottom && b.top < a.bottom;
      const first = tops[0]!;
      for (const box of tops.slice(1, 4)) expect(sameLine(first, box)).toBe(true);
      if (width === 1280) for (const box of tops.slice(4)) expect(sameLine(first, box)).toBe(true);
    } finally {
      await page.viewport(old[0]!, old[1]!);
    }
  });
});

/** The words of an element's text that its lines break inside. */
function brokenWords(el: Element): string[] {
  const text = [...el.childNodes].find(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim(),
  )!;
  const broken: string[] = [];
  for (const match of text.textContent!.matchAll(/\S+/g)) {
    const range = document.createRange();
    range.setStart(text, match.index);
    range.setEnd(text, match.index + match[0].length);
    const tops = new Set([...range.getClientRects()].map((box) => Math.round(box.top)));
    if (tops.size > 1) broken.push(match[0]);
  }
  return broken;
}
describe.each([
  ["en", "Delete"],
  ["es", "Eliminar"],
] as const)("a heading beside an action in the bar (%s)", (locale, action) => {
  test.each([390, 1280])(
    "at %i px breaks between words only, and keeps every button on screen",
    async (width) => {
      const old = [window.innerWidth, window.innerHeight];
      try {
        await page.viewport(width, 800);
        setLocale(locale);
        const { frame } = await open();
        const remove = document.createElement("wt-button");
        remove.slot = "actions";
        remove.setAttribute("variant", "secondary");
        remove.textContent = action;
        frame.append(remove);
        frame.heading = "Christmas company dinners";
        await frame.updateComplete;
        await remove.updateComplete;
        const title = part(frame, "h2");
        expect(brokenWords(title)).toEqual([]);
        for (const each of [dismiss(frame), remove, cancel(frame), save(frame), title]) {
          const box = each.getBoundingClientRect();
          expect(box.width).toBeGreaterThan(0);
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(width + 1);
        }
        const quit = cancel(frame).getBoundingClientRect();
        const at = remove.getBoundingClientRect();
        expect(at.top, "Delete sits on Cancel's line").toBeLessThan(quit.bottom);
        expect(at.bottom).toBeGreaterThan(quit.top);
        const sameLine = (a: Element, b: Element) => {
          const [x, y] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
          return x.top < y.bottom && y.top < x.bottom;
        };
        expect(sameLine(title, cancel(frame))).toBe(width === 1280);
        for (const readOnly of [true, false]) {
          frame.readOnly = readOnly;
          if (!readOnly) remove.remove();
          await frame.updateComplete;
          expect(sameLine(title, dismiss(frame)), "the heading is back on the first line").toBe(
            true,
          );
        }
      } finally {
        await page.viewport(old[0]!, old[1]!);
      }
    },
  );
});

test("a link in the link slot is drawn in the primary text colour", async () => {
  const { frame } = await open();
  const probe = document.createElement("span");
  probe.style.color = "var(--wt-color-primary-text)";
  frame.append(probe);
  const link = frame.querySelector<HTMLElement>("[data-test=link]")!;
  expect(getComputedStyle(probe).color).not.toBe(getComputedStyle(document.body).color);
  expect(getComputedStyle(link).color).toBe(getComputedStyle(probe).color);
});

test("read-only: only ✕ is offered, and it closes without asking", async () => {
  const { frame } = await open();
  frame.readOnly = true;
  await frame.updateComplete;
  expect(part(frame, "[data-test=cancel]")).toBeNull();
  expect(part(frame, "[data-test=save]")).toBeNull();
  expect(part(frame, ".actions")).toBeNull();
  const saves: Event[] = [];
  frame.addEventListener("painter-save", (event) => saves.push(event));
  const done = closed(frame);
  dismiss(frame).click();
  await done;
  expect(saves).toEqual([]);
});

test("an actions slot sits in the bar between Cancel and Save, apart from Save, and stays put while the grid scrolls", async () => {
  const old = [window.innerWidth, window.innerHeight];
  try {
    await page.viewport(1280, 500);
    const { frame } = await open();
    const remove = document.createElement("wt-button");
    remove.slot = "actions";
    remove.textContent = "Delete";
    frame.append(remove);
    await frame.updateComplete;
    expect(remove.assignedSlot?.name).toBe("actions");
    const bar = part(frame, ".bar");
    expect(bar.contains(remove.assignedSlot)).toBe(true);
    await expect.poll(() => bar.hasAttribute("data-actions")).toBe(true);
    await frame.updateComplete;
    const at = remove.getBoundingClientRect();
    const quit = cancel(frame).getBoundingClientRect();
    expect(at.width).toBeGreaterThan(0);
    expect(at.left).toBeGreaterThanOrEqual(quit.right);
    expect(save(frame).getBoundingClientRect().left - at.right).toBeGreaterThanOrEqual(16);
    expect(at.top).toBeLessThan(quit.bottom);
    expect(at.bottom).toBeGreaterThan(quit.top);
    const content = frame
      .querySelector<PaintGrid>("paint-grid")!
      .shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    content.scrollTop = 150;
    expect(content.scrollTop).toBe(150);
    expect(remove.getBoundingClientRect().top).toBe(at.top);
  } finally {
    await page.viewport(old[0]!, old[1]!);
  }
});

test.each([390, 1280])(
  "without an action, Cancel and Save keep their usual gap and the heading its room (%i px)",
  async (width) => {
    const old = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(width, 800);
      const { frame } = await open();
      const gap = parseFloat(getComputedStyle(part(frame, ".actions")).columnGap);
      expect(gap).toBe(8);
      const quit = cancel(frame).getBoundingClientRect();
      const keep = save(frame).getBoundingClientRect();
      expect(Math.abs(keep.left - quit.right - gap)).toBeLessThanOrEqual(0.5);
      if (width === 390) {
        const sameLine = (a: Element, b: Element) => {
          const [x, y] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
          return x.top < y.bottom && y.top < x.bottom;
        };
        const title = part(frame, "h2");
        for (const each of [dismiss(frame), cancel(frame), save(frame)]) {
          expect(sameLine(title, each)).toBe(true);
        }
      }
    } finally {
      await page.viewport(old[0]!, old[1]!);
    }
  },
);

test("read-only: the actions slot is not shown", async () => {
  const { frame } = await open();
  const remove = document.createElement("button");
  remove.slot = "actions";
  remove.textContent = "Delete";
  frame.append(remove);
  await frame.updateComplete;
  expect(remove.assignedSlot?.name).toBe("actions");
  frame.readOnly = true;
  await frame.updateComplete;
  expect(remove.assignedSlot).toBeNull();
  expect(remove.getBoundingClientRect().width).toBe(0);
});

describe("the band in what the painter edits", () => {
  const band = (frame: PainterFrame) => frame.shadowRoot!.querySelector<HTMLElement>(".band");
  function painted(frame: PainterFrame, value: string) {
    const probe = document.createElement("span");
    probe.style.backgroundColor = value;
    frame.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  }

  test("draws no band unless told what it edits", async () => {
    const { frame } = await open();
    expect(band(frame)).toBeNull();
  });

  test("a season's band runs the header's full width above the bar, in that season's line colour", async () => {
    const { frame } = await open();
    for (const colour of CALENDAR_COLOURS) {
      frame.band = colour;
      await frame.updateComplete;
      const drawn = band(frame)!;
      expect(drawn, colour).not.toBeNull();
      expect(drawn.getAttribute("aria-hidden")).toBe("true");
      expect(getComputedStyle(drawn).backgroundColor, colour).toBe(
        painted(frame, SEASON_TINT_TOKENS[colour].line),
      );
      const box = drawn.getBoundingClientRect();
      const bar = part(frame, ".bar").getBoundingClientRect();
      expect(box.height).toBeGreaterThan(0);
      expect(Math.abs(box.width - bar.width)).toBeLessThanOrEqual(1);
      expect(box.bottom).toBeLessThanOrEqual(bar.top);
    }
  });

  test("the hours editor band meets the top and both edges of the modal", async () => {
    const { frame } = await open();
    frame.phoneFooter = true;
    frame.band = "special";
    await frame.updateComplete;
    const edge = modal(frame).shadowRoot!.querySelector('[part="body"]')!.getBoundingClientRect();
    const drawn = band(frame)!.getBoundingClientRect();
    expect(drawn.left).toBeCloseTo(edge.left, 0);
    expect(drawn.right).toBeCloseTo(edge.right, 0);
    expect(drawn.top).toBeCloseTo(edge.top, 0);
  });

  test("a special day's band is the special-day purple", async () => {
    const { frame } = await open();
    frame.band = "special";
    await frame.updateComplete;
    const special = painted(frame, SPECIAL_DAY_LINE);
    expect(special).toBe(painted(frame, "var(--wt-color-palette-purple)"));
    expect(getComputedStyle(band(frame)!).borderTopColor).toBe(special);
    expect(getComputedStyle(band(frame)!).borderTopStyle).toBe("solid");
    expect(band(frame)!.getAttribute("aria-hidden")).toBe("true");
  });

  test("the band stays put while the grid scrolls, and a viewer sees it too", async () => {
    const old = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(1280, 500);
      const { frame } = await open();
      frame.band = "green";
      await frame.updateComplete;
      const top = band(frame)!.getBoundingClientRect().top;
      const content = frame
        .querySelector<PaintGrid>("paint-grid")!
        .shadowRoot!.querySelector<HTMLElement>(".scroll")!;
      content.scrollTop = 150;
      expect(content.scrollTop).toBe(150);
      expect(band(frame)!.getBoundingClientRect().top).toBe(top);
      frame.readOnly = true;
      await frame.updateComplete;
      expect(band(frame)).not.toBeNull();
      expect(band(frame)!.getBoundingClientRect().height).toBeGreaterThan(0);
    } finally {
      await page.viewport(old[0]!, old[1]!);
    }
  });

  test("at 390 px a band leaves ✕, the heading, Cancel and Save on screen", async () => {
    const old = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(390, 800);
      expect(window.innerWidth).toBe(390);
      const { frame } = await open();
      frame.band = "special";
      await frame.updateComplete;
      for (const [name, element] of [
        ["✕", dismiss(frame)],
        ["heading", part(frame, "h2")],
        ["Cancel", cancel(frame)],
        ["Save", save(frame)],
      ] as const) {
        const box = element.getBoundingClientRect();
        expect(box.width, name).toBeGreaterThan(0);
        expect(box.left, name).toBeGreaterThanOrEqual(0);
        expect(box.right, name).toBeLessThanOrEqual(391);
      }
    } finally {
      await page.viewport(old[0]!, old[1]!);
    }
  });
});
