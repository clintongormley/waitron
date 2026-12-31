import { expect, it, onTestFinished } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { rotaWeek } from "../testing/rota-fixture.js";
import { RotaByPerson } from "./rota-by-person.js";

async function grid(canManage: boolean) {
  setLocale("en");
  const el = new RotaByPerson();
  const week = rotaWeek();
  week.version = { id: "pub", status: "published", changedSincePublished: false };
  week.people[0]!.personId = "a/b";
  week.absences.push({
    personId: "a/b",
    id: "sick",
    kind: "sick_leave",
    startsOn: "2026-11-29",
    endsOn: "2026-12-01",
  });
  el.week = week;
  Object.assign(el, { canManage });
  document.body.append(el);
  onTestFinished(() => el.remove());
  await el.updateComplete;
  return el.shadowRoot!;
}

it("links each manager's action to that person even on a published week", async () => {
  const root = await grid(true);
  const menu = root.querySelector('wt-row-actions[label="Actions: Ana"]');
  expect(menu).toBeTruthy();
  expect(menu!.querySelector('a wt-icon[name="menu-contract"]')).toBeTruthy();
  expect(menu!.getAttribute("align")).toBe("start");
  expect(menu!.querySelector("a")?.getAttribute("href")).toBe("/contracts/person/a%2Fb");
  expect(menu!.querySelector("a")?.textContent?.trim()).toBe("Open contract…");
  expect(root.querySelector("[data-test=day-add]")).toBeNull();
});

it("includes people without a contract and keeps their hours", async () => {
  const root = await grid(true);
  const row = root.querySelector("[data-person=ibra]")!;
  expect(row.querySelector(".hours")?.textContent).toBe("0 min · No contract");
  expect(row.querySelector("wt-row-actions a")?.getAttribute("href")).toBe(
    "/contracts/person/ibra",
  );
  expect(root.querySelector("[data-person=marc] .hours")?.textContent).toBe("39 h / 40 h");
});

it("hides contract actions and missing-contract text without schedule management", async () => {
  const root = await grid(false);
  expect(root.querySelector("wt-row-actions")).toBeNull();
  expect(root.textContent).not.toContain("No contract");
});

it("offers the whole booking on published weeks and dates each choice on a draft", async () => {
  const root = await grid(true);
  const links = () =>
    Array.from(root.querySelectorAll('wt-row-actions[label="Actions: Ana"] a[href*="/leave/"]'));
  expect(links().map((a) => a.textContent.trim())).toEqual(["Change sick leave…"]);
  expect(links()[0]?.getAttribute("href")).toContain("/week/2026-11-30/by/person/leave/sick");
  const el = root.host as RotaByPerson;
  el.week = {
    ...el.week,
    version: { id: "draft", status: "draft", changedSincePublished: true },
    absences: [
      ...el.week.absences,
      {
        personId: "a/b",
        id: "second",
        kind: "unpaid",
        startsOn: "2026-12-03",
        endsOn: "2026-12-04",
      },
    ],
  };
  await el.updateComplete;
  expect(links().map((a) => a.textContent.trim().replace(/\s/g, " "))).toEqual([
    "Change sick leave, 29 Nov – 1 Dec 2026…",
    "Change unpaid leave, 3 – 4 Dec 2026…",
  ]);
  expect(links()[1]?.getAttribute("href")).toContain("/leave/second");
});
