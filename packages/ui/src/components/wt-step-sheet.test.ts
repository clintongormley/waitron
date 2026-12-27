import { afterEach, beforeEach, describe, expect, it, onTestFinished, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import {
  accessibleDialogs,
  actionSheetPart,
  cleanup,
  elementPixels,
  endSlide,
  expectShownOnlyAt,
  frames,
  host,
  mount,
  mountInShadowRoot,
  recordFrames,
  slidIn,
  transitionsOf,
  endSlideOf,
  leavingMove,
  SLOW_SHEET,
} from "../test-helpers.js";
import { mountThemed } from "../a11y-helpers.js";
import { applyTokens } from "../tokens/index.js";
import type { WtRowActions } from "./wt-row-actions.js";
import type { WtStepSheet } from "./wt-step-sheet.js";
import "./wt-row-actions.js";
import "./wt-menu-row.js";
import "./wt-icon.js";
import { formMessage } from "./wt-form-actions.js";
import { css, render } from "lit";
import { menuSheetBackIconStyles, menuSheetBackStyles } from "./menu-sheet-styles.js";
import "./wt-step-sheet.js";
import "./wt-answer-row.js";
import "./wt-count-row.js";
import "./wt-dialog.js";
import "./wt-combobox.js";
import "./wt-form-actions.js";
import type { WtDialog } from "./wt-dialog.js";
import { openWindows, surfaceOutside } from "../modal-layer.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateReducedMotion: (reducedMotion: "reduce" | "no-preference" | null) => Promise<void>;
    emulateReducedTransparency: (reduced: boolean) => Promise<void>;
  }
}

afterEach(cleanup);

const layer = (el: Element) => el.shadowRoot!.querySelector<HTMLElement>('[part="layer"]')!;
const sheet = (el: Element) => el.shadowRoot!.querySelector<HTMLElement>('[part="sheet"]')!;
const veil = (el: Element) => getComputedStyle(layer(el), "::before");
const nativeDialog = (el: Element) =>
  el.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
const veiled = (of: CSSStyleDeclaration) =>
  of.content !== "none" && of.display !== "none" && of.visibility === "visible";
const handle = (el: Element) => el.shadowRoot!.querySelector<HTMLElement>('[part="handle"]')!;
const back = (el: Element) => el.shadowRoot!.querySelector<HTMLButtonElement>('[part="back"]');

const ROWS =
  '<button disabled>Not now</button><button aria-disabled="true">Nor this</button><button>Entry error</button><button>Item not available</button>';

async function openSheet(attributes = "", rows = ROWS) {
  const el = (await mount(
    `<wt-step-sheet heading="Why?" ${attributes}>${rows}</wt-step-sheet>`,
  )) as WtStepSheet;
  el.open = true;
  await el.updateComplete;
  return el;
}

async function openAnchoredSheet(place: string, attributes = "") {
  const el = (await mount(
    `<wt-step-sheet heading="Move to station" ${attributes}>${ROWS}</wt-step-sheet>`,
  )) as WtStepSheet;
  const opener = document.createElement("button");
  opener.textContent = "⋮";
  opener.style.cssText = `position: fixed; width: 44px; height: 44px; ${place}`;
  host.append(opener);
  el.anchor = opener;
  el.open = true;
  await el.updateComplete;
  return { el, opener: opener.getBoundingClientRect() };
}

async function anchoredSheet(place: string, attributes = "") {
  const opened = await openAnchoredSheet(place, attributes);
  await slidIn(sheet(opened.el));
  return opened;
}

function deepActive(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

async function stillMotion() {
  await commands.emulateReducedMotion("reduce");
  onTestFinished(() => commands.emulateReducedMotion(null));
}

describe("opening and closing", () => {
  it("shows nothing until opened, then shows a dialog named by its heading, focusing the first enabled row", async () => {
    const el = (await mount(
      `<wt-step-sheet heading="Why?">${ROWS}</wt-step-sheet>`,
    )) as WtStepSheet;
    expect(layer(el).matches(":popover-open")).toBe(false);
    expect(page.getByRole("dialog").query()).toBeNull();
    el.open = true;
    await el.updateComplete;
    expect(el.hasAttribute("open")).toBe(true);
    await expect.element(page.getByRole("dialog", { name: "Why?" })).toBeVisible();
    expect(deepActive()).toBe(el.querySelectorAll("button")[2]);
  });

  it("focuses a row marked as the start ahead of an earlier control, inside a group too", async () => {
    for (const marked of [
      "<button data-sheet-start>Not started yet</button>",
      '<div role="group"><button data-sheet-start>Not started yet</button></div>',
    ]) {
      await openSheet("", `<button>Fewer</button>${marked}<button>Started</button>`);
      expect(deepActive()?.textContent).toBe("Not started yet");
      cleanup();
    }
  });

  it("passes over a disabled row marked as the start, to the first enabled control", async () => {
    for (const marked of [
      "<button data-sheet-start disabled>Not started yet</button>",
      '<button data-sheet-start aria-disabled="true">Not started yet</button>',
    ]) {
      await openSheet("", `<button>Fewer</button>${marked}<button>Started</button>`);
      expect(deepActive()?.textContent).toBe("Fewer");
      cleanup();
    }
  });

  it("passes over a row marked as the start that cannot take focus, to the first enabled control", async () => {
    for (const marked of [
      "<button data-sheet-start hidden>Not started yet</button>",
      '<button data-sheet-start style="display: none">Not started yet</button>',
      '<button data-sheet-start style="visibility: hidden">Not started yet</button>',
      "<div hidden><button data-sheet-start>Not started yet</button></div>",
      "<button data-sheet-start inert>Not started yet</button>",
    ]) {
      await openSheet("", `<button>Fewer</button>${marked}<button>Started</button>`);
      expect(deepActive()?.textContent, marked).toBe("Fewer");
      cleanup();
    }
  });

  it("focuses an answer row marked as the start through the button it delegates to", async () => {
    await openSheet(
      "",
      '<button>Fewer</button><wt-answer-row data-sheet-start label="Not started yet"></wt-answer-row>',
    );
    expect(deepActive()?.closest("button")?.getRootNode()).toBe(
      document.querySelector("wt-answer-row")!.shadowRoot,
    );
  });

  it("focuses Back when no row takes focus", async () => {
    const el = await openSheet('back-label="Void 1 Croquettes"', "<p>Nothing to choose</p>");
    expect(deepActive()).toBe(back(el));
  });

  it("hides when its page sets open false, handing focus back to what had it", async () => {
    const opener = document.createElement("button");
    opener.textContent = "Open";
    document.body.append(opener);
    try {
      opener.focus();
      const el = await openSheet();
      expect(deepActive()).not.toBe(opener);
      el.open = false;
      await el.updateComplete;
      await expect.poll(() => layer(el).matches(":popover-open")).toBe(false);
      expect(document.activeElement).toBe(opener);
    } finally {
      opener.remove();
    }
  });

  it("drops a removed sheet from navigation and puts it last when shown again", async () => {
    const first = await openSheet();
    const second = await openSheet("", "<button>Confirm</button>");
    expect(openWindows().slice(-2)).toEqual([first, second]);

    first.remove();
    expect(openWindows()).not.toContain(first);
    expect(openWindows().at(-1)).toBe(second);

    host.append(first);
    await first.updateComplete;
    await expect.poll(() => openWindows().slice(-2)).toEqual([second, first]);
    expect(openWindows().filter((entry) => entry === first)).toHaveLength(1);
  });

  it("reopens and focuses the first choice when an open sheet is put back on the page", async () => {
    const el = await openSheet();
    el.remove();
    expect(layer(el).matches(":popover-open")).toBe(false);
    host.append(el);
    await expect.element(page.getByRole("dialog", { name: "Why?" })).toBeVisible();
    await expect.poll(deepActive).toBe(el.querySelectorAll("button")[2]);
    el.open = false;
    await el.updateComplete;
    el.remove();
    host.append(el);
    await el.updateComplete;
    await expect.poll(() => layer(el).matches(":popover-open")).toBe(false);
  });

  it("keeps focus on a different control when the page closes the sheet", async () => {
    const opener = document.createElement("button");
    opener.textContent = "Open";
    document.body.append(opener);
    try {
      opener.focus();
      const el = await openSheet();
      host.insertAdjacentHTML("afterbegin", '<button id="continue">Continue editing</button>');
      const next = host.querySelector<HTMLButtonElement>("#continue")!;
      next.focus();
      el.open = false;
      await el.updateComplete;
      await expect.poll(() => layer(el).matches(":popover-open")).toBe(false);
      expect(document.activeElement).toBe(next);
    } finally {
      opener.remove();
    }
  });

  it("opens once drawn when its page asks to place it before it was first drawn", async () => {
    const container = await mount("<div></div>");
    const el = document.createElement("wt-step-sheet");
    el.heading = "Why?";
    el.innerHTML = ROWS;
    el.open = true;
    container.append(el);
    el.reposition();
    await el.updateComplete;
    await expect.element(page.getByRole("dialog", { name: "Why?" })).toBeVisible();
    expect(deepActive()).toBe(el.querySelectorAll("button")[2]);
  });

  it("leaves no rejected promise when its page puts it back and takes it off again before it reopens, and opens once put back", async () => {
    const el = await openSheet();
    const failures: unknown[] = [];
    const failed = (event: PromiseRejectionEvent) => failures.push(event.reason);
    window.addEventListener("unhandledrejection", failed);
    onTestFinished(() => window.removeEventListener("unhandledrejection", failed));
    el.remove();
    host.append(el);
    el.remove();
    await frames(2);
    expect(failures).toEqual([]);
    host.append(el);
    await expect.element(page.getByRole("dialog", { name: "Why?" })).toBeVisible();
    await expect.poll(deepActive).toBe(el.querySelectorAll("button")[2]);
  });

  it("stays closed when its page closes it while it is off the page and then puts it back", async () => {
    const el = await openSheet();
    el.remove();
    el.open = false;
    host.append(el);
    await el.updateComplete;
    expect(el.hasAttribute("open")).toBe(false);
    expect(layer(el).matches(":popover-open")).toBe(false);
    expect(page.getByRole("dialog").query()).toBeNull();
  });
});

function dragFromHeading(
  el: WtStepSheet,
  travelX: number,
  travelY: number,
  heading: Element = sheet(el).querySelector("h2")!,
): void {
  for (const type of ["pointerdown", "pointermove", "pointerup"]) {
    heading.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        composed: true,
        isPrimary: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: type === "pointerdown" ? 0 : travelX,
        clientY: type === "pointerdown" ? 0 : travelY,
      }),
    );
  }
}

it("asks to dismiss only for a downward swipe of sufficient length", async () => {
  const el = await openSheet();
  const reasons: string[] = [];
  el.addEventListener("wt-step-sheet-dismiss", (event) => {
    reasons.push((event as CustomEvent<{ reason: string }>).detail.reason);
  });
  dragFromHeading(el, 0, 59);
  dragFromHeading(el, 150, 70);
  expect(reasons).toEqual([]);
  dragFromHeading(el, 0, 60);
  expect(reasons).toEqual(["swipe"]);
});

it("reveals a refusal on opening and when a step adds one above the visible rows", async () => {
  const el = (await mount(
    `<wt-step-sheet heading="Move">${"<button style='height: 60px'>Row</button>".repeat(40)}</wt-step-sheet>`,
  )) as WtStepSheet;
  const rows = el.shadowRoot!.querySelector<HTMLElement>('[part="rows"]')!;
  const holder = document.createElement("div");
  render(formMessage("Move refused"), holder);
  const line = holder.querySelector("p")!;
  el.append(line);
  el.open = true;
  await el.updateComplete;
  await slidIn(sheet(el));
  expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    rows.getBoundingClientRect().bottom - parseFloat(getComputedStyle(rows).paddingBottom),
  );
  el.prepend(line);
  await frames(2);
  expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(rows.getBoundingClientRect().top);
});

it("keeps a slotted heading above the rows as they scroll, and closes for a swipe down from it", async () => {
  const el = (await mount(
    `<wt-step-sheet aria-label="Key"><h2 slot="heading">Key</h2>${"<button style='height: 60px'>Row</button>".repeat(40)}</wt-step-sheet>`,
  )) as WtStepSheet;
  el.open = true;
  await el.updateComplete;
  const heading = el.querySelector("h2")!;
  await expect.element(page.getByRole("dialog", { name: "Key", exact: true })).toBeVisible();
  expect(page.getByRole("heading").elements()).toEqual([heading]);
  const rows = el.shadowRoot!.querySelector<HTMLElement>('[part="rows"]')!;
  const before = heading.getBoundingClientRect();
  expect(before.height).toBeGreaterThan(0);
  rows.scrollTop = rows.scrollHeight;
  expect(rows.scrollTop).toBeGreaterThan(0);
  const settled = heading.getBoundingClientRect();
  expect(settled.left).toBe(before.left);
  expect(settled.bottom).toBeLessThanOrEqual(rows.getBoundingClientRect().top);
  const reasons: string[] = [];
  el.addEventListener("wt-step-sheet-dismiss", (event) => {
    reasons.push((event as CustomEvent<{ reason: string }>).detail.reason);
  });
  dragFromHeading(el, 0, 60, heading);
  expect(reasons).toEqual(["swipe"]);
});

it("closes for a swipe down from the empty part of the bar beside the handle", async () => {
  const el = await openSheet();
  let closes = 0;
  el.addEventListener("wt-step-sheet-dismiss", () => closes++);
  dragFromHeading(el, 0, 60, el.shadowRoot!.querySelector(".grip")!);
  expect(closes).toBe(1);
});

it("leaves a swipe on the sheet of a menu in its heading to that menu", async () => {
  const el = await openSheet(
    "",
    '<wt-row-actions slot="heading" bottom-sheet><button>Row</button></wt-row-actions>',
  );
  const menu = el.querySelector<WtRowActions>("wt-row-actions")!;
  let closes = 0;
  el.addEventListener("wt-step-sheet-dismiss", () => closes++);
  menu.show();
  const inner = menu.shadowRoot!.querySelector("wt-step-sheet")!;
  dragFromHeading(el, 0, 60, sheet(inner).querySelector("[part=handle]")!);
  await expect.poll(() => inner.open).toBe(false);
  expect(closes).toBe(0);
  dragFromHeading(el, 0, 60);
  expect(closes).toBe(1);
});

it("does not ask to dismiss for a drag as far sideways as down", async () => {
  const el = await openSheet();
  const reasons: string[] = [];
  el.addEventListener("wt-step-sheet-dismiss", (event) => {
    reasons.push((event as CustomEvent<{ reason: string }>).detail.reason);
  });
  dragFromHeading(el, 80, 80);
  dragFromHeading(el, -80, 80);
  expect(reasons).toEqual([]);
  dragFromHeading(el, 79, 80);
  expect(reasons).toEqual(["swipe"]);
});

it("does not ask to dismiss a form drawn as a wide window when dragged down from its heading", async () => {
  const original = [window.innerWidth, window.innerHeight] as const;
  try {
    await page.viewport(1280, 800);
    const el = await openSheet('modal form-layout close-label="Close refund"');
    expect(el.hasAttribute("data-form-wide")).toBe(true);
    const reasons: string[] = [];
    el.addEventListener("wt-step-sheet-dismiss", (event) => {
      reasons.push((event as CustomEvent<{ reason: string }>).detail.reason);
    });
    dragFromHeading(el, 0, 200);
    expect(reasons).toEqual([]);
  } finally {
    await page.viewport(...original);
  }
});

it("gives a form actions row inside it the sheet's own surface, whatever its page gives form rows", async () => {
  const el = await openSheet("", "<wt-form-actions><button>Print</button></wt-form-actions>");
  el.style.setProperty("--wt-form-actions-surface", "rgb(1, 2, 3)");
  const painted = getComputedStyle(sheet(el)).backgroundColor;
  expect(painted).not.toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(el.querySelector("wt-form-actions")!).backgroundColor).toBe(painted);
});

it("gives a form actions row in a modal form the sheet's own surface, not an ordinary window's raised one", async () => {
  const el = await openSheet(
    "modal form-layout",
    "<wt-form-actions><button>Print</button></wt-form-actions>",
  );
  el.style.setProperty("--wt-color-surface", "rgb(10, 10, 10)");
  el.style.setProperty("--wt-color-surface-raised", "rgb(20, 20, 20)");
  const dialog = el
    .shadowRoot!.querySelector("wt-dialog")!
    .shadowRoot!.querySelector<HTMLElement>('[part="dialog"]')!;
  expect(getComputedStyle(dialog).backgroundColor).toBe("rgb(10, 10, 10)");
  expect(getComputedStyle(el.querySelector("wt-form-actions")!).backgroundColor).toBe(
    "rgb(10, 10, 10)",
  );
});

it("marks the sheet over its own veiled layer as a dialog but not a modal one, and wraps Tab inside it, in a bottom sheet and a wide panel", async () => {
  const el = await openSheet();
  expect(layer(el).matches(":popover-open")).toBe(true);
  expect(veiled(veil(el)), "the page behind is veiled").toBe(true);
  const wraps = async (sheetEl: WtStepSheet) => {
    expect(sheet(sheetEl).getAttribute("role")).toBe("dialog");
    expect(sheet(sheetEl).hasAttribute("aria-modal")).toBe(false);
    const buttons = sheetEl.querySelectorAll("button");
    buttons[3]!.focus();
    await userEvent.keyboard("{Tab}");
    expect(deepActive(), "the first control the sheet holds").toBe(buttons[1]);
  };
  await wraps(el);
  el.open = false;
  await el.updateComplete;
  const original = [window.innerWidth, window.innerHeight] as const;
  try {
    await page.viewport(1280, 800);
    const { el: panel } = await anchoredSheet("left: 600px; top: 600px");
    expect(panel.hasAttribute("data-sheet-panel")).toBe(true);
    await wraps(panel);
  } finally {
    await page.viewport(...original);
  }
});

it("marks a row menu's action sheet as a dialog but not a modal one", async () => {
  const menu = (await mount(
    '<wt-row-actions label="Dish" bottom-sheet><wt-menu-row action label="Void"></wt-menu-row></wt-row-actions>',
  )) as WtRowActions;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  const part = actionSheetPart(menu.shadowRoot!);
  await expect.poll(() => part.checkVisibility()).toBe(true);
  expect(part.getAttribute("role")).toBe("dialog");
  expect(part.hasAttribute("aria-modal")).toBe(false);
});

it.each([
  ["", "WHY?"],
  ["modal", "Why?"],
])("reads name-detail after its heading in the dialog's name (%s)", async (attributes, heading) => {
  const el = await openSheet(`${attributes} name-detail="Table 4 · Bill 1"`);
  await expect.poll(accessibleDialogs).toEqual([`${heading} Table 4 · Bill 1`]);
  el.nameDetail = "";
  await el.updateComplete;
  await expect.poll(accessibleDialogs).toEqual([heading]);
});

