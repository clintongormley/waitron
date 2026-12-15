import { afterEach, expect, test, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import {
  cleanup,
  endSlide,
  host,
  leavingMove,
  mount,
  nativeCloseOf,
  SLOW_SHEET,
  transitionsOf,
} from "../test-helpers.js";
import type { WtFullScreenPanel } from "./wt-full-screen-panel.js";
import type { WtDialog } from "./wt-dialog.js";
import "../index.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateReducedMotion: (reducedMotion: "reduce" | "no-preference" | null) => Promise<void>;
  }
}

afterEach(async () => {
  cleanup();
  await commands.emulateReducedMotion(null);
});

const SHEET_TOKENS = [
  "--wt-radius-lg: 13px",
  "--wt-menu-sheet-shadow: 0px -3px 7px rgb(1, 2, 3)",
  "--wt-menu-sheet-handle-width: 37px",
  "--wt-menu-sheet-handle-height: 6px",
  "--wt-menu-sheet-handle-gap: 9px",
  "--wt-color-border: rgb(4, 5, 6)",
  "--wt-field-line-width: 2px",
  "--wt-duration-move: 9s",
].join(";");

async function mountPanel(attributes: string): Promise<WtFullScreenPanel> {
  const outer = await mount(`
    <div style="height:300px;width:320px">
      <button data-before>Before</button>
      <wt-full-screen-panel ${attributes} body-label="Menu" style="${SHEET_TOKENS}">
        <button slot="header" style="height:40px">Header</button>
        <p style="height:600px">Dishes</p>
        <button slot="footer" style="height:40px">Footer</button>
      </wt-full-screen-panel>
    </div>`);
  const panel = outer.querySelector("wt-full-screen-panel")!;
  await panel.updateComplete;
  return panel;
}

const handleOf = (panel: WtFullScreenPanel) =>
  panel.shadowRoot!.querySelector<HTMLElement>("[data-handle]");

function riseOf(panel: WtFullScreenPanel) {
  const animations = panel.getAnimations() as CSSTransition[];
  return animations.map((rise) => ({
    property: rise.transitionProperty,
    path: (rise.effect as KeyframeEffect).getKeyframes().map((frame) => frame.translate),
    easing: rise.effect!.getTiming().easing,
  }));
}

test("a rising panel has rounded top corners, a line along its top and sides, square bottom corners and an upward shadow", async () => {
  const panel = await mountPanel("rising");
  const look = getComputedStyle(panel);
  expect(look.borderTopLeftRadius).toBe("13px");
  expect(look.borderTopRightRadius).toBe("13px");
  expect(look.borderBottomLeftRadius).toBe("0px");
  expect(look.borderBottomRightRadius).toBe("0px");
  expect(look.boxShadow).toBe("rgb(1, 2, 3) 0px -3px 7px 0px");
  const line = "2px solid rgb(4, 5, 6)";
  expect([look.borderTop, look.borderLeft, look.borderRight]).toEqual([line, line, line]);
  expect(look.borderBottomWidth).toBe("0px");
});

