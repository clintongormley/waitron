import { expect, it } from "vitest";
import { zonesModel } from "../testing/department-zones-fixture.js";
import { departmentZones, refreshZones, zoneChanges, zoneRefusal } from "./department-zones.js";

it("keeps typed names and new rows when a saved zone is deleted, taking fresh untouched settings", () => {
  const saved = departmentZones(zonesModel, "d1");
  const draft = structuredClone(saved);
  draft.find((row) => row.id === "z1")!.name = " Patio ";
  draft.push({ name: "Outside", orderStart: "table", paidWhen: null, collectionNumber: null });
  const updated = structuredClone(zonesModel);
  updated.zones.find((row) => row.id === "z3")!.active = false;
  updated.salePolicies.zones.find((row) => row.zoneId === "z1")!.paidWhen = "ticket_then_pay";
  const fresh = departmentZones(updated, "d1");
  const rows = refreshZones(draft, saved, fresh);
  expect(rows.map((row) => row.name)).toEqual(["Bar", " Patio ", "Outside"]);
  expect(zoneChanges(rows, fresh)).toEqual([
    {
      index: 1,
      input: {
        id: "z1",
        name: "Patio",
        orderStart: "counter",
        paidWhen: "ticket_then_pay",
        collectionNumber: null,
      },
    },
    {
      index: 2,
      input: { name: "Outside", orderStart: "table", paidWhen: null, collectionNumber: null },
    },
  ]);
});

it("sends a changed Pay before sending switch even when turning it off, without resending untouched switches", () => {
  const model = structuredClone(zonesModel);
  model.salePolicies.zones.find((row) => row.zoneId === "z2")!.orderStart = "table";
  model.salePolicies.zones.find((row) => row.zoneId === "z2")!.tablePayFirst = true;
  const saved = departmentZones(model, "d1");
  const draft = structuredClone(saved);
  draft[0]!.tablePayFirst = false;
  draft[1]!.name = " Same ";
  expect(zoneChanges(draft, saved)).toEqual([
    {
      index: 0,
      input: {
        id: "z2",
        name: "Bar",
        orderStart: "table",
        paidWhen: null,
        collectionNumber: null,
        tablePayFirst: false,
      },
    },
  ]);
});

it("maps refusals from submitted positions to visible rows without claiming department errors", () => {
  const saved = departmentZones(zonesModel, "d1");
  const draft = structuredClone(saved);
  draft[1]!.orderStart = "counter";
  draft[2]!.name = "Bar";
  const changes = zoneChanges(draft, saved);
  expect(zoneRefusal(changes, { code: "zone.name_taken", params: { zoneIndex: 1 } })).toEqual({
    index: 2,
    field: "name",
    message: "A zone with this name already exists.",
  });
  expect(
    zoneRefusal(changes, {
      code: "zone.counter_has_tables",
      params: { zoneIndex: 0, field: "orderStart", zoneName: "Same" },
    }),
  ).toEqual({
    index: 1,
    field: "orderStart",
    message: "Same has tables, and Counter service needs a zone without tables.",
  });
  expect(
    zoneRefusal(changes, { code: "management.request_invalid", params: { field: "name" } }),
  ).toBeUndefined();
});

it("leaves service unselected when the saved zone has no choice", () => {
  const rows = departmentZones(zonesModel, "d1");
  expect(rows.find((row) => row.id === "z2")!.orderStart).toBeNull();
});

it("names the waiting collections at the refused change to Table", () => {
  const saved = departmentZones(zonesModel, "d1");
  const draft = structuredClone(saved);
  draft[2]!.orderStart = "table";
  expect(
    zoneRefusal(zoneChanges(draft, saved), {
      code: "zone.collection_waiting",
      params: { zoneIndex: 0, zoneName: "Terrace", displayName: "#47 · Sam, #52 · Lee", count: 2 },
    }),
  ).toEqual({
    index: 2,
    field: "orderStart",
    message: "Terrace has online orders that have not been collected: #47 · Sam, #52 · Lee.",
  });
});
