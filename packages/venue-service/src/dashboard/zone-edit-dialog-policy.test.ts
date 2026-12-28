import { clickServiceChoice } from "../testing/service-settings-fixture.js";
import { afterEach, beforeEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { VenueServiceApi } from "./client.js";
import { zonesModel } from "../testing/department-zones-fixture.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";
import "./zone-edit-dialog.js";
function settingsApi(request: DashboardRequest) {
  return new VenueServiceApi(((path, method, body, options) => {
    if (path === "/management-api/venue-service/opening-hours")
      return Promise.resolve({
        businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
        clockRevision: 0,
        currentBusinessDay: "2026-10-12",
        pending: null,
        timeZone: "Europe/Madrid",
        clockReadable: true,
        dayCutover: "06:00",
        menus: [],
        departments: [],
      });
    return request(path, method, body, options);
  }) as DashboardRequest);
}
let el: HTMLElementTagNameMap["zone-edit-dialog"];
beforeEach(() => setLocale("en"));
afterEach(() => {
  el?.remove();
  setLocale("en");
});
async function mount(zone = "z2", service?: "table" | "counter") {
  el = document.createElement("zone-edit-dialog");
  const model = structuredClone(zonesModel);
  if (service) model.salePolicies.zones.find((row) => row.zoneId === zone)!.orderStart = service;
  el.model = model;
  el.zoneId = zone;
  applyTokens(el);
  document.body.append(el);
  await el.updateComplete;
  expect(el.shadowRoot).not.toBeNull();
  return el;
}
const button = (id: string) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    id === "cancel-editor" ? "wt-button[slot=cancel]" : `[data-test=${id}]`,
  )!;
const fields = () => el.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
it("only offers service for a lone counter, even with other table zones", async () => {
  setLocale("es");
  await mount("z1");
  await fields().updateComplete;
  expect(
    [...fields().shadowRoot!.querySelectorAll("wt-segmented-control")].map((c) =>
      c.getAttribute("name"),
    ),
  ).toEqual(["orderStart"]);
  const service = fields().shadowRoot!.querySelector("wt-segmented-control")!;
  expect(service.options.map((option) => option.label)).toEqual([
    VENUE_SERVICE_STRINGS.es["venue.table_service"],
    VENUE_SERVICE_STRINGS.es["venue.department_tab.service"],
  ]);
});
it("saves Pay before sending for a table zone and leaves counter zones alone", async () => {
  await mount("z1");
  expect(el.shadowRoot!.querySelector("wt-switch[name=tablePayFirst]")).toBeNull();
  el.zoneId = "z2";
  await el.updateComplete;
  const control = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
    "wt-switch[name=tablePayFirst]",
  )!;
  expect(control).not.toBeNull();
  await control.updateComplete;
  const hint = "Dishes go to the kitchen once the bill is paid.";
  expect(control.shadowRoot!.querySelector("input")!).toHaveAccessibleDescription(hint);
  expect(el.shadowRoot!.textContent).toContain(hint);
  const writes: unknown[] = [];
  el.api = settingsApi((async (_path, _method, body) => {
    writes.push(body);
  }) as DashboardRequest);
  await userEvent.click(control.shadowRoot!.querySelector("input")!);
  await el.updateComplete;
  expect(button("save-editor").disabled).toBe(false);
  button("save-editor").click();
  await expect
    .poll(() => writes)
    .toEqual([
      {
        name: "Bar",
        orderStart: "table",
        paidWhen: null,
        collectionNumber: null,
        tablePayFirst: true,
      },
    ]);
});