test("a rising panel is the sheets' surface colour, a full screen one the page's", async () => {
  const panel = await mountPanel("rising");
  host.style.setProperty("--wt-color-surface", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-bg", "rgb(4, 5, 6)");
  expect(getComputedStyle(panel).backgroundColor).toBe("rgb(1, 2, 3)");
  panel.rising = false;
  await panel.updateComplete;
  expect(getComputedStyle(panel).backgroundColor).toBe("rgb(4, 5, 6)");
});

test("a rising panel draws a centred, unnamed handle above its header that takes no tab stop", async () => {
  const panel = await mountPanel("rising");
  const handle = handleOf(panel);
  expect(handle).toBeInstanceOf(HTMLElement);
  const look = getComputedStyle(handle!);
  expect(look.backgroundColor).toBe("rgb(4, 5, 6)");
  const box = handle!.getBoundingClientRect();
  const panelBox = panel.getBoundingClientRect();
  const header = panel.querySelector("[slot=header]")!.getBoundingClientRect();
  expect(box.width).toBe(37);
  expect(box.height).toBe(6);
  expect(box.left + box.width / 2).toBe(panelBox.left + panelBox.width / 2);
  // The gap every sheet's handle has, under this panel's 2 px line.
  expect(box.top - panelBox.top).toBe(11);
  expect(box.bottom).toBeLessThan(header.top);
  expect(handle!.getAttribute("aria-hidden")).toBe("true");
  expect(handle!.textContent).toBe("");
  expect(handle!.getAttribute("part"), "a sheet finds and styles the handle by its part").toBe(
    "handle",
  );

  host.querySelector<HTMLElement>("[data-before]")!.focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(panel.querySelector("[slot=header]"));
});

test("a rising panel fills a narrow area and centres at form width in a wide area", async () => {
  const panel = await mountPanel("rising");
  const area = panel.parentElement!;
  expect(panel.getBoundingClientRect().width).toBe(320);
  area.style.inlineSize = "940px";
  const box = panel.getBoundingClientRect();
  expect(box.width).toBe(576);
  expect(box.left - area.getBoundingClientRect().left).toBe(182);
});

test("a rising panel still scrolls only its body, with the footer at its foot", async () => {
  const panel = await mountPanel("rising");
  const body = panel.shadowRoot!.querySelector<HTMLElement>("[part=body]")!;
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  expect(body.getBoundingClientRect().top).toBe(
    panel.querySelector("[slot=header]")!.getBoundingClientRect().bottom,
  );
  expect(panel.querySelector("[slot=footer]")!.getBoundingClientRect().bottom).toBe(
    panel.getBoundingClientRect().bottom,
  );
});

test("rising reflects to its attribute and can be switched off again", async () => {
  const panel = await mountPanel("");
  panel.rising = true;
  await panel.updateComplete;
  expect(panel.hasAttribute("rising")).toBe(true);
  expect(handleOf(panel)).toBeInstanceOf(HTMLElement);
  panel.rising = false;
  await panel.updateComplete;
  expect(panel.hasAttribute("rising")).toBe(false);
  expect(handleOf(panel)).toBeNull();
});

test("without rising the panel keeps its plain look: no corners, shadow, handle or rise", async () => {
  await commands.emulateReducedMotion("no-preference");
  const panel = await mountPanel("");
  const look = getComputedStyle(panel);
  expect(look.borderTopLeftRadius).toBe("0px");
  expect(look.borderTopRightRadius).toBe("0px");
  expect(look.boxShadow).toBe("none");
  expect(look.transitionDuration).toBe("0s");
  expect(look.borderTopStyle).toBe("none");
  expect(look.gridTemplateRows.split(" ")).toHaveLength(3);
  expect(handleOf(panel)).toBeNull();
  expect(panel.getAnimations()).toEqual([]);
  expect(panel.querySelector("[slot=header]")!.getBoundingClientRect().top).toBe(
    panel.getBoundingClientRect().top,
  );
});

test("a rising panel rises from below on first draw", async () => {
  await commands.emulateReducedMotion("no-preference");
  const panel = await mountPanel("rising");
  const look = getComputedStyle(panel);
  expect(look.transitionProperty).toBe("translate");
  expect(look.transitionDuration).toBe("9s");
  expect(riseOf(panel)).toEqual([
    { property: "translate", path: ["0px 100%", "none"], easing: "ease-out" },
  ]);
  panel.getAnimations()[0]!.finish();
  expect(getComputedStyle(panel).translate).toBe("none");
  expect(panel.getAnimations()).toEqual([]);
});

test("a rising panel rises again each time it is shown after being hidden", async () => {
  await commands.emulateReducedMotion("no-preference");
  const panel = await mountPanel("rising");
  for (const animation of panel.getAnimations()) animation.finish();
  panel.hidden = true;
  expect(getComputedStyle(panel).display).toBe("none");
  expect(panel.getAnimations()).toEqual([]);
  panel.hidden = false;
  expect(getComputedStyle(panel).display).toBe("grid");
  expect(riseOf(panel)).toEqual([
    { property: "translate", path: ["0px 100%", "none"], easing: "ease-out" },
  ]);
});

test("a rising panel does not move when reduced motion is asked for", async () => {
  await commands.emulateReducedMotion("reduce");
  const panel = await mountPanel("rising");
  expect(getComputedStyle(panel).transitionDuration).toBe("0s");
  expect(panel.getAnimations()).toEqual([]);
  expect(getComputedStyle(panel).translate).toBe("none");
});

test("only the named panel body scrolls, between fixed header and footer slots", async () => {
  const panel = await mount(`
    <wt-full-screen-panel body-label="Payment details">
      <div slot="header" style="height:56px">Pay</div>
      <div data-details style="height:500px">Payment details</div>
      <button slot="footer" style="height:52px">Charge</button>
    </wt-full-screen-panel>`);
  host.style.setProperty("--wt-color-bg", "rgb(9, 15, 23)");
  host.style.height = "260px";
  const body = panel.shadowRoot?.querySelector<HTMLElement>("[part=body]");
  expect(body).toBeInstanceOf(HTMLElement);
  const box = panel.getBoundingClientRect();
  const head = panel.querySelector("[slot=header]")!;
  const foot = panel.querySelector("[slot=footer]")!;

  await vi.waitFor(() => expect(body!.tabIndex).toBe(0));
  expect(body!.getAttribute("aria-label")).toBe("Payment details");
  expect(getComputedStyle(panel).backgroundColor).toBe("rgb(9, 15, 23)");
  expect(box.height).toBe(260);
  expect(body!.scrollHeight).toBeGreaterThan(body!.clientHeight);
  expect(getComputedStyle(body!).overscrollBehaviorY).toBe("contain");
  body!.scrollTop = 100;
  expect(body!.scrollTop).toBe(100);
  expect(head.getBoundingClientRect().top).toBe(box.top);
  expect(foot.getBoundingClientRect().bottom).toBe(box.bottom);

  panel.querySelector<HTMLElement>("[data-details]")!.style.height = "20px";
  await vi.waitFor(() => expect(body!.hasAttribute("tabindex")).toBe(false));
});

test("makes the payment details reachable by Tab when a resize brings in scrolling", async () => {
  const panel = await mount(`
    <div style="height: 380px">
      <wt-full-screen-panel body-label="Payment details">
        <button slot="header">Back</button>
        <div style="height: 300px">Payment details</div>
      </wt-full-screen-panel>
    </div>`);
  const body = panel
    .querySelector("wt-full-screen-panel")!
    .shadowRoot!.querySelector<HTMLElement>("[part=body]")!;
  expect(body.scrollHeight).toBe(body.clientHeight);
  expect(body.hasAttribute("tabindex")).toBe(false);

  panel.style.height = "200px";
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  await vi.waitFor(() => expect(body.tabIndex).toBe(0));
  expect(body.getAttribute("aria-label")).toBe("Payment details");
  panel.querySelector("button")!.focus();
  await userEvent.tab();
  expect(body.matches(":focus")).toBe(true);

  panel.style.height = "380px";
  await vi.waitFor(() => expect(body.hasAttribute("tabindex")).toBe(false));
});

async function risingInWindow(
  beforeClose?: () => Promise<boolean>,
  beforeOpening?: (behind: HTMLButtonElement) => void,
) {
  const dialog = (await mount(
    `<wt-dialog heading="Clock out" style="${SLOW_SHEET}"><wt-full-screen-panel rising body-label="Clock out"><button>Done</button></wt-full-screen-panel></wt-dialog>`,
  )) as WtDialog;
  dialog.beforeClose = beforeClose;
  const behind = document.createElement("button");
  behind.style.cssText = "position: fixed; inset: 0; width: 100%";
  host.prepend(behind);
  beforeOpening?.(behind);
  dialog.open = true;
  await dialog.updateComplete;
  const native = dialog.shadowRoot!.querySelector("dialog")!;
  const panel = dialog.querySelector<WtFullScreenPanel>("wt-full-screen-panel")!;
  await endSlide(native, panel);
  return { dialog, native, panel, behind };
}

test.each([
  ["no question first", undefined],
  ["a page that agrees", async () => true],
  [
    "a page that agrees after 60 ms",
    () => new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 60)),
  ],
])(
  "a rising panel's window closed by Escape (%s) is closed at once and slides down, inert, then has gone",
  async (_, beforeClose) => {
    await commands.emulateReducedMotion("no-preference");
    try {
      const { dialog, native, panel, behind } = await risingInWindow(beforeClose);
      const { top, left } = panel.getBoundingClientRect();
      const closes = vi.fn();
      dialog.addEventListener("wt-close", closes);
      const closed = nativeCloseOf(native);
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => expect(closes).toHaveBeenCalledOnce());
      expect(dialog.open).toBe(false);
      expect(native.matches(":modal")).toBe(false);
      expect([native.matches(":popover-open"), native.inert]).toEqual([true, true]);
      expect(transitionsOf(panel)).toEqual([
        leavingMove("translate", ["none", "0px calc(100% + 32px)"]),
      ]);
      expect(transitionsOf(native, "::backdrop")).toEqual([leavingMove("opacity", ["1", "0"])]);
      expect(document.elementFromPoint(left + 20, top + 20)).toBe(behind);
      await endSlide(native, panel);
      expect([native.matches(":popover-open"), native.inert]).toEqual([false, false]);
      await closed;
      expect(closes).toHaveBeenCalledOnce();
    } finally {
      await commands.emulateReducedMotion(null);
    }
  },
);

