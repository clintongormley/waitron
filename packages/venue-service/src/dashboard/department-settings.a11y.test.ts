import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { invalidFieldsMessage, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { cleanup, host, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { VenueServiceApi, type VenueServiceView } from "./client.js";
import "./department-settings.js";
import { selectDepartmentTab } from "../testing/department-edit-fixture.js";
const model: VenueServiceView = {
  departments: [
    {
      id: "d1",
      name: "Restaurant",
      tradingName: "Casa",
      active: true,
    },
    { id: "d2", name: "Deli", tradingName: "Shop", active: true },
    {
      id: "d3",
      name: "Closed",
      tradingName: "Closed",
      active: false,
    },
  ],
  zones: [
    {
      id: "z1",
      name: "Terrace",
      departmentId: "d1",
      departmentName: "Restaurant",
      serviceMode: "prepay",
      active: true,
    },
    {
      id: "z2",
      name: "Bar",
      departmentId: "d1",
      departmentName: "Restaurant",
      serviceMode: "table_tab",
      active: true,
    },
    {
      id: "z3",
      name: "Same",
      departmentId: "d1",
      departmentName: "Restaurant",
      serviceMode: "table_tab",
      active: true,
    },
    {
      id: "z4",
      name: "Other",
      departmentId: "d2",
      departmentName: "Deli",
      serviceMode: "prepay",
      active: true,
    },
  ],
  floorZones: [],
  readiness: [],
  salePolicies: {
    departments: [
      {
        departmentId: "d1",
        orderStart: "table",
        paidWhen: "prepay",
        collectionNumber: "none",
        printTradingName: false,
      },
    ],
    zones: [
      {
        zoneId: "z1",
        orderStart: "counter",
        paidWhen: null,
        collectionNumber: null,
        effective: {
          orderStart: "counter",
          paidWhen: "prepay",
          collectionNumber: "none",
          printTradingName: false,
        },
      },
      {
        zoneId: "z2",
        orderStart: null,
        paidWhen: null,
        collectionNumber: null,
        effective: {
          orderStart: "table",
          paidWhen: "prepay",
          collectionNumber: "none",
          printTradingName: false,
        },
      },
      {
        zoneId: "z3",
        orderStart: "table",
        paidWhen: "prepay",
        collectionNumber: "none",
        effective: {
          orderStart: "table",
          paidWhen: "prepay",
          collectionNumber: "none",
          printTradingName: false,
        },
      },
    ],
  },

  needsClearingDepartmentIds: [],
  lateSendManagerDepartmentIds: [],
  warningMinutesByDepartment: {},
  estimatedMarginByDepartment: {},
};

afterEach(() => {
  cleanup();
  setLocale("en");
});
describe.each(["light", "dark"] as const)("department-settings %s", (theme) => {
  it.each(["without-transfers", "transfers", "disabled", "refusal"])("%s", async (state) => {
    setLocale("en");
    const el = (await mountThemed(
      "<department-settings></department-settings>",
      theme,
    )) as HTMLElementTagNameMap["department-settings"];
    const view = structuredClone(model);
    if (state === "without-transfers") view.departments[1]!.active = false;
    if (state === "disabled") view.departments[0]!.active = false;
    el.model = view;
    el.departmentId = "d1";
    el.api = new VenueServiceApi((async (path, method) => {
      if (method === "GET")
        return path.endsWith("/profiles")
          ? [{ id: "p1", name: "Restaurant counter" }]
          : { departmentId: "d1", receivingProfileId: "p1", destinationDepartmentIds: ["d2"] };
      throw {
        code: "department_transfer.settings_invalid",
        params: { field: "receivingProfileId" },
      };
    }) as DashboardRequest);
    await el.updateComplete;
    expect(el.shadowRoot).not.toBeNull();
    const settings = el;
    await settings.updateComplete;
    if (state === "transfers" || state === "refusal")
      await expect
        .poll(() => settings.shadowRoot!.querySelector("[name=receivingProfileId]"))
        .not.toBeNull();
    if (state === "refusal") {
      settings.shadowRoot!.querySelector("[name=name]")!.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: "Revised" },
          bubbles: true,
          composed: true,
        }),
      );
      await settings.updateComplete;
      settings.shadowRoot!.querySelector<HTMLElement>("[data-test=save-editor]")!.click();
      await expect
        .poll(
          async () =>
            (await formMessageOf(settings.shadowRoot!.querySelector("wt-form-actions")!))
              ?.textContent,
        )
        .toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
    }
    await expectNoA11yViolations(host);
  });
  it.each(["needs-clearing-on", "needs-clearing-refusal"])("%s", async (state) => {
    setLocale("en");
    const el = (await mountThemed(
      "<department-settings></department-settings>",
      theme,
    )) as HTMLElementTagNameMap["department-settings"];
    el.model = {
      ...structuredClone(model),
      needsClearingDepartmentIds: state === "needs-clearing-on" ? ["d1"] : [],
    };
    el.departmentId = "d1";
    el.api = new VenueServiceApi((async (path, method) => {
      if (method === "GET")
        return path.endsWith("/profiles")
          ? [{ id: "p1", name: "Restaurant counter" }]
          : { departmentId: "d1", receivingProfileId: "p1", destinationDepartmentIds: ["d2"] };
      throw { code: "management.request_invalid", params: { field: "needsClearing" } };
    }) as DashboardRequest);
    await el.updateComplete;
    await expect
      .poll(() => el.shadowRoot!.querySelector("[name=receivingProfileId]"))
      .not.toBeNull();
    const shownPanel = () =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("wt-tabs > [slot]")].find((panel) =>
        panel.checkVisibility(),
      );
    if (state === "needs-clearing-on") {
      await selectDepartmentTab(el, "tables");
      expect(
        shownPanel()!.querySelector<HTMLElement & { checked: boolean }>(
          "wt-switch[name=needsClearing]",
        )!.checked,
      ).toBe(true);
    } else {
      el.shadowRoot!.querySelector("[name=name]")!.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: "Revised" },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-editor]")!.click();
      await expect
        .poll(
          () => shownPanel()?.querySelector("[data-field-error=needsClearing]")?.textContent ?? "",
        )
        .toContain("This value was not accepted");
    }
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)("department-settings late send (%s)", (theme) => {
  it.each(["late-send-off", "late-send-on"] as const)("%s", async (state) => {
    setLocale("en");
    const el = (await mountThemed(
      "<department-settings></department-settings>",
      theme,
    )) as HTMLElementTagNameMap["department-settings"];
    el.model = {
      ...structuredClone(model),
      lateSendManagerDepartmentIds: state === "late-send-on" ? ["d1"] : [],
    };
    el.departmentId = "d1";
    el.api = new VenueServiceApi((async (path) =>
      path.endsWith("/profiles")
        ? [{ id: "p1", name: "Restaurant counter" }]
        : {
            departmentId: "d1",
            receivingProfileId: "p1",
            destinationDepartmentIds: ["d2"],
          }) as DashboardRequest);
    await el.updateComplete;
    await selectDepartmentTab(el, "service");
    const control = el.shadowRoot!.querySelector<HTMLElement & { checked: boolean }>(
      "wt-switch[name=lateSendNeedsManager]",
    )!;
    expect(control.checkVisibility()).toBe(true);
    expect(control.checked).toBe(state === "late-send-on");
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)("Settings transfers bounds (%s)", (theme) => {
  it.each([
    ["en", 390],
    ["en", 1280],
    ["es", 390],
    ["es", 1280],
  ] as const)("desk, destinations and field refusal at %s/%i", async (locale, width) => {
    const old = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(width, 844);
      setLocale(locale);
      const el = (await mountThemed(
        "<department-settings></department-settings>",
        theme,
      )) as HTMLElementTagNameMap["department-settings"];
      host.style.width = "100%";
      el.model = structuredClone(model);
      el.departmentId = "d1";
      el.api = new VenueServiceApi((async (path, method) => {
        if (method === "GET")
          return path.endsWith("/profiles")
            ? [{ id: "p1", name: "Restaurant counter" }]
            : { departmentId: "d1", receivingProfileId: "p1", destinationDepartmentIds: ["d2"] };
        throw {
          code: "department_transfer.settings_invalid",
          params: { field: "receivingProfileId" },
        };
      }) as DashboardRequest);
      await el.updateComplete;
      await expect
        .poll(() => el.shadowRoot!.querySelector("[name=receivingProfileId]"))
        .not.toBeNull();
      await selectDepartmentTab(el, "transfers");
      const section = el.shadowRoot!.querySelector<HTMLElement>("[data-test=transfers-section]")!;
      const bounds = section.getBoundingClientRect();
      expect(window.innerWidth).toBe(width);
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(width);
      expect(
        section.querySelector<HTMLInputElement>("[name=transferDestination-d2]")!.checked,
      ).toBe(true);
      expect(section.querySelector("wt-combobox")!.value).toBe("p1");
      expect(section.querySelector("h3")!.textContent).toBe(
        locale === "en" ? "Tab transfers" : "Traslados de cuentas",
      );
      await expectNoA11yViolations(host);
      section.querySelector<HTMLInputElement>("[name=transferDestination-d2]")!.click();
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-editor]")!.click();
      await expect
        .poll(
          async () =>
            (await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!))?.textContent,
        )
        .toBe(invalidFieldsMessage(1, locale));
      await expectNoA11yViolations(host);
    } finally {
      await page.viewport(old[0]!, old[1]!);
    }
  });
});
describe.each(["light", "dark"] as const)("department-settings tabs (%s)", (theme) => {
  it.each(["details", "service", "tables", "transfers"] as const)("the %s tab", async (tab) => {
    setLocale("en");
    const el = (await mountThemed(
      "<department-settings></department-settings>",
      theme,
    )) as HTMLElementTagNameMap["department-settings"];
    el.model = structuredClone(model);
    el.departmentId = "d1";
    el.api = new VenueServiceApi((async (path) =>
      path.endsWith("/profiles")
        ? [{ id: "p1", name: "Restaurant counter" }]
        : {
            departmentId: "d1",
            receivingProfileId: "p1",
            destinationDepartmentIds: ["d2"],
          }) as DashboardRequest);
    await el.updateComplete;
    await expect
      .poll(() => el.shadowRoot!.querySelector("[name=receivingProfileId]"))
      .not.toBeNull();
    await selectDepartmentTab(el, tab);
    expect(el.tab).toBe(tab);
    if (tab === "tables") {
      const panel = el.shadowRoot!.querySelector("[slot=tables]")!;
      expect([...panel.querySelectorAll("wt-combobox")].map((field) => field.name)).toEqual([
        "noOrderWarnMinutes",
        "quietWarnMinutes",
      ]);
      expect(panel.querySelector("wt-switch[name=needsClearing]")).not.toBeNull();
    }
    await expectNoA11yViolations(host);
  });
});
describe.each(["light", "dark"] as const)("department-settings estimated margin (%s)", (theme) => {
  it.each(["margin-empty", "margin-filled", "margin-refused"] as const)("%s", async (state) => {
    setLocale("en");
    const el = (await mountThemed(
      "<department-settings></department-settings>",
      theme,
    )) as HTMLElementTagNameMap["department-settings"];
    el.model = {
      ...structuredClone(model),
      warningMinutesByDepartment: {},
      estimatedMarginByDepartment: state === "margin-filled" ? { d1: "30.50" } : {},
    };
    el.departmentId = "d1";
    el.api = new VenueServiceApi((async (path) =>
      path.endsWith("/profiles")
        ? [{ id: "p1", name: "Restaurant counter" }]
        : {
            departmentId: "d1",
            receivingProfileId: "p1",
            destinationDepartmentIds: ["d2"],
          }) as DashboardRequest);
    await el.updateComplete;
    const control = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
      "wt-price-input[name=estimatedMargin]",
    )!;
    await control.updateComplete;
    const input = control.shadowRoot!.querySelector("input")!;
    expect(control.checkVisibility()).toBe(true);
    expect(input.getBoundingClientRect().width).toBeGreaterThanOrEqual(
      parseFloat(getComputedStyle(input).getPropertyValue("--wt-tap-min")),
    );
    expect(
      control.shadowRoot!.querySelector("[part=unit]")?.checkVisibility({
        visibilityProperty: true,
      }),
    ).toBe(true);
    if (state === "margin-filled") {
      expect(input.value).toBe("30.5");
      expect(control.value).toBe("30.50");
    }
    if (state === "margin-refused") {
      await userEvent.fill(page.elementLocator(input), "101");
      await userEvent.tab();
      await expect.poll(() => control.error).not.toBe("");
      await expect
        .poll(
          async () =>
            (await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!))?.textContent,
        )
        .toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
    }
    await expectNoA11yViolations(host);
  });
});
