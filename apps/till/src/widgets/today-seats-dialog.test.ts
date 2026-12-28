import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./today-seats-dialog.js";
import {
  countButton,
  countShown,
  countStepper,
  offerCount,
  stepCountTo,
} from "./count-row.test-helpers.js";
import type { TillTodaySeatsDialog, TodaySeatsDetail } from "./today-seats-dialog.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

async function mount(props: Partial<TillTodaySeatsDialog>): Promise<TillTodaySeatsDialog> {
  const { el } = await mountWidget<TillTodaySeatsDialog>("till-today-seats-dialog", {
    heading: "Seats for 4+5",
    ...props,
  });
  return el;
}
const field = (el: TillTodaySeatsDialog) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-count-row"]>("wt-count-row[name=seats]")!;
const action = (el: TillTodaySeatsDialog) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-seats-action]")!;
async function setCount(el: TillTodaySeatsDialog, value: number): Promise<void> {
  await stepCountTo(field(el), value);
  await el.updateComplete;
}
async function offer(el: TillTodaySeatsDialog, value: number | null): Promise<void> {
  await offerCount(field(el), value);
  await el.updateComplete;
}
function captured(el: TillTodaySeatsDialog) {
  const seen: { confirmed: TodaySeatsDetail[]; cancelled: number } = {
    confirmed: [],
    cancelled: 0,
  };
  el.addEventListener("today-seats-confirm", (event) =>
    seen.confirmed.push((event as CustomEvent<TodaySeatsDetail>).detail),
  );
  el.addEventListener("today-seats-cancel", () => (seen.cancelled += 1));
  return seen;
}

it("shows the seat count between 64 px buttons without opening a text field", async () => {
  const el = await mount({ seats: 8, action: "join" });
  const row = field(el);
  expect(countButton(row, 1).getBoundingClientRect().width).toBe(64);
  expect(countButton(row, -1).getBoundingClientRect().height).toBe(64);
  expect(getComputedStyle(countStepper(row).renderRoot.querySelector(".count")!).fontSize).toBe(
    "48px",
  );
  expect(countStepper(row).renderRoot.querySelector("input")).toBeNull();
  const question = el.renderRoot.querySelector(".question")!;
  expect(question.textContent?.trim()).toBe("How many seats?*");
  expect(getComputedStyle(question).fontSize).toBe("16px");
});

it("opens empty for a merge and sends the number stepped to", async () => {
  const el = await mount({ seats: null, action: "join" });
  const seen = captured(el);
  expect(el.renderRoot.querySelector("h2")!.textContent).toBe("Seats for 4+5");
  expect(countShown(field(el))).toBe("–");
  expect(field(el).getAttribute("name")).toBe("seats");
  expect(field(el).required).toBe(true);
  expect(field(el).label).toBe("Seats");
  expect(action(el).textContent!.trim()).toBe("Join");

  await setCount(el, 8);
  action(el).click();

  expect(seen.confirmed).toEqual([{ seats: 8 }]);
});

it("opened blank, − is off and Save sends nothing; + gives 1 and Save sends it", async () => {
  const el = await mount({ seats: null, action: "save" });
  const seen = captured(el);
  expect(countShown(field(el))).toBe("–");
  expect(field(el).required).toBe(true);
  expect(el.renderRoot.querySelector(".question")?.textContent?.trim()).toBe("How many seats?*");
  expect(countButton(field(el), -1).disabled).toBe(true);

  action(el).click();
  await el.updateComplete;
  expect(seen.confirmed).toEqual([]);

  countButton(field(el), 1).click();
  await el.updateComplete;
  expect(countShown(field(el))).toBe("1");
  action(el).click();
  expect(seen.confirmed).toEqual([{ seats: 1 }]);
});

it.each([
  ["blank", { seats: null, action: "join" as const }],
  ["prefilled", { seats: 6 }],
])("puts focus on the seats row's + when it opens %s", async (_, props) => {
  const el = await mount(props);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(el.shadowRoot!.activeElement).toBe(field(el));
  expect(countStepper(field(el)).shadowRoot!.activeElement).toBe(countButton(field(el), 1));
});

it("puts focus on − when it opens at the most seats, where + is disabled", async () => {
  const el = await mount({ seats: 999 });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(countStepper(field(el)).shadowRoot!.activeElement).toBe(countButton(field(el), -1));
});

it("refuses a number outside 1 to 999 beside the field alone", async () => {
  const el = await mount({ seats: 6 });
  const seen = captured(el);
  expect(action(el).textContent!.trim()).toBe("Save");

  for (const refused of [0, 1000]) {
    await offer(el, refused);
    action(el).click();
    await el.updateComplete;

    expect(seen.confirmed).toEqual([]);
    expect(field(el).error).toBe("Seats must be from 1 to 999");
    expect(field(el).shadowRoot!.querySelector("[data-error]")!.textContent).toBe(
      "Seats must be from 1 to 999",
    );
    expect(action(el).disabled).toBe(true);
  }

  await setCount(el, 999);
  expect(field(el).error).toBe("");
  expect(action(el).disabled).toBe(false);
  action(el).click();
  expect(seen.confirmed).toEqual([{ seats: 999 }]);
});

