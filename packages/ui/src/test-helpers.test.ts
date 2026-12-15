import { css, html, render } from "lit";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  chooseOption,
  chooseOptions,
  cleanup,
  clickRowBlank,
  focusByKeyboard,
  framesRun,
  mount,
  mountInShadowRoot,
  rowBlankSpot,
} from "./test-helpers.js";
import { rowActivate, rowActivateStyles } from "./row-activate.js";
import "./components/wt-combobox.js";
import type { WtCombobox } from "./components/wt-combobox.js";

afterEach(cleanup);

test("chooseOption sets the value and sends the composed wt-change a row click sends; the trigger shows the label", async () => {
  const el = (await mountInShadowRoot(
    '<wt-combobox label="Course" search="never"></wt-combobox>',
  )) as WtCombobox;
  el.options = [
    { value: "starter", label: "Starter" },
    { value: "main", label: "Main course" },
  ];
  await el.updateComplete;
  const heard: unknown[] = [];
  const listener = (event: Event) => heard.push((event as CustomEvent).detail);
  document.addEventListener("wt-change", listener);
  try {
    await chooseOption(el, "main");
  } finally {
    document.removeEventListener("wt-change", listener);
  }
  expect(heard).toEqual([{ value: "main" }]);
  expect(el.value).toBe("main");
  expect(el.shadowRoot!.querySelector(".trigger .value")!.textContent).toBe("Main course");
});

test("chooseOption resolves only once the element's update has completed", async () => {
  let finish!: () => void;
  const stub = Object.assign(document.createElement("div"), {
    value: "",
    updateComplete: new Promise<void>((resolve) => (finish = resolve)),
  });
  let done = false;
  const picking = chooseOption(stub, "main").then(() => (done = true));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(stub.value).toBe("main");
  expect(done).toBe(false);
  finish();
  await picking;
  expect(done).toBe(true);
});

test("chooseOptions sets the values and sends the composed wt-change a row click sends; the trigger names the picks", async () => {
  const el = (await mountInShadowRoot(
    '<wt-combobox label="Courses" multiple search="never"></wt-combobox>',
  )) as WtCombobox;
  el.options = [
    { value: "starter", label: "Starter" },
    { value: "main", label: "Main course" },
    { value: "dessert", label: "Dessert" },
  ];
  await el.updateComplete;
  const heard: unknown[] = [];
  const listener = (event: Event) => heard.push((event as CustomEvent).detail);
  document.addEventListener("wt-change", listener);
  try {
    await chooseOptions(el, ["main", "dessert"]);
  } finally {
    document.removeEventListener("wt-change", listener);
  }
  expect(heard).toEqual([{ values: ["main", "dessert"] }]);
  expect(el.values).toEqual(["main", "dessert"]);
  await expect
    .element(el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!, { timeout: 1000 })
    .toHaveAccessibleName("Courses Dessert, Main course");
});

test("chooseOptions resolves only once the element's update has completed", async () => {
  let finish!: () => void;
  const stub = Object.assign(document.createElement("div"), {
    values: [] as string[],
    updateComplete: new Promise<void>((resolve) => (finish = resolve)),
  });
  let done = false;
  const picking = chooseOptions(stub, ["main"]).then(() => (done = true));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(stub.values).toEqual(["main"]);
  expect(done).toBe(false);
  finish();
  await picking;
  expect(done).toBe(true);
});

async function mountRow(onClick: (opener: HTMLButtonElement) => void): Promise<ShadowRoot> {
  const root = (await mount("<div></div>")).attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [
    rowActivateStyles,
    css`
      table {
        width: 320px;
      }
      td {
        padding: 12px;
      }
    `,
  ].map((sheet) => sheet.styleSheet!);
  render(
    html`<table>
      <tbody>
        <tr>
          <td>${rowActivate({ label: "Edit: Starters", onClick })}Starters</td>
          <td class="later"><a href="#nowhere">Link</a></td>
        </tr>
      </tbody>
    </table>`,
    root,
  );
  return root;
}

test("rowBlankSpot works out the spot from the cell's box, and its click goes through the row's button once", async () => {
  const opens: HTMLButtonElement[] = [];
  const root = await mountRow((opener) => opens.push(opener));
  const cell = root.querySelector<HTMLElement>(".later")!;
  const spot = await rowBlankSpot(cell, (box) => ({ x: box.width - 6, y: 2 }));
  expect(spot.button).toBe(root.querySelector(".row-activate"));
  expect(spot.position).toEqual({ x: cell.getBoundingClientRect().width - 6, y: 2 });
  expect(opens).toEqual([]);
  await spot.click();
  expect(opens).toEqual([spot.button]);
});

test("clickRowBlank clicks the cell's top-left padding corner once, through the row's button", async () => {
  const opens: HTMLButtonElement[] = [];
  const root = await mountRow((opener) => opens.push(opener));
  const spot = await clickRowBlank(root.querySelector(".later")!);
  expect(spot.position).toEqual({ x: 2, y: 2 });
  expect(opens).toEqual([root.querySelector(".row-activate")]);
});

test("rowBlankSpot refuses a spot where something other than the row's button lies", async () => {
  const opens = vi.fn();
  const root = await mountRow(opens);
  const link = root.querySelector<HTMLElement>(".later a")!;
  await expect(rowBlankSpot(link, { x: 2, y: 2 })).rejects.toThrow();
  expect(opens).not.toHaveBeenCalled();
});

test("rowBlankSpot refuses a cell in a row with no row button", async () => {
  const root = (await mount("<div></div>")).attachShadow({ mode: "open" });
  render(
    html`<table>
      <tbody>
        <tr>
          <td class="plain">Plain</td>
        </tr>
      </tbody>
    </table>`,
    root,
  );
  await expect(rowBlankSpot(root.querySelector(".plain")!)).rejects.toThrow("the row's button");
});

test("focusByKeyboard focuses a button a pointer clicked as a keyboard does", async () => {
  const root = await mountRow(() => {});
  const button = root.querySelector<HTMLButtonElement>(".row-activate")!;
  const cell = root.querySelector<HTMLElement>("td")!;
  await userEvent.click(cell, { position: { x: 2, y: 2 }, force: true });
  expect(root.activeElement).toBe(button);
  expect(button.matches(":focus-visible")).toBe(false);

  await focusByKeyboard(button);

  expect(root.activeElement).toBe(button);
  expect(button.matches(":focus-visible")).toBe(true);
});

test("focusByKeyboard refuses a target the keyboard cannot tab back to", async () => {
  const root = await mountRow(() => {});
  const cell = root.querySelector<HTMLElement>(".later")!;
  cell.tabIndex = -1;

  await expect(focusByKeyboard(cell)).rejects.toThrow("focused as by keyboard");
});

test("framesRun says frames are held only while timers are faked and requestAnimationFrame is not the browser's own", () => {
  const seen: Record<string, boolean> = { real: framesRun() };
  vi.useFakeTimers();
  try {
    seen.allFaked = framesRun();
  } finally {
    vi.useRealTimers();
  }
  vi.useFakeTimers({ toFake: ["setInterval"] });
  try {
    seen.intervalsFaked = framesRun();
  } finally {
    vi.useRealTimers();
  }
  const spy = vi.spyOn(window, "requestAnimationFrame");
  try {
    seen.framesSpiedOn = framesRun();
  } finally {
    spy.mockRestore();
  }
  expect(seen).toEqual({ real: true, allFaked: false, intervalsFaked: true, framesSpiedOn: true });
});
