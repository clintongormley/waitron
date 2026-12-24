import { html } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import type { WtDataTable } from "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-data-table.js";
import { cleanupWidgets, computedColour, computedLength, mountWidget } from "./test-helpers.js";
import type { StatusDot } from "./status-dot.js";
import "./status-dot.js";

afterEach(cleanupWidgets);

describe("the status dot", () => {
  it("keeps its look inside a data table's cell", async () => {
    const { el: table, host } = await mountWidget<WtDataTable>("wt-data-table", {
      ariaLabel: "Jobs",
      rows: [{}],
      columns: [
        {
          key: "status",
          label: "Status",
          cell: () => html`<dashboard-status-dot tone="danger"></dashboard-status-dot>Failed`,
        },
      ],
    });
    await table.updateComplete;
    const dot = table.shadowRoot!.querySelector<StatusDot>("dashboard-status-dot")!;
    await dot.updateComplete;
    expect(getComputedStyle(dot).backgroundColor).toBe(
      computedColour(table.shadowRoot!, "var(--wt-color-danger)"),
    );
    expect(dot.getBoundingClientRect().width).toBe(computedLength(host, "var(--wt-space-2)"));
  });
});
