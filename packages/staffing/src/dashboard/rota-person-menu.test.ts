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
