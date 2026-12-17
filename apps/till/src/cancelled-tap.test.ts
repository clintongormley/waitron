import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { commands } from "vitest/browser";
import type { TillApi } from "./api/client.js";
import type { TillProduct } from "./api/menu-api.js";
import { installCancelledTap } from "./cancelled-tap.js";
import { installPressBuzz } from "./press-buzz.js";
import type { TillLockScreen } from "./screens/till-lock-screen.js";
import { WorkingOrderStore } from "./state/working-order.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import type { TillNumericPad } from "./widgets/numeric-pad.js";
import { chooseApprover } from "./widgets/approval-step.test-helpers.js";
import { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import {
  cleanupWidgets,
  declareTouchScreen,
  mountWidget,
  servedMenus,
} from "./widgets/test-helpers.js";
import "./screens/till-lock-screen.js";
import "./widgets/menu-browser.js";
import "./widgets/numeric-pad.js";

/** A press as the owner's phone sent it (`~/waitron-campaign/receipts/a1983/owner-taplog-20261211-*.txt`): Chrome
 * cancels the pointer `cancelMs` after it lands, then the finger lifts `endMs` later, `move` from
 * where it landed. No pointerup and no click follow. */
interface Capture {
  cancelMs: number;
  endMs: number;
  move: [number, number];
}

const LOG_IN: Capture = { cancelMs: 70, endMs: 1, move: [5, 8] };
const CALAMARI: Capture = { cancelMs: 75, endMs: 9, move: [1, 11] };
const BOTTLED_BEER: Capture = { cancelMs: 78, endMs: 6, move: [-1, 9] };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Yields a task turn, then waits until `ms` after `from`, on the clock events are stamped by.
 * Timers run late in the test browser, enough that a replay's two of them together can outlast
 * `TOUCH_DRAG_MS`. */
async function until(from: number, ms: number): Promise<void> {
  await sleep(0);
  while (performance.now() - from < ms) continue;
}

let pointerIds = 100;

interface ReplayOptions {
  /** Where the finger lands; the target's centre when left out. */
  from?: { x: number; y: number };
  /** Runs after the cancel, before the finger lifts. */
  beforeLift?: () => void;
  /** A second finger lands after the first, as touch events only, and lifts with it. */
  secondFinger?: boolean;
}

async function replay(
  target: Element,
  { cancelMs, endMs, move: [dx, dy] }: Capture,
  { from, beforeLift, secondFinger = false }: ReplayOptions = {},
): Promise<void> {
  const box = target.getBoundingClientRect();
  const { x, y } = from ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  const pointerId = ++pointerIds;
  const at = (clientX: number, clientY: number, identifier = pointerId) =>
    new Touch({ identifier, target, clientX, clientY });
  const pointer = (type: string, clientX: number, clientY: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        pointerId,
        pointerType: "touch",
        isPrimary: true,
        clientX,
        clientY,
        bubbles: true,
        composed: true,
        cancelable: type === "pointerdown",
      }),
    );
  const touch = (type: string, touches: Touch[], changedTouches: Touch[]) =>
    target.dispatchEvent(
      new TouchEvent(type, {
        touches,
        targetTouches: touches,
        changedTouches,
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  const start = performance.now();
  pointer("pointerdown", x, y);
  const first = at(x, y);
  touch("touchstart", [first], [first]);
  const second = at(x + 30, y, pointerId + 1000);
  if (secondFinger) touch("touchstart", [first, second], [second]);
  await until(start, cancelMs);
  pointer("pointercancel", 0, 0);
  pointer("lostpointercapture", 0, 0);
  await until(start, cancelMs + endMs);
  beforeLift?.();
  const lift = at(x + dx, y + dy);
  touch("touchend", [], secondFinger ? [lift, second] : [lift]);
}

let vibrate: MockInstance<(pattern: VibratePattern) => boolean>;
let clicks: number;
let stop: () => void;

beforeEach(() => {
  vibrate = vi.spyOn(navigator, "vibrate").mockReturnValue(true);
  clicks = 0;
  const count = () => clicks++;
  const untouch = declareTouchScreen();
  const unbuzz = installPressBuzz(document);
  const unrescue = installCancelledTap(document);
  document.addEventListener("click", count);
  stop = () => {
    document.removeEventListener("click", count);
    unrescue();
    unbuzz();
    untouch();
  };
});

afterEach(async () => {
  stop();
  vibrate.mockRestore();
  await commands.parkTouch();
  cleanupWidgets();
  document.querySelector("#fixture")?.remove();
});

/** Waits for the timers the page's click listeners set. */
const settled = () => sleep(0);

const innerButton = (host: Element) => host.shadowRoot!.querySelector("button")!;

const ana = { personId: "ana", displayName: "Ana" };

/** Chooses Ana on `el` and returns its PIN pad, with the click count back at 0. */
async function choosePerson(el: TillLockScreen | TillSupervisorOverrideDialog) {
  if (el instanceof TillSupervisorOverrideDialog) await chooseApprover(el, "ana");
  else {
    await expect.poll(() => el.shadowRoot!.querySelector("[data-person=ana]")).not.toBeNull();
    el.shadowRoot!.querySelector("[data-person=ana]")!.shadowRoot!.querySelector("button")!.click();
    await el.updateComplete;
  }
  clicks = 0;
  const pad = el.shadowRoot!.querySelector<TillNumericPad>("till-numeric-pad")!;
  const key = (digit: string) => pad.shadowRoot!.querySelector(`[data-key="${digit}"]`)!;
  const enter = async (digits: string) => {
    for (const digit of digits) {
      key(digit).dispatchEvent(new MouseEvent("click", { detail: 0 }));
      await el.updateComplete;
    }
  };
  return { pad, key, enter };
}

const touchDown = () =>
  new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true, composed: true });

