import { expect, it } from "vitest";
import { seated } from "../../test/party-app-fixture.js";
import { toCorrect } from "../../test/table-warning.js";
import { tableStates } from "./table-precedence.js";
import { TableBillNavigation, type TableBillNavigationHost } from "./till-table-bill-navigation.js";
import type { TillTableOpening } from "./till-table-opening.js";

it("tells the floor who is signed in, so a colleague's reopened bill waits its minute", () => {
  const reopenedAt = "2026-12-24T20:00:00.000Z";
  const host = {
    formFactor: () => "till",
    sessionPersonId: () => "p-sam",
  } as Partial<TableBillNavigationHost> as TableBillNavigationHost;
  const [table] = new TableBillNavigation(host, {} as TillTableOpening).floorTables([
    seated({ signals: [toCorrect({ reopenedAt })] }),
  ]);
  expect(tableStates(table!, Date.parse(reopenedAt) + 59_999)).not.toContain("to-correct");
  expect(tableStates(table!, Date.parse(reopenedAt) + 60_000)).toContain("to-correct");
});