describe("modal sheets", () => {
  it("draws its rows in a native modal wt-dialog, adding no role or aria-modal of its own", async () => {
    const el = await openSheet("modal");
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
    expect(dialog.shadowRoot!.querySelector("dialog")!.matches(":modal")).toBe(true);
    expect(layer(el)).toBeNull();
    expect(sheet(el).hasAttribute("role")).toBe(false);
    expect(sheet(el).hasAttribute("aria-modal")).toBe(false);
  });

  it("centres a compact modal at wide widths and keeps the bottom sheet on a phone", async () => {
    const original = [window.innerWidth, window.innerHeight] as const;
    try {
      await page.viewport(1280, 800);
      const el = await openSheet('modal centered style="--wt-step-sheet-centered-width: 400px"');
      const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
      const box = () => dialog.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
      await expect.poll(() => box().width).toBeCloseTo(400, 0);
      await expect.poll(() => box().y + box().height / 2).toBeCloseTo(400, 0);
      await page.viewport(390, 844);
      await expect.poll(() => box().bottom).toBeCloseTo(844, 0);
      el.style.setProperty("--wt-menu-sheet-panel-breakpoint", "1400px");
      await page.viewport(1280, 800);
      await expect.poll(() => box().bottom).toBeCloseTo(800, 0);
    } finally {
      await page.viewport(...original);
    }
  });

  it("offers a labelled close cross for a form and holds it while busy", async () => {
    const el = await openSheet('modal form-layout close-label="Close refund"');
    const reasons: string[] = [];
    el.addEventListener("wt-step-sheet-dismiss", (event) => {
      reasons.push((event as CustomEvent<{ reason: string }>).detail.reason);
    });
    const close = page.getByRole("button", { name: "Close refund" });
    expect(close.query()).not.toBeNull();
    await expect.element(close).toBeVisible();
    expect(
      close.element().querySelector("wt-icon")!.getBoundingClientRect().width,
    ).toBeGreaterThanOrEqual(24);
    await close.click();
    expect(reasons).toEqual(["close"]);
    expect(el.open).toBe(true);

    el.busy = true;
    await el.updateComplete;
    await expect.element(close).toBeDisabled();
    (close.element() as HTMLButtonElement).click();
    expect(reasons).toEqual(["close"]);
  });

  it("keeps a modal that is not a form to the form width at a wide window", async () => {
    const original = [window.innerWidth, window.innerHeight] as const;
    try {
      await page.viewport(1280, 800);
      const el = await openSheet("modal");
      const dialog = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector("dialog")!;
      const probe = document.createElement("div");
      probe.style.inlineSize = "var(--wt-form-max-width)";
      host.append(probe);
      const formWidth = probe.getBoundingClientRect().width;
      expect(formWidth).toBeGreaterThan(0);
      expect(formWidth).toBeLessThan(1280);
      expect(dialog.getBoundingClientRect().width).toBeCloseTo(formWidth, 0);
    } finally {
      await page.viewport(...original);
    }
  });

  it("draws no close cross on a form without a close label", async () => {
    const el = await openSheet("modal form-layout");
    await expect.element(page.getByRole("dialog", { name: "Why?" })).toBeVisible();
    expect(el.shadowRoot!.querySelector("wt-icon-button")).toBeNull();
  });

  it("removes the heading Back when returning to the first step", async () => {
    const el = await openSheet(
      'modal heading-back back-label="Previous step"',
      "<button>Continue</button>",
    );
    const previous = page.getByRole("button", { name: "Previous step" });
    await expect.element(previous).toBeEnabled();
    el.addEventListener("wt-step-sheet-back", () => {
      el.backLabel = "";
      el.heading = "Allergies";
    });
    await previous.click();
    await el.updateComplete;
    await expect.poll(accessibleDialogs).toEqual(["Allergies"]);
    expect(sheet(el).querySelectorAll("wt-button, button")).toHaveLength(0);
  });

  it("holds the heading Back while saving and releases it after a refusal", async () => {
    const el = await openSheet(
      'modal heading-back back-label="Previous step" busy',
      "<button>Save</button>",
    );
    const previous = page.getByRole("button", { name: "Previous step" });
    await expect.element(previous).toBeDisabled();
    const events: Event[] = [];
    el.addEventListener("wt-step-sheet-back", (event) => events.push(event));
    el.message = "Changes could not be saved.";
    el.busy = false;
    await el.updateComplete;
    await expect.element(previous).toBeEnabled();
    await previous.click();
    expect(events).toHaveLength(1);
  });

  it("keeps the footer usable when the heading Back is disabled", async () => {
    const el = await openSheet(
      'modal heading-back back-label="Previous step"',
      '<button>First field</button><button slot="footer">Retry</button>',
    );
    const backs: Event[] = [];
    el.addEventListener("wt-step-sheet-back", (event) => backs.push(event));
    const previous = page.getByRole("button", { name: "Previous step" });
    await expect.element(previous).toBeEnabled();
    await previous.click();
    expect(backs).toHaveLength(1);
    el.backDisabled = true;
    await el.updateComplete;
    await expect.element(previous).toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Retry" })).toBeEnabled();
  });

  it("keeps an open form docked on a phone and centred on either side of a resize", async () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(390, 844);
      const el = await openSheet(
        "modal form-layout",
        '<button>First field</button><button slot="footer">Save refund</button>',
      );
      const dialog = page.getByRole("dialog", { name: "Why?" });
      const save = el.querySelector<HTMLButtonElement>('[slot="footer"]')!;
      const footer = dialog.element().querySelector<HTMLSlotElement>('slot[name="footer"]');
      expect(footer?.assignedElements({ flatten: true })).toContain(save);
      expect(save.getBoundingClientRect().height).toBeGreaterThan(0);
      const box = () => dialog.element().getBoundingClientRect();
      const checkDock = async () => {
        await expect.poll(() => box().width).toBe(390);
        await expect.poll(() => box().bottom).toBe(844);
      };
      await checkDock();
      await page.viewport(1024, 844);
      await expect.poll(() => Math.round(box().top + box().height / 2)).toBe(422);
      expect(Math.round(box().left + box().width / 2)).toBe(512);
      expect(save.getBoundingClientRect().bottom).toBeLessThan(box().bottom);
      expect(el.open).toBe(true);
      await page.viewport(390, 844);
      await checkDock();
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("blocks the bill and asks before Escape closes, then returns focus to the opener", async () => {
    const opener = (await mount("<button>Pay</button>")) as HTMLButtonElement;
    opener.focus();
    const el = document.createElement("wt-step-sheet");
    el.setAttribute("modal", "");
    el.heading = "Has this table paid?";
    el.innerHTML = "<button>Not paid</button>";
    host.append(el);
    el.open = true;
    await el.updateComplete;

    const native = el.shadowRoot!.querySelector("wt-dialog")?.shadowRoot?.querySelector("dialog");
    expect(native?.matches(":modal")).toBe(true);
    expect(deepActive()).toBe(el.querySelector("button"));
    opener.focus();
    expect(deepActive()).toBe(el.querySelector("button"));

    const reasons: string[] = [];
    el.addEventListener("wt-step-sheet-dismiss", (event) => {
      reasons.push((event as CustomEvent<{ reason: string }>).detail.reason);
    });
    await userEvent.keyboard("{Escape}");
    expect(reasons).toEqual(["escape"]);
    expect(native?.matches(":modal")).toBe(true);
    el.open = false;
    await el.updateComplete;
    expect(native?.matches(":modal")).toBe(false);
    expect(deepActive()).toBe(opener);
  });

  it.each(["", "modal"])(
    "asks its page to close on requestClose with the reason given, only while open (%s)",
    async (mode) => {
      const el = await openSheet(mode);
      const reasons: string[] = [];
      el.addEventListener("wt-step-sheet-dismiss", (event) => {
        reasons.push((event as CustomEvent<{ reason: string }>).detail.reason);
      });
      expect(await el.requestClose("escape")).toBe(false);
      expect(reasons).toEqual(["escape"]);
      expect(el.open).toBe(true);
      expect(await el.requestClose("navigation")).toBe(false);
      expect(reasons).toEqual(["escape", "navigation"]);
      el.open = false;
      expect(await el.requestClose("escape")).toBe(false);
      expect(reasons).toEqual(["escape", "navigation"]);
    },
  );

  it.each(["", "modal"])(
    "answers requestClose with true once its page has closed it (%s)",
    async (mode) => {
      const el = await openSheet(mode);
      el.addEventListener("wt-step-sheet-dismiss", () => (el.open = false));
      expect(await el.requestClose("navigation")).toBe(true);
      expect(el.open).toBe(false);
    },
  );

  it("asks to dismiss for a tap on the veiled page, and tells the page nothing when it closes", async () => {
    const el = await openSheet("modal");
    const seen: string[] = [];
    el.addEventListener("wt-step-sheet-dismiss", (event) => {
      seen.push((event as CustomEvent<{ reason: string }>).detail.reason);
    });
    const listen = () => seen.push("wt-close");
    document.addEventListener("wt-close", listen);
    onTestFinished(() => document.removeEventListener("wt-close", listen));
    const outside = await mount(
      '<span style="position:fixed;top:4px;left:4px;width:8px;height:8px"></span>',
    );
    await userEvent.click(outside, { force: true });
    expect(seen).toEqual(["backdrop"]);
    expect(el.open).toBe(true);
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
    const closed = new Promise((resolve) =>
      dialog.addEventListener("wt-close", resolve, { once: true }),
    );
    el.open = false;
    await closed;
    expect(seen).toEqual(["backdrop"]);
  });

  it("draws only the slotted heading for a modal named by its label, and stays a bottom sheet uncentred", async () => {
    const original = [window.innerWidth, window.innerHeight] as const;
    try {
      await page.viewport(1280, 800);
      const el = (await mount(
        '<wt-step-sheet modal aria-label="Has this table paid? — Table 4"><h2 slot="heading" data-copied-heading>Has this table paid?</h2><section><button>Print</button></section></wt-step-sheet>',
      )) as WtStepSheet;
      el.open = true;
      await el.updateComplete;
      const slotted = el.querySelector("[data-copied-heading]")!;
      expect(sheet(el).querySelector("h2")).toBeNull();
      expect(slotted.assignedSlot?.name).toBe("heading");
      await expect
        .element(page.getByRole("heading", { name: "Has this table paid?" }))
        .toBeVisible();
      expect(page.getByRole("heading").elements()).toEqual([slotted]);
      await expect
        .element(page.getByRole("dialog", { name: "Has this table paid? — Table 4" }))
        .toBeVisible();
      const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
      const box = () => dialog.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
      await expect.poll(() => box().bottom).toBeCloseTo(800, 0);
      expect(el.hasAttribute("data-centered")).toBe(false);
    } finally {
      await page.viewport(...original);
    }
  });

  it("centres an open modal when its page sets centered, and docks it again when unset", async () => {
    const original = [window.innerWidth, window.innerHeight] as const;
    try {
      await page.viewport(1280, 800);
      const el = await openSheet('modal style="--wt-step-sheet-centered-width: 400px"');
      const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
      const box = () => dialog.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
      await expect.poll(() => box().bottom).toBeCloseTo(800, 0);
      el.centered = true;
      await el.updateComplete;
      await expect.poll(() => box().width).toBeCloseTo(400, 0);
      await expect.poll(() => box().y + box().height / 2).toBeCloseTo(400, 0);
      el.centered = false;
      await el.updateComplete;
      await expect.poll(() => box().bottom).toBeCloseTo(800, 0);
    } finally {
      await page.viewport(...original);
    }
  });

  it("leaves focus where a person put it when its page changes the message or busy", async () => {
    const el = await openSheet("modal");
    const last = el.querySelectorAll("button")[3]!;
    last.focus();
    el.message = "Refund refused";
    await el.updateComplete;
    await frames(2);
    expect(deepActive()).toBe(last);
    el.busy = true;
    await el.updateComplete;
    await frames(2);
    expect(deepActive()).toBe(last);
  });

  it("tells its page nothing, and stays open, when its window is asked to close for another reason", async () => {
    const el = await openSheet("modal");
    const reasons: string[] = [];
    el.addEventListener("wt-step-sheet-dismiss", (event) => {
      reasons.push((event as CustomEvent<{ reason: string }>).detail.reason);
    });
    const dialog = el.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
    for (const reason of ["cancel", "navigation", "signout"] as const)
      expect(await dialog.requestClose(reason)).toBe(false);
    expect(reasons).toEqual([]);
    await expect.element(page.getByRole("dialog", { name: "Why?" })).toBeVisible();
  });
});

describe("a window opened over the sheet", () => {
  it("is in front of the sheet for what it holds, and the sheet shown again after it is in front of the window", async () => {
    const el = await openSheet();
    const window = document.createElement("wt-dialog") as WtDialog;
    const field = document.createElement("input");
    window.append(field);
    host.append(window);
    window.open = true;
    await window.updateComplete;
    expect(surfaceOutside(field)).toBe(false);

    el.remove();
    host.append(el);
    await el.updateComplete;
    expect(layer(el).matches(":popover-open")).toBe(true);
    expect(surfaceOutside(field)).toBe(true);
    window.open = false;
    await window.updateComplete;
  });
});

describe("events", () => {
  async function openInShadow(attributes = "") {
    const el = (await mountInShadowRoot(
      `<wt-step-sheet heading="Why?" ${attributes}><button>Entry error</button></wt-step-sheet>`,
    )) as WtStepSheet;
    const outside = (el.getRootNode() as ShadowRoot).host as HTMLElement;
    applyTokens(outside);
    el.open = true;
    await el.updateComplete;
    const events: CustomEvent[] = [];
    for (const type of ["wt-step-sheet-dismiss", "wt-step-sheet-back"])
      outside.addEventListener(type, (event) => events.push(event as CustomEvent));
    const clicks: EventTarget[] = [];
    el.parentNode!.addEventListener("click", (event) => clicks.push(event.composedPath()[0]!));
    return { el, events, clicks };
  }

  it("draws Back as a real button with a chevron and the label, sending wt-step-sheet-back", async () => {
    const { el, events, clicks } = await openInShadow('back-label="Void 1 Croquettes"');
    const button = back(el)!;
    expect(button.localName).toBe("button");
    const [chevron, label] = button.children;
    expect([
      chevron!.localName,
      chevron!.getAttribute("name"),
      chevron!.getAttribute("size"),
    ]).toEqual(["wt-icon", "chevron-left", "sm"]);
    expect(chevron!.getAttribute("aria-hidden")).toBe("true");
    expect(label!.textContent).toBe("Void 1 Croquettes");
    expect(button.textContent!.trim()).toBe("Void 1 Croquettes");
    await expect
      .element(page.getByRole("button", { name: "Void 1 Croquettes", exact: true }))
      .toBeVisible();
    await userEvent.click(button);
    expect(events.map((event) => event.type)).toEqual(["wt-step-sheet-back"]);
    expect(events[0]!.detail).toEqual({});
    expect([events[0]!.bubbles, events[0]!.composed]).toEqual([true, true]);
    expect(clicks).toEqual([]);
    expect(el.open).toBe(true);
  });

  it("draws no Back without a back-label", async () => {
    const { el } = await openInShadow();
    expect(back(el)).toBeNull();
  });

  it("sends wt-step-sheet-dismiss for a form's close cross, keeping its click inside", async () => {
    const { events, clicks } = await openInShadow('modal form-layout close-label="Close refund"');
    await page.getByRole("button", { name: "Close refund" }).click();
    expect(events.map((event) => event.detail)).toEqual([{ reason: "close" }]);
    expect(clicks).toEqual([]);
  });

  it("sends wt-step-sheet-dismiss for Escape, claiming the key, and stays open until its page closes it", async () => {
    const { el, events } = await openInShadow();
    const keys: KeyboardEvent[] = [];
    const outside = (el.getRootNode() as ShadowRoot).host;
    outside.addEventListener("keydown", (event) => keys.push(event as KeyboardEvent));
    await userEvent.keyboard("{Escape}");
    expect(events.map((event) => [event.type, event.detail])).toEqual([
      ["wt-step-sheet-dismiss", { reason: "escape" }],
    ]);
    expect([events[0]!.bubbles, events[0]!.composed]).toEqual([true, true]);
    expect(keys).toEqual([]);
    expect(layer(el).matches(":popover-open")).toBe(true);
  });

  it("sends wt-step-sheet-dismiss for a tap on the veiled page, and nothing for a tap on the sheet", async () => {
    const { el, events, clicks } = await openInShadow();
    const heading = sheet(el).querySelector("h2")!;
    await userEvent.click(heading);
    expect(events).toEqual([]);
    await userEvent.click(layer(el), { position: { x: 10, y: 10 } });
    expect(events.map((event) => [event.type, event.detail])).toEqual([
      ["wt-step-sheet-dismiss", { reason: "backdrop" }],
    ]);
    expect(clicks).toEqual([heading]);
  });

  async function closeApprovalList() {
    const el = await openSheet(
      "",
      `<wt-combobox label="Who approves" search="never"></wt-combobox>`,
    );
    const seen: string[] = [];
    el.addEventListener("wt-step-sheet-dismiss", (event) =>
      seen.push((event as CustomEvent<{ reason: string }>).detail.reason),
    );
    const field = el.querySelector("wt-combobox")!;
    field.options = [
      { value: "m-1", label: "Marta" },
      { value: "m-2", label: "Pau" },
    ];
    await field.updateComplete;
    const list = field.shadowRoot!.querySelector("[popover]")!;
    await userEvent.click(field.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await expect.poll(() => list.matches(":popover-open")).toBe(true);
    await userEvent.click(layer(el), { position: { x: 10, y: 10 } });
    await expect.poll(() => list.matches(":popover-open")).toBe(false);
    expect(seen).toEqual([]);
    return { el, seen };
  }

  it("handles a backdrop activation without a pointer press after closing a list", async () => {
    const { el, seen } = await closeApprovalList();
    layer(el).click();
    expect(seen).toEqual(["backdrop"]);
  });

  it("closes only a list open inside it for a tap on the veiled page, and the sheet at the next", async () => {
    const { el, seen } = await closeApprovalList();
    await userEvent.click(layer(el), { position: { x: 10, y: 10 } });
    expect(seen).toEqual(["backdrop"]);
  });

  it.each(["claimed by a row", "used for text composition"])(
    "leaves Escape alone when it is %s",
    async (reason) => {
      const { el, events } = await openInShadow();
      const keyboard = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        composed: true,
        cancelable: true,
        isComposing: reason === "used for text composition",
      });
      const row = el.querySelector("button")!;
      if (reason === "claimed by a row")
        row.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
      row.dispatchEvent(keyboard);
      expect(events).toEqual([]);
      expect(layer(el).matches(":popover-open")).toBe(true);
    },
  );

  it("prevents the browser's Escape action when the sheet handles the key", async () => {
    const { el, events } = await openInShadow();
    const keyboard = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    expect(el.querySelector("button")!.dispatchEvent(keyboard)).toBe(false);
    expect(events.map((event) => event.detail)).toEqual([{ reason: "escape" }]);
  });
});

describe("busy", () => {
  it("marks the sheet busy and lets no row take a tap or a key, until it is no longer busy", async () => {
    const el = await openSheet("busy");
    const row = el.querySelectorAll("button")[2]!;
    const taps: Event[] = [];
    row.addEventListener("click", (event) => taps.push(event));
    expect(page.getByRole("dialog", { name: "Why?" }).element().getAttribute("aria-busy")).toBe(
      "true",
    );
    await userEvent.click(row);
    row.focus();
    await userEvent.keyboard("{Enter}");
    expect(taps).toEqual([]);
    el.busy = false;
    await el.updateComplete;
    expect(sheet(el).hasAttribute("aria-busy")).toBe(false);
    await userEvent.click(row);
    expect(taps).toHaveLength(1);
  });

  it("leaves a row's tick box as it was when tapped while busy", async () => {
    const el = await openSheet("busy", '<label><input type="checkbox" />Refund the tip</label>');
    const tick = el.querySelector("input")!;
    await userEvent.click(tick);
    expect(tick.checked).toBe(false);
  });
});