test.each([
  ["no question first", undefined],
  ["a page that agrees", async () => true],
])(
  "a rising panel's window closed by Escape (%s) has handed focus back to its button while it still slides",
  async (_, beforeClose) => {
    await commands.emulateReducedMotion("no-preference");
    try {
      const { dialog, native, panel, behind } = await risingInWindow(beforeClose, (button) => {
        button.before(document.createElement("button"));
        button.focus();
      });
      expect(document.activeElement).not.toBe(behind);
      const closes = vi.fn();
      dialog.addEventListener("wt-close", closes);
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => expect(closes).toHaveBeenCalledOnce());
      expect([native.matches(":popover-open"), native.inert]).toEqual([true, true]);
      expect(document.activeElement).toBe(behind);
      await endSlide(native, panel);
      expect([native.matches(":popover-open"), native.inert]).toEqual([false, false]);
      expect(document.activeElement).toBe(behind);
    } finally {
      await commands.emulateReducedMotion(null);
    }
  },
);

test("a rising panel's window its page takes out on Escape slides away leaving focus for the page to place", async () => {
  await commands.emulateReducedMotion("no-preference");
  try {
    const { dialog, native } = await risingInWindow(
      async () => {
        void host.querySelector<WtDialog>("wt-dialog")!.slideAway();
        return false;
      },
      (button) => button.focus(),
    );
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(dialog.open).toBe(false));
    expect([native.matches(":popover-open"), native.inert]).toEqual([true, true]);
    expect(document.activeElement).toBe(document.body);
  } finally {
    await commands.emulateReducedMotion(null);
  }
});

