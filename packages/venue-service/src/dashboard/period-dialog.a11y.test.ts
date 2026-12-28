import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, describe, expect, test } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import type { PeriodDialog } from "./period-dialog.js";
import "./period-dialog.js";

afterEach(() => {
  cleanup();
  setLocale("en");
});
describe.each(["light", "dark"] as const)("Period dialog (%s)", (theme) => {
  test.each([
    "new",
    "edit",
    "invalid",
    "colour-invalid",
    "refused",
    "page-refused",
    "saving",
    "add-from-page",
    "floor-plan",
    "last-orders",
    "last-orders-open",
    "last-orders-refused",
  ])("%s", async (state) => {
    setLocale("en");
    const el = (await mountThemed("<period-dialog></period-dialog>", theme)) as PeriodDialog;
    el.page = ["add-from-page", "last-orders-open", "page-refused"].includes(state);
    el.departmentName = "Restaurant";
    el.menus = [
      { id: "lunch", name: "Lunch", active: true, includes: ["Drinks"] },
      { id: "drinks", name: "Drinks", active: true, includes: [] },
      { id: "deli", name: "Deli", active: true, includes: [] },
    ];
    if (state !== "new" && state !== "invalid" && state !== "add-from-page") {
      el.period = {
        id: "p1",
        name: "Lunch",
        colour: state === "colour-invalid" ? ("beige" as never) : "green",
        menuId: "lunch",
        staffMenuIds: ["deli"],
        floorPlanSetId: null,
      };
    }
    if (state === "floor-plan") {
      el.departmentId = "restaurant";
      el.floorPlans = [
        {
          id: "restaurant",
          sets: [
            { id: "house", name: "House", isDefault: true },
            { id: "late", name: "Late", isDefault: false },
          ],
        },
      ];
    }
    if (state.startsWith("last-orders")) {
      el.departmentId = "restaurant";
      el.watchLastOrderChoices = (_draft, apply, failed) => {
        if (state === "last-orders-refused") failed(new Error("offline"));
        else apply([{ kind: "station", stationId: "bar", name: "Bar" }]);
        return () => {};
      };
    }
    if (state === "add-from-page")
      el.departments = [
        { id: "restaurant", name: "Restaurant", colourUsers: [{ name: "Lunch", colour: "red" }] },
        { id: "bar", name: "Bar", colourUsers: [] },
      ];
    el.open = true;
    await el.updateComplete;
    if (state.startsWith("last-orders")) {
      const fold = el.shadowRoot!.querySelector("wt-disclosure")!;
      await fold.updateComplete;
      if (state === "last-orders-open") {
        fold.shadowRoot!.querySelector("button")!.click();
        await fold.updateComplete;
      }
      expect(fold.open).toBe(state !== "last-orders");
      expect(fold.hasError).toBe(state === "last-orders-refused");
    }
    if (state === "add-from-page")
      expect(el.shadowRoot!.querySelector("[name=departmentId]")).not.toBeNull();
    if (state === "floor-plan")
      expect(el.shadowRoot!.querySelector("[name=floorPlanSetId]")).not.toBeNull();
    const name = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
    if (state === "invalid") {
      name.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Dinner" } }));
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-period]")!.click();
      await el.updateComplete;
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=menuId]")!.error,
      ).toBe(EMPTY_REQUIRED);
    }
    if (state === "new" || state === "edit") {
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-colour-chooser"]>(
          "wt-colour-chooser[name=colour]",
        )!.choices,
      ).toHaveLength(16);
    }
    if (state === "colour-invalid") {
      name.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Dinner" } }));
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-period]")!.click();
      await el.updateComplete;
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-colour-chooser"]>(
          "wt-colour-chooser[name=colour]",
        )!.error,
      ).toBe("Choose a colour.");
    }
    if (state === "refused" || state === "page-refused")
      el.refusal = { code: "menu_period.name_taken" };
    if (state === "saving") {
      name.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Dinner" } }));
      el.busy = true;
    }
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-modal") === null).toBe(el.page);
    await expectNoA11yViolations(host);
  });
});
