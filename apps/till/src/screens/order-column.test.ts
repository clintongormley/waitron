import { html, nothing, render } from "lit";
import { expect, it } from "vitest";
import { orderColumn } from "./order-column.js";

it("keeps menu input while the phone switches panes and restores the order controls when widened", () => {
  const root = document.createElement("div");
  const show = (wide: boolean, menuOpen: boolean) =>
    render(
      orderColumn({
        wide,
        menuOpen,
        label: "Order",
        top: nothing,
        menu: (hidden) => html`<input ?hidden=${hidden} />`,
        rows: html`<h2 id="draft-title">Dishes</h2>`,
        foot: html`<button>Pay</button>`,
      }),
      root,
    );
  show(false, true);
  const search = root.querySelector("input")!;
  expect(search.hidden).toBe(false);
  search.value = "Soup";
  const dock = () => root.querySelector<HTMLElement>("[data-order-dock]")!;
  expect(dock().inert).toBe(true);
  expect(dock().hidden).toBe(true);
  show(false, false);
  expect(search.hidden).toBe(true);
  expect(dock().hidden).toBe(false);
  show(true, false);
  expect(search.hidden).toBe(false);
  show(true, true);
  expect(search.hidden).toBe(false);
  expect(root.querySelector("input")!.value).toBe("Soup");
  expect(root.querySelector("h2")!.closest("[hidden]")).toBeNull();
  expect(dock().inert).toBe(false);
  expect(dock().hidden).toBe(false);
});
