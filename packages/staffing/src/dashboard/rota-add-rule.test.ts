import { expect, it, onTestFinished, vi } from "vitest";
import { LiveData, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { rotaWeek, workRules } from "../testing/rota-fixture.js";
import { StaffingApi } from "./client.js";
import { RotaView } from "./rota-view.js";
import type { RosterBreach } from "@waitron/workforce/roster-validation";

const week = "2027-01-11";
const limit = {
  kind: "cannot" as const,
  weekdays: [2],
  startsAt: null,
  endsAt: null,
  fromDate: week,
  untilDate: "2027-01-17",
};
async function open(person = "ana", refuse = false, phone = false) {
  setLocale("en");
  const live = new LiveData();
  const { clock, ...rules } = workRules(null, {});
  if (phone)
    Object.assign(clock, {
      dayCutover: "04:00",
      cutoverChanges: [{ effectiveBusinessDay: "2020-01-01", dayCutover: "06:00" }],
    });
  const breaches: RosterBreach[] = [];
  const posts: unknown[] = [];
  const request = async (url: string, method: string, body: unknown) => {
    if (url.includes("/rota?"))
      return {
        ...rotaWeek(week),
        version: { id: "pub", status: "published", changedSincePublished: false },
      };
    if (url.includes("/roster/breaches?")) return { clock, rules, breaches: [...breaches] };
    if (url.includes("/roster/time-off?")) return [];
    posts.push([url, method, body]);
    if (refuse) throw Error("offline");
    return { revision: 1, limit: { ...limit, id: "one", personId: person } };
  };
  const frame = document.createElement("div");
  frame.style.width = phone ? "390px" : "1280px";
  document.body.append(frame);
  applyTokens(frame);
  onTestFinished(() => frame.remove());
  const el = new RotaView();
  el.api = new StaffingApi(request as DashboardRequest, live);
  el.week = week;
  el.layout = "person";
  el.params = { area: "everyone" };
  el.canWrite = true;
  el.open = () => undefined;
  frame.append(el);
  const grid = () =>
    el.shadowRoot?.querySelector(phone ? "rota-day" : "rota-by-person")?.shadowRoot;
  const row = () => grid()?.querySelector("[data-person=" + person + "]");
  await vi.waitFor(() => expect(row()?.querySelector("wt-row-actions")).toBeTruthy());
  const action = row()!.querySelector<HTMLButtonElement>("wt-row-actions a + button");
  expect(action?.textContent?.trim()).toBe("Add rule for this week…");
  const menu = row()!.querySelector("wt-row-actions")!.shadowRoot!;
  const trigger = menu.querySelector("button")!;
  trigger.focus();
  trigger.click();
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
  action!.click();
  const dialog = () => el.shadowRoot?.querySelector("rota-add-rule")?.shadowRoot;
  await vi.waitFor(() => expect(dialog()?.querySelector("wt-modal")).toBeTruthy());
  const root = dialog()!;
  const field = (name: string) =>
    root.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=" + name + "]")!;
  const save = () => root.querySelector<HTMLElement>("[data-rule-done]")!.click();
  const button = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-rule-done]")!;
  if (phone) {
    expect(button.disabled).toBe(true);
    expect(button.variant).toBe("secondary");
  }
  root.querySelectorAll<HTMLButtonElement>(".toggle-pill")[1]!.click();
  await vi.waitFor(() => expect(root.querySelector("[aria-pressed=true]")).toBeTruthy());
  if (phone) expect(button.disabled).toBe(false);
  return { el, root, field, save, posts, dialog, live, breaches, row, menu, trigger };
}

it("saves once for the displayed published week and shows Tuesday's live warning", async () => {
  const { root, field, save, posts, dialog, live, breaches, row, menu, trigger } = await open();
  expect(root.querySelector("wt-modal")!.description).toBe("Ana");
  expect(root.querySelector("wt-modal")!.descriptionSubtitle).toBe(true);
  expect(root.querySelector("wt-combobox")!.options.map((o) => o.value)).toEqual([
    "cannot",
    "works_only",
    "prefers_not",
    "prefers",
  ]);
  expect(field("fromDate").value).toBe("2027-01-11");
  expect(field("untilDate").value).toBe("2027-01-17");
  expect(root.querySelector("[data-rule-done]")!.textContent?.trim()).toBe("Save");
  save();
  save();
  await vi.waitFor(() => expect(dialog()).toBeUndefined());
  expect(posts).toEqual([["/management-api/contracts/ana/limits", "POST", limit]]);
  await vi.waitFor(() => expect(menu.activeElement).toBe(trigger));
  breaches.push({
    kind: "limit",
    source: { kind: "limit" },
    personId: "ana",
    shiftId: "filled",
    businessDay: "2027-01-12",
    preference: false,
    limits: [{ ...limit, personId: "ana", id: "one" }],
  });
  live.invalidate([{ type: "person_limits" }]);
  await vi.waitFor(() => expect(row()?.textContent).toContain("Cannot work"));
});
it("keeps the typed time and shows a refusal", async () => {
  const { root, field, save, posts } = await open("ana", true);
  root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await vi.waitFor(() => expect(field("startsAt")).toBeTruthy());
  for (const [key, value] of [
    ["startsAt", "19:00"],
    ["endsAt", "23:00"],
  ] as const) {
    field(key).dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await vi.waitFor(() => expect(field(key).value).toBe(value));
  }
  save();
  await vi.waitFor(() => expect(root.querySelector("wt-form-actions")!.error).toBeTruthy());
  expect(posts).toHaveLength(1);
  expect(field("startsAt").value).toBe("19:00");
});
it("adds just the limit for someone without a contract", async () => {
  const { save, posts, dialog, row } = await open("ibra");
  save();
  await vi.waitFor(() => expect(dialog()).toBeUndefined());
  expect(posts).toEqual([["/management-api/contracts/ibra/limits", "POST", limit]]);
  expect(row()?.textContent).toContain("No contract");
});

it("dismisses the previous week's rule when navigation changes the week", async () => {
  const { el, dialog } = await open();
  el.week = "2027-01-18";
  await el.updateComplete;
  await vi.waitFor(() => expect(dialog()).toBeUndefined());
});

it("checks the business day before saving from the phone menu", async () => {
  const { root, save, posts, dialog, field, el } = await open("ana", false, true);
  root.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await vi.waitFor(() => expect(field("startsAt")).toBeTruthy());
  const change = async (key: string, value: string) => {
    field(key).dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await vi.waitFor(() => expect(field(key).value).toBe(value));
  };
  await change("startsAt", "22:00");
  await change("endsAt", "08:00");
  save();
  await el.updateComplete;
  await vi.waitFor(() => expect(field("endsAt").error).toContain("06:00"));
  expect(posts).toHaveLength(0);
  await change("endsAt", "05:45");
  await change("fromDate", "2020-01-06");
  await change("untilDate", "2020-01-12");
  save();
  await vi.waitFor(() => expect(dialog()).toBeUndefined());
  expect(posts).toEqual([
    [
      "/management-api/contracts/ana/limits",
      "POST",
      {
        ...limit,
        startsAt: "22:00",
        endsAt: "05:45",
        fromDate: "2020-01-06",
        untilDate: "2020-01-12",
      },
    ],
  ]);
});