test("a rising panel's window its page takes out after Escape, under a newer window, leaves focus in the newer window", async () => {
  await commands.emulateReducedMotion("no-preference");
  try {
    let refuse!: (allow: boolean) => void;
    const { dialog, native } = await risingInWindow(
      () => new Promise<boolean>((resolve) => (refuse = resolve)),
      (button) => button.focus(),
    );
    await userEvent.keyboard("{Escape}");
    const newer = document.createElement("wt-dialog");
    newer.innerHTML = "<input autofocus>";
    host.append(newer);
    newer.open = true;
    await newer.updateComplete;
    const field = newer.querySelector("input");
    expect(document.activeElement).toBe(field);
    void dialog.slideAway();
    refuse(false);
    await dialog.updateComplete;
    expect([dialog.open, native.matches(":popover-open"), native.inert]).toEqual([
      false,
      true,
      true,
    ]);
    expect(document.activeElement).toBe(field);
  } finally {
    await commands.emulateReducedMotion(null);
  }
});

test("a rising panel's window taken off the page as Escape hands focus back reports one close, and takes focus when put back and reopened", async () => {
  await commands.emulateReducedMotion("no-preference");
  try {
    const { dialog, native, behind } = await risingInWindow(undefined, (button) => button.focus());
    behind.addEventListener("focus", () => dialog.remove(), { once: true });
    const closes = vi.fn();
    dialog.addEventListener("wt-close", closes);
    const closed = nativeCloseOf(native);
    await userEvent.keyboard("{Escape}");
    await closed;
    await dialog.updateComplete;
    expect(dialog.isConnected).toBe(false);
    expect(closes).toHaveBeenCalledOnce();
    host.append(dialog);
    dialog.open = true;
    await dialog.updateComplete;
    expect([native.matches(":modal"), native.inert]).toEqual([true, false]);
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(closes).toHaveBeenCalledOnce();
  } finally {
    await commands.emulateReducedMotion(null);
  }
});

