import { afterEach, describe, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { fill, setLocale, t } from "../i18n/t.js";
import "./join-with-dialog.js";
import type { TillJoinWithDialog } from "./join-with-dialog.js";
import type { TableState } from "../api/floor-api.js";

afterEach(cleanupWidgets);
afterEach(() => setLocale("en"));

const joinHeading = (): string =>
  fill(t("floor.join_with_title"), { table: fill(t("floor.table_title"), { table: "1" }) });

function table(id: string, over: Partial<TableState> = {}): TableState {
  return {
    id,
    label: id.slice(1),
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    signals: [],
    party: null,
    shortName: over.label ?? id.slice(1),
    ...over,
  };
}

describe.each(["light", "dark"] as const)("till-join-with-dialog a11y (%s theme)", (theme) => {
  it("has no violations listing free, clearing and seated tables", async () => {
    setLocale("es-ES");
    const { el, host } = await mountWidget<TillJoinWithDialog>(
      "till-join-with-dialog",
      {
        table: table("t1"),
        heading: joinHeading(),
        targets: [
          table("t2"),
          table("t3", { condition: "needs_clearing" }),
          table("t4", {
            state: "open-tab",
            condition: "held",
            party: {
              kitchenNote: { scope: { partyId: "P" }, note: null, revision: 0, ownerRevision: 1 },
              id: "P",
              revision: 1,
              guestCount: 2,
              state: "open",
              name: "Ana",
              displayName: "Ana",
              openingBillId: null,
              outstanding: "0.00",
              billCount: 1,
              tableIds: ["t4"],
              unsentDrafts: [],
              reminder: null,
            },
          }),
        ],
      },
      theme,
    );
    if (
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        'wt-choice-tile[data-target="t3"]',
      )?.disabled !== true
    )
      throw new Error("the scan must include the disabled tile of the table needing clearing");
    await expectNoA11yViolations(host);
  });

  it("has no violations with no other table", async () => {
    setLocale("es-ES");
    const { host } = await mountWidget<TillJoinWithDialog>(
      "till-join-with-dialog",
      { table: table("t1"), heading: joinHeading(), targets: [] },
      theme,
    );
    await expectNoA11yViolations(host);
  });
});
