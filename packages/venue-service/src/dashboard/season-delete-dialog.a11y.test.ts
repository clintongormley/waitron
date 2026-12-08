import { afterEach, describe, expect, test } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { painterModel } from "../testing/season-painter-fixture.js";
import "./season-delete-dialog.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("Delete season (%s)", (theme) => {
  test.each(["loading", "loaded", "failed"])("%s", async (state) => {
    setLocale("en");
    const container = await mountThemed("<div></div>", theme);
    const el = document.createElement("season-delete-dialog");
    const model = painterModel();
    el.seasons = model.seasons;
    el.season = { ...model.seasons.find(({ id }) => id === "spring")!, lastDay: "11-30" };
    el.api = {
      readOpeningHours: async () => model,
      readSeasonDeleteImpact: async () => {
        if (state === "loading") return new Promise(() => {});
        if (state === "failed") throw new Error("offline");
        return { departments: [{ id: "d1", name: "Restaurant" }] };
      },
      saveSeasons: async () => [...model.seasons],
    };
    container.append(el);
    await el.updateComplete;
    const shared = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    await shared.updateComplete;
    const modal = shared.shadowRoot!.querySelector("wt-modal")!;
    await modal.updateComplete;
    expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    await expectNoA11yViolations(host);
  });
});