test("a rising panel's window its page takes out on Escape reports no close, though its native close lands once it is off the page", async () => {
  await commands.emulateReducedMotion("no-preference");
  try {
    const { dialog, native } = await risingInWindow(async () => {
      const taken = host.querySelector<WtDialog>("wt-dialog")!;
      taken.slideAway();
      taken.remove();
      return false;
    });
    const closes = vi.fn();
    dialog.addEventListener("wt-close", closes);
    const closed = nativeCloseOf(native);
    await userEvent.keyboard("{Escape}");
    await closed;
    expect(dialog.isConnected).toBe(false);
    expect(closes).not.toHaveBeenCalled();
  } finally {
    await commands.emulateReducedMotion(null);
  }
});

test("a rising panel's window whose page refuses Escape stays open, and its own Done then closes it at once", async () => {
  await commands.emulateReducedMotion("no-preference");
  try {
    const guard = vi.fn(
      () => new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 60)),
    );
    const { dialog, native, panel } = await risingInWindow(guard);
    panel.querySelector("button")!.addEventListener("click", () => (dialog.open = false));
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(guard).toHaveBeenCalledWith("escape"));
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect([dialog.open, native.matches(":modal")]).toEqual([true, true]);
    await userEvent.click(panel.querySelector("button")!);
    await dialog.updateComplete;
    expect([native.open, native.matches(":popover-open"), native.inert]).toEqual([
      false,
      false,
      false,
    ]);
  } finally {
    await commands.emulateReducedMotion(null);
  }
});

test("a rising panel's window goes at once when a key is pressed between Escape and its page agreeing", async () => {
  await commands.emulateReducedMotion("no-preference");
  try {
    let agree!: (allow: boolean) => void;
    const guard = vi.fn(() => new Promise<boolean>((resolve) => (agree = resolve)));
    const { dialog, native } = await risingInWindow(guard);
    await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("x");
    agree(true);
    await vi.waitFor(() => expect(dialog.open).toBe(false));
    await dialog.updateComplete;
    expect([native.open, native.matches(":popover-open"), native.inert]).toEqual([
      false,
      false,
      false,
    ]);
  } finally {
    await commands.emulateReducedMotion(null);
  }
});

test("a rising panel's window still slides when Escape is pressed again before its page agrees", async () => {
  await commands.emulateReducedMotion("no-preference");
  try {
    let agree!: (allow: boolean) => void;
    const guard = vi.fn(() => new Promise<boolean>((resolve) => (agree = resolve)));
    const { dialog, native, panel } = await risingInWindow(guard);
    await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("{Escape}");
    agree(true);
    await vi.waitFor(() => expect(dialog.open).toBe(false));
    await dialog.updateComplete;
    expect(guard).toHaveBeenCalledOnce();
    expect([native.matches(":popover-open"), native.inert]).toEqual([true, true]);
    await endSlide(native, panel);
    expect(native.matches(":popover-open")).toBe(false);
  } finally {
    await commands.emulateReducedMotion(null);
  }
});

test("a rising panel's window closed by its own Done goes at once", async () => {
  await commands.emulateReducedMotion("no-preference");
  try {
    const { dialog, native, panel } = await risingInWindow(async () => true);
    panel.querySelector("button")!.addEventListener("click", () => (dialog.open = false));
    await userEvent.click(panel.querySelector("button")!);
    await dialog.updateComplete;
    expect([native.open, native.matches(":popover-open"), native.inert]).toEqual([
      false,
      false,
      false,
    ]);
  } finally {
    await commands.emulateReducedMotion(null);
  }
});

test("a rising panel's window closed by Escape goes at once under reduced motion", async () => {
  await commands.emulateReducedMotion("reduce");
  try {
    const { dialog, native } = await risingInWindow();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(dialog.open).toBe(false));
    expect([native.open, native.matches(":popover-open"), native.inert]).toEqual([
      false,
      false,
      false,
    ]);
  } finally {
    await commands.emulateReducedMotion(null);
  }
});