describe("the lock screen", () => {
  async function mount() {
    const login = vi.fn(async () => ({ personId: "ana", permissions: [], locale: "en" }));
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: { listStaff: async () => [ana], login } as unknown as TillApi,
    });
    const logIn = () => el.shadowRoot!.querySelector(".submit")!;
    return { ...(await choosePerson(el)), logIn, login };
  }

  test("a cancelled press on a PIN key enters the digit once and buzzes once", async () => {
    const { pad, key } = await mount();
    await replay(innerButton(key("5")), LOG_IN);
    await settled();
    expect(pad.value).toBe("5");
    expect(vibrate.mock.calls).toEqual([[15]]);
  });

  test("a click the browser sends straight after a rescued press on a PIN key enters nothing more", async () => {
    const { pad, key } = await mount();
    await replay(innerButton(key("5")), LOG_IN);
    const late = new MouseEvent("click", {
      bubbles: true,
      composed: true,
      cancelable: true,
      detail: 1,
    });
    innerButton(key("5")).dispatchEvent(late);
    await settled();
    expect(pad.value).toBe("5");
    expect(vibrate.mock.calls).toEqual([[15]]);
  });

  test("a key pressed from the keyboard straight after a rescued press on it enters its digit again", async () => {
    const { pad, key } = await mount();
    await replay(innerButton(key("5")), LOG_IN);
    const keyboard = new MouseEvent("click", {
      bubbles: true,
      composed: true,
      cancelable: true,
      detail: 0,
    });
    innerButton(key("5")).dispatchEvent(keyboard);
    await settled();
    expect(pad.value).toBe("55");
  });

  test("the captured cancelled press on Log in signs in once, buzzing on the counted click", async () => {
    const { logIn, enter, login } = await mount();
    await enter("1234");
    const button = innerButton(logIn());
    button.dispatchEvent(touchDown());
    expect(vibrate).not.toHaveBeenCalled();
    await replay(button, LOG_IN);
    await settled();
    expect(login.mock.calls).toEqual([["ana", "1234"]]);
    expect(vibrate.mock.calls).toEqual([[15]]);
  });

  test("an ordinary tap on Log in signs in once and buzzes once", async () => {
    const { enter, login } = await mount();
    await enter("1234");
    await commands.touchGesture({ at: "till-lock-screen .submit" });
    await expect.poll(() => clicks).toBe(1);
    await settled();
    expect(login.mock.calls).toEqual([["ana", "1234"]]);
    expect(vibrate.mock.calls).toEqual([[15]]);
  });
});