it.each([
  ["table", "Terrace 4", "Terrace 4 has dishes waiting for payment."],
  ["bill", null, "Bill 47 has dishes waiting for payment."],
] as const)(
  "names the %s when Pay before sending cannot be switched off",
  async (_kind, tableName, notice) => {
    await mount("z2");
    const model = structuredClone(el.model!);
    model.salePolicies.zones.find(({ zoneId }) => zoneId === "z2")!.tablePayFirst = true;
    el.model = model;
    await el.updateComplete;
    const control = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
      "wt-switch[name=tablePayFirst]",
    )!;
    await control.updateComplete;
    const input = control.shadowRoot!.querySelector("input")!;
    expect(input.checked).toBe(true);
    const writes: unknown[] = [];
    el.api = settingsApi((async (_path, method, body) => {
      if (method === "GET") return { tables: [] };
      writes.push(body);
      throw { code: "zone.table_payment_waiting", params: { tableName, orderNumber: 47 } };
    }) as DashboardRequest);
    await userEvent.click(input);
    await userEvent.click(button("save-editor"));
    const error = () => el.shadowRoot!.querySelector("wt-form-actions")!.error;
    await expect.poll(error).toBe(notice);
    expect(writes).toMatchObject([{ tablePayFirst: false }]);
    expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(true);
    expect(button("save-editor").disabled).toBe(false);
  },
);

