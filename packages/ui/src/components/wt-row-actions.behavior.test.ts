import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { actionSheetPart, cleanup, frames, host, mount } from "../test-helpers.js";
import { WtRowActions } from "./wt-row-actions.js";

import "./wt-language-chooser.js";

afterEach(cleanup);

async function rowMenu(content: string, attributes = "") {
  const menu = (await mount(
    `<wt-row-actions label="Actions" ${attributes}>${content}</wt-row-actions>`,
  )) as WtRowActions;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  return { menu, trigger, popup };
}

const actions = Array.from(
  { length: 10 },
  (_, index) => `<button>Action ${index + 1}</button>`,
).join("");

test("a native Delete button receives the row's direct action once", async () => {
  const { menu, trigger, popup } = await rowMenu(
    '<button data-action="delete" aria-label="Delete Starters">Delete</button>',
  );
  const action = menu.querySelector("button")!;
  const clicks: EventTarget[] = [];
  host.addEventListener("click", (event) => clicks.push(event.target!));
  await expect.element(page.getByRole("button", { name: "Delete Starters" })).toBeVisible();
  await userEvent.click(trigger);
  expect(clicks).toEqual([action]);
  expect(popup.matches(":popover-open")).toBe(false);
});

test("an ordinary popup restores its list to the place staff scrolled to", async () => {
  const { menu, trigger, popup } = await rowMenu(actions, "opens-below stays-below");
  host.insertAdjacentHTML(
    "afterbegin",
    "<style>wt-row-actions::part(popup) { max-height: 140px !important; }</style>",
  );
  await userEvent.click(trigger);
  await frames(3);
  popup.scrollTop = 90;
  expect(popup.scrollTop).toBe(90);
  menu.hide();
  expect(popup.matches(":popover-open")).toBe(false);

  await userEvent.click(trigger);
  await frames(3);
  expect(popup.matches(":popover-open")).toBe(true);
  expect(popup.scrollTop).toBe(90);
});

test("scrolling a list's enclosing area keeps the open menu beside its row without scrolling the actions", async () => {
  const scroller = await mount(`
    <div style="position:fixed;top:20px;left:40px;height:340px;overflow:auto">
      <style>wt-row-actions::part(popup) { max-height: 130px !important; }</style>
      <div style="padding:100px 40px;height:700px">
        <wt-row-actions label="Table actions" opens-below stays-below>
          <div role="menu" style="display:grid">
            ${actions.replaceAll("<button>", '<button role="menuitem">')}
          </div>
        </wt-row-actions>
      </div>
    </div>`);
  const menu = scroller.querySelector<WtRowActions>("wt-row-actions")!;
  await menu.updateComplete;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  await userEvent.click(trigger);
  await frames(3);
  const last = menu.querySelector<HTMLButtonElement>("button:last-child")!;
  last.focus({ preventScroll: true });
  expect(document.activeElement).toBe(last);
  expect(last.getBoundingClientRect().bottom).toBeGreaterThan(popup.getBoundingClientRect().bottom);
  const top = popup.getBoundingClientRect().top;
  scroller.scrollTop = 40;

  await expect.poll(() => popup.getBoundingClientRect().top).toBeCloseTo(top - 40, 0);
  expect(popup.scrollTop).toBe(0);
  expect(document.activeElement).toBe(last);
});

test("scrolling the menu switcher does not change how much room its first choices need", async () => {
  const [width, height] = [innerWidth, innerHeight];
  await page.viewport(600, 400);
  try {
    const { menu, popup } = await rowMenu(
      `<p style="height:80px;margin:0">Menus for this service</p>${actions}`,
      'starts-at-top stays-below style="position:fixed;top:240px;left:40px"',
    );
    menu.show();
    await frames(3);
    const shortfall = menu.roomShortfall(2);
    expect(shortfall).toBeGreaterThan(0);
    popup.scrollTop = 70;
    expect(popup.scrollTop).toBe(70);
    expect(menu.roomShortfall(2)).toBeCloseTo(shortfall, 0);
  } finally {
    await page.viewport(width, height);
  }
});

test("Tab leaves an open sheet when it has no available action", async () => {
  const { menu, trigger, popup } = await rowMenu(
    "<p>No dishes can be moved.</p><button disabled>Move dishes</button>",
    "bottom-sheet focus-sheet",
  );
  await userEvent.click(trigger);
  await expect.poll(() => actionSheetPart(popup).matches(":focus")).toBe(true);
  await userEvent.keyboard("{Tab}");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(menu.shadowRoot!.activeElement).toBe(trigger);
});

test("Escape taken by a focused field outside the menu does not dismiss the sheet", async () => {
  const { trigger, popup } = await rowMenu("<button>Find a bill</button>", "bottom-sheet");
  const field = document.createElement("input");
  field.setAttribute("aria-label", "Search tables");
  host.append(field);
  await userEvent.click(trigger);
  field.focus();
  field.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") event.preventDefault();
    },
    { once: true },
  );

  await userEvent.keyboard("{Escape}");
  expect(document.activeElement).toBe(field);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(popup.matches(":popover-open")).toBe(true);

  await userEvent.keyboard("{Escape}");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(field);
});

test("dismissing a dish sheet by its veil does not activate the order row around it", async () => {
  const [width, height] = [innerWidth, innerHeight];
  await page.viewport(390, 600);
  try {
    const { menu, trigger, popup } = await rowMenu("<button>Move dish</button>", "bottom-sheet");
    const covered = document.createElement("button");
    covered.textContent = "Add dish";
    covered.style.cssText = "position:fixed;top:10px;right:10px";
    host.append(covered);
    await userEvent.click(trigger);
    const clicked: EventTarget[] = [];
    host.addEventListener("click", (event) => clicked.push(event.target!));
    expect(popup.matches(":popover-open")).toBe(true);
    await userEvent.click(covered, { force: true });

    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(menu.shadowRoot!.activeElement).toBe(trigger);
    expect(clicked).toEqual([]);
  } finally {
    await page.viewport(width, height);
  }
});

test("Shift+Tab from a list at the start of a sheet returns to the sheet opener", async () => {
  const { menu, trigger } = await rowMenu(
    '<wt-language-chooser active="en-GB" data-keep-open></wt-language-chooser><button>Next</button>',
    "bottom-sheet focus-sheet",
  );
  await userEvent.click(trigger);
  await page.getByRole("button", { name: "English" }).click();
  await expect.element(page.getByRole("menuitemradio", { name: "English" })).toBeVisible();
  page.getByRole("menuitemradio", { name: "English" }).element().focus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("false");
  expect(menu.shadowRoot!.activeElement).toBe(trigger);
});
