import { expect, it } from "vitest";
import * as api from "./index.js";
import type { WaitronModule } from "./module.js";
import type { ModuleTimeRecordExport } from "./record-export.js";

const select = (
  api as typeof api & {
    selectTimeRecordExport: (
      modules: readonly WaitronModule[],
    ) => ModuleTimeRecordExport | undefined;
  }
).selectTimeRecordExport;
const provider: ModuleTimeRecordExport = {
  prepare: async () => async () => ({
    title: "Record",
    locale: "en",
    audience: "standard",
    period: { start: "2026-01-01", end: "2026-02-01" },
    notes: [],
    sections: [],
  }),
};
const moduleWith = (name: string, value?: ModuleTimeRecordExport): WaitronModule => ({
  name,
  version: "0.0.0",
  tier: "toggleable",
  migrations: { name, table: name, from: name },
  ...(value === undefined ? {} : { timeRecordExport: value }),
});
it("leaves exports unavailable when no enabled module supplies them", () => {
  expect(select([moduleWith("core")])).toBeUndefined();
});
it("selects the one contributing provider without replacing it", () => {
  expect(select([moduleWith("core"), moduleWith("record", provider)])).toBe(provider);
});
it("refuses ambiguous providers rather than choosing the first", () => {
  expect(() => select([moduleWith("one", provider), moduleWith("two", provider)])).toThrowError(
    expect.objectContaining({ code: "module.config_invalid" }),
  );
});
it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "hands the provider the %s language and returns its document unchanged",
  async (locale) => {
    const regional: ModuleTimeRecordExport = {
      prepare: async (_tx, input) => async () => ({
        title: "Record",
        locale: input.locale,
        audience: input.audience,
        period: input.period,
        notes: [],
        sections: [],
      }),
    };
    const selected = select([moduleWith("regional", regional)])!;
    const format = await selected.prepare(undefined as never, {
      period: { start: "2026-01-01", end: "2026-02-01" },
      audience: "standard",
      locale,
    });
    expect((await format()).locale).toBe(locale);
  },
);