async function change(value: Partial<import("./service-settings-fields.js").ServiceSettingsValue>) {
  fields().dispatchEvent(
    new CustomEvent("service-settings-change", {
      detail: { value: { ...fields().value, ...value } },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
}
it("shows the inherited row values, clears to null and saves the service settings once", async () => {
  await mount("z3", "counter");
  const writes: unknown[] = [];
  el.api = settingsApi((async (path, method, body) => {
    writes.push({ path, method, body });
  }) as DashboardRequest);
  expect(button("save-editor").disabled).toBe(true);
  expect(button("save-editor").variant).toBe("secondary");
  expect(
    [...el.shadowRoot!.querySelector("wt-form-actions")!.children].map((n) =>
      n.textContent!.trim(),
    ),
  ).toEqual(["Cancel", "Save"]);
  await change({
    orderStart: "counter",
    paidWhen: null,
    collectionNumber: null,
  });
  await fields().updateComplete;
  const combos = [...fields().shadowRoot!.querySelectorAll("wt-segmented-control")];
  expect(combos.map((c) => c.value)).toEqual(["counter", "", ""]);
  await Promise.all(combos.map((control) => control.updateComplete));
  expect(
    combos.map((control) =>
      control.shadowRoot!.querySelector("[data-followed]")?.textContent?.trim(),
    ),
  ).toEqual([undefined, "Paid before preparation", "Don't print"]);
  expect(button("save-editor").disabled).toBe(false);
  expect(button("save-editor").variant).toBe("primary");
  button("save-editor").click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes).toEqual([
    {
      path: "/management-api/venue-service/zones/z3/settings",
      method: "PUT",
      body: {
        name: "Same",
        orderStart: "counter",
        paidWhen: null,
        collectionNumber: null,
      },
    },
  ]);
  await expect.poll(() => button("save-editor").disabled).toBe(true);
  button("save-editor").click();
  expect(writes).toHaveLength(1);
});
it("keeps a table-only switch out of a save that changes the draft to counter service", async () => {
  await mount("z2");
  const writes: unknown[] = [];
  el.api = settingsApi((async (_path, _method, body) => {
    writes.push(body);
  }) as DashboardRequest);
  const control = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
    "wt-switch[name=tablePayFirst]",
  )!;
  await control.updateComplete;
  await userEvent.click(control.shadowRoot!.querySelector("input")!);
  expect(control.checked).toBe(true);
  await change({ orderStart: "counter" });
  expect(el.shadowRoot!.querySelector("wt-switch[name=tablePayFirst]")).toBeNull();
  button("save-editor").click();
  await expect
    .poll(() => writes)
    .toEqual([{ name: "Bar", orderStart: "counter", paidWhen: null, collectionNumber: null }]);
});

it("renders inherited Print from a refreshed department", async () => {
  await mount("z2", "counter");
  el.model!.salePolicies.departments[0]!.collectionNumber = "numbered";
  el.model = structuredClone(el.model!);
  await el.updateComplete;
  await fields().updateComplete;
  const control =
    fields().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      "[name=collectionNumber]",
    )!;
  await control.updateComplete;
  expect(control.shadowRoot!.querySelector("[data-followed]")?.textContent?.trim()).toBe("Print");
  expect(fields().shadowRoot!.querySelector("[name=receiptPrintMode]")).toBeNull();
});
it("a deleted zone is absent and has no Enable action", async () => {
  await mount("z1");
  const view = structuredClone(el.model!);
  view.zones.find((z) => z.id === "z1")!.active = false;
  const floor = view.floorZones.find((z) => z.id === "z1");
  if (floor) floor.active = false;
  el.model = view;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector('[data-zone="z1"]')).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=enable-zone]")).toBeNull();
});
it("shows a refusal beside its field and keeps retry available", async () => {
  await mount("z1");
  el.api = settingsApi((async () => {
    throw { code: "management.request_invalid", params: { field: "paidWhen" } };
  }) as DashboardRequest);
  await change({ paidWhen: "ticket_then_pay" });
  button("save-editor").click();
  await expect.poll(() => fields().errors.paidWhen).toBe("This value was not accepted.");
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  expect(button("save-editor").disabled).toBe(false);
  await change({ paidWhen: "prepay" });
  expect(fields().errors.paidWhen).toBeUndefined();
});
it("keeps a draft over a live refresh, but a pristine editor takes new values", async () => {
  await mount("z1");
  el.model!.salePolicies.zones[0]!.paidWhen = "ticket_then_pay";
  el.model = structuredClone(el.model!);
  await el.updateComplete;
  expect(fields().value.paidWhen).toBe("ticket_then_pay");
  expect(button("save-editor").disabled).toBe(true);
  await change({ paidWhen: "prepay" });
  el.model!.salePolicies.zones[0]!.paidWhen = null;
  el.model = structuredClone(el.model!);
  await el.updateComplete;
  expect(fields().value.paidWhen).toBe("prepay");
  expect(button("save-editor").disabled).toBe(false);
});
it("a refused setting focuses its native control", async () => {
  await mount("z2", "counter");
  el.api = settingsApi((async () => {
    throw { code: "management.request_invalid", params: { field: "paidWhen" } };
  }) as DashboardRequest);
  await change({ paidWhen: "ticket_then_pay" });
  button("save-editor").click();
  await expect.poll(() => fields().errors.paidWhen).toBe("This value was not accepted.");
  const combo =
    fields().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      "[name=paidWhen]",
    )!;
  await expect.poll(() => combo.shadowRoot!.activeElement?.ariaChecked).toBe("true");
});
it.each(["prepay", "ticket_then_pay", "table_tab"] as const)(
  "a department without a policy ignores retired %s and uses current default hints",
  async (mode) => {
    await mount();
    el.model!.salePolicies.departments = [];
    Object.assign(el.model!.departments[0]!, { defaultServiceMode: mode });
    el.model = structuredClone(el.model!);
    await el.updateComplete;
    expect(fields().follows).toEqual({
      paidWhen: "prepay",
      collectionNumber: "none",
    });
  },
);
it("a removed zone releases its form, while a zone with no policy starts with Table and inherited payment choices", async () => {
  await mount("z4");
  await el.updateComplete;
  expect(fields().value).toEqual({
    name: "Other",
    orderStart: "table",
    paidWhen: null,
    collectionNumber: null,
  });
  el.model = { ...el.model!, zones: [] };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("dashboard-service-settings-fields")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).toBe("");
});
it("an unshown field refusal stays at the bottom instead of marking a service field", async () => {
  await mount();
  el.api = settingsApi((async () => {
    throw { code: "management.request_invalid", params: { field: "unshown" } };
  }) as DashboardRequest);
  await change({ orderStart: "counter" });
  button("save-editor").click();
  await expect
    .poll(() => el.shadowRoot!.querySelector("wt-form-actions")!.error)
    .toBe("The change could not be saved.");
  expect(fields().errors).toEqual({});
  expect(button("save-editor").disabled).toBe(false);
});

