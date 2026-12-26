import { expect, it } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import { defineSettingsDocument } from "@waitron/db";
import type { BoxTransferContext, WaitronModule } from "@waitron/module";
import { boxScope } from "./go-live-scope.js";

const context: BoxTransferContext = {
  today: "2026-12-26",
  sessionId: "0000000a-0000-4000-8000-000000000000",
  sameTaxpayer: true,
};
const document = (module: string, transfers: boolean | readonly string[]) =>
  defineSettingsDocument<object>({
    module,
    version: 1,
    defaults: () => ({}),
    parse: (doc) => ({ ok: true, doc: doc as object }),
    transfers,
  });
const [held, whole, loose, untouched] = [
  document("held", ["name"]),
  document("whole", false),
  document("loose", false),
  document("untouched", true),
];
const base = ALL_MODULES.find(({ name }) => name === "fiscal-none")!;
const module: WaitronModule = {
  ...base,
  name: "carried",
  settings: [held, whole, untouched],
  configurationTransfer: {
    kind: "tables",
    tables: [
      { name: "zz_people", omit: ["pin", "zone_id", "seen_at"], references: ["role_id"] },
      { name: "zz_zones", onlyWhere: "active" },
    ],
  },
  boxTransfer: {
    tables: [
      { name: "zz_sessions", onlyWhere: ({ sessionId }) => `id = '${sessionId}'` },
      { name: "zz_leave", onlyWhere: "open" },
    ],
    columns: {
      zz_people: {
        columns: ["pin", "zone_id"],
        references: ["zone_id"],
        clears: { zone_id: ["zone_id"] },
      },
    },
  },
};
const boxOnly: WaitronModule = {
  ...base,
  name: "box-only",
  configurationTransfer: { kind: "none" },
  boxTransfer: { tables: [{ name: "zz_agents" }] },
};

it("joins a module's box list to its file list", () => {
  const joined = boxScope(
    [module, boxOnly, base],
    [
      { definition: held, fields: ["name", "from"] },
      { definition: whole, fields: true },
      { definition: loose, fields: ["places"] },
    ],
    context,
  );

  expect(joined.map(({ name }) => name)).toEqual(["carried", "box-only", base.name]);
  expect(joined[0]!.configurationTransfer).toEqual({
    kind: "tables",
    tables: [
      {
        name: "zz_people",
        omit: ["seen_at"],
        references: ["role_id", "zone_id"],
        jsonReferences: [],
        clears: { zone_id: ["zone_id"] },
      },
      { name: "zz_zones", onlyWhere: "active" },
      { name: "zz_sessions", onlyWhere: `id = '${context.sessionId}'` },
      { name: "zz_leave", onlyWhere: "open" },
    ],
  });
  expect(joined[1]!.configurationTransfer).toEqual({
    kind: "tables",
    tables: [{ name: "zz_agents" }],
  });
  expect(joined[2]!.configurationTransfer).toEqual(base.configurationTransfer);
  expect(
    Object.fromEntries(
      joined.flatMap(({ settings }) => settings ?? []).map((doc) => [doc.module, doc.transfers]),
    ),
  ).toEqual({ untouched: true, held: ["name", "from"], whole: true, loose: ["places"] });
});

it.each([
  ["a column the file carries", { zz_people: { columns: ["name"] } }, "zz_people.name"],
  ["a table the file does not carry", { zz_agents: { columns: ["token"] } }, "zz_agents.token"],
])("refuses a box column its table does not leave out of the file: %s", (_, columns, field) => {
  expect(() => boxScope([{ ...module, boxTransfer: { columns } }], [], context)).toThrow(
    expect.objectContaining({ code: "setup.request_invalid", params: { field } }),
  );
});

it.each([
  ["today", "2026-02-30"],
  ["today", "2026-12-26' or '1"],
  ["sessionId", "x' or '1"],
])("refuses a date or a session id that is not one: %s %s", (field, value) => {
  expect(() => boxScope([module], [], { ...context, [field]: value })).toThrow(
    expect.objectContaining({ code: "setup.request_invalid", params: { field } }),
  );
});

it("leaves the modules it was given unchanged", () => {
  const before = structuredClone(module.configurationTransfer);
  boxScope([module], [{ definition: held, fields: ["from"] }], context);
  expect(module.configurationTransfer).toEqual(before);
  expect(module.settings).toEqual([held, whole, untouched]);
  expect(held.transfers).toEqual(["name"]);
});
