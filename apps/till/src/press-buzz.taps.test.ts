import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { commands, userEvent } from "vitest/browser";
import type { TillApi } from "./api/client.js";
import { sellingValuesOf, type TillProduct } from "./api/menu-api.js";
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
import { daily } from "../test/set-menu-widgets.js";
import "./screens/till-lock-screen.js";
import "./widgets/menu-browser.js";

const ana = { personId: "ana", displayName: "Ana" };
const SLIDE = { x: 0, y: 60 };

let vibrate: MockInstance<(pattern: VibratePattern) => boolean>;
let clicks: number;
let stop: () => void;

beforeEach(() => {
  vibrate = vi.spyOn(navigator, "vibrate").mockReturnValue(true);
  clicks = 0;
  const count = () => clicks++;
  const untouch = declareTouchScreen();
  const remove = installPressBuzz(document);
  document.addEventListener("click", count, { capture: true });
  stop = () => {
    document.removeEventListener("click", count, { capture: true });
    remove();
    untouch();
  };
});

afterEach(async () => {
  stop();
  vibrate.mockRestore();
  await commands.parkTouch();
  cleanupWidgets();
});

/** Waits for the page's `count`th click and for the timers its listeners set. */
async function clicked(count: number): Promise<void> {
  await expect.poll(() => clicks).toBe(count);
  await new Promise((resolve) => setTimeout(resolve));
}

/** A press that slides off `at`, then a tap on it: only the tap is clicked. */
async function slideThenTap(at: string): Promise<void> {
  await commands.touchGesture({ at, moveBy: SLIDE });
  await commands.parkTouch();
  await commands.touchGesture({ at });
  await clicked(1);
}

async function choosePerson(el: TillLockScreen | TillSupervisorOverrideDialog): Promise<void> {
  if (el instanceof TillSupervisorOverrideDialog) await chooseApprover(el, "ana");
  else {
    await expect.poll(() => el.shadowRoot!.querySelector("[data-person=ana]")).not.toBeNull();
    el.shadowRoot!.querySelector("[data-person=ana]")!.shadowRoot!.querySelector("button")!.click();
    await el.updateComplete;
  }
  clicks = 0;
}

test.each([
  [
    "lock screen",
    () =>
      mountWidget<TillLockScreen>("till-lock-screen", {
        api: { listStaff: async () => [ana] } as unknown as TillApi,
      }),
  ],
  [
    "approval window",
    () =>
      mountWidget<TillSupervisorOverrideDialog>("till-supervisor-override-dialog", {
        authorizers: [ana],
      }),
  ],
])("the %s's PIN pad buzzes for the key it took, not the one slid off", async (_, mount) => {
  const { el } = await mount();
  await choosePerson(el);
  await slideThenTap('till-numeric-pad [data-key="5"]');
  expect(el.shadowRoot!.querySelector("till-numeric-pad")!.value).toBe("5");
  expect(vibrate.mock.calls).toEqual([[15]]);
});

test("the approval step's PIN pad buzzes once for the key it took", async () => {
  const { el } = await mountWidget<TillSupervisorOverrideDialog>(
    "till-supervisor-override-dialog",
    { authorizers: [ana], step: true },
  );
  await expect.poll(() => el.shadowRoot!.querySelector("wt-combobox")).not.toBeNull();
  el.shadowRoot!.querySelector("wt-combobox")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "ana" } }),
  );
  await el.updateComplete;
  clicks = 0;
  vibrate.mockClear();
  await slideThenTap('till-numeric-pad [data-key="5"]');
  expect(el.shadowRoot!.querySelector("till-numeric-pad")!.value).toBe("5");
  expect(vibrate.mock.calls).toEqual([[15]]);
});

test("a number pad that takes no PIN still buzzes as the finger lands, once a press", async () => {
  await mountWidget<TillNumericPad>("till-numeric-pad", {});
  await slideThenTap('till-numeric-pad [data-key="5"]');
  expect(vibrate.mock.calls).toEqual([[15], [15]]);
});