it.each([
  ["orderStart", "table", "paidWhen", "ticket_then_pay"],
  ["paidWhen", "ticket_then_pay", "collectionNumber", "numbered"],
  ["collectionNumber", "numbered", "paidWhen", "ticket_then_pay"],
] as const)(
  "a refused %s survives a different service edit until its own value changes",
  async (refused, corrected, other, value) => {
    await mount("z2");
    el.api = settingsApi((async () => {
      throw { code: "management.request_invalid", params: { field: refused } };
    }) as DashboardRequest);
    await change({ orderStart: "counter" });
    button("save-editor").click();
    const message = "This value was not accepted.";
    await expect.poll(() => fields().errors[refused]).toBe(message);
    await fields().updateComplete;
    await chooseOption(
      fields().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
        `[name=${other}]`,
      )!,
      value,
    );
    await el.updateComplete;
    expect(fields().errors[refused]).toBe(message);
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    expect(button("save-editor").disabled).toBe(false);
    await fields().updateComplete;
    await chooseOption(
      fields().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
        `[name=${refused}]`,
      )!,
      corrected,
    );
    await el.updateComplete;
    expect(fields().errors[refused]).toBeUndefined();
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    expect(button("save-editor").disabled).toBe(refused === "orderStart");
  },
);

it.each([
  ["orderStart", "table", "counter"],
  ["paidWhen", "prepay", "ticket_then_pay"],
  ["collectionNumber", "none", "numbered"],
] as const)(
  "native %s edits during Save remain dirty against the submitted zone snapshot",
  async (kind, submitted, newer) => {
    await mount("z3");
    el.model = {
      ...el.model!,
      salePolicies: {
        ...el.model!.salePolicies,
        zones: el.model!.salePolicies.zones.map((zone) =>
          zone.zoneId === "z3"
            ? {
                ...zone,
                orderStart: "counter",
                paidWhen: null,
                collectionNumber: null,
              }
            : zone,
        ),
      },
    };
    await el.updateComplete;
    let finish!: () => void;
    const writes: unknown[] = [];
    el.api = settingsApi((async (path, method, body) => {
      writes.push({ path, method, body });
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    }) as DashboardRequest);
    const state = async () => {
      const save = button("save-editor");
      await save.updateComplete;
      return {
        variant: save.variant,
        disabled: save.disabled,
        innerDisabled: save.shadowRoot!.querySelector("button")!.disabled,
      };
    };
    await fields().updateComplete;
    const control = fields().shadowRoot!.querySelector<
      HTMLElementTagNameMap["wt-segmented-control"]
    >(`[name=${kind}]`)!;
    const pick = async (value: string) => {
      await clickServiceChoice(control, value);
      await el.updateComplete;
    };
    const quiet = { variant: "secondary", disabled: true, innerDisabled: true };
    const ready = { variant: "primary", disabled: false, innerDisabled: false };
    expect(await state()).toEqual(quiet);
    button("save-editor").dispatchEvent(new MouseEvent("click"));
    await el.updateComplete;
    expect(writes).toEqual([]);
    expect(fields().errors).toEqual({});
    await pick(submitted);
    await el.updateComplete;
    expect(await state()).toEqual(ready);
    await pick(kind === "orderStart" ? "counter" : "");
    await el.updateComplete;
    expect(await state()).toEqual(quiet);
    await pick(submitted);
    button("save-editor").click();
    try {
      await expect.poll(() => writes.length).toBe(1);
      await el.updateComplete;
      await fields().updateComplete;
      await control.updateComplete;
      expect(control.disabled).toBe(false);
      expect(control.shadowRoot!.querySelector("button")!.disabled).toBe(false);
      expect((await state()).innerDisabled).toBe(true);
      await button("cancel-editor").updateComplete;
      expect(button("cancel-editor").shadowRoot!.querySelector("button")!.disabled).toBe(true);
      button("save-editor").dispatchEvent(new MouseEvent("click"));
      await pick(newer);
      finish();
      await expect.poll(() => button("save-editor").disabled).toBe(false);
      expect(control.value).toBe(newer);
      expect(await state()).toEqual(ready);
      await pick(submitted);
      await el.updateComplete;
      expect(await state()).toEqual(quiet);
      expect(writes).toEqual([
        {
          path: "/management-api/venue-service/zones/z3/settings",
          method: "PUT",
          body: {
            name: "Same",
            orderStart: "counter",
            paidWhen: null,
            collectionNumber: null,
            [kind]: submitted,
          },
        },
      ]);
      el.api = settingsApi((async (path, method, body) => {
        writes.push({ path, method, body });
        throw { code: "connection.failed" };
      }) as DashboardRequest);
      await pick(newer);
      button("save-editor").click();
      await expect
        .poll(() => el.shadowRoot!.querySelector("wt-form-actions")!.error)
        .toBe("The change could not be saved.");
      expect(await state()).toEqual(ready);
      expect(fields().errors).toEqual({});
      expect(control.value).toBe(newer);
      expect(writes).toHaveLength(2);
      expect(writes[1]).toEqual({
        path: "/management-api/venue-service/zones/z3/settings",
        method: "PUT",
        body: {
          name: "Same",
          orderStart: "counter",
          paidWhen: null,
          collectionNumber: null,
          [kind]: newer,
        },
      });
    } finally {
      finish?.();
    }
  },
);