for (const offered of [2.5]) {
  it(`refuses ${offered}`, async () => {
    const el = await mount({ seats: 6 });
    const seen = captured(el);
    await offer(el, offered);
    expect(countShown(field(el))).toBe(String(offered));

    action(el).click();
    await el.updateComplete;

    expect(seen.confirmed).toEqual([]);
    expect(field(el).error).toBe("Seats must be from 1 to 999");
  });
}

it("marks a missing seat count without a sentence", async () => {
  const el = await mount({ seats: 6 });
  const seen = captured(el);
  await offer(el, null);
  expect(countShown(field(el))).toBe("–");

  action(el).click();
  await el.updateComplete;

  expect(seen.confirmed).toEqual([]);
  expect(field(el).error).toBe(EMPTY_REQUIRED);
  expect(field(el).shadowRoot!.querySelector("[data-error]")).toBeNull();
  await expect
    .poll(() => countStepper(field(el)).shadowRoot!.activeElement)
    .toBe(countButton(field(el), 1));
  expect(action(el).disabled).toBe(true);
});

it("a count stepped away and back to the opened number is not a change", async () => {
  const el = await mount({ seats: 6 });
  await setCount(el, 7);
  await setCount(el, 6);
  expect(action(el).disabled).toBe(true);
});

it("explains nothing before the first press", async () => {
  const el = await mount({ seats: 6 });
  await offer(el, 0);
  expect(field(el).error).toBe("");
});

it("confirms with Enter from the row's buttons, without stepping", async () => {
  const el = await mount({ seats: 6 });
  const seen = captured(el);
  await setCount(el, 7);
  countButton(field(el), 1).focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(seen.confirmed).toEqual([{ seats: 7 }]);
  expect(countShown(field(el))).toBe("7");
});

it("leaves an Enter an input method owns (key code 229) to it", async () => {
  const el = await mount({ seats: 6 });
  const seen = captured(el);
  await setCount(el, 7);
  const enter = new KeyboardEvent("keydown", {
    key: "Enter",
    keyCode: 229,
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  countButton(field(el), 1).dispatchEvent(enter);
  await el.updateComplete;
  expect(enter.defaultPrevented).toBe(false);
  expect(seen.confirmed).toEqual([]);
});

it("Cancel asks to close", async () => {
  const el = await mount({ seats: null, action: "join" });
  const seen = captured(el);
  el.shadowRoot!.querySelector<HTMLElement>("[data-seats-cancel]")!.click();
  await expect.poll(() => seen.cancelled).toBe(1);
  expect(seen.confirmed).toEqual([]);
});

it("speaks Spanish", async () => {
  setLocale("es-ES");
  const el = await mount({ seats: null, action: "join" });
  expect(field(el).label).toBe("Plazas");
  expect(field(el).decreaseLabel("Plazas")).toBe("Reducir Plazas");
  expect(field(el).increaseLabel("Plazas")).toBe("Aumentar Plazas");
  await expect
    .element(page.getByRole("group", { name: "Plazas" }))
    .toHaveAttribute("aria-description", t("form.required"));
  expect(action(el).textContent!.trim()).toBe("Unir");
  expect(el.shadowRoot!.querySelector("[data-seats-cancel]")!.textContent!.trim()).toBe("Cancelar");
  await offer(el, 0);
  action(el).click();
  await el.updateComplete;
  expect(field(el).error).toBe(t("floor.seats_invalid"));
  await offer(el, null);
  expect(field(el).error).toBe(EMPTY_REQUIRED);
});

it("names Save in Spanish", async () => {
  setLocale("es-ES");
  const el = await mount({ seats: 8 });
  expect(action(el).textContent!.trim()).toBe("Guardar");
});

it("keeps the window's width when the count is refused, at phone width", async () => {
  await page.viewport(390, 900);
  try {
    const el = await mount({ seats: 6 });
    const panel = () =>
      el.renderRoot
        .querySelector("wt-step-sheet")!
        .renderRoot.querySelector("wt-dialog")!
        .renderRoot.querySelector("dialog")!;
    const atRest = panel().getBoundingClientRect().width;

    await offer(el, 0);
    action(el).click();
    await el.updateComplete;
    await field(el).updateComplete;
    expect(field(el).error).toBe("Seats must be from 1 to 999");

    expect(panel().getBoundingClientRect().width).toBe(atRest);
    const cancel = el.shadowRoot!.querySelector("[data-seats-cancel]")!.getBoundingClientRect();
    expect(cancel.right).toBeLessThan(action(el).getBoundingClientRect().left);
  } finally {
    await page.viewport(1280, 900);
  }
});

it("lines up the visible question and gives Cancel and Save equal widths", async () => {
  const el = await mount({ seats: 6 });
  await field(el).updateComplete;
  const question = el.renderRoot.querySelector(".question")!.getBoundingClientRect();
  const box = countStepper(field(el))!.getBoundingClientRect();
  const cancel = el.shadowRoot!.querySelector("[data-seats-cancel]")!.getBoundingClientRect();

  expect(question.height).toBeGreaterThan(0);
  expect(question.left).toBe(cancel.left);
  expect(box.left).toBeGreaterThan(cancel.left);
  expect(box.right).toBeLessThan(action(el).getBoundingClientRect().right);
  expect(cancel.width).toBeCloseTo(action(el).getBoundingClientRect().width, 0);
});
