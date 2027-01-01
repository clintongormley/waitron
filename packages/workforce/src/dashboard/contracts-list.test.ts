import { getCountryPack } from "@waitron/country-packs";
import { contractsList } from "./contracts-list.js";
import { expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "lit";
import { applyTokens } from "@waitron/ui";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { first, original, planned } from "../../test/contract-window.js";

import type { PersonLimit } from "../person-limits.js";

async function list(width = 1280, limits: PersonLimit[] = [], allowed = false, locale = "en") {
  sessionStorage.removeItem("waitron.contracts.table");
  const previous = currentLocale();
  const host = document.createElement("div");
  onTestFinished(() => {
    host.remove();
    sessionStorage.removeItem("waitron.contracts.table");
    setLocale(previous);
  });
  setLocale(locale);
  await page.viewport(width, 800);
  document.body.append(host);
  applyTokens(host);
  const open = vi.fn();
  const yearly = {
    unit: "year" as const,
    amountCents: 2240000,
    paymentsPerYear: null,
    extraHourCents: null,
    socialSecurityBasisPoints: null,
    toCheck: true,
  };
  const next = { ...planned, profileId: "kitchen", pay: yearly };
  const data = {
    countryCode: "ES",
    ...(allowed && { socialSecurityBasisPoints: 0 }),
    today: "2026-01-10",
    profiles: [
      { id: "floor", name: "Floor" },
      { id: "kitchen", name: "Kitchen" },
    ],
    people: [
      {
        personId: "ana",
        name: "Ana",
        contracts: [
          {
            ...original,
            terms: [
              {
                ...first,
                pay: {
                  unit: "month" as const,
                  amountCents: 150000,
                  paymentsPerYear: 14,
                  extraHourCents: null,
                  socialSecurityBasisPoints: null,
                  toCheck: true,
                },
                differences: { minRestMinutes: 600, maxDayMinutes: null },
              },
              next,
            ],
          },
        ],
      },
      {
        personId: "eve",
        name: "Eve",
        contracts: [
          {
            ...original,
            terms: [
              {
                ...first,
                differences: { maxAdditionalYearBasisPoints: 2500 },
                pay: { ...yearly, unit: "hour" as const, amountCents: 1200, toCheck: false },
              },
              next,
            ],
          },
        ],
      },
      { personId: "bob", name: "Bob", contracts: [] },
      {
        personId: "zoe",
        name: "Zoe",
        contracts: [
          {
            ...original,
            terms: [
              { ...next, startsOn: first.startsOn },
              { ...first, startsOn: "2026-01-10", minutesPerWeek: 0 },
            ],
          },
        ],
      },
      {
        personId: "cal",
        name: "Cal",
        contracts: [{ ...original, startDate: next.startsOn, terms: [next] }],
      },
      {
        personId: "dee",
        name: "Dee",
        contracts: [
          {
            ...original,
            startDate: "2025-11-01",
            endDate: "2025-12-20",
            terms: [{ ...next, startsOn: "2025-11-01" }],
          },
        ],
      },
    ],
  };
  render(
    contractsList(
      {
        ...data,
        people: data.people.map((person) => ({
          ...person,
          limits: limits.filter((l) => l.personId === person.personId),
        })),
      },
      open,
    ),
    host,
  );
  const table = host.querySelector("wt-data-table")!;
  await table.updateComplete;
  const root = table.shadowRoot!;
  const row = (id: string) =>
    root.querySelector<HTMLTableRowElement>('tr[data-row-key="' + id + '"]');
  return { row, root, open };
}

it("shows today's hours, first difference and count, upcoming and ended dates, and people without a contract", async () => {
  const { row } = await list();
  expect(row("ana")?.textContent).toMatch(/40 h.*Floor.*Rest between working days: 10 h\s*\+1/s);
  expect(row("bob")?.textContent).toContain("No contract");
  expect(row("zoe")?.textContent).toContain("No fixed hours");
  expect(row("cal")?.textContent).toMatch(/36 h.*From 1 Feb/s);
  expect(row("dee")?.textContent).toMatch(/Ended 20 Dec/);
  expect(row("ana")?.querySelector("a")?.getAttribute("href")).toBe("/contracts/person/ana");
});
it("finds planned Kitchen terms but excludes ended ones", async () => {
  const { root, row } = await list();
  root.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  const filter = root.querySelector('[data-filter="profile"]')!;
  filter.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await page.getByRole("option", { name: "Kitchen" }).click();
  await vi.waitFor(() => expect(row("dee")).toBeNull());
  expect(row("bob")).toBeNull();
  expect(row("zoe")).toBeNull();
  expect(row("ana")).not.toBeNull();
  expect(row("cal")).not.toBeNull();
});
it("keeps the profile and rule on the phone row and searches by name", async () => {
  const { row } = await list(390);
  await page.getByRole("searchbox").fill("ana");
  await vi.waitFor(() => expect(row("cal")).toBeNull());
  expect(row("ana")?.textContent).toMatch(/Ana.*40 h.*Floor.*10 h.*\+1/s);
});

it("counts current and future limits before profile changes, including people without contracts", async () => {
  const limit: PersonLimit = {
    id: "tue",
    personId: "bob",
    kind: "cannot",
    weekdays: [2],
    fromDate: null,
    untilDate: "2026-01-10",
    startsAt: null,
    endsAt: null,
  };
  const { row } = await list(1280, [
    { ...limit, id: "expired", weekdays: [1], untilDate: "2026-01-09" },
    { ...limit, id: "sun", weekdays: [0], fromDate: "2026-01-11", untilDate: null },
    { ...limit, id: "later", weekdays: [2], startsAt: "19:00", endsAt: "23:00", kind: "prefers" },
    limit,
    { ...limit, id: "ana-tue", personId: "ana" },
  ]);
  expect(row("bob")?.textContent).toMatch(
    /No contract.*Cannot work on Tuesdays, until 10\u00a0Jan\u00a02026\s*\+2/s,
  );
  expect(row("ana")?.textContent).toMatch(
    /Cannot work on Tuesdays, until 10\u00a0Jan\u00a02026\s*\+2/,
  );
});

it("keeps the time range together and names the week in the list", async () => {
  const { row } = await list(390, [
    {
      id: "week",
      personId: "ana",
      kind: "cannot",
      weekdays: [2],
      startsAt: "19:00",
      endsAt: "23:00",
      fromDate: "2026-01-12",
      untilDate: "2026-01-18",
    },
  ]);
  expect(row("ana")?.textContent).toMatch(/Tuesdays, 19:00–\u206023:00, 12.*18\sJan\s2026/);
});

it.each([1280, 390])(
  "shows the wage and the hours warning only with pay access at %i",
  async (width) => {
    const hidden = await list(width);
    expect(hidden.root.textContent).not.toMatch(/Pay|1,500|check the pay/);
    const shown = await list(width, [], true);
    expect(shown.row("ana")?.textContent).toContain("€1,500.00 a month");
    expect(shown.row("ana")?.textContent).toContain("Hours changed, check the pay");
    if (width === 1280) {
      const header = [...shown.root.querySelectorAll("th")].find(
        (cell) => cell.textContent.trim() === "Pay",
      );
      expect(header).toBeDefined();
      expect(header!.querySelector("button")).toBeNull();
    }
  },
);

it("keeps the current wage but flags later terms, excluding ended contracts", async () => {
  const { row } = await list(1280, [], true);
  expect(row("eve")?.textContent).toContain("€12.00 an hour");
  expect(row("eve")?.textContent).toContain("Hours changed, check the pay");
  expect(row("cal")?.textContent).toContain("€22,400.00 a year");
  expect(row("dee")?.textContent).toContain("Ended 20 Dec");
  expect(row("dee")?.textContent).not.toContain("Hours changed, check the pay");
});

it("names the first personal limit with the country term", async () => {
  const { row } = await list(1280, [], false, "es");
  expect(row("eve")?.textContent).toContain(getCountryPack("ES")!.additionalYearLabel!.es);
});