it.each([
  ["paidWhen", "ticket_then_pay"],
  ["collectionNumber", "numbered"],
] as const)(
  "a refused zone %s clears back to inheritance without another write",
  async (name, changed) => {
    await mount("z3", "counter");
    el.model!.salePolicies.zones[2]!.paidWhen = null;
    el.model!.salePolicies.zones[2]!.collectionNumber = null;
    el.model = structuredClone(el.model!);
    await el.updateComplete;
    const writes: unknown[] = [];
    el.api = settingsApi((async (path, method, body) => {
      writes.push({ path, method, body });
      throw new Error("offline");
    }) as DashboardRequest);
    await fields().updateComplete;
    const box = fields().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      `wt-segmented-control[name=${name}]`,
    )!;
    await chooseOption(box, changed);
    await el.updateComplete;
    button("save-editor").click();
    await expect
      .poll(() => el.shadowRoot!.querySelector("wt-form-actions")!.error)
      .toBe("The change could not be saved.");
    expect(box.value).toBe(changed);
    expect(writes).toEqual([
      {
        path: "/management-api/venue-service/zones/z3/settings",
        method: "PUT",
        body: {
          name: "Same",
          orderStart: "counter",
          paidWhen: null,
          collectionNumber: null,
          [name]: changed,
        },
      },
    ]);
    await chooseOption(box, "");
    await el.updateComplete;
    button("save-editor").click();
    await el.updateComplete;
    expect(box.value).toBe("");
    expect(box.options[0]).toMatchObject({ value: "", inherited: true });
    expect(box.shadowRoot!.querySelector("[data-followed]")).not.toBeNull();
    expect(writes).toHaveLength(1);
    expect(button("save-editor").disabled).toBe(true);
    expect(button("save-editor").variant).toBe("secondary");
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  },
);

it("explains why Pay before sending cannot be switched on with table ordering", async () => {
  await mount("z2");
  el.api = settingsApi(async () => {
    const params = { field: "tablePayFirst", reason: "tableOrdering" };
    throw { code: "management.request_invalid", params };
  });
  const control = el.shadowRoot!.querySelector("wt-switch[name=tablePayFirst]")!;
  await userEvent.click(control.shadowRoot!.querySelector("input")!);
  await userEvent.click(button("save-editor"));
  const error = () => el.shadowRoot!.querySelector("[data-field-error=tablePayFirst]");
  await expect.poll(error).not.toBeNull();
  el.style.outlineColor = "var(--wt-color-danger)";
  expect(getComputedStyle(error()!).color).toBe(getComputedStyle(el).outlineColor);
  expect(error()!.textContent).toBe("Guests can order from their phones in this zone.");
});

it("keeps the Table draft and names the online orders awaiting collection", async () => {
  await mount("z3", "counter");
  el.api = settingsApi((async (_path, method) => {
    if (method === "GET") return { tables: [] };
    throw {
      code: "zone.collection_waiting",
      params: { zoneName: "Counter", displayName: "#47 · Sam, #52 · Lee", count: 2 },
    };
  }) as DashboardRequest);
  await change({ orderStart: "table" });
  button("save-editor").click();
  await expect
    .poll(() => el.shadowRoot!.querySelector("wt-form-actions")!.error)
    .toBe("Counter has online orders that have not been collected: #47 · Sam, #52 · Lee.");
  expect(fields().value.orderStart).toBe("table");
});