describe("the approval window", () => {
  test("the captured cancelled press on Authorise approves once, buzzing on the counted click", async () => {
    const { el } = await mountWidget<TillSupervisorOverrideDialog>(
      "till-supervisor-override-dialog",
      { authorizers: [ana] },
    );
    const { enter } = await choosePerson(el);
    await enter("1234");
    const confirmed = vi.fn();
    el.addEventListener("override-confirm", (event) =>
      confirmed((event as CustomEvent<unknown>).detail),
    );
    const button = innerButton(el.shadowRoot!.querySelector(".authorize")!);
    button.dispatchEvent(touchDown());
    expect(vibrate).not.toHaveBeenCalled();
    await replay(button, LOG_IN);
    await settled();
    expect(confirmed.mock.calls).toEqual([[{ personId: "ana", pin: "1234" }]]);
    expect(vibrate.mock.calls).toEqual([[15]]);
  });
});

describe("a dish on the menu", () => {
  const dish = (id: string): TillProduct => ({
    id,
    productId: id,
    menuItemId: `offer-${id}`,
    menuVersionId: "lunch",
    name: id,
    unitPrice: "5.00",
    pricingUnit: "each",
    category: null,
    allergens: null,
  });
  const products = [dish("Calamari"), dish("Bottled beer")];

  async function mount() {
    const [menu] = servedMenus(
      [{ id: "lunch", name: "Lunch", isDefault: true, versionId: "lunch" }],
      products.map(({ id, menuItemId }) => ({ id: menuItemId!, menuId: "lunch", productId: id })),
    );
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillMenuBrowser>("till-menu-browser", {
      menu,
      products,
      store,
    });
    const tile = (name: string) =>
      innerButton(
        [...el.shadowRoot!.querySelectorAll('[data-kind="product"]')].find((each) =>
          each.textContent!.includes(name),
        )!,
      );
    const added = () => store.lines.map((line) => [line.product.id, line.quantity]);
    return { tile, added };
  }

  test.each([
    ["Calamari", CALAMARI],
    ["Bottled beer", BOTTLED_BEER],
  ])("the captured cancelled press on %s adds it once and buzzes once", async (name, capture) => {
    const { tile, added } = await mount();
    await replay(tile(name), capture);
    await settled();
    expect(added()).toEqual([[name, "1"]]);
    expect(vibrate.mock.calls).toEqual([[15]]);
  });

  test("a click the browser sends straight after a rescued press adds nothing more", async () => {
    const { tile, added } = await mount();
    await replay(tile("Calamari"), CALAMARI);
    const late = new MouseEvent("click", {
      bubbles: true,
      composed: true,
      cancelable: true,
      detail: 1,
    });
    tile("Calamari").dispatchEvent(late);
    await settled();
    expect(late.defaultPrevented).toBe(true);
    expect(added()).toEqual([["Calamari", "1"]]);
    expect(vibrate.mock.calls).toEqual([[15]]);
  });

  test("an ordinary tap adds it once and buzzes once", async () => {
    const { added } = await mount();
    await commands.touchGesture({ at: 'till-menu-browser [data-kind="product"] >> nth=0' });
    await expect.poll(() => clicks).toBe(1);
    await settled();
    expect(added()).toEqual([["Calamari", "1"]]);
    expect(vibrate.mock.calls).toEqual([[15]]);
  });

  test("a cancelled press that moved too far adds nothing, and the next tap still adds it", async () => {
    const { tile, added } = await mount();
    await replay(tile("Calamari"), { ...CALAMARI, move: [0, 40] });
    await settled();
    expect(added()).toEqual([]);
    await commands.touchGesture({ at: 'till-menu-browser [data-kind="product"] >> nth=0' });
    await expect.poll(() => clicks).toBe(1);
    await settled();
    expect(added()).toEqual([["Calamari", "1"]]);
  });
});

