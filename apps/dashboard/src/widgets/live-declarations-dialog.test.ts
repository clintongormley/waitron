import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { type LiveDeclarationsDialog } from "./live-declarations-dialog.js";
import "./live-declarations-dialog.js";

const late = {
  versionId: "late",
  activatesAt: "2099-01-02T11:00:00.000Z",
  local: { date: "2099-01-02", time: "12:00", offset: "+01:00", repeated: false },
  stillOld: false,
};
const early = { ...late, versionId: "early", stillOld: true };
const locale = currentLocale();

afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

async function mount(live: boolean, queued = [early, late]) {
  setLocale("en-GB");
  const correct = vi.fn<(id: string, queued: string[]) => Promise<{ menus: [] }>>();
  const question = { id: "p-saved", menus: [{ menuId: "m1", name: "Lunch", live, queued }] };
  const { el } = await mountWidget<LiveDeclarationsDialog>("dashboard-live-declarations-dialog", {
    question,
    correct,
  });
  const closed = new Promise((resolve) => el.addEventListener("wt-close", resolve, { once: true }));
  const choices = page.getByRole("checkbox");
  const update = page.getByRole("button", { name: "Update now" });
  return { el, correct, closed, choices, update };
}

it("shows the shared keyboard focus ring on scheduled choices", async () => {
  const { el, choices } = await mount(true);
  await expect.element(choices.nth(1)).toBeVisible();
  el.style.setProperty("--wt-focus-ring", "2px solid rgb(4, 5, 6)");
  const [first, second] =
    el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  first!.focus();
  await userEvent.tab();
  expect(el.shadowRoot!.activeElement).toBe(second);
  expect(second!.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(second!).outlineColor).toBe("rgb(4, 5, 6)");
});

it.each(["en-GB", "es-ES"] as const)(
  "aligns and punctuates the scheduled choices introduction in %s",
  async (language) => {
    setLocale(language);
    const { el } = await mountWidget<LiveDeclarationsDialog>("dashboard-live-declarations-dialog", {
      question: {
        id: "p-saved",
        menus: [{ menuId: "m1", name: "Lunch", live: true, queued: [early] }],
      },
    });
    await expect.element(page.getByRole("dialog")).toBeVisible();
    const copy = el.shadowRoot!.querySelector("p")!;
    const legend = el.shadowRoot!.querySelector("legend")!;
    const textLeft = (element: HTMLElement) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().left;
    };
    const legendText = legend.textContent?.trim();
    expect.soft(legendText).toBe(t("live_declarations.also_scheduled"));
    expect.soft(legendText).toMatch(/:$/);
    expect(textLeft(legend)).toBeCloseTo(textLeft(copy), 0);
  },
);

it.each([
  ["ca-ES", "2099-01-01", "1"],
  ["ca-ES-valencia", "2099-01-11", "11"],
])("names the scheduled publication date naturally in %s", async (language, date, day) => {
  setLocale(language);
  await mountWidget<LiveDeclarationsDialog>("dashboard-live-declarations-dialog", {
    question: {
      id: "p-saved",
      menus: [
        {
          menuId: "m1",
          name: "Lunch",
          live: true,
          queued: [
            { ...early, activatesAt: date + "T11:00:00.000Z", local: { ...early.local, date } },
          ],
        },
      ],
    },
  });
  await expect
    .element(page.getByRole("checkbox"), { timeout: 2000 })
    .toHaveAccessibleName(`Lunch, a partir del dia ${day} de gen. 2099, 12:00`);
});

it("uses the saved product and chosen versions, keeping them for a retry when the reply is lost", async () => {
  const { correct, closed, choices, update } = await mount(true);
  await expect.element(page.getByText("Nothing else on them changes.")).toBeVisible();
  let refuse!: (error: unknown) => void;
  correct.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        refuse = reject;
      }),
  );
  correct.mockResolvedValueOnce({ menus: [] });

  await expect.element(choices.nth(0)).toHaveAccessibleName("Lunch, from 2 Jan 2099, 12:00");
  await expect.element(choices.nth(0)).toBeChecked();
  await expect.element(choices.nth(1)).not.toBeChecked();
  await choices.nth(1).click();
  await update.click();
  await expect.element(update).toBeDisabled();
  expect(update.element().matches(":focus")).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).toBeVisible();
  expect(correct).toHaveBeenCalledExactlyOnceWith("p-saved", ["early", "late"]);

  refuse({ code: "connection.timed_out" });
  await expect
    .element(
      page.getByText("The product is saved, but Waitron could not confirm the update for: Lunch."),
    )
    .toBeVisible();
  await expect.element(choices.nth(1)).toBeChecked();
  await page.getByRole("button", { name: "Try again" }).click();
  await closed;
  expect(correct.mock.calls).toEqual([
    ["p-saved", ["early", "late"]],
    ["p-saved", ["early", "late"]],
  ]);
});

it("requires a selection for scheduled-only corrections and lets Escape dismiss", async () => {
  const { correct, closed, choices, update } = await mount(false, [late]);
  await expect
    .element(page.getByRole("dialog", { name: "Update the scheduled menus now?" }))
    .toBeVisible();
  await expect.element(update).toBeDisabled();
  expect(page.getByText("Nothing else on them changes.").elements()).toHaveLength(0);
  await choices.click();
  await expect.element(update).toBeEnabled();
  await userEvent.keyboard("{Escape}");
  await closed;
  expect(correct).not.toHaveBeenCalled();
});

it("keeps a long scheduled menu name inside the dialog on a phone", async () => {
  const viewport = [window.innerWidth, window.innerHeight] as const;
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(390, 700);
  setLocale("en-GB");
  const name = "AfternoonTeaAtTheTerrace".repeat(3);
  const { el } = await mountWidget<LiveDeclarationsDialog>("dashboard-live-declarations-dialog", {
    question: {
      id: "p-saved",
      menus: [{ menuId: "m1", name, live: false, queued: [early] }],
    },
  });
  await expect.element(page.getByRole("dialog")).toBeVisible();
  const group = el.shadowRoot!.querySelector("fieldset")!;
  expect(group.scrollWidth).toBeLessThanOrEqual(group.clientWidth);
});

it("lets the user close a confirmed refusal without losing the product save", async () => {
  const { correct, closed, update } = await mount(true, []);
  correct.mockRejectedValueOnce({ code: "menu.not_found", status: 404 });
  await update.click();
  await expect
    .element(
      page.getByText("The product is saved, but these menus were not updated: Lunch.", {
        exact: true,
      }),
    )
    .toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await closed;
  expect(correct).toHaveBeenCalledOnce();
});
