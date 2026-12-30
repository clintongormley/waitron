import { afterEach, expect, it, vi } from "vitest";
import { render } from "lit";
import { setLocale } from "@waitron/dashboard-kit";
import { headChef, seasonApi, STAFF_ROLES } from "../testing/season-staffing-fixture.js";
import { AREAS, restaurant, kitchen } from "../testing/staffing-month-fixture.js";
import { staffRoleDialog } from "./painter-parts.js";
import { blockFields } from "./staffing-block-dialog.js";

const host = document.createElement("div");
afterEach(() => host.remove());

function open(adding: boolean) {
  setLocale("en");
  document.body.append(host);
  const draft = { area: "department:dep-restaurant", ...headChef };
  const roles = [{ ...STAFF_ROLES[0]!, worksIn: [restaurant, kitchen] }];
  const addRole = vi.fn();
  const draw = () => render(blockFields(draft, adding, AREAS, roles, addRole, draw, "06:10"), host);
  draw();
  const field = (name: string) =>
    host.querySelector<HTMLElementTagNameMap["wt-combobox"]>(`wt-combobox[name="${name}"]`)!;
  const area = field("area");
  const pick = (value: string) =>
    area.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  return { area, field, pick, draft, addRole };
}

it("limits a move to departments and stations that accept the selected role", () => {
  const { area, field, pick, draft } = open(false);
  expect(host.querySelector("wt-combobox")).toBe(area);
  expect(area.value).toBe("department:dep-restaurant");
  expect(area.options.map((o) => [o.label, o.group])).toEqual([
    ["Restaurant", "Departments"],
    ["Kitchen", "Prep stations"],
  ]);
  pick("station:st-kitchen");
  expect(draft).toEqual({ ...headChef, area: "station:st-kitchen" });
  expect(field("staff-role").value).toBe("hc");
});

it("allows Add in an area without roles and clears the previous area's role", () => {
  const { area, field, pick, draft, addRole } = open(true);
  expect(area.options.map((o) => o.label)).toEqual(["Restaurant", "Bar", "Kitchen"]);
  expect(field("staff-role").options.at(-1)?.action).toBe(true);
  pick("department:dep-bar");
  expect(draft.staffRoleId).toBe("");
  expect(host.textContent).toContain("No staff roles work here.");
  host.querySelector("wt-button")!.click();
  expect(addRole).toHaveBeenCalledWith();
});

it("keeps the edited count and both quarter-hour times when changing areas", async () => {
  const { field, pick, draft } = open(false);
  const count = host.querySelector("wt-number-stepper")!;
  expect(count?.value).toBe("1");
  await count.updateComplete;
  expect(field("from").options[0]?.value).toBe("06:15");
  expect(field("to").options.at(-1)?.value).toBe("06:00");
  const change = (control: HTMLElement, value: string) =>
    control.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  change(count, "3");
  change(field("from"), "17:15");
  change(field("to"), "21:45");
  pick("station:st-kitchen");
  expect(draft).toEqual({
    ...headChef,
    area: "station:st-kitchen",
    headcount: 3,
    startsAt: "17:15",
    endsAt: "21:45",
  });
  expect([count.value, field("from").value, field("to").value]).toEqual(["3", "17:15", "21:45"]);
});

it("rejects equal, off-quarter and out-of-day times but accepts overnight staffing", () => {
  const { field } = open(false);
  const change = (name: string, value: string) =>
    field(name).dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  for (const end of ["09:00", "06:10", "08:45"]) {
    change("to", end);
    expect(field("to").error, end).toBeTruthy();
  }
  change("to", "06:00");
  expect(field("to").error).toBe("");
  change("from", "06:10");
  expect(field("from").error).toBeTruthy();
});

it("returns from Save with the new role selected only when it works in the chosen area", async () => {
  const { draft, pick } = open(true);
  pick("department:dep-bar");
  const { api } = seasonApi();
  const bar = AREAS.find(({ name }) => name === "Bar")!.area;
  render(staffRoleDialog(api, true, undefined, STAFF_ROLES, bar, vi.fn(), vi.fn(), draft), host);
  const dialog = host.querySelector("staff-role-dialog")!;
  await dialog.updateComplete;
  expect(dialog.shadowRoot!.querySelector("[data-test=save-staff-role]")!.textContent?.trim()).toBe(
    "Save",
  );
  const saved = (worksIn: (typeof bar)[]) =>
    dialog.dispatchEvent(
      new CustomEvent("staff-role-saved", {
        detail: { ...STAFF_ROLES[1], worksIn },
      }),
    );
  saved([kitchen]);
  expect(draft.staffRoleId).toBe("");
  saved([bar]);
  expect(draft).toEqual({ ...headChef, area: "department:dep-bar", staffRoleId: "sc" });
});
