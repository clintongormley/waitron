import { describe, expect, it, vi } from "vitest";
import type { LitElement } from "lit";
import { printAgainHistory, printAgainToggled } from "./print-again-history.js";

function navigation(url: Record<string, string | null>, backs = true) {
  return {
    read: (key: string) => url[key] ?? null,
    back: vi.fn((_toOpening?: boolean, _toRoute?: string, otherwise?: () => void) => {
      if (!backs) otherwise?.();
      return backs;
    }),
    openFoundDocument: vi.fn(),
    writeUrl: vi.fn(),
  };
}

/** Dispatches a row's toggle and hands it to `printAgainToggled` while it is still being dispatched,
 * as the till's listener does. */
function toggle(nav: ReturnType<typeof navigation>, open: boolean, className = "print-again") {
  const row = document.createElement("wt-row-actions");
  row.className = className;
  document.body.append(row);
  row.addEventListener("wt-row-actions-toggle", (event) =>
    printAgainToggled(nav, event as CustomEvent<{ open: boolean }>),
  );
  row.dispatchEvent(new CustomEvent("wt-row-actions-toggle", { detail: { open } }));
  row.remove();
}

const found = { "till-found-document": "open" };
const onSheet = { ...found, "till-print-again": "open" };

describe("printAgainToggled", () => {
  it("adds a step when the sheet opens on a found document", () => {
    const nav = navigation(found);
    toggle(nav, true);
    expect(nav.openFoundDocument).toHaveBeenCalledExactlyOnceWith({ "till-print-again": "open" });
  });

  it("adds no step for another row's toggle, a receipt not found in Find a bill, or a sheet already on its step", () => {
    for (const [url, className] of [
      [found, "other"],
      [{}, "print-again"],
      [onSheet, "print-again"],
    ] as const) {
      const nav = navigation(url);
      toggle(nav, true, className);
      expect(nav.openFoundDocument).not.toHaveBeenCalled();
      expect(nav.back).not.toHaveBeenCalled();
    }
  });

  it("closing the sheet on its step goes back, or drops the step from the address when there is no step to go back over", () => {
    const nav = navigation(onSheet);
    toggle(nav, false);
    expect(nav.back).toHaveBeenCalledOnce();
    expect(nav.writeUrl).not.toHaveBeenCalled();

    const stranded = navigation(onSheet, false);
    toggle(stranded, false);
    expect(stranded.writeUrl).toHaveBeenCalledExactlyOnceWith({ "till-print-again": null }, true);
  });

  it("closing the sheet once Back has left its step does nothing more", () => {
    const nav = navigation(found);
    toggle(nav, false);
    expect(nav.back).not.toHaveBeenCalled();
    expect(nav.writeUrl).not.toHaveBeenCalled();
  });
});

describe("printAgainHistory", () => {
  function host(withSheet: boolean) {
    const sheet = { show: vi.fn(), hide: vi.fn() };
    const ticket = { shadowRoot: { querySelector: () => (withSheet ? sheet : null) } };
    const el = { renderRoot: { querySelector: () => ticket } } as unknown as LitElement;
    return { el, sheet };
  }
  const read = (url: Record<string, string>) => (key: string) => url[key] ?? null;
  const from = (route: string) => ({ epoch: "e", index: 2, route });

  it("leaves a Print again address with no receipt on screen to the rest of the history handling", () => {
    expect(printAgainHistory(host(false).el, undefined, read(onSheet))).toBe(false);
  });

  it("leaves a move that did not start on Print again's step alone", () => {
    const { el, sheet } = host(true);
    expect(printAgainHistory(el, from("/pos/tabs/floor/document/open"), read(found))).toBe(false);
    expect(sheet.hide).not.toHaveBeenCalled();
  });

  it("closes the sheet when history leaves its step for somewhere other than its receipt", () => {
    const { el, sheet } = host(true);
    const route = "/pos/tabs/floor/document/open/print-again/open";
    expect(printAgainHistory(el, from(route), read({}))).toBe(false);
    expect(sheet.hide).toHaveBeenCalledOnce();
  });
});