describe("a cancelled press that is not a tap clicks nothing", () => {
  let first: HTMLButtonElement;
  let second: HTMLButtonElement;
  let marked: HTMLElement;

  beforeEach(() => {
    marked = document.createElement("div");
    marked.id = "fixture";
    marked.toggleAttribute("data-buzz-on-click", true);
    marked.style.cssText = "display: flex; position: fixed; inset: 0 auto auto 0;";
    first = document.createElement("button");
    second = document.createElement("button");
    for (const button of [first, second]) {
      button.style.cssText = "inline-size: 60px; block-size: 60px; margin: 0; border: 0;";
      marked.append(button);
    }
    document.body.append(marked);
  });

  test("a control: a short one on the button clicks it", async () => {
    await replay(first, LOG_IN);
    expect(clicks).toBe(1);
  });

  test.each<[string, Capture]>([
    ["moved 16 px", { ...LOG_IN, move: [0, 16] }],
    ["lasted 260 ms", { cancelMs: 70, endMs: 190, move: [5, 8] }],
  ])("one that %s", async (_, capture) => {
    await replay(first, capture);
    expect(clicks).toBe(0);
  });

  test("one lifted over the next button", async () => {
    const box = first.getBoundingClientRect();
    await replay(
      first,
      { ...LOG_IN, move: [10, 0] },
      { from: { x: box.right - 4, y: box.top + 30 } },
    );
    expect(clicks).toBe(0);
  });

  test("one the browser clicked itself before the finger lifted, beyond the browser's click", async () => {
    const browserClick = () =>
      first.dispatchEvent(
        new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, detail: 1 }),
      );
    await replay(first, LOG_IN, { beforeLift: browserClick });
    expect(clicks).toBe(1);
  });

  /** A button in a shadow root, beside an element of the same root that covers it once shown. */
  function shadowedButton() {
    const host = document.createElement("div");
    host.style.cssText = "position: relative;";
    marked.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    const button = document.createElement("button");
    button.style.cssText = first.style.cssText;
    const cover = document.createElement("div");
    cover.style.cssText = "position: absolute; inset: 0; display: none;";
    shadow.append(button, cover);
    return { button, show: () => (cover.style.display = "block") };
  }

  test("a control: a short one on a button in a shadow root clicks it", async () => {
    const { button } = shadowedButton();
    await replay(button, LOG_IN);
    expect(clicks).toBe(1);
  });

  test("one lifted over another element of the button's shadow root that covers it", async () => {
    const { button, show } = shadowedButton();
    await replay(button, LOG_IN, { beforeLift: show });
    expect(clicks).toBe(0);
  });

  test("one with a second finger", async () => {
    await replay(first, LOG_IN, { secondFinger: true });
    expect(clicks).toBe(0);
  });

  test("one on a button disabled before the finger lifts", async () => {
    await replay(first, LOG_IN, { beforeLift: () => (first.disabled = true) });
    expect(clicks).toBe(0);
  });

  test("one on a disabled button", async () => {
    first.disabled = true;
    await replay(first, LOG_IN);
    expect(clicks).toBe(0);
  });

  test("one on a button made inert before the finger lifts", async () => {
    await replay(first, LOG_IN, { beforeLift: () => (marked.inert = true) });
    expect(clicks).toBe(0);
  });

  test("one whose touches the browser cancelled", async () => {
    const touchcancel = () =>
      first.dispatchEvent(new TouchEvent("touchcancel", { bubbles: true, composed: true }));
    await replay(first, LOG_IN, { beforeLift: touchcancel });
    expect(clicks).toBe(0);
  });

  test("one on a button outside a marked area", async () => {
    marked.removeAttribute("data-buzz-on-click");
    await replay(first, LOG_IN);
    expect(clicks).toBe(0);
  });
});