describe("message", () => {
  it("shows the message as an alert above the rows, only while set", async () => {
    const el = await openSheet('message="The kitchen did not answer."');
    const alert = page.getByRole("alert").element();
    expect(alert.textContent!.trim()).toBe("The kitchen did not answer.");
    const firstRow = el.querySelector("button")!;
    expect(alert.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      firstRow.getBoundingClientRect().top,
    );
    el.message = "";
    await el.updateComplete;
    expect(page.getByRole("alert").query()).toBeNull();
  });

  it("draws a refusal in the danger colour with message-tone, the text colour without", async () => {
    const el = await openSheet('message="The kitchen did not answer."');
    const probe = document.createElement("span");
    host.append(probe);
    const read = (token: string) => {
      probe.style.color = `var(${token})`;
      return getComputedStyle(probe).color;
    };
    const message = () => sheet(el).querySelector('[part="message"]')!;
    expect(getComputedStyle(message()).color).toBe(read("--wt-color-text"));
    el.setAttribute("message-tone", "danger");
    await el.updateComplete;
    expect(getComputedStyle(message()).color).toBe(read("--wt-color-danger"));
    expect(read("--wt-color-danger")).not.toBe(read("--wt-color-text"));
  });

  it("draws a data-sheet-question line as the step's question: at the row label's size, regular, with a row's line under it", async () => {
    const el = await openSheet(
      "",
      '<p data-sheet-question>Has the kitchen started it?</p><wt-answer-row label="Not started yet"></wt-answer-row>',
    );
    const question = getComputedStyle(el.querySelector("p")!);
    const answer = el.querySelector("wt-answer-row")!;
    await answer.updateComplete;
    const label = getComputedStyle(answer.shadowRoot!.querySelector('[part~="label"]')!);
    const answerLine = getComputedStyle(answer.shadowRoot!.querySelector("button")!);
    const probe = document.createElement("span");
    host.append(probe);
    probe.style.fontWeight = "var(--wt-font-weight-normal)";
    expect([question.fontSize, question.fontWeight]).toEqual([
      label.fontSize,
      getComputedStyle(probe).fontWeight,
    ]);
    expect([
      question.borderBottomWidth,
      question.borderBottomStyle,
      question.borderBottomColor,
    ]).toEqual([
      answerLine.borderBottomWidth,
      answerLine.borderBottomStyle,
      answerLine.borderBottomColor,
    ]);
    const own = (await openSheet('message="Try again."')).shadowRoot!.querySelector(
      '[part="message"]',
    )!;
    expect(question.paddingLeft).toBe(getComputedStyle(own).paddingLeft);
  });

  it("draws a data-sheet-message line among a menu sheet's rows as its own message, toned by data-tone", async () => {
    const menu = (await mount(
      `<wt-row-actions label="Dish" bottom-sheet>
        <p data-sheet-message role="alert">Choose again.</p>
        <p data-sheet-message data-tone="danger" role="alert">The box refused.</p>
        <button>Edit</button>
      </wt-row-actions>`,
    )) as WtRowActions;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    const own = (
      await openSheet('message="Try again." message-tone="danger"')
    ).shadowRoot!.querySelector('[part="message"]')!;
    const [plain, refusal] = [...menu.querySelectorAll("p")];
    const look = (line: Element) => {
      const drawn = getComputedStyle(line);
      return [
        drawn.marginTop,
        drawn.marginBottom,
        drawn.paddingTop,
        drawn.paddingBottom,
        drawn.paddingLeft,
        drawn.paddingRight,
        drawn.fontSize,
        drawn.fontWeight,
        drawn.color,
      ];
    };
    expect(look(refusal!)).toEqual(look(own));
    const probe = document.createElement("span");
    host.append(probe);
    probe.style.color = "var(--wt-color-text)";
    expect(getComputedStyle(plain!).color).toBe(getComputedStyle(probe).color);
    expect(look(plain!).slice(0, 8)).toEqual(look(own).slice(0, 8));
  });
});

test("takes the order screen's placement: the inline inset and the bottom bar's offset", async () => {
  await page.viewport(1280, 900);
  const el = await openSheet(
    'style="--wt-row-actions-sheet-inline-inset: 100px 50px; --wt-menu-sheet-bottom-offset: 80px"',
  );
  await expect.poll(() => sheet(el).getBoundingClientRect().bottom).toBeCloseTo(820, 0);
  const box = sheet(el).getBoundingClientRect();
  expect(box.left + box.width / 2).toBeCloseTo((100 + 1230) / 2, 0);
  expect(layer(el).getBoundingClientRect()).toMatchObject({ left: 0, width: 1280, bottom: 820 });
});

