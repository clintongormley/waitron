import { describe, expect, it } from "vitest";
import { createRequest, LiveData } from "@waitron/dashboard-kit";
import { WORKFORCE_DASHBOARD } from "./index.js";
describe("workforce correction contribution", () => {
  it("adds manager Hours with correction authority in Team", () => {
    const hours = WORKFORCE_DASHBOARD;
    expect(hours.screen).toEqual({
      id: "hours",
      navLabelKey: "nav.hours",
      group: "team",
      order: 30,
      requiresPermission: "workforce.correct",
    });
    expect(WORKFORCE_DASHBOARD.strings.en["nav.hours"]).toBe("Hours");
    expect(WORKFORCE_DASHBOARD.strings.es["nav.hours"]).toBe("Horas");
    expect(hours.module).toBe("workforce");
  });
  it("binds the injected request and shared live cache without making a request while constructing", () => {
    const value = WORKFORCE_DASHBOARD;
    const requests: RequestInit[] = [];
    const request = createRequest({
      fetchImpl: async (_path, init) => {
        requests.push(init);
        return new Response("");
      },
    });
    const liveData = new LiveData();
    const handle = value.create({ request, liveData });
    const rendered = handle.render();
    expect(rendered.strings.join("")).toContain("<dashboard-attendance-corrections-screen");
    expect(rendered.values.slice(-2)).toEqual([request, liveData]);
    expect(requests).toEqual([]);
  });
  it("keeps the request binding when no shared cache was supplied", () => {
    const value = WORKFORCE_DASHBOARD;
    const request = createRequest({ fetchImpl: async () => new Response("") });
    expect(value.create({ request }).render().values.slice(-2)).toEqual([request, undefined]);
  });
});
