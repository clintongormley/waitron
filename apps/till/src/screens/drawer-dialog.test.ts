import { describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { en } from "../i18n/strings.js";
import { renderDrawerDialog, type DrawerDialog, type DrawerDialogView } from "./drawer-dialog.js";
import type { TillApi } from "../api/client.js";
import type { WtToast } from "@waitron/ui/src/components/wt-toast.js";

const dialog = (over: Partial<DrawerDialog> = {}): DrawerDialog => ({
  kind: "cash",
  printerId: "p-1",
  printerName: "Bar",
  opensDrawer: true,
  opener: null,
  ...over,
});

/** Drawn into a container outside the document, so the screens read nothing. */
function draw(over: Partial<DrawerDialogView>) {
  const view: DrawerDialogView = {
    dialog: dialog(),
    api: {} as TillApi,
    operatorName: "Ana",
    canClockOut: true,
    clockBusy: false,
    dismiss: vi.fn(),
    keyToast: () => null,
    ...over,
  };
  const container = document.createElement("div");
  render(renderDrawerDialog(view), container);
  return { container, view };
}

describe("renderDrawerDialog", () => {
  it("draws nothing with no drawer screen open", () => {
    expect(draw({ dialog: null }).container.children).toHaveLength(0);
  });

  it("draws a waiter's float when it has one", () => {
    const { container } = draw({
      dialog: dialog({ floatIntent: { opener: null, mode: "withdraw", floatId: null } }),
    });
    const float = container.querySelector<HTMLElement & { operatorName: string }>(
      "till-waiter-float",
    )!;
    expect(float.operatorName).toBe("Ana");
  });

  it.each([
    [true, en["drawer_close.key_if_needed"]],
    [false, en["drawer_close.use_key"]],
  ])("reminds about the key once cash is saved (opens the drawer: %s)", (opensDrawer, words) => {
    const toast = { message: "", show: vi.fn() };
    const { container, view } = draw({
      dialog: dialog({ opensDrawer }),
      keyToast: () => toast as unknown as WtToast,
    });
    const cash = container.querySelector("till-drawer-cash")!;
    cash.dispatchEvent(new CustomEvent("drawer-cash-saved"));
    expect(toast.message).toBe(words);
    expect(toast.show).toHaveBeenCalledOnce();
    cash.dispatchEvent(new CustomEvent("drawer-cash-dismiss"));
    expect(view.dismiss).toHaveBeenCalledOnce();
  });

  it("closes the drawer with the clock-out choice", () => {
    const { container, view } = draw({ dialog: dialog({ kind: "close" }), clockBusy: true });
    const close = container.querySelector("till-drawer-close")!;
    expect(close.printerName).toBe("Bar");
    expect(close.canClockOut).toBe(true);
    expect(close.clockBusy).toBe(true);
    close.dispatchEvent(new CustomEvent("drawer-close-dismiss"));
    expect(view.dismiss).toHaveBeenCalledOnce();
  });
});