describe("continuing a menu sheet from its anchor", () => {
  afterEach(() => page.viewport(1280, 900));

  it("on a wide window draws the menu's panel, lined up with the anchor's start and 8 px above it", async () => {
    await page.viewport(1280, 900);
    const { el, opener } = await anchoredSheet("left: 600px; top: 600px");
    expect(el.align).toBe("start");
    host.style.setProperty("--wt-radius-lg", "19px");
    const box = sheet(el).getBoundingClientRect();
    expect(el.hasAttribute("data-sheet-panel")).toBe(true);
    expect(box.width).toBe(420);
    expect(box.left).toBeCloseTo(opener.left, 0);
    expect(box.bottom).toBeCloseTo(opener.top - 8, 0);
    const drawn = getComputedStyle(sheet(el));
    expect([drawn.borderTopLeftRadius, drawn.borderBottomLeftRadius]).toEqual(["19px", "19px"]);
    expect(getComputedStyle(handle(el)).display).toBe("none");
  });

  it("keeps the panel's top a gap below --wt-step-sheet-panel-top, going below the anchor where above has no room under it", async () => {
    await page.viewport(1280, 900);
    const { el, opener } = await anchoredSheet(
      "left: 600px; top: 600px",
      'style="--wt-step-sheet-panel-top: 500px"',
    );
    await expect.poll(() => el.hasAttribute("data-sheet-panel")).toBe(true);
    const box = sheet(el).getBoundingClientRect();
    expect(box.height).toBeGreaterThan(100);
    expect(box.top).toBeCloseTo(opener.bottom + 8, 0);
  });

  describe("a later step on the same anchor, after the anchor moved from 600 to 450", () => {
    async function laterStep(earlier: (first: WtStepSheet, opener: HTMLElement) => void) {
      await page.viewport(1280, 900);
      const { el: first } = await anchoredSheet("left: 600px; top: 600px");
      const opener = first.anchor as HTMLElement;
      expect(sheet(first).getBoundingClientRect().bottom).toBeCloseTo(592, 0);
      opener.style.top = "450px";
      earlier(first, opener);
      await first.updateComplete;
      const later = document.createElement("wt-step-sheet") as WtStepSheet;
      later.heading = "Why?";
      later.innerHTML = ROWS;
      host.append(later);
      later.anchor = opener;
      later.open = true;
      await later.updateComplete;
      await slidIn(sheet(later));
      return sheet(later).getBoundingClientRect().bottom;
    }

    it("continues where the earlier one is while that is still open", async () => {
      expect(await laterStep(() => {})).toBeCloseTo(592, 0);
    });

    it.each([
      ["closed", (first: WtStepSheet) => (first.open = false)],
      ["taken off the page", (first: WtStepSheet) => first.remove()],
    ])("opens afresh above the anchor once the earlier one is %s", async (_, earlier) => {
      expect(await laterStep(earlier)).toBeCloseTo(442, 0);
    });

    it("opens afresh above the anchor once the earlier one has moved to another anchor", async () => {
      const bottom = await laterStep((first) => {
        const other = document.createElement("button");
        other.style.cssText = "position: fixed; width: 44px; height: 44px; left: 100px; top: 300px";
        host.append(other);
        first.anchor = other;
      });
      expect(bottom).toBeCloseTo(442, 0);
    });

    it("continues where the earlier one is on another anchor it moved to and was placed against in the same task", async () => {
      await page.viewport(1280, 900);
      const { el: first } = await anchoredSheet("left: 600px; top: 600px");
      expect(sheet(first).getBoundingClientRect().bottom).toBeCloseTo(592, 0);
      const other = document.createElement("button");
      other.style.cssText = "position: fixed; width: 44px; height: 44px; left: 100px; top: 600px";
      host.append(other);
      first.anchor = other;
      first.reposition();
      await first.updateComplete;
      expect(sheet(first).getBoundingClientRect().bottom).toBeCloseTo(592, 0);
      other.style.top = "450px";
      const later = document.createElement("wt-step-sheet") as WtStepSheet;
      later.heading = "Why?";
      later.innerHTML = ROWS;
      host.append(later);
      later.anchor = other;
      later.open = true;
      await later.updateComplete;
      await slidIn(sheet(later));
      expect(sheet(later).getBoundingClientRect().bottom).toBeCloseTo(592, 0);
    });
  });

  it("does not ask to dismiss a wide panel when dragged down from its heading", async () => {
    await page.viewport(1280, 900);
    const { el } = await anchoredSheet("left: 600px; top: 600px");
    expect(el.hasAttribute("data-sheet-panel")).toBe(true);
    const dismissals: Event[] = [];
    el.addEventListener("wt-step-sheet-dismiss", (event) => dismissals.push(event));
    dragFromHeading(el, 0, 80);
    expect(dismissals).toEqual([]);
  });

  it("lines up with the anchor's end when its align says so, and opens below an anchor near the top", async () => {
    await page.viewport(1280, 900);
    const { el, opener } = await anchoredSheet("left: 900px; top: 20px", 'align="end"');
    const box = sheet(el).getBoundingClientRect();
    expect(box.right).toBeCloseTo(opener.right, 0);
    expect(box.top).toBeCloseTo(opener.bottom + 8, 0);
  });

  it("is drawn whole over its anchor when it fits neither above nor below it", async () => {
    await page.viewport(1280, 800);
    const answers = Array.from(
      { length: 8 },
      (_, index) => `<wt-answer-row label="Station ${index + 1}"></wt-answer-row>`,
    ).join("");
    const el = (await mount(
      `<wt-step-sheet heading="Move to station" back-label="Sirloin">${answers}</wt-step-sheet>`,
    )) as WtStepSheet;
    const opener = document.createElement("button");
    opener.style.cssText = "position: fixed; width: 44px; height: 44px; right: 30px; top: 308px";
    host.append(opener);
    el.anchor = opener;
    el.align = "end";
    el.open = true;
    await el.updateComplete;
    await slidIn(sheet(el));
    const box = sheet(el).getBoundingClientRect();
    const rows = sheet(el).querySelector<HTMLElement>('[part="rows"]')!;
    expect(box.height).toBeGreaterThan(800 - 352 - 16);
    expect(rows.scrollHeight).toBe(rows.clientHeight);
    expect(box.bottom).toBeCloseTo(792, 0);
    expect(box.top).toBeLessThan(308);
  });

  it("keeps a wide panel's bottom above its floor, whole over its anchor when that is the room left", async () => {
    await page.viewport(1280, 800);
    const answers = Array.from(
      { length: 6 },
      (_, index) => `<wt-answer-row label="Reason ${index + 1}"></wt-answer-row>`,
    ).join("");
    const el = (await mount(
      `<wt-step-sheet heading="Why?" back-label="Sirloin">${answers}</wt-step-sheet>`,
    )) as WtStepSheet;
    const opener = document.createElement("button");
    opener.style.cssText = "position: fixed; width: 44px; height: 44px; right: 30px; top: 200px";
    const foot = document.createElement("div");
    foot.style.cssText = "position: fixed; inset: auto 0 0 auto; width: 400px; height: 80px";
    const hidden = document.createElement("div");
    host.append(opener, foot, hidden);
    el.anchor = opener;
    el.align = "end";
    el.floor = hidden;
    el.open = true;
    await el.updateComplete;
    await slidIn(sheet(el));
    const free = sheet(el).getBoundingClientRect();
    expect(free.top).toBeCloseTo(252, 0);
    expect(free.bottom).toBeGreaterThan(720);
    el.open = false;
    await el.updateComplete;
    el.floor = foot;
    el.open = true;
    await el.updateComplete;
    await slidIn(sheet(el));
    const box = sheet(el).getBoundingClientRect();
    const rows = sheet(el).querySelector<HTMLElement>('[part="rows"]')!;
    expect(box.bottom).toBeCloseTo(720 - 8, 0);
    expect(box.top).toBeLessThan(252);
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
  });

  /** A wide step of `count` answers over a fixed `foot` its panel stays above, its anchor at
   * `openerTop`. */
  async function flooredSheet(count: number, foot: string, openerTop: number) {
    await page.viewport(1280, 800);
    const el = (await mount(
      `<wt-step-sheet heading="Why?" back-label="Sirloin">${answerRows(count)}</wt-step-sheet>`,
    )) as WtStepSheet;
    const opener = document.createElement("button");
    opener.style.cssText = `position: fixed; width: 44px; height: 44px; right: 30px; top: ${openerTop}px`;
    const floor = document.createElement("div");
    floor.style.cssText = `position: fixed; right: 0; width: 400px; ${foot}`;
    host.append(opener, floor);
    el.anchor = opener;
    el.align = "end";
    el.floor = floor;
    el.open = true;
    await el.updateComplete;
    await slidIn(sheet(el));
    return { el, floor };
  }
  const answerRows = (count: number, from = 1) =>
    Array.from(
      { length: count },
      (_, index) => `<wt-answer-row label="Reason ${from + index}"></wt-answer-row>`,
    ).join("");
  async function addAnswers(el: WtStepSheet, count: number, from: number) {
    el.insertAdjacentHTML("beforeend", answerRows(count, from));
    await Promise.all(
      [...el.querySelectorAll<WtStepSheet>("wt-answer-row")].map((row) => row.updateComplete),
    );
  }

  it("keeps a wide panel above a floor that is over its anchor, also once rows arrive", async () => {
    const { el } = await flooredSheet(3, "top: 550px; height: 80px", 680);
    expect(sheet(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(542.5);
    await addAnswers(el, 3, 4);
    await frames(3);
    const box = sheet(el).getBoundingClientRect();
    const rows = sheet(el).querySelector<HTMLElement>('[part="rows"]')!;
    expect(box.bottom).toBeLessThanOrEqual(542.5);
    expect(box.top).toBeGreaterThanOrEqual(7.5);
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
  });

  it("never runs past its floor while rows arriving after it opened wait to be placed", async () => {
    const { el } = await flooredSheet(6, "bottom: 0; height: 80px", 200);
    expect(sheet(el).getBoundingClientRect().bottom).toBeCloseTo(712, 0);
    await addAnswers(el, 2, 7);
    expect(sheet(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(712.5);
    await frames(3);
    const box = sheet(el).getBoundingClientRect();
    const rows = sheet(el).querySelector<HTMLElement>('[part="rows"]')!;
    expect(box.bottom).toBeLessThanOrEqual(712.5);
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
  });

  it("follows a floor that grows, or is replaced, while it is open", async () => {
    const { el, floor } = await flooredSheet(6, "bottom: 0; height: 80px", 200);
    expect(sheet(el).getBoundingClientRect().bottom).toBeCloseTo(712, 0);
    // Placements started by opening have finished, so only the floor can move it now.
    await frames(4);
    floor.style.height = "145px";
    await expect.poll(() => sheet(el).getBoundingClientRect().bottom).toBeCloseTo(655 - 8, 0);
    const taller = document.createElement("div");
    taller.style.cssText = "position: fixed; right: 0; bottom: 0; width: 400px; height: 500px";
    host.append(taller);
    el.floor = taller;
    await el.updateComplete;
    const rows = sheet(el).querySelector<HTMLElement>('[part="rows"]')!;
    await expect.poll(() => sheet(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(292.5);
    expect(rows.scrollHeight).toBeGreaterThan(rows.clientHeight + 1);
    el.floor = null;
    await el.updateComplete;
    await expect.poll(() => rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
    expect(sheet(el).getBoundingClientRect().bottom).toBeGreaterThan(300);
  });

  it("follows a floor that replaced its first one when that grows", async () => {
    const { el } = await flooredSheet(6, "bottom: 0; height: 80px", 200);
    const next = document.createElement("div");
    next.style.cssText = "position: fixed; right: 0; bottom: 0; width: 400px; height: 80px";
    host.append(next);
    el.floor = next;
    await el.updateComplete;
    await frames(4);
    expect(sheet(el).getBoundingClientRect().bottom).toBeCloseTo(712, 0);
    next.style.height = "145px";
    await expect.poll(() => sheet(el).getBoundingClientRect().bottom).toBeCloseTo(655 - 8, 0);
  });

  it("grows up from its floor, rows whole, when a message arrives once it is held there", async () => {
    const { el } = await flooredSheet(6, "bottom: 0; height: 80px", 200);
    // Placements started by opening have finished, so only the message can move it now.
    await frames(4);
    const before = sheet(el).getBoundingClientRect();
    expect(before.bottom).toBeCloseTo(712, 0);
    el.message = "The kitchen did not answer, so the dish stays where it was.";
    await el.updateComplete;
    await frames(4);
    const rows = sheet(el).querySelector<HTMLElement>('[part="rows"]')!;
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
    const box = sheet(el).getBoundingClientRect();
    expect(box.height).toBeGreaterThan(before.height);
    expect(box.top).toBeLessThan(before.top);
    expect(box.bottom).toBeLessThanOrEqual(712.5);
  });

  it("is no longer held once its floor is replaced by one that is not drawn", async () => {
    const { el } = await flooredSheet(6, "bottom: 0; height: 500px", 200);
    await frames(4);
    const rows = sheet(el).querySelector<HTMLElement>('[part="rows"]')!;
    expect(sheet(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(292.5);
    expect(rows.scrollHeight).toBeGreaterThan(rows.clientHeight + 1);
    const notDrawn = document.createElement("div");
    notDrawn.style.cssText = "position: fixed; right: 0; bottom: 0; width: 400px; display: none";
    host.append(notDrawn);
    el.floor = notDrawn;
    await el.updateComplete;
    await frames(4);
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
    expect(sheet(el).getBoundingClientRect().bottom).toBeGreaterThan(300);
  });

  it("is not held by a floor that is not drawn", async () => {
    for (const notDrawn of ["visibility: hidden", "width: 0", "display: none"]) {
      const { el } = await flooredSheet(6, `bottom: 0; height: 80px; ${notDrawn}`, 200);
      expect(sheet(el).getBoundingClientRect().bottom, notDrawn).toBeGreaterThan(720);
      cleanup();
    }
  });

  it("is placed again, whole over its anchor, when rows arriving after it opened fit neither side", async () => {
    await page.viewport(1280, 800);
    const { el, opener } = await anchoredSheet("right: 30px; top: 349px", 'align="end"');
    for (const row of el.querySelectorAll("button")) row.remove();
    el.insertAdjacentHTML(
      "beforeend",
      Array.from(
        { length: 8 },
        (_, index) => `<wt-answer-row label="Station ${index + 1}"></wt-answer-row>`,
      ).join(""),
    );
    const rows = sheet(el).querySelector<HTMLElement>('[part="rows"]')!;
    await expect.poll(() => sheet(el).getBoundingClientRect().bottom).toBeCloseTo(792, 0);
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
    expect(sheet(el).getBoundingClientRect().top).toBeLessThan(opener.top);
  });

  it("is placed again, whole, when a message arrives once it fills the room beside its anchor", async () => {
    await page.viewport(1280, 800);
    const { el } = await anchoredSheet("right: 30px; top: 100px", 'align="end"');
    const opener = el.anchor as HTMLElement;
    await frames(2);
    const { height } = sheet(el).getBoundingClientRect();
    opener.style.top = `${792 - height - 8 - 44}px`;
    el.reposition();
    expect(sheet(el).getBoundingClientRect().bottom).toBeCloseTo(792, 0);
    el.message = "The kitchen did not answer, so the dish stays where it was.";
    await el.updateComplete;
    await frames(4);
    const rows = sheet(el).querySelector<HTMLElement>('[part="rows"]')!;
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
    const box = sheet(el).getBoundingClientRect();
    expect(box.height).toBeGreaterThan(height);
    expect(box.bottom).toBeLessThanOrEqual(792.5);
  });

  it("is placed again, whole, when a row grows once it fills the room beside its anchor", async () => {
    await page.viewport(1280, 800);
    const { el } = await anchoredSheet("right: 30px; top: 100px", 'align="end"');
    const opener = el.anchor as HTMLElement;
    await frames(2);
    const { height } = sheet(el).getBoundingClientRect();
    opener.style.top = `${792 - height - 8 - 44}px`;
    el.reposition();
    expect(sheet(el).getBoundingClientRect().bottom).toBeCloseTo(792, 0);
    await frames(2);
    const row = el.querySelector<HTMLElement>("button:last-of-type")!;
    const rowHeight = row.getBoundingClientRect().height;
    row.style.blockSize = `${rowHeight + 120}px`;
    await frames(4);
    const rows = sheet(el).querySelector<HTMLElement>('[part="rows"]')!;
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
    const box = sheet(el).getBoundingClientRect();
    expect(box.height).toBeGreaterThan(height + 100);
    expect(box.bottom).toBeLessThanOrEqual(792.5);
  });

  it("still follows a row it already held when its page adds another, hidden, row", async () => {
    await page.viewport(1280, 800);
    const { el } = await anchoredSheet("right: 30px; top: 100px", 'align="end"');
    const opener = el.anchor as HTMLElement;
    await frames(2);
    const { height } = sheet(el).getBoundingClientRect();
    opener.style.top = `${792 - height - 8 - 44}px`;
    el.reposition();
    el.insertAdjacentHTML("beforeend", "<button hidden>Comp the dish</button>");
    await frames(2);
    const row = el.querySelectorAll("button")[3]!;
    row.style.blockSize = `${row.getBoundingClientRect().height + 120}px`;
    await frames(4);
    const rows = sheet(el).querySelector<HTMLElement>('[part="rows"]')!;
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
    expect(sheet(el).getBoundingClientRect().height).toBeGreaterThan(height + 100);
  });

  it("follows a row that grows once it is closed and opened again", async () => {
    await page.viewport(1280, 800);
    const { el } = await anchoredSheet("right: 30px; top: 100px", 'align="end"');
    const opener = el.anchor as HTMLElement;
    el.open = false;
    await el.updateComplete;
    el.open = true;
    await el.updateComplete;
    await slidIn(sheet(el));
    const { height } = sheet(el).getBoundingClientRect();
    opener.style.top = `${792 - height - 8 - 44}px`;
    el.reposition();
    expect(sheet(el).getBoundingClientRect().bottom).toBeCloseTo(792, 0);
    await frames(2);
    const row = el.querySelector<HTMLElement>("button:last-of-type")!;
    row.style.blockSize = `${row.getBoundingClientRect().height + 120}px`;
    await frames(4);
    const rows = sheet(el).querySelector<HTMLElement>('[part="rows"]')!;
    expect(rows.scrollHeight).toBeLessThanOrEqual(rows.clientHeight + 1);
    expect(sheet(el).getBoundingClientRect().height).toBeGreaterThan(height + 100);
  });

  it("stops watching a row once it leaves the sheet", async () => {
    await page.viewport(1280, 900);
    const { el, opener } = await anchoredSheet("right: 30px; top: 600px", 'align="end"');
    const row = el.querySelector<HTMLElement>("button:last-of-type")!;
    host.append(row);
    await frames(4);
    const { bottom } = sheet(el).getBoundingClientRect();
    expect(bottom).toBeCloseTo(opener.top - 8, 0);
    (el.anchor as HTMLElement).style.top = "500px";
    row.style.blockSize = "300px";
    await frames(4);
    expect(sheet(el).getBoundingClientRect().bottom).toBeCloseTo(bottom, 0);
  });

  const answers = (count: number) =>
    Array.from(
      { length: count },
      (_, index) => `<wt-answer-row label="Station ${index + 1}"></wt-answer-row>`,
    ).join("");
  const menuRows = (count: number) =>
    `${Array.from(
      { length: count },
      (_, index) => `<wt-menu-row action label="Action ${index + 1}"></wt-menu-row>`,
    ).join("")}`;

  /** A ⋮ low on a 1280 × 800 till, its menu panel open and settled over it against the bottom
   * margin, and a step sheet not yet opened from it. */
  async function fromLowMenu() {
    await page.viewport(1280, 800);
    const menu = (await mount(
      `<wt-row-actions label="Dish" bottom-sheet align="end" style="position: fixed; top: 349px; right: 30px">${menuRows(9)}</wt-row-actions>`,
    )) as WtRowActions;
    const panel = actionSheetPart(menu.shadowRoot!, "sheet");
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await expect.poll(() => panel.getBoundingClientRect().bottom).toBeCloseTo(792, 0);
    await slidIn(panel);
    const step = document.createElement("wt-step-sheet") as WtStepSheet;
    step.heading = "Move to station";
    step.backLabel = "Sirloin";
    step.anchor = menu;
    step.align = "end";
    host.append(step);
    await step.updateComplete;
    return { menu, panel, step };
  }

  /** The order column of a 1280 × 800 till: a dish's row from `rowTop` to `rowBottom`, its ⋮ 6 px
   * above the row's bottom, and Pay and Send from y 732. */
  async function orderRow(rowTop: number, rowBottom: number) {
    await page.viewport(1280, 800);
    const inset = "--wt-row-actions-sheet-inline-inset: 860px 0px";
    const row = document.createElement("div");
    row.style.cssText = `position: fixed; left: 873px; width: 395px; top: ${rowTop}px; height: ${rowBottom - rowTop}px`;
    const foot = document.createElement("div");
    foot.style.cssText = "position: fixed; left: 860px; right: 0; bottom: 0; height: 68px";
    const menu = (await mount(
      `<wt-row-actions label="Dish" bottom-sheet align="end" style="position: fixed; top: ${rowBottom - 50}px; right: 30px; ${inset}">${menuRows(6)}</wt-row-actions>`,
    )) as WtRowActions;
    host.append(row, foot);
    menu.floor = foot;
    menu.clear = row;
    const step = document.createElement("wt-step-sheet") as WtStepSheet;
    step.heading = "Cancel";
    step.backLabel = "Hake";
    step.anchor = menu;
    step.align = "end";
    step.floor = foot;
    step.clear = row;
    step.setAttribute("style", inset);
    host.append(step);
    await step.updateComplete;
    const boxes: Record<string, DOMRect> = {};
    menu.show();
    await slidIn(actionSheetPart(menu.shadowRoot!));
    boxes.menu = actionSheetPart(menu.shadowRoot!, "sheet").getBoundingClientRect();
    menu.hide();
    step.insertAdjacentHTML("beforeend", answers(4));
    step.open = true;
    await step.updateComplete;
    await slidIn(sheet(step));
    boxes.answers = sheet(step).getBoundingClientRect();
    step.insertAdjacentHTML("beforeend", answers(2));
    await frames(4);
    boxes.why = sheet(step).getBoundingClientRect();
    expect(boxes.why.height).toBeGreaterThan(boxes.answers.height + 100);
    return { row: row.getBoundingClientRect(), boxes };
  }

  it.each([
    { name: "a first row", rowTop: 290, rowBottom: 400 },
    { name: "a low row", rowTop: 540, rowBottom: 640 },
    { name: "a middle row with room below it", rowTop: 100, rowBottom: 160 },
  ] as const)(
    "keeps the menu and every step after it beside $name, clear of the row and above Pay and Send",
    async ({ rowTop, rowBottom }) => {
      const { row, boxes } = await orderRow(rowTop, rowBottom);
      for (const [step, box] of Object.entries(boxes)) {
        const placed =
          box.right <= row.left - 7.5
            ? "beside"
            : box.bottom <= row.top - 7.5
              ? "above"
              : box.top >= row.bottom + 7.5
                ? "below"
                : "over";
        expect(placed, step).toBe("beside");
        expect(box.bottom, step).toBeLessThanOrEqual(724.5);
        expect(box.top, step).toBeGreaterThanOrEqual(7.5);
      }
      for (const box of Object.values(boxes))
        expect(box.top).toBeCloseTo(Math.min(rowTop, 724 - box.height), 0);
    },
  );

  /** A Cancel step of four answers on a 1280 × 800 till, open and settled below a dish's row from
   * y 100 to 160 that it keeps clear of, its ⋮ 6 px above the row's bottom; the row spans the
   * window, so the step has room neither above nor beside it. */
  async function clearedStep() {
    await page.viewport(1280, 800);
    const row = document.createElement("div");
    row.style.cssText = "position: fixed; left: 0px; width: 1268px; top: 100px; height: 60px";
    const opener = document.createElement("button");
    opener.style.cssText = "position: fixed; width: 44px; height: 44px; right: 30px; top: 110px";
    const step = (await mount(
      `<wt-step-sheet heading="Cancel" back-label="Hake">${answers(4)}</wt-step-sheet>`,
    )) as WtStepSheet;
    host.append(row, opener);
    step.anchor = opener;
    step.align = "end";
    step.clear = row;
    step.open = true;
    await step.updateComplete;
    // Placements started by opening have finished, so only the row can move it now.
    await slidIn(sheet(step));
    await frames(4);
    expect(sheet(step).getBoundingClientRect().top).toBeCloseTo(168, 0);
    return { step, row };
  }

  it("follows the row it keeps clear of when that row grows while it is open", async () => {
    const { step, row } = await clearedStep();
    row.style.height = "155px";
    await expect.poll(() => sheet(step).getBoundingClientRect().top).toBeCloseTo(263, 0);
  });

  it("is placed again when the row it keeps clear of is replaced, or taken away, while it is open", async () => {
    const { step } = await clearedStep();
    const lower = document.createElement("div");
    lower.style.cssText = "position: fixed; left: 0px; width: 1268px; top: 300px; height: 60px";
    host.append(lower);
    step.clear = lower;
    await step.updateComplete;
    await expect.poll(() => sheet(step).getBoundingClientRect().top).toBeCloseTo(368, 0);
    step.clear = null;
    await step.updateComplete;
    await expect.poll(() => sheet(step).getBoundingClientRect().top).toBeCloseTo(162, 0);
  });

  it("rows its page adds just after it opens: with nothing moving, the panel is first shown where it ends up", async () => {
    await stillMotion();
    await page.viewport(1280, 800);
    const { el } = await anchoredSheet("right: 30px; top: 349px", 'align="end"');
    el.open = false;
    await el.updateComplete;
    for (const row of el.querySelectorAll("button")) row.remove();
    await frames(2);
    const recording = recordFrames(() => sheet(el));
    onTestFinished(() => {
      recording.stop();
    });
    el.open = true;
    void el.updateComplete.then(() => el.insertAdjacentHTML("beforeend", answers(5)));
    await expect.poll(() => el.querySelectorAll("wt-answer-row")).toHaveLength(5);
    await frames(4);
    expect(sheet(el).getBoundingClientRect().top).toBeGreaterThan(349);
    expectShownOnlyAt(recording.stop(), sheet(el).getBoundingClientRect());
  });

  it("opened from its anchor's menu panel, keeps that panel's top edge from its first frame with nothing moving", async () => {
    await stillMotion();
    const { menu, panel, step } = await fromLowMenu();
    const menuTop = panel.getBoundingClientRect().top;
    const recording = recordFrames(() => sheet(step));
    onTestFinished(() => {
      recording.stop();
    });
    menu.hide();
    step.insertAdjacentHTML("beforeend", answers(4));
    step.open = true;
    await step.updateComplete;
    await frames(4);
    const box = sheet(step).getBoundingClientRect();
    expect(box.top).toBeCloseTo(menuTop, 0);
    expect(box.bottom).toBeLessThan(792 - 40);
    expectShownOnlyAt(recording.stop(), box);
  });

  it.each([1280, 390])(
    "opened while its anchor's menu is still open at %i wide, closes that menu once the step is seen, the page veiled once on every frame",
    async (width) => {
      const { menu, panel, step } = await fromLowMenu();
      await page.viewport(width, 800);
      await frames(2);
      const menuLayer = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      const seen: { shown: boolean; veils: number }[] = [];
      let running = true;
      onTestFinished(() => {
        running = false;
      });
      const tick = () => {
        if (!running) return;
        const open = [
          [menuLayer, panel],
          [layer(step), sheet(step)],
        ].filter(([each]) => each!.matches(":popover-open"));
        seen.push({
          shown: open.some(([, surface]) =>
            surface!.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
          ),
          veils: open.filter(([each]) => {
            const drawn = getComputedStyle(each!, "::before");
            return veiled(drawn) && drawn.opacity === "1";
          }).length,
        });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      step.insertAdjacentHTML("beforeend", answers(4));
      step.open = true;
      await step.updateComplete;
      await expect.poll(() => menuLayer.matches(":popover-open")).toBe(false);
      await frames(3);
      running = false;
      expect(step.hasAttribute("data-placing")).toBe(false);
      expect(seen.filter((frame) => !frame.shown)).toEqual([]);
      expect(seen.filter((frame) => frame.veils !== 1)).toEqual([]);
      expect(layer(step).matches(":popover-open")).toBe(true);
    },
  );

  it("opened from its anchor's menu panel above the anchor, keeps that panel's bottom edge", async () => {
    await page.viewport(1280, 800);
    const menu = (await mount(
      `<wt-row-actions label="Dish" bottom-sheet align="end" style="position: fixed; top: 349px; right: 30px">${menuRows(2)}</wt-row-actions>`,
    )) as WtRowActions;
    const panel = actionSheetPart(menu.shadowRoot!, "sheet");
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await slidIn(panel);
    const menuBox = panel.getBoundingClientRect();
    expect(menuBox.bottom).toBeCloseTo(341, 0);
    const step = document.createElement("wt-step-sheet") as WtStepSheet;
    step.heading = "Move to station";
    step.anchor = menu;
    step.align = "end";
    step.innerHTML = answers(4);
    host.append(step);
    menu.hide();
    step.open = true;
    await step.updateComplete;
    await slidIn(sheet(step));
    const box = sheet(step).getBoundingClientRect();
    expect(box.height).toBeGreaterThan(menuBox.height + 50);
    expect(box.bottom).toBeCloseTo(menuBox.bottom, 0);
  });

  it("Back to its anchor's menu keeps the step's top edge", async () => {
    const { menu, panel, step } = await fromLowMenu();
    menu.hide();
    step.insertAdjacentHTML("beforeend", answers(4));
    step.open = true;
    await step.updateComplete;
    await slidIn(sheet(step));
    const stepTop = sheet(step).getBoundingClientRect().top;
    menu.replaceChildren();
    menu.insertAdjacentHTML("beforeend", menuRows(3));
    const recording = recordFrames(() => panel);
    onTestFinished(() => {
      recording.stop();
    });
    menu.show();
    step.open = false;
    await step.updateComplete;
    await frames(4);
    const box = panel.getBoundingClientRect();
    expect(box.top).toBeCloseTo(stepTop, 0);
    expectShownOnlyAt(recording.stop(), box);
  });

  it("keeps inside the order column's inset and 8 px from the window's edge", async () => {
    await page.viewport(1280, 900);
    const { el } = await anchoredSheet(
      "right: 22px; top: 600px",
      'style="--wt-row-actions-sheet-inline-inset: 860px 0px"',
    );
    const box = sheet(el).getBoundingClientRect();
    expect([box.left, box.right]).toEqual([860, 1272]);
  });

  it("closed as a panel and opened again at once as a bottom sheet, is seen from its first frame", async () => {
    await page.viewport(1280, 900);
    const { el } = await anchoredSheet("left: 600px; top: 600px");
    const opener = el.anchor;
    await frames(2);
    el.open = false;
    await el.updateComplete;
    await frames(2);
    const recording = recordFrames(() => sheet(el));
    onTestFinished(() => {
      recording.stop();
    });
    el.anchor = opener;
    el.open = true;
    await el.updateComplete;
    expect(el.hasAttribute("data-sheet-panel")).toBe(true);
    el.open = false;
    await el.updateComplete;
    el.anchor = null;
    el.open = true;
    await el.updateComplete;
    await frames(3);
    const drawn = recording.stop();
    expect(el.hasAttribute("data-sheet-panel")).toBe(false);
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.every((frame) => frame.shown)).toBe(true);
  });

  it("centres the panel when its anchor is not drawn as it opens", async () => {
    await page.viewport(1280, 900);
    const { el } = await anchoredSheet("left: 600px; top: 600px; visibility: hidden");
    const { left, right, top, bottom } = sheet(el).getBoundingClientRect();
    expect(right - left).toBe(420);
    expect((left + right) / 2).toBeCloseTo(640, 0);
    expect((top + bottom) / 2).toBeCloseTo(450, 0);
  });

  it("is placed again when the window resizes, centred once its anchor has gone", async () => {
    await page.viewport(1280, 900);
    const { el } = await anchoredSheet("left: 600px; top: 600px");
    el.anchor!.remove();
    const centre = () => {
      const { left, right } = sheet(el).getBoundingClientRect();
      return Math.round((left + right) / 2);
    };
    expect(centre()).toBe(810);
    await page.viewport(1200, 900);
    await expect.poll(centre).toBe(600);
  });

  it("rises from the bottom across a phone, and follows the window between the two", async () => {
    await page.viewport(390, 844);
    const { el } = await anchoredSheet("right: 0; top: 300px");
    const phone = () => {
      const box = sheet(el).getBoundingClientRect();
      return [box.left, box.width, Math.round(box.bottom)];
    };
    await expect.poll(phone).toEqual([0, 390, 844]);
    expect(el.hasAttribute("data-sheet-panel")).toBe(false);
    await page.viewport(1280, 900);
    await expect.poll(() => sheet(el).getBoundingClientRect().width).toBe(420);
    await page.viewport(390, 844);
    await expect.poll(phone).toEqual([0, 390, 844]);
    expect(el.hasAttribute("data-sheet-panel")).toBe(false);
  });

  it.each([
    { width: 390, seenFromFirstFrame: true },
    { width: 1280, seenFromFirstFrame: false },
  ])(
    "opened with no menu open at $width wide, veils the page from its first frame",
    async ({ width, seenFromFirstFrame }) => {
      await page.viewport(width, 900);
      const el = (await mount(
        `<wt-step-sheet heading="Move to station">${ROWS}</wt-step-sheet>`,
      )) as WtStepSheet;
      const opener = document.createElement("button");
      opener.style.cssText = "position: fixed; width: 44px; height: 44px; left: 300px; top: 600px";
      host.append(opener);
      el.anchor = opener;
      const seen: { shown: boolean; veiled: boolean }[] = [];
      let running = true;
      onTestFinished(() => {
        running = false;
      });
      const tick = () => {
        if (!running) return;
        seen.push({
          shown: sheet(el).checkVisibility({ opacityProperty: true }),
          veiled: veiled(veil(el)),
        });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      el.open = true;
      await el.updateComplete;
      await frames(3);
      // Its place can take more frames than that on a busy machine.
      await expect.poll(() => seen.at(-1)!.shown).toBe(true);
      running = false;
      expect(seen.length).toBeGreaterThan(2);
      expect(seen.filter((frame) => !frame.veiled)).toEqual([]);
      expect(seen[0]!.shown).toBe(seenFromFirstFrame);
    },
  );
});

describe("on a phone, keeping clear of the row it acts on", () => {
  const reasons = (count: number) =>
    Array.from(
      { length: count },
      (_, index) => `<wt-answer-row label="Reason ${index + 1}"></wt-answer-row>`,
    ).join("");

  const go = `<wt-answer-row data-sheet-keep label="Go"></wt-answer-row>`;

  /** A 390 × 844 order 2000 px long that scrolls under a 60 px header, scrolled `scrolled` px, with
   * a 100 px row at `rowTop` in it, and a step of `count` reasons, then `after`, opened on that row.
   * With `fits` the order is 844 px long; with `scrolls: false` it is that long and cannot scroll;
   * `length` sets its length instead; `keyboard` is the on-screen keyboard's height. */
  async function phoneStep(
    rowTop: number,
    count: number,
    {
      clear = true,
      scrolls = true,
      fits = false,
      length = 0,
      scrolled = 0,
      after = "",
      keyboard = "",
    } = {},
  ) {
    await page.viewport(390, 844);
    const order = document.createElement("div");
    order.style.cssText = `position: fixed; inset: 0; overflow: ${scrolls ? "auto" : "hidden"}; scroll-padding-top: 60px`;
    const content = document.createElement("div");
    content.style.cssText = `position: relative; height: ${length || (scrolls && !fits ? 2000 : 844)}px`;
    const row = document.createElement("div");
    row.style.cssText = `position: absolute; left: 0; right: 0; top: ${rowTop}px; height: 100px`;
    content.append(row);
    order.append(content);
    const step = (await mount(
      `<wt-step-sheet heading="Why?" back-label="Hake">${reasons(count)}${after}</wt-step-sheet>`,
    )) as WtStepSheet;
    host.append(order);
    order.scrollTop = scrolled;
    if (clear) step.clear = row;
    if (keyboard) host.style.setProperty("--wt-keyboard-inset", keyboard);
    await opened(step);
    return { step, row, order };
  }
  async function opened(step: WtStepSheet) {
    step.open = true;
    await step.updateComplete;
    await slidIn(sheet(step));
  }
  const box = (element: Element) => element.getBoundingClientRect();
  const rows = (step: WtStepSheet) => step.shadowRoot!.querySelector<HTMLElement>(".rows")!;
  const kept = (step: WtStepSheet) => step.querySelector("[data-sheet-keep]")!;

  afterEach(() => page.viewport(1280, 900));

  it("keeps the order's own space below the last dish when there is already room to scroll", async () => {
    const { step, row, order } = await phoneStep(700, 3, { clear: false, fits: true });
    const gap = 8;
    const overlap = box(row).bottom + gap - box(sheet(step)).top;
    expect(overlap).toBeGreaterThan(0);
    const space = Math.ceil(overlap) + 60;
    order.style.paddingBlockEnd = `${space}px`;
    const end = order.scrollHeight;
    expect(end).toBe(844 + space);

    step.clear = row;
    await step.updateComplete;
    await expect.poll(() => order.scrollTop).toBeGreaterThan(0);
    await frames(2);
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - gap, 0);
    expect(order.scrollHeight).toBe(end);

    step.open = false;
    await step.updateComplete;
    expect(order.scrollHeight).toBe(end);
    expect(order.style.paddingBlockEnd).toBe(`${space}px`);
  });

  it("scrolls a row the sheet would cover to 8 px above it, the sheet keeping its height", async () => {
    const { step, row, order } = await phoneStep(700, 3);
    const height = box(sheet(step)).height;
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
    expect(order.scrollTop).toBeGreaterThan(0);
    expect(order.style.paddingBlockEnd).toBe("");
    expect(Math.round(box(sheet(step)).bottom)).toBe(844);
    expect(sheet(step).style.maxHeight).toBe("");
    expect(height).toBeLessThan(844 - 60 - 100 - 8);
  });

  it("scrolls a row only to 8 px under the header, then ends the sheet 8 px below it, its rows scrolling", async () => {
    const { step, row } = await phoneStep(700, 14);
    expect(box(row).top).toBeCloseTo(68, 0);
    expect(box(sheet(step)).top).toBeCloseTo(176, 0);
    expect(Math.round(box(sheet(step)).bottom)).toBe(844);
    expect(rows(step).scrollHeight).toBeGreaterThan(rows(step).clientHeight);
  });

  // 1156 is as far as the 2000 px order scrolls in 844, which puts the row at 1900 at 744.
  it("gives an order scrolled to its end room to scroll a low row 8 px above the sheet, every marked row whole", async () => {
    const { step, row, order } = await phoneStep(1900, 5, { scrolled: 1156, after: go });
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
    expect(order.scrollTop).toBeGreaterThan(1156);
    expect(sheet(step).style.maxHeight).toBe("");
    expect(rows(step).scrollHeight).toBeLessThanOrEqual(rows(step).clientHeight);
    expect(Math.round(box(sheet(step)).bottom)).toBe(844);
  });

  it("gives an order shorter than the screen room to scroll a low row 8 px above the sheet", async () => {
    const { step, row, order } = await phoneStep(700, 3, { fits: true });
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
    expect(order.scrollTop).toBeGreaterThan(0);
    expect(sheet(step).style.maxHeight).toBe("");
  });

  it("gives an order with empty space below its end just enough room to lift a low row, once its placement has settled", async () => {
    const { step, row, order } = await phoneStep(575, 2, { length: 677, clear: false });
    order.style.boxSizing = "border-box";
    order.style.setProperty("min-height", "844px", "important");
    step.clear = row;
    await frames(3);
    expect(order.scrollTop).toBeGreaterThan(0);
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
    expect(order.scrollHeight).toBe(order.clientHeight + order.scrollTop);
    expect(order.style.minHeight).toBe("844px");
    expect(order.style.getPropertyPriority("min-height")).toBe("important");
    expect(order.style.maxHeight).toBe("");
  });

  it("gives an order whose style sheet sets its least height just enough room to lift a low row, once its placement has settled", async () => {
    const { step, row, order } = await phoneStep(575, 2, { length: 677, clear: false });
    const rule = document.createElement("style");
    rule.textContent = ".at-least { box-sizing: border-box; min-height: 844px }";
    host.append(rule);
    order.classList.add("at-least");
    step.clear = row;
    await frames(3);
    expect(order.scrollTop).toBeGreaterThan(0);
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
    expect(order.scrollHeight).toBe(order.clientHeight + order.scrollTop);
    expect(order.style.minHeight).toBe("");
  });

  it("scrolls the page where the box a low row sits in grows with its content, never padding that box", async () => {
    await page.viewport(390, 844);
    const step = (await mount(
      `<wt-step-sheet heading="Why?" back-label="Hake">${reasons(2)}</wt-step-sheet>`,
    )) as WtStepSheet;
    const tall = document.createElement("div");
    tall.style.cssText = "height: 3000px; padding-top: 1000px; box-sizing: border-box";
    const inner = document.createElement("div");
    inner.style.cssText = "overflow: auto";
    const row = document.createElement("div");
    row.style.cssText = "margin-top: 100px; height: 100px";
    inner.append(row);
    tall.append(inner);
    host.append(tall);
    document.scrollingElement!.scrollTop = 400;
    step.clear = row;
    await opened(step);
    expect(document.scrollingElement!.scrollTop).toBeGreaterThan(400);
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
    for (let time = 0; time < 30; time++) step.reposition();
    expect(inner.style.paddingBlockEnd).toBe("");
    expect(inner.clientHeight).toBe(200);
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
  });

  it("pads a fixed-height list under a header whose rows fit it", async () => {
    await page.viewport(390, 844);
    const step = (await mount(
      `<wt-step-sheet heading="Why?" back-label="Hake">${reasons(2)}</wt-step-sheet>`,
    )) as WtStepSheet;
    const screen = document.createElement("div");
    screen.style.cssText = "position: fixed; inset: 0; display: flex; flex-direction: column";
    const header = document.createElement("div");
    header.style.cssText = "flex: none; height: 60px";
    const list = document.createElement("div");
    list.style.cssText =
      "flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column";
    for (let index = 0; index < 7; index++) {
      const line = document.createElement("div");
      line.style.cssText = "flex: none; height: 100px";
      list.append(line);
    }
    screen.append(header, list);
    host.append(screen);
    const row = list.lastElementChild!;
    step.clear = row;
    await opened(step);
    expect(list.style.paddingBlockEnd).not.toBe("");
    expect(list.scrollTop).toBeGreaterThan(0);
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
    expect(list.scrollHeight).toBe(list.clientHeight + list.scrollTop);
  });

  it("gives the room back when it closes, and when it is taken off the page", async () => {
    const closed = await phoneStep(1900, 3, { scrolled: 1156 });
    expect(closed.order.scrollHeight).toBeGreaterThan(2000);
    closed.step.open = false;
    await closed.step.updateComplete;
    expect(closed.order.style.paddingBlockEnd).toBe("");
    expect(closed.order.scrollHeight).toBe(2000);
    expect(closed.order.scrollTop).toBe(1156);
    cleanup();
    const removed = await phoneStep(1900, 3, { scrolled: 1156 });
    expect(removed.order.scrollHeight).toBeGreaterThan(2000);
    removed.step.remove();
    expect(removed.order.style.paddingBlockEnd).toBe("");
    expect(removed.order.scrollHeight).toBe(2000);
  });

  it("leaves the order alone when the window resizes after it closed", async () => {
    const { step, order } = await phoneStep(1900, 3, { scrolled: 1156 });
    step.open = false;
    await step.updateComplete;
    await page.viewport(390, 800);
    await frames(2);
    expect(order.style.paddingBlockEnd).toBe("");
    expect(order.scrollTop).toBe(1156);
  });

  it("puts an order's own padding back as it was, even one marked important", async () => {
    const { step, row, order } = await phoneStep(1900, 3, { scrolled: 1156, clear: false });
    order.style.setProperty("padding-block-end", "10px", "important");
    step.clear = row;
    await frames(3);
    expect(order.scrollHeight).toBeGreaterThan(2010);
    step.open = false;
    await step.updateComplete;
    expect(order.style.getPropertyValue("padding-block-end")).toBe("10px");
    expect(order.style.getPropertyPriority("padding-block-end")).toBe("important");
    expect(order.scrollHeight).toBe(2010);
    order.style.paddingBlockEnd = "20px";
    await opened(step);
    expect(order.scrollHeight).toBeGreaterThan(2020);
    step.open = false;
    await step.updateComplete;
    expect(order.style.paddingBlockEnd).toBe("20px");
    expect(order.scrollHeight).toBe(2020);
  });

  it("gives room to an order whose style sheet marks its padding important", async () => {
    const { step, row, order } = await phoneStep(1900, 3, { scrolled: 1156, clear: false });
    const rule = document.createElement("style");
    rule.textContent = ".padded { padding-block-end: 10px !important }";
    host.append(rule);
    order.classList.add("padded");
    step.clear = row;
    await frames(3);
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
    step.open = false;
    await step.updateComplete;
    expect(order.scrollHeight).toBe(2010);
  });

  it.each([
    { closing: "first", left: "second" },
    { closing: "second", left: "first" },
  ] as const)(
    "keeps the $left sheet's room in an order two sheets keep clear in when the $closing closes, and puts the order's own padding back once both have",
    async ({ closing, left }) => {
      const {
        step: first,
        row,
        order,
      } = await phoneStep(1900, 3, {
        scrolled: 1156,
        clear: false,
      });
      order.style.setProperty("padding-block-end", "10px", "important");
      first.clear = row;
      await frames(3);
      const second = (await mount(
        `<wt-step-sheet heading="Why?" back-label="Hake">${reasons(5)}</wt-step-sheet>`,
      )) as WtStepSheet;
      second.clear = row;
      await opened(second);
      const steps = { first, second };
      steps[closing].open = false;
      await steps[closing].updateComplete;
      await frames(3);
      expect(box(row).bottom).toBeCloseTo(box(sheet(steps[left])).top - 8, 0);
      steps[left].open = false;
      await steps[left].updateComplete;
      expect(order.style.getPropertyValue("padding-block-end")).toBe("10px");
      expect(order.style.getPropertyPriority("padding-block-end")).toBe("important");
      expect(order.scrollHeight).toBe(2010);
    },
  );

  it("gives an order the most room either of two sheets keeping clear in it needs", async () => {
    const { step: first, row } = await phoneStep(1900, 1, { scrolled: 1156 });
    const second = (await mount(
      `<wt-step-sheet heading="Why?" back-label="Hake">${reasons(3)}</wt-step-sheet>`,
    )) as WtStepSheet;
    second.clear = row;
    await opened(second);
    first.insertAdjacentHTML("beforeend", reasons(5));
    await frames(3);
    first.reposition();
    await frames(3);
    expect(box(sheet(first)).top).toBeLessThan(box(sheet(second)).top);
    expect(box(row).bottom).toBeCloseTo(box(sheet(first)).top - 8, 0);
    expect(rows(first).scrollHeight).toBeLessThanOrEqual(rows(first).clientHeight + 1);
  });

  it("gives the room back when it no longer keeps clear of a row", async () => {
    const { step, order } = await phoneStep(1900, 3, { scrolled: 1156 });
    expect(order.scrollHeight).toBeGreaterThan(2000);
    step.clear = null;
    await step.updateComplete;
    expect(order.scrollHeight).toBe(2000);
  });

  it("gives the room back when it keeps clear of a row already clear in another order", async () => {
    const { step, order } = await phoneStep(1900, 3, { scrolled: 1156 });
    expect(order.scrollHeight).toBeGreaterThan(2000);
    const other = document.createElement("div");
    other.style.cssText =
      "position: fixed; top: 0; left: 0; right: 0; height: 300px; overflow: auto";
    const content = document.createElement("div");
    content.style.cssText = "height: 600px";
    const high = document.createElement("div");
    high.style.cssText = "height: 50px";
    content.append(high);
    other.append(content);
    host.append(other);
    step.clear = high;
    await frames(3);
    expect(other.scrollTop).toBe(0);
    expect(order.style.paddingBlockEnd).toBe("");
    expect(order.scrollHeight).toBe(2000);
  });

  it("gives the room back when it keeps clear of a row already clear in a list inside the order", async () => {
    const { step, order } = await phoneStep(1900, 3, { scrolled: 1156 });
    expect(order.scrollHeight).toBeGreaterThan(2000);
    const list = document.createElement("div");
    list.style.cssText =
      "position: fixed; top: 0; left: 0; right: 0; height: 300px; overflow: auto";
    const content = document.createElement("div");
    content.style.cssText = "height: 600px";
    const high = document.createElement("div");
    high.style.cssText = "height: 50px";
    content.append(high);
    list.append(content);
    order.firstElementChild!.append(list);
    step.clear = high;
    await frames(3);
    expect(list.scrollTop).toBe(0);
    expect(order.style.paddingBlockEnd).toBe("");
    expect(order.scrollHeight).toBe(2000);
  });

  it("gives the room back when it becomes a menu's panel on a wider window", async () => {
    const { step, row, order } = await phoneStep(1900, 3, { scrolled: 1156 });
    expect(order.scrollHeight).toBeGreaterThan(2000);
    step.anchor = row;
    await page.viewport(1280, 900);
    await expect.poll(() => step.hasAttribute("data-sheet-panel")).toBe(true);
    expect(order.scrollHeight).toBe(2000);
  });

  it("gives an order at its end more room as rows arrive, keeping a low row 8 px above the sheet", async () => {
    const { step, row } = await phoneStep(1900, 1, { scrolled: 1156 });
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
    step.insertAdjacentHTML("beforeend", reasons(4) + go);
    await expect.poll(() => box(kept(step)).bottom <= box(rows(step)).bottom).toBe(true);
    await expect.poll(() => box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
    expect(sheet(step).style.maxHeight).toBe("");
  });

  it("leaves a row already clear of the sheet where it is", async () => {
    const { step, row, order } = await phoneStep(100, 3);
    expect(order.scrollTop).toBe(0);
    expect(box(row).top).toBe(100);
    expect(sheet(step).style.maxHeight).toBe("");
  });

  it("ends the sheet 8 px below a row its order cannot scroll, keeping at least its head and two rows", async () => {
    const high = await phoneStep(300, 14, { scrolls: false });
    expect(box(high.row).top).toBe(300);
    expect(box(sheet(high.step)).top).toBeCloseTo(408, 0);
    cleanup();
    const low = await phoneStep(700, 14, { scrolls: false });
    expect(box(low.row).top).toBe(700);
    expect(rows(low.step).clientHeight).toBeCloseTo(120, 0);
    expect(Math.round(box(sheet(low.step)).bottom)).toBe(844);
  });

  it("covers the order as before without a row to keep clear of", async () => {
    const { step, order } = await phoneStep(700, 14, { clear: false });
    expect(order.scrollTop).toBe(0);
    expect(sheet(step).style.maxHeight).toBe("");
    expect(box(sheet(step)).top).toBeLessThan(100);
  });

  it("keeps clear of the row as rows arrive after it opened", async () => {
    const { step, row } = await phoneStep(700, 1);
    step.insertAdjacentHTML("beforeend", reasons(13));
    await expect.poll(() => box(sheet(step)).top).toBeCloseTo(176, 0);
    expect(box(row).bottom).toBeCloseTo(168, 0);
  });

  it("keeps its rows' scrolled place when a row grows and it is placed again", async () => {
    const { step } = await phoneStep(700, 8, { scrolls: false });
    const cap = sheet(step).style.maxHeight;
    rows(step).scrollTop = 180;
    const scrolled = rows(step).scrollTop;
    expect(scrolled).toBe(180);
    const before = rows(step).scrollHeight;
    const last = step.querySelector<HTMLElement>("wt-answer-row:last-of-type")!;
    last.style.minHeight = `${box(last).height + 35}px`;
    await expect.poll(() => rows(step).scrollHeight).toBeGreaterThan(before);
    await frames(3);
    expect(sheet(step).style.maxHeight).toBe(cap);
    expect(rows(step).scrollTop).toBe(scrolled);
  });

  it("keeps every row up to one marked data-sheet-keep whole, covering a row its order cannot scroll", async () => {
    const { step, row } = await phoneStep(700, 5, { scrolls: false, after: go });
    expect(rows(step).scrollHeight).toBeLessThanOrEqual(rows(step).clientHeight);
    expect(box(kept(step)).bottom).toBeLessThanOrEqual(box(rows(step)).bottom);
    expect(Math.round(box(sheet(step)).bottom)).toBe(844);
    expect(box(sheet(step)).top).toBeLessThan(box(row).bottom);
  });

  it("lets the rows after the marked one scroll", async () => {
    const { step } = await phoneStep(700, 3, { scrolls: false, after: go + reasons(10) });
    expect(box(kept(step)).bottom).toBeLessThanOrEqual(box(rows(step)).bottom);
    expect(rows(step).scrollHeight).toBeGreaterThan(rows(step).clientHeight);
    expect(box(sheet(step)).top).toBeGreaterThan(200);
  });

  it("scrolls the row 8 px above a sheet whose marked rows are all whole, where the order can", async () => {
    const { step, row } = await phoneStep(700, 5, { after: go });
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
    expect(rows(step).scrollHeight).toBeLessThanOrEqual(rows(step).clientHeight);
  });

  it("scrolls a row 8 px above a sheet raised by the on-screen keyboard", async () => {
    const { step, row } = await phoneStep(500, 3, { keyboard: "300px" });
    expect(Math.round(box(sheet(step)).bottom)).toBe(544);
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
  });

  it("grows to keep a marked row whole when it arrives after the sheet was capped", async () => {
    const { step } = await phoneStep(700, 1, { scrolls: false });
    step.insertAdjacentHTML("beforeend", reasons(4) + go);
    await expect.poll(() => box(kept(step)).bottom <= box(rows(step)).bottom).toBe(true);
    expect(rows(step).scrollHeight).toBeLessThanOrEqual(rows(step).clientHeight);
    expect(Math.round(box(sheet(step)).bottom)).toBe(844);
  });

  it("leaves the order alone when its page asks a closed sheet to place itself again", async () => {
    const { step, order } = await phoneStep(1900, 3, { scrolled: 1156 });
    step.open = false;
    await step.updateComplete;
    step.reposition();
    await frames(2);
    expect(order.style.paddingBlockEnd).toBe("");
    expect(order.scrollHeight).toBe(2000);
    expect(order.scrollTop).toBe(1156);
  });

  it("leaves the order alone when its page changes a closed sheet's heading or centring", async () => {
    const { step, order } = await phoneStep(1900, 3, { scrolled: 1156 });
    step.open = false;
    await step.updateComplete;
    step.heading = "Why not?";
    await step.updateComplete;
    step.centered = true;
    await step.updateComplete;
    await frames(2);
    expect(order.style.paddingBlockEnd).toBe("");
    expect(order.scrollHeight).toBe(2000);
    expect(order.scrollTop).toBe(1156);
  });

  it("scrolls the page where the box a low row sits in grows with its content, though its style sheet marks its padding important", async () => {
    await page.viewport(390, 844);
    const step = (await mount(
      `<wt-step-sheet heading="Why?" back-label="Hake">${reasons(2)}</wt-step-sheet>`,
    )) as WtStepSheet;
    const rule = document.createElement("style");
    rule.textContent = ".padded { padding-block-end: 0px !important }";
    const tall = document.createElement("div");
    tall.style.cssText = "height: 3000px; padding-top: 1000px; box-sizing: border-box";
    const inner = document.createElement("div");
    inner.className = "padded";
    inner.style.cssText = "overflow: auto";
    const row = document.createElement("div");
    row.style.cssText = "margin-top: 100px; height: 100px";
    inner.append(row);
    tall.append(inner);
    host.append(rule, tall);
    document.scrollingElement!.scrollTop = 400;
    step.clear = row;
    await opened(step);
    expect(document.scrollingElement!.scrollTop).toBeGreaterThan(400);
    expect(box(row).bottom).toBeCloseTo(box(sheet(step)).top - 8, 0);
    expect(inner.style.paddingBlockEnd).toBe("");
    expect(inner.clientHeight).toBe(200);
  });

  it("covers the row a row menu's sheet acts on rather than scroll the order", async () => {
    const order = document.createElement("div");
    order.style.cssText = "position: fixed; inset: 0; overflow: auto";
    const content = document.createElement("div");
    content.style.cssText = "position: relative; height: 2000px";
    const row = document.createElement("div");
    row.style.cssText = "position: absolute; left: 0; right: 0; top: 700px; height: 100px";
    content.append(row);
    order.append(content);
    await page.viewport(390, 844);
    const menu = (await mount(
      `<wt-row-actions label="Dish" bottom-sheet><wt-menu-row action label="Void"></wt-menu-row><wt-menu-row action label="Move"></wt-menu-row><wt-menu-row action label="Discount"></wt-menu-row></wt-row-actions>`,
    )) as WtRowActions;
    host.append(order);
    menu.clear = row;
    await menu.updateComplete;
    menu.show();
    const panel = actionSheetPart(menu.shadowRoot!, "sheet");
    await expect.poll(() => Math.round(panel.getBoundingClientRect().bottom)).toBe(844);
    await frames(3);
    expect(order.scrollTop).toBe(0);
    expect(order.style.paddingBlockEnd).toBe("");
    expect(panel.getBoundingClientRect().top).toBeLessThan(box(row).bottom);
  });

  it("scrolls a row in a list under a header only to 8 px under the list's top", async () => {
    await page.viewport(390, 844);
    const step = (await mount(
      `<wt-step-sheet heading="Why?" back-label="Hake">${reasons(14)}</wt-step-sheet>`,
    )) as WtStepSheet;
    const screen = document.createElement("div");
    screen.style.cssText = "position: fixed; inset: 0; display: flex; flex-direction: column";
    const header = document.createElement("div");
    header.style.cssText = "flex: none; height: 60px";
    const list = document.createElement("div");
    list.style.cssText = "flex: 1; min-height: 0; overflow: auto";
    const content = document.createElement("div");
    content.style.cssText = "position: relative; height: 2000px";
    const row = document.createElement("div");
    row.style.cssText = "position: absolute; left: 0; right: 0; top: 640px; height: 100px";
    content.append(row);
    list.append(content);
    screen.append(header, list);
    host.append(screen);
    step.clear = row;
    await opened(step);
    expect(list.scrollTop).toBeGreaterThan(0);
    expect(box(row).top).toBeCloseTo(68, 0);
    expect(box(sheet(step)).top).toBeCloseTo(176, 0);
  });

  it("leaves a row whose top is already under the header where it is, ending the sheet 8 px below it", async () => {
    const { step, row, order } = await phoneStep(530, 20, { scrolled: 500 });
    expect(order.scrollTop).toBe(500);
    expect(box(row).bottom).toBeCloseTo(130, 0);
    expect(box(sheet(step)).top).toBeCloseTo(138, 0);
  });

  it("keeps every row up to the marked one whole when it is placed again with its rows scrolled", async () => {
    const { step } = await phoneStep(700, 3, { scrolls: false, after: go + reasons(30) });
    const cap = sheet(step).style.maxHeight;
    expect(cap).not.toBe("");
    rows(step).scrollTop = 120;
    expect(rows(step).scrollTop).toBe(120);
    const last = step.querySelector<HTMLElement>("wt-answer-row:last-of-type")!;
    const before = rows(step).scrollHeight;
    last.style.minHeight = `${box(last).height + 35}px`;
    await expect.poll(() => rows(step).scrollHeight).toBeGreaterThan(before);
    await frames(5);
    expect(sheet(step).style.maxHeight).toBe(cap);
    rows(step).scrollTop = 0;
    expect(box(kept(step)).bottom).toBeLessThanOrEqual(box(rows(step)).bottom);
  });
});

describe.each(["light", "dark"] as const)("painted from tokens (%s theme)", (theme) => {
  it("draws its grab handle in a colour that stands out from its ground", async () => {
    const el = (await mountThemed(
      '<wt-step-sheet heading="Why?"><button>Entry error</button></wt-step-sheet>',
      theme,
    )) as WtStepSheet;
    el.open = true;
    await el.updateComplete;
    expect(getComputedStyle(handle(el)).backgroundColor).not.toBe(
      getComputedStyle(sheet(el)).backgroundColor,
    );
  });

  it("draws the veiled page, the sheet surface, line, corners, handle, heading and Back from tokens", async () => {
    const el = (await mountThemed(
      '<wt-step-sheet heading="Why?" back-label="Void 1 Croquettes" message="Try again."><button>Entry error</button></wt-step-sheet>',
      theme,
    )) as WtStepSheet;
    el.open = true;
    await el.updateComplete;
    const probe = document.createElement("span");
    host.append(probe);
    const read = (token: string) => {
      probe.style.color = `var(${token})`;
      return getComputedStyle(probe).color;
    };
    const primaryText = read("--wt-color-primary-text");
    const muted = read("--wt-color-text-muted");
    const text = read("--wt-color-text");
    probe.style.fontWeight = "var(--wt-font-weight-bold)";
    const bold = getComputedStyle(probe).fontWeight;

    host.style.setProperty("--wt-color-veil", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-blur-veil", "7px");
    host.style.setProperty("--wt-color-border", "rgb(4, 5, 6)");
    host.style.setProperty("--wt-radius-lg", "19px");
    expect(getComputedStyle(layer(el)).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect([veil(el).backgroundColor, veil(el).backdropFilter]).toEqual([
      "rgb(1, 2, 3)",
      "blur(7px)",
    ]);
    const drawn = getComputedStyle(sheet(el));
    for (const side of ["Top", "Left", "Right"] as const)
      expect([drawn[`border${side}Width`], drawn[`border${side}Color`]]).toEqual([
        "1px",
        "rgb(4, 5, 6)",
      ]);
    expect(drawn.borderBottomWidth).toBe("0px");
    expect(drawn.backgroundColor).toBe(read("--wt-color-surface"));
    expect([drawn.borderTopLeftRadius, drawn.borderTopRightRadius]).toEqual(["19px", "19px"]);
    expect(drawn.borderBottomLeftRadius).toBe("0px");
    const grip = getComputedStyle(handle(el));
    expect([grip.width, grip.height, grip.backgroundColor]).toEqual([
      "40px",
      "5px",
      "rgb(4, 5, 6)",
    ]);
    // 10 under the sheet's 1 px line, with what follows 2 under it.
    const bar = handle(el).getBoundingClientRect();
    expect(bar.top - sheet(el).getBoundingClientRect().top).toBeCloseTo(11, 1);
    expect(back(el)!.getBoundingClientRect().top - bar.bottom).toBeCloseTo(2, 1);
    const heading = getComputedStyle(sheet(el).querySelector("h2")!);
    expect([heading.color, heading.textTransform]).toEqual([muted, "uppercase"]);
    const backStyle = getComputedStyle(back(el)!);
    expect([backStyle.color, backStyle.fontWeight, backStyle.fontSize]).toEqual([
      primaryText,
      bold,
      "15px",
    ]);
    expect([backStyle.columnGap, backStyle.paddingTop, backStyle.paddingLeft]).toEqual([
      "6px",
      "8px",
      "14px",
    ]);
    expect(back(el)!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(getComputedStyle(back(el)!.querySelector("wt-icon")!).color).toBe(primaryText);
    expect(getComputedStyle(page.getByRole("alert").element()).color).toBe(text);
  });

  it("draws each answer and its separator across the full width inside the sheet's side lines", async () => {
    await page.viewport(390, 844);
    try {
      const el = (await mountThemed(
        '<wt-step-sheet heading="Move to station"><wt-answer-row label="Kitchen"></wt-answer-row><wt-answer-row label="Terrace"></wt-answer-row></wt-step-sheet>',
        theme,
      )) as WtStepSheet;
      el.open = true;
      await el.updateComplete;
      const probe = document.createElement("span");
      host.append(probe);
      probe.style.color = "var(--wt-color-border)";
      const border = getComputedStyle(probe).color;
      const box = sheet(el).getBoundingClientRect();
      for (const answer of el.querySelectorAll("wt-answer-row")) {
        const row = answer.shadowRoot!.querySelector("button")!;
        expect(row.getBoundingClientRect().left).toBe(box.left + 1);
        expect(row.getBoundingClientRect().right).toBe(box.right - 1);
        const line = getComputedStyle(row);
        expect([line.borderBlockEndWidth, line.borderBlockEndColor]).toEqual(["1px", border]);
      }
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("leaves 6 px between the chevron's drawn stroke and Back's label, as the frame's ‹ does", async () => {
    const el = (await mountThemed(
      '<wt-step-sheet heading="Why?" back-label="Void 1 Croquettes"><button>Entry error</button></wt-step-sheet>',
      theme,
    )) as WtStepSheet;
    el.open = true;
    await el.updateComplete;
    const icon = back(el)!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "wt-icon",
    )!;
    await icon.updateComplete;
    const stroke = icon.shadowRoot!.querySelector("path")!.getBoundingClientRect();
    const label = back(el)!.querySelector("span")!.getBoundingClientRect();
    expect(stroke.width).toBeGreaterThan(0);
    expect(label.left - stroke.right).toBeCloseTo(6, 0);
  });
});

describe("keeping focus in the sheet", () => {
  const RICH_ROWS =
    '<wt-answer-row label="Entry error"></wt-answer-row><wt-answer-row label="Item not available"></wt-answer-row><wt-count-row label="Portions" value="1" max="3"></wt-count-row>';

  async function openBetweenButtons(attributes: string, rows = RICH_ROWS) {
    const el = (await mount(
      `<wt-step-sheet heading="Why?" ${attributes}>${rows}</wt-step-sheet>`,
    )) as WtStepSheet;
    const before = document.createElement("button");
    before.textContent = "Before";
    const after = document.createElement("button");
    after.textContent = "After";
    host.prepend(before);
    host.append(after);
    el.open = true;
    await el.updateComplete;
    return el;
  }

  const rowButton = (row: Element) => row.shadowRoot!.querySelector("button")!;
  /** A row that has not finished drawing until the test says so. */
  class SlowRow extends HTMLElement {
    release!: () => void;
    updateComplete = new Promise<void>((resolve) => (this.release = resolve));
  }
  if (!customElements.get("test-slow-row")) customElements.define("test-slow-row", SlowRow);
  const nextTask = () => new Promise((resolve) => setTimeout(resolve));
  const increase = (el: Element) =>
    el
      .querySelector("wt-count-row")!
      .shadowRoot!.querySelector("wt-stepper")!
      .shadowRoot!.querySelector<HTMLButtonElement>('button[data-step="1"]')!;

  it("wraps Tab from the last control to Back, and Shift+Tab from Back to the last control", async () => {
    const el = await openBetweenButtons('back-label="Void 1 Croquettes"');
    increase(el).focus();
    await userEvent.keyboard("{Tab}");
    expect(deepActive()).toBe(back(el));
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(deepActive()).toBe(increase(el));
  });

  it("wraps to the first row's control when there is no Back, and lets Tab move between rows", async () => {
    const el = await openBetweenButtons("");
    const [first, second] = el.querySelectorAll("wt-answer-row");
    expect(deepActive()).toBe(rowButton(first!));
    await userEvent.keyboard("{Tab}");
    expect(deepActive()).toBe(rowButton(second!));
    increase(el).focus();
    await userEvent.keyboard("{Tab}");
    expect(deepActive()).toBe(rowButton(first!));
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(deepActive()).toBe(increase(el));
  });

  it("lets Shift+Tab move back between rows", async () => {
    const el = await openBetweenButtons("");
    const [first, second] = el.querySelectorAll("wt-answer-row");
    rowButton(second!).focus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(deepActive()).toBe(rowButton(first!));
  });

  it("lets Tab from a stepper's group box, which is not a Tab stop, go on to the stepper's own button", async () => {
    const el = await openBetweenButtons(
      'back-label="Void 1 Croquettes"',
      '<wt-answer-row label="Entry error"></wt-answer-row><wt-count-row label="Portions" value="2" max="3"></wt-count-row>',
    );
    const stepper = el.querySelector("wt-count-row")!.shadowRoot!.querySelector("wt-stepper")!;
    const group = stepper.shadowRoot!.querySelector('[role="group"]')!;
    increase(el).focus();
    await userEvent.keyboard("{Enter}");
    await stepper.updateComplete;
    expect(deepActive()).toBe(group);
    await userEvent.keyboard("{Tab}");
    expect(deepActive()).toBe(stepper.shadowRoot!.querySelector('button[data-step="-1"]'));
  });

  it("keeps Shift+Tab inside from a stepper's group box with nothing before it", async () => {
    const el = await openBetweenButtons(
      "",
      '<wt-count-row label="Portions" value="2" max="3"></wt-count-row><wt-answer-row label="Entry error"></wt-answer-row>',
    );
    const row = el.querySelector("wt-count-row")!;
    row.addEventListener("wt-count-change", (event) => {
      row.value = (event as CustomEvent<{ value: number | null }>).detail.value;
    });
    const stepper = row.shadowRoot!.querySelector("wt-stepper")!;
    const decrease =
      stepper.shadowRoot!.querySelector<HTMLButtonElement>('button[data-step="-1"]')!;
    const group = stepper.shadowRoot!.querySelector<HTMLElement>('[role="group"]')!;
    decrease.focus();
    await userEvent.keyboard("{Enter}{Enter}");
    await stepper.updateComplete;
    expect(deepActive()).toBe(group);
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(deepActive()).toBe(rowButton(el.querySelector("wt-answer-row")!));
  });

  it("keeps Shift+Tab inside when the sheet itself has focus", async () => {
    const el = await openBetweenButtons("", "<p>Nothing to choose</p>");
    expect(deepActive()).toBe(sheet(el));
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(deepActive()).toBe(sheet(el));
    await userEvent.keyboard("{Tab}");
    expect(deepActive()).toBe(sheet(el));
  });

  it("sends Shift+Tab from a sheet that takes focus itself to its last control", async () => {
    const el = await openBetweenButtons("focus-sheet");
    expect(deepActive()).toBe(sheet(el));
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(deepActive()).toBe(increase(el));
  });

  it("focuses an answer row's button when the sheet is created already open", async () => {
    const el = (await mount(
      `<wt-step-sheet heading="Why?" back-label="Void 1 Croquettes" open>${RICH_ROWS}</wt-step-sheet>`,
    )) as WtStepSheet;
    expect(deepActive()).toBe(rowButton(el.querySelector("wt-answer-row")!));
  });

  it("focuses a count row's stepper when the sheet is created already open with it first", async () => {
    const el = (await mount(
      '<wt-step-sheet heading="How many?" open><wt-count-row label="Portions" value="1" max="3"></wt-count-row></wt-step-sheet>',
    )) as WtStepSheet;
    const stepper = el.querySelector("wt-count-row")!.shadowRoot!.querySelector("wt-stepper")!;
    expect(deepActive()).toBe(stepper.shadowRoot!.querySelector('button[data-step="-1"]'));
  });

  it("moves focus to the new first row when the page replaces the focused row, so Escape still reaches the sheet", async () => {
    const el = await openBetweenButtons('back-label="Void 1 Croquettes"');
    const events: CustomEvent[] = [];
    document.addEventListener("wt-step-sheet-dismiss", (event) =>
      events.push(event as CustomEvent),
    );
    el.replaceChildren();
    el.insertAdjacentHTML(
      "beforeend",
      '<wt-answer-row label="Kitchen"></wt-answer-row><wt-answer-row label="Bar"></wt-answer-row>',
    );
    await el.updateComplete;
    expect(deepActive()).toBe(rowButton(el.querySelector("wt-answer-row")!));
    await userEvent.keyboard("{Escape}");
    expect(events.map((event) => event.detail)).toEqual([{ reason: "escape" }]);
  });

  it("remembers a pointer choice even when the row handles the press itself", async () => {
    const el = await openSheet("", "<button>Discount</button>");
    const row = el.querySelector("button")!;
    row.addEventListener("pointerdown", (event) => event.stopPropagation());
    row.addEventListener("click", () => {
      el.innerHTML = "<button>Percent</button>";
    });
    await userEvent.click(row);
    await el.updateComplete;
    const percent = el.querySelector("button")!;
    expect(percent.textContent).toBe("Percent");
    expect(deepActive()).toBe(percent);
    expect(percent.matches(":focus-visible")).toBe(false);

    percent.addEventListener("keydown", (event) => event.stopPropagation());
    percent.addEventListener("click", () => {
      el.innerHTML = "<button>Apply</button>";
    });
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    const apply = el.querySelector("button")!;
    expect(apply.textContent).toBe("Apply");
    expect(deepActive()).toBe(apply);
    expect(apply.matches(":focus-visible")).toBe(true);
  });

  it("leaves Shift+Tab to the row when it removes itself during the key press", async () => {
    const el = await openSheet("", "<button>Edit</button><button>Keep</button>");
    const edit = el.querySelector("button")!;
    const keep = el.lastElementChild as HTMLButtonElement;
    const key = new KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey: true,
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    edit.addEventListener("keydown", () => {
      edit.remove();
      keep.focus();
    });
    expect(edit.dispatchEvent(key)).toBe(true);
    expect(deepActive()).toBe(keep);
  });

  it("draws the next step's focus ring when someone switches from pointer to keyboard", async () => {
    const el = await openSheet("", '<wt-answer-row label="Complaint"></wt-answer-row>');
    const answer = () => el.querySelector("wt-answer-row")!;
    for (const [label, activate, focusVisible] of [
      ["Free", () => userEvent.click(rowButton(answer())), false],
      ["Percent", () => userEvent.keyboard("{Enter}"), true],
    ] as const) {
      answer().addEventListener("click", () => {
        el.innerHTML = `<wt-answer-row label="${label}"></wt-answer-row>`;
      });
      await activate();
      await el.updateComplete;
      expect(answer().label).toBe(label);
      expect(deepActive()).toBe(rowButton(answer()));
      expect(rowButton(answer()).matches(":focus-visible")).toBe(focusVisible);
    }
  });

  it("moves focus to the new first row when the page replaces the focused row inside a group", async () => {
    const el = await openBetweenButtons(
      "",
      '<div role="group"><button>Kitchen</button><button>Bar</button></div>',
    );
    const group = el.querySelector('[role="group"]')!;
    expect(deepActive()?.textContent).toBe("Kitchen");
    group.innerHTML = "<button>Terrace</button><button>Dining room</button>";
    await el.updateComplete;
    expect(deepActive()).toBe(group.querySelector("button"));
  });

  it("leaves focus that is still inside the sheet where it is when the rows change", async () => {
    const el = await openBetweenButtons('back-label="Void 1 Croquettes"');
    const stepper = increase(el);
    stepper.focus();
    for (const row of el.querySelectorAll("wt-answer-row")) row.remove();
    el.insertAdjacentHTML("beforeend", '<wt-answer-row label="Kitchen"></wt-answer-row>');
    await el.updateComplete;
    expect(deepActive()).toBe(stepper);
  });

  it("leaves focus the page puts inside the sheet while the new rows are still drawing", async () => {
    const el = await openBetweenButtons('back-label="Void 1 Croquettes"');
    el.replaceChildren();
    el.insertAdjacentHTML(
      "beforeend",
      '<test-slow-row></test-slow-row><wt-answer-row label="Kitchen"></wt-answer-row>',
    );
    await nextTask();
    expect(deepActive()).toBe(document.body);
    back(el)!.focus();
    el.querySelector<SlowRow>("test-slow-row")!.release();
    await el.updateComplete;
    expect(deepActive()).toBe(back(el));
  });

  it("moves no focus when Back's label or the heading change", async () => {
    const el = await openBetweenButtons('back-label="Void 1 Croquettes"');
    const second = rowButton(el.querySelectorAll("wt-answer-row")[1]!);
    second.focus();
    el.backLabel = "Void 2 Croquettes";
    el.heading = "Which station?";
    await el.updateComplete;
    expect(deepActive()).toBe(second);
    back(el)!.focus();
    el.backLabel = "Void 3 Croquettes";
    await el.updateComplete;
    expect(deepActive()).toBe(back(el));
  });

  it("moves no focus when an older wait for drawing finishes after the rows changed", async () => {
    const el = (await mount(
      '<wt-step-sheet heading="Why?" back-label="Void"><test-slow-row></test-slow-row><button>Entry error</button></wt-step-sheet>',
    )) as WtStepSheet;
    const slow = el.querySelector<SlowRow>("test-slow-row")!;
    el.open = true;
    await nextTask();
    slow.remove();
    el.insertAdjacentHTML("beforeend", '<wt-answer-row label="Kitchen"></wt-answer-row>');
    await nextTask();
    await nextTask();
    back(el)!.focus();
    slow.release();
    await nextTask();
    expect(deepActive()).toBe(back(el));
  });

  it("takes no focus after its page closes it while a row is still drawing", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    try {
      opener.focus();
      const el = (await mount(
        '<wt-step-sheet heading="Why?"><test-slow-row></test-slow-row><button>Entry error</button></wt-step-sheet>',
      )) as WtStepSheet;
      el.open = true;
      await nextTask();
      expect(layer(el).matches(":popover-open")).toBe(true);
      el.open = false;
      await nextTask();
      el.querySelector<SlowRow>("test-slow-row")!.release();
      await el.updateComplete;
      expect(document.activeElement).toBe(opener);
    } finally {
      opener.remove();
    }
  });

  it("waits for a control inside a row's shadow root before skipping to the next row", async () => {
    const el = (await mount(
      '<wt-step-sheet heading="Quantity"><test-slow-row></test-slow-row><button>Remove</button></wt-step-sheet>',
    )) as WtStepSheet;
    const outer = el.querySelector<SlowRow>("test-slow-row")!;
    const root = outer.attachShadow({ mode: "open" });
    const inner = document.createElement("test-slow-row") as SlowRow;
    root.append(inner);
    outer.release();
    el.open = true;
    await nextTask();
    expect(layer(el).matches(":popover-open")).toBe(true);
    expect(deepActive()).not.toBe(el.querySelector("button"));

    const increase = document.createElement("button");
    increase.textContent = "Increase";
    inner.append(increase);
    inner.release();
    await el.updateComplete;
    expect(deepActive()).toBe(increase);
  });

  it("waits for a row still drawing inside a plain box before focusing the first control", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    try {
      opener.focus();
      const el = (await mount(
        '<wt-step-sheet heading="Why?"><div><test-slow-row></test-slow-row></div><button>Entry error</button></wt-step-sheet>',
      )) as WtStepSheet;
      el.open = true;
      await nextTask();
      expect(layer(el).matches(":popover-open")).toBe(true);
      expect(document.activeElement).toBe(opener);
      const slow = el.querySelector<SlowRow>("test-slow-row")!;
      slow.innerHTML = "<button>Fewer</button>";
      slow.release();
      await el.updateComplete;
      expect(deepActive()?.textContent).toBe("Fewer");
    } finally {
      opener.remove();
    }
  });
});

test("a Back a page puts in a menu sheet's rows starts where a step's own Back does", async () => {
  await page.viewport(390, 844);
  try {
    const step = await openSheet('back-label="Sirloin"');
    const ownChevron = back(step)!.querySelector("wt-icon")!.getBoundingClientRect().left;
    const ownSheet = sheet(step).getBoundingClientRect().left;
    step.open = false;
    await step.updateComplete;

    const menu = await mountInShadowRoot(
      '<wt-row-actions label="Dish" bottom-sheet><button class="back"><wt-icon name="chevron-left" size="sm"></wt-icon><span>Cancel…</span></button></wt-row-actions>',
    );
    const sheetStyles = new CSSStyleSheet();
    sheetStyles.replaceSync(css`
      .back {
        ${menuSheetBackStyles}
      }
      .back wt-icon {
        ${menuSheetBackIconStyles}
      }
    `.cssText);
    (menu.getRootNode() as ShadowRoot).adoptedStyleSheets = [sheetStyles];
    applyTokens((menu.getRootNode() as ShadowRoot).host as HTMLElement);
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    const panel = actionSheetPart(menu.shadowRoot!, "sheet");
    await expect.poll(() => Math.round(panel.getBoundingClientRect().bottom)).toBe(844);
    const chevron = menu.querySelector("wt-icon")!.getBoundingClientRect().left;
    expect(chevron - panel.getBoundingClientRect().left).toBeCloseTo(ownChevron - ownSheet, 0);
  } finally {
    await page.viewport(1280, 900);
  }
});

test("a row menu's panel takes its row's top corners only while it is drawn level with its trigger", async () => {
  const opened = async (top: number) => {
    const menu = (await mount(
      `<wt-row-actions label="Table 4" bottom-sheet opens-over style="position: fixed; top: ${top}px; left: 36px"><button>Edit</button></wt-row-actions>`,
    )) as WtRowActions;
    const trigger = menu.shadowRoot!.querySelector("button")!;
    await userEvent.click(trigger);
    return { trigger, panel: actionSheetPart(menu.shadowRoot!, "sheet") };
  };
  const tops = (panel: HTMLElement) => {
    const drawn = getComputedStyle(panel);
    return [drawn.borderTopLeftRadius, drawn.borderTopRightRadius];
  };
  try {
    await page.viewport(1280, 900);
    const level = await opened(16);
    await expect
      .poll(() => level.panel.getBoundingClientRect().top)
      .toBeCloseTo(level.trigger.getBoundingClientRect().top, 0);
    const row = getComputedStyle(level.trigger).borderTopLeftRadius;
    const own = getComputedStyle(level.panel).borderBottomLeftRadius;
    expect(row).not.toBe(own);
    expect(tops(level.panel)).toEqual([row, row]);

    await page.viewport(390, 844);
    await expect.poll(() => Math.round(level.panel.getBoundingClientRect().bottom)).toBe(844);
    expect(tops(level.panel)).not.toContain(row);
    cleanup();

    await page.viewport(1280, 900);
    const above = await opened(300);
    await expect
      .poll(() => above.panel.getBoundingClientRect().bottom)
      .toBeCloseTo(above.trigger.getBoundingClientRect().top - 8, 0);
    expect(tops(above.panel)).toEqual([own, own]);
    cleanup();

    // The window's 8 px margin holds the panel half a pixel below a trigger drawn at 7.5 px.
    const nearly = await opened(7.5);
    await expect
      .poll(
        () => nearly.panel.getBoundingClientRect().top - nearly.trigger.getBoundingClientRect().top,
      )
      .toBe(0.5);
    expect(tops(nearly.panel)).toEqual([own, own]);
  } finally {
    await page.viewport(1280, 900);
  }
});

describe("the veil over the page", () => {
  afterEach(async () => {
    await commands.emulateReducedTransparency(false);
    await page.viewport(1280, 900);
  });

  it("covers the window beside the sheet's inline inset and lets a tap on it close the sheet", async () => {
    await page.viewport(390, 844);
    const el = await openSheet('style="--wt-row-actions-sheet-inline-inset: 100px 50px"');
    const { left, right, top, bottom } = veil(el);
    expect([left, right, top, bottom]).toEqual(["100px", "50px", "0px", "0px"]);
    const box = sheet(el).getBoundingClientRect();
    expect([box.left, box.right]).toEqual([100, 340]);
    const reasons: string[] = [];
    el.addEventListener("wt-step-sheet-dismiss", (event) =>
      reasons.push((event as CustomEvent<{ reason: string }>).detail.reason),
    );
    await userEvent.click(layer(el), { position: { x: 200, y: 20 } });
    expect(reasons).toEqual(["backdrop"]);
  });

  it("lies under the sheet when nothing moves", async () => {
    await stillMotion();
    const el = await openSheet();
    host.style.setProperty("--wt-color-veil", "rgb(255, 0, 0)");
    host.style.setProperty("--wt-color-surface", "rgb(0, 0, 255)");
    const at = await elementPixels(layer(el));
    const box = sheet(el).getBoundingClientRect();
    expect(at(box.left + 3, box.bottom - 6)).toEqual([0, 0, 255]);
    expect(at(box.left + 3, box.top - 60)).toEqual([255, 0, 0]);
  });

  it("is denser and not blurred under reduced transparency", async () => {
    await commands.emulateReducedTransparency(true);
    const el = await openSheet();
    host.style.setProperty("--wt-color-veil-solid", "rgb(1, 2, 3)");
    expect([veil(el).backgroundColor, veil(el).backdropFilter]).toEqual(["rgb(1, 2, 3)", "none"]);
  });

  it.each([
    [390, "", "0px"],
    [1280, "", "0px"],
    [1280, "centered", "1px"],
    [1280, "form-layout", "1px"],
  ])(
    "behind a sheet that is a window, at %i wide (%s), covers only its inline inset, and a tap beside that still closes it",
    async (width, attributes, foot) => {
      await page.viewport(width, 844);
      const el = await openSheet(
        `modal ${attributes} style="--wt-row-actions-sheet-inline-inset: 100px 50px"`,
      );
      const tokens = {
        "--wt-color-veil": "rgb(1, 2, 3)",
        "--wt-blur-veil": "7px",
        "--wt-color-border": "rgb(4, 5, 6)",
        "--wt-color-scrim": "rgb(7, 8, 9)",
      };
      for (const [name, value] of Object.entries(tokens)) host.style.setProperty(name, value);
      const frost = getComputedStyle(nativeDialog(el), "::backdrop");
      expect([frost.backgroundColor, frost.backdropFilter]).toEqual(["rgb(1, 2, 3)", "blur(7px)"]);
      expect([frost.paddingInline, frost.maskClip]).toEqual(["100px 50px", "content-box"]);
      const line = getComputedStyle(nativeDialog(el));
      expect([line.borderTopColor, line.borderTopWidth]).toEqual(["rgb(4, 5, 6)", "1px"]);
      expect([line.borderLeftWidth, line.borderRightWidth]).toEqual(["1px", "1px"]);
      expect(line.borderBottomWidth).toBe(foot);
      expect(getComputedStyle(sheet(el)).borderTopWidth, "one line, not two").toBe("0px");
      const reasons: string[] = [];
      el.addEventListener("wt-step-sheet-dismiss", (event) =>
        reasons.push((event as CustomEvent<{ reason: string }>).detail.reason),
      );
      await userEvent.click(document.documentElement, { position: { x: 20, y: 20 }, force: true });
      expect(reasons).toEqual(["backdrop"]);
    },
  );

  it("behind a window is denser and not blurred under reduced transparency", async () => {
    await commands.emulateReducedTransparency(true);
    const el = await openSheet("modal");
    host.style.setProperty("--wt-color-veil-solid", "rgb(1, 2, 3)");
    const frost = getComputedStyle(nativeDialog(el), "::backdrop");
    expect([frost.backgroundColor, frost.backdropFilter]).toEqual(["rgb(1, 2, 3)", "none"]);
  });

  it("leaves a wide panel beside its anchor a line all round, and one joined to the bar none at its foot", async () => {
    await page.viewport(1280, 900);
    host.style.setProperty("--wt-color-border", "rgb(4, 5, 6)");
    for (const [attributes, foot] of [
      ["", "1px"],
      ["dock-to-bar", "0px"],
    ] as const) {
      const { el } = await anchoredSheet("left: 600px; top: 600px", attributes);
      const line = getComputedStyle(sheet(el));
      expect([
        line.borderTopWidth,
        line.borderLeftWidth,
        line.borderRightWidth,
        line.borderBottomWidth,
      ]).toEqual(["1px", "1px", "1px", foot]);
      cleanup();
    }
  });
});

/** The one fade running on `layer`'s veil. */
function veilFade(layer: Element): Animation {
  const runs = layer
    .getAnimations({ subtree: true })
    .filter(({ effect }) => (effect as KeyframeEffect).pseudoElement === "::before");
  expect(runs).toHaveLength(1);
  return runs[0]!;
}
const SLOW = `style="${SLOW_SHEET}"`;
const strength = (layer: Element) => Number(getComputedStyle(layer, "::before").opacity);

/** Puts `layer`'s veil `at` ms into its fade of 9 s, and answers how strong it is. */
function partWay(layer: Element, at = 3000): number {
  veilFade(layer).currentTime = at;
  const held = strength(layer);
  expect(held).toBeGreaterThan(0.3);
  expect(held).toBeLessThan(0.7);
  return held;
}
function carriesOn(layer: Element, held: number): void {
  expect(strength(layer)).toBeCloseTo(held, 1);
  expect(strength(layer)).toBeGreaterThanOrEqual(held);
  const { effect } = veilFade(layer);
  expect((effect as KeyframeEffect).getKeyframes().at(-1)!.opacity).toBe("1");
  veilFade(layer).finish();
  expect(strength(layer)).toBe(1);
}

describe("how a sheet comes in", () => {
  const SLIDE = {
    property: "translate",
    path: ["0px 100%", "none"],
    easing: "ease-out",
    duration: 9000,
  };
  const FADE = { property: "opacity", path: ["0", "1"], easing: "ease-out", duration: 9000 };
  const move = (from: string) => ({ ...SLIDE, path: [from, "none"] });
  const MENU =
    '<wt-row-actions label="Dish" bottom-sheet style="position: fixed; top: 600px; left: 20px; --wt-duration-move: 9s"><button>Cancel</button></wt-row-actions>';
  const veilMoves = (el: Element) => transitionsOf(layer(el), "::before");

  beforeEach(async () => {
    await commands.emulateReducedMotion("no-preference");
  });
  afterEach(async () => {
    await commands.emulateReducedMotion(null);
    await page.viewport(1280, 900);
  });

  it("slides up its own full height from the bottom edge while the veil fades in", async () => {
    await page.viewport(390, 844);
    const el = await openSheet(SLOW);
    expect(transitionsOf(sheet(el))).toEqual([SLIDE]);
    expect(veilMoves(el)).toEqual([FADE]);
    expect(deepActive()).toBe(el.querySelectorAll("button")[2]);
    expect(layer(el).scrollTop, "focusing a row does not pull the sheet up").toBe(0);
    expect(sheet(el).getBoundingClientRect().top).toBeGreaterThan(800);
    for (const run of layer(el).getAnimations({ subtree: true })) run.finish();
    expect(sheet(el).getBoundingClientRect().bottom).toBe(844);
  });

  it.each([
    [390, "modal", [SLIDE]],
    [1280, "modal", [SLIDE]],
    [390, "modal centered", [SLIDE]],
    [390, "modal form-layout", [SLIDE]],
    [1280, "modal centered", [FADE]],
    [1280, "modal form-layout", [FADE]],
  ])(
    "as a window at %i wide (%s), slides up or fades in, and closes at once",
    async (width, attributes, moves) => {
      await page.viewport(width, 844);
      const el = await openSheet(`${attributes} ${SLOW}`);
      const dialog = nativeDialog(el);
      expect(transitionsOf(dialog)).toEqual(moves);
      expect(transitionsOf(dialog, "::backdrop")).toEqual([FADE]);
      el.open = false;
      await el.updateComplete;
      expect(dialog.open).toBe(false);
      expect(getComputedStyle(dialog).display).toBe("none");
    },
  );

  it("slides up again each time it opens", async () => {
    await page.viewport(390, 844);
    const el = await openSheet(SLOW);
    el.open = false;
    await el.updateComplete;
    expect(transitionsOf(sheet(el))).toEqual([]);
    el.open = true;
    await el.updateComplete;
    expect(transitionsOf(sheet(el))).toEqual([SLIDE]);
    expect(veilMoves(el)).toEqual([FADE]);
  });

  it.each([390, 1280])("is in place at once under reduced motion at %i wide", async (width) => {
    await commands.emulateReducedMotion("reduce");
    await page.viewport(width, 844);
    const { el } = await openAnchoredSheet("left: 600px; top: 600px");
    await expect.poll(() => el.hasAttribute("data-placing")).toBe(false);
    expect(layer(el).getAnimations({ subtree: true })).toEqual([]);
    expect(getComputedStyle(sheet(el)).translate).toBe("none");
    expect(getComputedStyle(sheet(el)).opacity).toBe("1");
    expect(veil(el).opacity).toBe("1");
  });

  it.each([
    ["above its anchor, up from it", "left: 600px; top: 800px", "0px 23px"],
    ["below its anchor, down from it", "left: 600px; top: 20px", "0px -23px"],
    ["in the middle, its anchor not drawn, up", "visibility: hidden", "0px 23px"],
  ])("a wide panel %s, moves a little and fades in", async (_, place, from) => {
    await page.viewport(1280, 900);
    const { el } = await openAnchoredSheet(place, SLOW);
    await expect.poll(() => el.hasAttribute("data-placing")).toBe(false);
    expect(transitionsOf(sheet(el))).toEqual(expect.arrayContaining([move(from), FADE]));
    expect(transitionsOf(sheet(el))).toHaveLength(2);
    expect(veilMoves(el)).toEqual([FADE]);
  });

  it("a wide panel beside the row it keeps clear comes in from that row", async () => {
    await page.viewport(1280, 900);
    const row = document.createElement("div");
    row.style.cssText = "position: fixed; left: 800px; right: 0; top: 300px; height: 60px";
    const { el } = await openAnchoredSheet("right: 20px; top: 310px", SLOW);
    el.open = false;
    host.append(row);
    el.clear = row;
    await el.updateComplete;
    el.open = true;
    await el.updateComplete;
    await expect.poll(() => el.hasAttribute("data-placing")).toBe(false);
    expect(transitionsOf(sheet(el))).toContainEqual(move("23px"));
  });

  it("a wide panel moved to its anchor's other side by rows that arrive as it opens comes in from that side", async () => {
    await page.viewport(1280, 900);
    const { el } = await openAnchoredSheet("left: 600px; top: 300px", SLOW);
    el.open = false;
    await el.updateComplete;
    el.open = true;
    await el.updateComplete;
    expect(el.hasAttribute("data-placing")).toBe(true);
    el.insertAdjacentHTML("beforeend", "<button style='height: 60px'>More</button>".repeat(6));
    await expect.poll(() => el.hasAttribute("data-placing")).toBe(false);
    expect(transitionsOf(sheet(el))).toContainEqual(move("0px -23px"));
  });

  it("a wide panel joined to the bar slides up its full height without fading", async () => {
    await page.viewport(1280, 900);
    const { el } = await openAnchoredSheet("left: 600px; bottom: 0", `dock-to-bar ${SLOW}`);
    await expect.poll(() => el.hasAttribute("data-placing")).toBe(false);
    expect(transitionsOf(sheet(el))).toEqual([SLIDE]);
    expect(veilMoves(el)).toEqual([FADE]);
  });

  it.each([390, 1280])(
    "taking over from its anchor's menu, settled open, at %i wide, appears in place under a full veil",
    async (width) => {
      await page.viewport(width, 900);
      const menu = (await mount(MENU)) as WtRowActions;
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      await frames(2);
      const menuLayer = menu.shadowRoot!.querySelector("[popover]")!;
      for (const run of menuLayer.getAnimations({ subtree: true })) run.finish();
      const step = document.createElement("wt-step-sheet") as WtStepSheet;
      step.setAttribute("style", "--wt-duration-move: 9s");
      step.anchor = menu;
      step.innerHTML = ROWS;
      host.append(step);
      await step.updateComplete;
      step.open = true;
      await step.updateComplete;
      await expect.poll(() => step.hasAttribute("data-placing")).toBe(false);
      expect(menuLayer.matches(":popover-open")).toBe(false);
      expect(menuLayer.getAnimations({ subtree: true })).toEqual([]);
      expect(layer(step).getAnimations({ subtree: true })).toEqual([]);
      expect(getComputedStyle(sheet(step)).translate).toBe("none");
      expect([veiled(veil(step)), veil(step).opacity]).toEqual([true, "1"]);

      step.open = false;
      await step.updateComplete;
      await endSlideOf(step);
      step.open = true;
      await step.updateComplete;
      await expect.poll(() => step.hasAttribute("data-placing")).toBe(false);
      expect(transitionsOf(sheet(step)), "opened later with no menu open").not.toEqual([]);
      expect(veilMoves(step)).toEqual([FADE]);
    },
  );

  it.each([
    [390, "taken off the page"],
    [390, "closed"],
    [1280, "taken off the page"],
  ])(
    "Back at %i wide, the step %s as its menu shows again: the menu appears in place under a full veil",
    async (width, leaves) => {
      await page.viewport(width, 900);
      const menu = (await mount(MENU)) as WtRowActions;
      const step = document.createElement("wt-step-sheet") as WtStepSheet;
      step.anchor = menu;
      step.innerHTML = ROWS;
      step.open = true;
      host.append(step);
      await step.updateComplete;
      await slidIn(sheet(step));

      menu.show();
      if (leaves === "closed") step.open = false;
      else step.remove();
      await step.updateComplete;
      const surface = actionSheetPart(menu.shadowRoot!, "sheet");
      await expect.poll(() => getComputedStyle(surface).opacity).toBe("1");
      const menuLayer = menu.shadowRoot!.querySelector("[popover]")!;
      expect(transitionsOf(menuLayer, "::before")).toEqual([]);
      expect(transitionsOf(surface)).toEqual([]);
      expect(getComputedStyle(surface).translate).toBe("none");
      expect(getComputedStyle(menuLayer, "::before").opacity).toBe("1");

      menu.hide();
      await endSlide(menuLayer, surface);
      menu.show();
      await expect.poll(() => transitionsOf(surface)).not.toEqual([]);
      expect(transitionsOf(menuLayer, "::before")).toEqual([FADE]);
    },
  );

  it.each([390, 1280])(
    "taken from a menu still fading in at %i wide, the veil carries on from the strength the menu's had",
    async (width) => {
      await page.viewport(width, 900);
      const menu = (await mount(MENU)) as WtRowActions;
      const step = document.createElement("wt-step-sheet") as WtStepSheet;
      step.setAttribute("style", "--wt-duration-move: 9s");
      step.anchor = menu;
      step.innerHTML = ROWS;
      host.append(step);
      await step.updateComplete;
      menu.show();
      await frames(2);
      const held = partWay(menu.shadowRoot!.querySelector("[popover]")!);

      step.open = true;
      await step.updateComplete;
      await expect.poll(() => step.hasAttribute("data-placing")).toBe(false);
      expect(veiled(veil(step))).toBe(true);
      carriesOn(layer(step), held);
      expect(transitionsOf(sheet(step)), "the sheet itself stays put").toEqual([]);
    },
  );

  it.each([390, 1280])(
    "Back at %i wide from a step still fading in, the menu's veil carries on from the strength the step's had",
    async (width) => {
      await page.viewport(width, 900);
      const menu = (await mount(MENU)) as WtRowActions;
      const step = document.createElement("wt-step-sheet") as WtStepSheet;
      step.setAttribute("style", "--wt-duration-move: 9s");
      step.anchor = menu;
      step.innerHTML = ROWS;
      step.open = true;
      host.append(step);
      await step.updateComplete;
      await frames(2);
      const held = partWay(layer(step));

      menu.show();
      step.open = false;
      await step.updateComplete;
      await frames(2);
      carriesOn(menu.shadowRoot!.querySelector("[popover]")!, held);
      expect(transitionsOf(actionSheetPart(menu.shadowRoot!, "sheet"))).toEqual([]);
    },
  );
});

describe("the line under a sheet's last row", () => {
  const ANSWERS =
    '<wt-answer-row label="Kitchen"></wt-answer-row><wt-answer-row label="Terrace"></wt-answer-row>';
  const CARD =
    '<div style="box-sizing: border-box; block-size: 40px; border: var(--wt-field-line-width) solid var(--wt-color-border)">Table 4</div>';
  beforeEach(async () => {
    await page.viewport(390, 844);
    await commands.emulateReducedMotion("reduce");
  });
  afterEach(async () => {
    await commands.emulateReducedMotion(null);
    await page.viewport(1280, 900);
  });

  /** A sheet of `rows` whose lines are 6 px, wide enough to read one's colour from a picture. */
  async function thickLined(rows: string) {
    const el = await openSheet("", rows);
    host.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-field-line-width", "6px");
    await frames(2);
    return el;
  }
  async function lined(el: Element, row: Element): Promise<boolean> {
    const pixel = await elementPixels(sheet(el));
    const box = row.getBoundingClientRect();
    return pixel(box.left + box.width / 2, box.bottom - 3).join() === "1,2,3";
  }

  it.each([
    ["answers", ANSWERS, "wt-answer-row"],
    ["rows in a group", `<div>${ANSWERS}</div>`, "wt-answer-row"],
    ["cards", CARD + CARD, "div"],
  ])(
    "is left out under %s only where it would be a line with nothing below",
    async (kind, rows, selector) => {
      const el = await thickLined(rows);
      const [first, last] = [...el.querySelectorAll(selector)];
      expect(await lined(el, first!)).toBe(true);
      expect(await lined(el, last!)).toBe(kind === "cards");
    },
  );

  it("moves with the last row, taking no room", async () => {
    const el = await thickLined(ANSWERS);
    const last = el.querySelector("wt-answer-row:last-child")!;
    const under = () =>
      sheet(el).getBoundingClientRect().bottom -
      el.lastElementChild!.getBoundingClientRect().bottom;
    expect(under()).toBeCloseTo(24, 0);
    const added = document.createElement("wt-answer-row");
    added.setAttribute("label", "Bar");
    el.append(added);
    await frames(2);
    expect(await lined(el, last)).toBe(true);
    expect(await lined(el, added)).toBe(false);
    expect(under()).toBeCloseTo(24, 0);
  });
});

it("draws a docked wide panel's shadow above it, as every sheet from the bottom has", async () => {
  const el = (await openAnchoredSheet("left: 400px; bottom: 0", "dock-to-bar")).el;
  const probe = document.createElement("span");
  probe.style.boxShadow = "var(--wt-menu-sheet-shadow)";
  host.append(probe);
  expect(el.hasAttribute("data-sheet-panel")).toBe(true);
  expect(getComputedStyle(sheet(el)).boxShadow).toBe(getComputedStyle(probe).boxShadow);
});

it.each(["modal form-layout", "modal centered"])(
  "draws the shadow of a window in the middle of the screen falling below it: %s",
  async (attributes) => {
    const original = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...original));
    await page.viewport(1280, 800);
    const el = await openSheet(attributes);
    const probe = document.createElement("span");
    probe.style.boxShadow = "var(--wt-shadow-2)";
    host.append(probe);
    expect(getComputedStyle(nativeDialog(el)).boxShadow).toBe(getComputedStyle(probe).boxShadow);
  },
);

it("starts the frost past the line the sheet's column opens with", async () => {
  const el = await openSheet(
    'style="--wt-row-actions-sheet-inline-inset: 300px 0px; --wt-step-sheet-veil-line: 1px"',
  );
  expect(veil(el).left).toBe("300px");
  expect(veil(el).marginLeft).toBe("1px");
  expect(parseFloat(veil(el).width)).toBe(innerWidth - 301);
});

describe("how a sheet goes", () => {
  const DOWN = leavingMove("translate", ["none", "0px calc(100% + 32px)"]);
  const open = (el: Element) => layer(el).matches(":popover-open");

  beforeEach(async () => {
    await commands.emulateReducedMotion("no-preference");
    await page.viewport(390, 844);
  });
  afterEach(async () => {
    await commands.emulateReducedMotion(null);
    await page.viewport(1280, 900);
  });

  async function shown(attributes = SLOW) {
    const opener = document.createElement("button");
    opener.style.cssText = "position: fixed; inset: 0; width: 100%";
    const el = (await mount(
      `<wt-step-sheet heading="Why?" ${attributes}>${ROWS}</wt-step-sheet>`,
    )) as WtStepSheet;
    host.prepend(opener);
    opener.focus();
    el.open = true;
    await el.updateComplete;
    await endSlideOf(el);
    return { el, opener };
  }

  it("is closed at once to its button, events and openWindows, while it slides down and the veil fades", async () => {
    const { el, opener } = await shown();
    const { top } = sheet(el).getBoundingClientRect();
    el.open = false;
    await el.updateComplete;
    expect(document.activeElement).toBe(opener);
    expect(openWindows()).not.toContain(el);
    expect(transitionsOf(sheet(el))).toEqual([DOWN]);
    expect(transitionsOf(layer(el), "::before")).toEqual([leavingMove("opacity", ["1", "0"])]);
    expect(document.elementFromPoint(100, top + 20)).toBe(opener);
    expect(surfaceOutside(opener)).toBe(false);
    await frames(2);
    expect(open(el)).toBe(true);
    await endSlideOf(el);
    expect(open(el)).toBe(false);
    expect(layer(el).inert).toBe(false);
  });

  it("closed partway up, slides down", async () => {
    const el = (await mount(
      `<wt-step-sheet heading="Why?" ${SLOW}>${ROWS}</wt-step-sheet>`,
    )) as WtStepSheet;
    el.open = true;
    await el.updateComplete;
    await expect
      .poll(() => Number(sheet(el).getAnimations()[0]?.currentTime ?? 0))
      .toBeGreaterThan(0);
    el.open = false;
    await el.updateComplete;
    expect(transitionsOf(sheet(el)).map(({ property, path }) => [property, path.at(-1)])).toEqual([
      ["translate", "0px calc(100% + 32px)"],
    ]);
    await frames(2);
    expect(open(el)).toBe(true);
    await endSlideOf(el);
    expect(open(el)).toBe(false);
  });

  it("opened again halfway, ends fully open in front of what was opened since", async () => {
    const { el } = await shown();
    el.open = false;
    await el.updateComplete;
    const over = document.createElement("div");
    over.popover = "manual";
    over.style.cssText = "position: fixed; inset: 0; width: 100%; height: 100%";
    host.append(over);
    over.showPopover();
    el.open = true;
    await el.updateComplete;
    await endSlideOf(el);
    expect(open(el)).toBe(true);
    const { top, bottom } = sheet(el).getBoundingClientRect();
    expect(bottom).toBe(844);
    expect(el.contains(document.elementFromPoint(100, top + 100))).toBe(true);
    expect(el.contains(deepActive())).toBe(true);
  });

  describe("a modal one, which stops the page until answered", () => {
    async function shownModal(attributes = "") {
      const el = (await mount(
        `<wt-step-sheet heading="Why?" modal close-label="Close" ${SLOW} ${attributes}>${ROWS}</wt-step-sheet>`,
      )) as WtStepSheet;
      const behind = document.createElement("button");
      behind.style.cssText = "position: fixed; inset: 0; width: 100%";
      host.prepend(behind);
      el.addEventListener("wt-step-sheet-dismiss", () => (el.open = false));
      el.open = true;
      await el.updateComplete;
      const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
      await dialog.updateComplete;
      const native = dialog.shadowRoot!.querySelector("dialog")!;
      await endSlide(native, native);
      return { el, dialog, native, behind };
    }

    it("closed by Escape, is closed at once and slides down, inert, as its frost fades, then has gone", async () => {
      const { el, dialog, native, behind } = await shownModal();
      const { top, left, width, height } = native.getBoundingClientRect();
      await userEvent.keyboard("{Escape}");
      await el.updateComplete;
      expect([el.open, dialog.open, native.matches(":modal")]).toEqual([false, false, false]);
      expect(openWindows()).not.toContain(dialog);
      expect([native.matches(":popover-open"), native.inert]).toEqual([true, true]);
      expect(transitionsOf(native)).toEqual([DOWN]);
      expect(transitionsOf(native, "::backdrop")).toEqual([leavingMove("opacity", ["1", "0"])]);
      const now = native.getBoundingClientRect();
      // Its nine-second slide may have begun by a fraction of a pixel; a jump would be many.
      expect([now.top, now.left, now.width, now.height].map(Math.round)).toEqual(
        [top, left, width, height].map(Math.round),
      );
      expect(document.elementFromPoint(left + 20, top + 20)).toBe(behind);
      await endSlide(native, native);
      expect([native.matches(":popover-open"), native.inert]).toEqual([false, false]);
      expect(native.hasAttribute("popover")).toBe(false);
      el.open = true;
      await el.updateComplete;
      await dialog.updateComplete;
      expect(native.matches(":modal")).toBe(true);
    });

    it("opened again while it slides away, is a modal window again", async () => {
      const { el, dialog, native } = await shownModal();
      await userEvent.keyboard("{Escape}");
      await el.updateComplete;
      expect(native.matches(":popover-open")).toBe(true);
      el.open = true;
      await el.updateComplete;
      await dialog.updateComplete;
      expect([native.matches(":modal"), native.matches(":popover-open"), native.inert]).toEqual([
        true,
        false,
        false,
      ]);
    });

    it.each([
      ["its own ✕", (el: WtStepSheet) => el.shadowRoot!.querySelector("wt-icon-button")!.click()],
      ["its page", (el: WtStepSheet) => (el.open = false)],
    ])("closed by %s, goes at once", async (_, close) => {
      const { el, native } = await shownModal("form-layout");
      close(el);
      await el.updateComplete;
      await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
      expect([el.open, native.open, native.matches(":popover-open")]).toEqual([
        false,
        false,
        false,
      ]);
    });

    it("closed by Escape, goes at once under reduced motion", async () => {
      await commands.emulateReducedMotion("reduce");
      const { el, native } = await shownModal();
      await userEvent.keyboard("{Escape}");
      await el.updateComplete;
      expect([el.open, native.open, native.matches(":popover-open")]).toEqual([
        false,
        false,
        false,
      ]);
    });
  });

  it("goes at once under reduced motion", async () => {
    await commands.emulateReducedMotion("reduce");
    const { el, opener } = await shown();
    el.open = false;
    await el.updateComplete;
    expect(open(el)).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it("a wide panel with its anchor not drawn goes back down a little, fading", async () => {
    await page.viewport(1280, 900);
    const { el } = await openAnchoredSheet("visibility: hidden", SLOW);
    await expect.poll(() => el.hasAttribute("data-placing")).toBe(false);
    await endSlideOf(el);
    el.open = false;
    await el.updateComplete;
    const moves = transitionsOf(sheet(el));
    expect(moves).toHaveLength(2);
    expect(moves).toContainEqual(leavingMove("translate", ["none", "0px 23px"]));
    expect(moves).toContainEqual(leavingMove("opacity", ["1", "0"]));
  });

  async function menuAndStep() {
    const menu = (await mount(
      '<wt-row-actions label="Dish" bottom-sheet style="position: fixed; top: 600px; left: 20px; --wt-duration-move: 9s"><button>Cancel</button></wt-row-actions>',
    )) as WtRowActions;
    const step = document.createElement("wt-step-sheet") as WtStepSheet;
    step.setAttribute("style", "--wt-duration-move: 9s");
    step.anchor = menu;
    step.innerHTML = ROWS;
    host.append(step);
    await step.updateComplete;
    return { menu, step, menuLayer: menu.shadowRoot!.querySelector<HTMLElement>("[popover]")! };
  }

  it.each([390, 1280])(
    "opened while its anchor's menu is sliding away at %i wide, takes the menu's place and the veil comes back from the strength it had",
    async (width) => {
      await page.viewport(width, 900);
      const { menu, step, menuLayer } = await menuAndStep();
      menu.show();
      await frames(3);
      await endSlide(menuLayer, actionSheetPart(menuLayer));
      menu.hide();
      await frames(2);
      expect(menuLayer.matches(":popover-open")).toBe(true);
      const held = partWay(menuLayer, 5400);
      step.open = true;
      await step.updateComplete;
      expect(veiled(veil(step))).toBe(true);
      await expect.poll(() => step.hasAttribute("data-placing")).toBe(false);
      expect(menuLayer.matches(":popover-open")).toBe(false);
      carriesOn(layer(step), held);
      expect(sheet(step).getAnimations()).toEqual([]);
      expect(getComputedStyle(sheet(step)).translate).toBe("none");
    },
  );

  it.each([390, 1280])(
    "closed while its veil still comes back from its sliding menu's at %i wide, the veil only fades from where it was",
    async (width) => {
      await page.viewport(width, 900);
      const { menu, step, menuLayer } = await menuAndStep();
      menu.show();
      await frames(3);
      await endSlide(menuLayer, actionSheetPart(menuLayer));
      menu.hide();
      await frames(2);
      partWay(menuLayer, 5400);
      step.open = true;
      await step.updateComplete;
      await expect.poll(() => step.hasAttribute("data-placing")).toBe(false);
      const before = strength(layer(step));
      step.open = false;
      await step.updateComplete;
      let last = strength(layer(step));
      expect(last).toBeCloseTo(before, 1);
      for (let frame = 0; frame < 12; frame += 1) {
        await frames(1);
        const now = strength(layer(step));
        expect(now, `frame ${frame}`).toBeLessThanOrEqual(last);
        last = now;
      }
      expect(open(step)).toBe(true);
      step.open = true;
      await step.updateComplete;
      for (let frame = 0; frame < 6; frame += 1) {
        await frames(1);
        const now = strength(layer(step));
        expect(now, `opened again, frame ${frame}`).toBeGreaterThanOrEqual(last);
        last = now;
      }
    },
  );

  it.each([
    ["before", 390],
    ["after", 390],
    ["before", 1280],
    ["after", 1280],
  ])(
    "Back, the step closed %s its menu shows again at %i wide: the menu takes its place and the step goes at once",
    async (when, width) => {
      await page.viewport(width, 900);
      const { menu, step, menuLayer } = await menuAndStep();
      step.open = true;
      await step.updateComplete;
      await frames(3);
      await endSlideOf(step);
      const close = async () => {
        step.open = false;
        await step.updateComplete;
      };
      let held = 1;
      if (when === "before") {
        await close();
        held = partWay(layer(step), 5400);
      }
      menu.show();
      if (when === "after") await close();
      expect(open(step)).toBe(false);
      const surface = actionSheetPart(menu.shadowRoot!, "sheet");
      await expect.poll(() => getComputedStyle(surface).opacity).toBe("1");
      expect(surface.getAnimations()).toEqual([]);
      if (when === "before") carriesOn(menuLayer, held);
      else expect(strength(menuLayer)).toBe(1);
    },
  );
});
