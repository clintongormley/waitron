import { it, expect } from "vitest";
import { show, original, first, planned } from "../../test/contract-window.js";

function change(field: Element, value: string) {
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

it("keeps the difference across profiles, but updates the inherited figure and hides the card for None", async () => {
  const { root, el } = await show();
  expect(root.textContent).toContain("Rest between working days: 10 h");
  expect(root.textContent).toContain("Floor: 12 h");
  expect(root.querySelector("[data-add-rule]")!.closest("wt-card[raised]")).toBeTruthy();
  const profile = root.querySelector('[name="profile"]')!;
  change(profile, "kitchen");
  await el.updateComplete;
  expect(root.textContent).toContain("Kitchen: 11 h");
  expect(root.textContent).toContain("Rest between working days: 10 h");
  change(profile, "");
  await el.updateComplete;
  expect(root.textContent).not.toContain("Custom rules");
});
it("removes the key from the selected date, keeping earlier terms", async () => {
  const { press, save, ready, apply, request } = await show();
  await press("[data-remove-rule]");
  await save();
  await ready();
  await apply();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        terms: [first, { ...first, id: null, startsOn: "2026-01-10", differences: {} }],
      },
    ],
  });
});
it("offers only remaining rules and keeps off distinct from Remove", async () => {
  const { press, root, save, ready, apply, request, el } = await show();
  await press("[data-add-rule]");
  await ready();
  const select = root.querySelector(
    "wt-combobox[name=rule]",
  ) as HTMLElementTagNameMap["wt-combobox"];
  const inherited = select.closest("wt-modal")!.querySelector("dd")!;
  expect(inherited.textContent).toContain("9 h");
  expect(getComputedStyle(inherited).marginInlineStart).toBe("0px");
  expect(select.options.map((o) => o.value)).not.toContain("minRestMinutes");
  change(select, "maxDayMinutes");
  await el.updateComplete;
  root.querySelector("wt-switch[name=maxDayMinutes]")!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  await press("[data-rule-done]");
  expect(root.textContent).toContain("Most hours in a day: Not checked");
  await save();
  await ready();
  await apply();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [
      {
        ...original,
        terms: [
          first,
          {
            ...first,
            id: null,
            startsOn: "2026-01-10",
            differences: { minRestMinutes: 600, maxDayMinutes: null },
          },
        ],
      },
    ],
  });
});
it("opens all five split settings without a separate Check this rule", async () => {
  const { press, root, ready, el } = await show();
  await press("[data-add-rule]");
  await ready();
  change(root.querySelector("[name=rule]")!, "split");
  await el.updateComplete;
  expect([...root.querySelectorAll("wt-switch")].map((s) => s.getAttribute("name"))).toEqual([
    "allowed",
    "minPartMinutes",
    "maxPartMinutes",
    "minGapMinutes",
    "maxGapMinutes",
  ]);
});
it("changes only the corrected period", async () => {
  const { press, root, ready, save, request, el } = await show([
    { ...original, terms: [first, planned] },
  ]);
  await press("wt-menu-row");
  await ready();
  root.querySelectorAll<HTMLElement>("[data-remove-rule]")[1]!.click();
  await el.updateComplete;
  await press("[data-done]");
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/contracts/ana", "PUT", {
    revision: 1,
    contracts: [{ ...original, terms: [first, { ...planned, differences: {} }] }],
  });
});