describe("a dish on the menu", () => {
  const dish = (id: string, extra: Partial<TillProduct> = {}): TillProduct => ({
    id,
    productId: id,
    menuItemId: `offer-${id}`,
    menuVersionId: "lunch",
    name: id,
    unitPrice: "5.00",
    pricingUnit: "each",
    category: null,
    allergens: null,
    ...extra,
  });
  const plain = dish("plain");
  const products = [
    plain,
    dish("weighed", { pricingUnit: "weight" }),
    dish("options", {
      variants: [
        {
          ...sellingValuesOf(plain),
          id: "large",
          name: "Large",
          unitPrice: "6.00",
          available: true,
        },
      ],
    }),
  ];
  const tile = (index: number) => `till-menu-browser [data-kind="product"] >> nth=${index}`;

  async function mount() {
    const [menu] = servedMenus(
      [{ id: "lunch", name: "Lunch", isDefault: true, versionId: "lunch" }],
      products.map(({ id, menuItemId }) => ({ id: menuItemId!, menuId: "lunch", productId: id })),
    );
    menu!.structure.members.push({ kind: "set_menu", menuId: daily.menuId, name: daily.name });
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillMenuBrowser>("till-menu-browser", {
      menu,
      products,
      store,
      setMenuCopies: [{ copy: daily, versionId: "lunch" }],
      weighs: true,
    });
    const find = (selector: string) => el.shadowRoot!.querySelector<HTMLElement>(selector);
    const weighing = () =>
      find("till-tender-pay")!.shadowRoot!.querySelector("till-numeric-pad") !== null;
    return { el, store, find, taken: () => store.lines.length === 1 || weighing() };
  }

  test("buzzes for the tap that adds it, not the press slid off it", async () => {
    const { store } = await mount();
    await slideThenTap(tile(0));
    expect(store.lines).toHaveLength(1);
    expect(vibrate.mock.calls).toEqual([[15]]);
  });

  test.each([
    ["finger", () => commands.touchGesture({ at: tile(0), holdMs: 650 })],
    [
      "mouse, whose release clicks it",
      async (first: HTMLElement) => {
        await userEvent.click(first, { delay: 650 });
        await clicked(1);
      },
    ],
  ])("held by a %s, buzzes once as its information opens and adds nothing", async (_, hold) => {
    const { store, find } = await mount();
    await hold(find('[data-kind="product"]')!);
    await expect.poll(() => find("till-product-info")).not.toBeNull();
    expect(store.lines).toEqual([]);
    expect(vibrate.mock.calls).toEqual([[15]]);
  });

  test("added with the Enter key, does not buzz", async () => {
    const { store, find } = await mount();
    find('[data-kind="product"]')!.focus();
    await userEvent.keyboard("{Enter}");
    await clicked(1);
    expect(store.lines).toHaveLength(1);
    expect(vibrate).not.toHaveBeenCalled();
  });

  const locks: [string, (store: WorkingOrderStore) => () => void][] = [
    ["locked", (store) => store.lockEdits()],
    [
      "being sent",
      (store) => {
        store.sending = true;
        return () => (store.sending = false);
      },
    ],
  ];

  describe.each(locks)("while the order is %s", (_, lock) => {
    test.each([
      ["plain", tile(0)],
      ["weighed", tile(1)],
      ["set-menu", 'till-set-menu-folder wt-button:has-text("Soup")'],
    ])("a %s dish takes no tap and does not buzz, then does both", async (kind, at) => {
      const { el, store, find, taken } = await mount();
      if (kind === "set-menu") {
        find('[data-kind="set_menu"]')!.click();
        await el.updateComplete;
        clicks = 0;
      }
      const unlock = lock(store);
      await commands.touchGesture({ at });
      await clicked(1);
      expect(taken()).toBe(false);
      expect(vibrate).not.toHaveBeenCalled();

      unlock();
      await commands.touchGesture({ at });
      await clicked(2);
      expect(taken()).toBe(true);
      expect(vibrate.mock.calls).toEqual([[15]]);
    });

    test("a dish whose options open buzzes", async () => {
      const { store, find } = await mount();
      lock(store);
      await commands.touchGesture({ at: tile(2) });
      await clicked(1);
      expect(find("till-modifier-picker")).not.toBeNull();
      expect(vibrate.mock.calls).toEqual([[15]]);
    });
  });
});
