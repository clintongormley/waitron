import { afterEach, expect, it, vi } from "vitest";
import { render } from "lit";
import { setLocale } from "@waitron/dashboard-kit";
import { headChef, STAFF_ROLES } from "../testing/season-staffing-fixture.js";
import { AREAS, restaurant, kitchen } from "../testing/staffing-month-fixture.js";
import { blockFields } from "./staffing-block-dialog.js";

const host = document.createElement("div");
afterEach(() => host.remove());

function open(adding: boolean) {
  setLocale("en");
  document.body.append(host);
  const draft = { area: "department:dep-restaurant", ...headChef };
  const roles = [{ ...STAFF_ROLES[0]!, worksIn: [restaurant, kitchen] }];
  const addRole = vi.fn();
  const draw = () => render(blockFields(draft, adding, AREAS, roles, addRole, draw), host);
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
