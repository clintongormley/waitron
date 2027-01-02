import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";
import { html, render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { PersonHoursTotals } from "../hours-totals-types.js";
import { balanceCard, totalsModal } from "./hours-balance.js";

afterEach(cleanup);

type Run = PersonHoursTotals["runs"][number];

/** `own` of 2026's 30 days left, beside those of `earlier` years. */
async function card({
  owed = {},
  own = 12,
  holidays = {},
  ...run
}: {
  owed?: Partial<Run["owed"]>;
  own?: number;
  holidays?: Partial<Run["holidays"]>;
} & Partial<Pick<Run, "startsOn" | "ending">> = {}) {
  const earlier = holidays.earlier ?? [];
  const left = earlier.reduce((sum, { days }) => sum + days, own);
  const data = {
    today: "2026-10-20",
    runs: [
      {
        startsOn: "2026-01-01",
        ending: null,
        owed: { totalMinutes: 0, owed: [], ...owed },
        holidays: { year: 2026, forYear: 30, unknown: null, earlier, ...holidays, left },
        ...run,
      },
    ],
  } as unknown as PersonHoursTotals;
  const root = await mount("<div></div>");
  render(balanceCard(data, "en-GB", html``), root);
  const text = (el: Element | null) => el?.textContent.replace(/\s+/g, " ").trim();
  return {
    rows: Array.from(root.querySelectorAll("dt"), (label) => [
      text(label),
      text(label.nextElementSibling),
    ]),
    all: text(root),
  };
}

const DECEMBER = "2026-12-31";
it.each([
  ["Time off owed today", "4 h 30 min", 270, []],
  ["Time off owed today", "4 h 30 min, by 31 Dec 2026", 270, [[270, DECEMBER]]],
  [
    "Time off owed today",
    "4 h 30 min, of which 2 h 30 min by 31 Dec 2026",
    270,
    [
      [90, DECEMBER],
      [60, DECEMBER],
      [120, "2027-01-31"],
    ],
  ],
  ["Hours to make up today", "1 h 30 min", -90, [[30, DECEMBER]]],
] as const)("says %s: %s", async (label, value, totalMinutes, owed) => {
  const { rows } = await card({
    owed: { totalMinutes, owed: owed.map(([minutes, by]) => ({ minutes, by })) },
  });
  expect(rows[0]).toEqual([label, value]);
});

it.each<[string, Parameters<typeof card>[0]]>([
  ["12 of 30 days", {}],
  ["−2 of 30 days", { own: -2 }],
  ["1 of 1 day", { own: 1, holidays: { forYear: 1 } }],
  [
    "12 of 30 days and 3 from 2025, 1.5 from 2024",
    {
      holidays: {
        earlier: [
          { year: 2024, days: 1.5 },
          { year: 2025, days: 3 },
        ],
      },
    },
  ],
  ["12 of 30 days · Days left of 2025 not known", { holidays: { unknown: 2025 } }],
  ["Days left of 2026 not known", { holidays: { unknown: 2026 } }],
])("says the holidays left: %s", async (value, run) => {
  expect((await card(run)).rows[1]).toEqual(["Holidays left today", value]);
});

it("says that a contract has ended, and that one still to start is no contract yet", async () => {
  expect((await card({ ending: "2026-10-10" })).all).toContain("Contract ended 10 Oct 2026");
  expect((await card({ ending: "2026-10-20" })).all).not.toContain("Contract ended");
  const future = await card({ startsOn: "2026-10-21" });
  expect(future.all).toContain("No contract");
  expect(future.rows).toEqual([]);
});

it("shows the error it is given on the totals and calls back when Close is pressed", async () => {
  const close = vi.fn();
  const root = await mount("<div></div>");
  render(totalsModal("Close", true, null, "Ana", close, "Hours", html``, "Not saved"), root);
  expect(root.querySelector("wt-modal")!.heading).toBe("Ana");
  await expect.element(page.getByText("Not saved")).toBeVisible();
  root.querySelector<HTMLElement>("wt-form-actions wt-button")!.click();
  expect(close).toHaveBeenCalledOnce();
});
