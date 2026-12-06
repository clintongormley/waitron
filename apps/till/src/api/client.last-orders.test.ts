import { describe, expect, it, vi } from "vitest";
import { TillApi } from "./client.js";

const answer = { stations: [], menus: [], dishes: [], now: "2026-12-06T14:30:00.000Z" };
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

describe("lastOrders", () => {
  it.each([
    [undefined, "/api/last-orders?zoneId=zone%20upstairs"],
    ["bill 7", "/api/last-orders?zoneId=zone%20upstairs&billId=bill%207"],
  ])("GETs the zone's last orders for bill %s, cancellably", async (billId, url) => {
    const fetchStub = vi.fn().mockResolvedValue(json(answer));
    const read = new AbortController();
    await expect(
      new TillApi("", fetchStub).lastOrders("zone upstairs", billId, { signal: read.signal }),
    ).resolves.toEqual(answer);
    expect(fetchStub).toHaveBeenCalledWith(
      url,
      expect.objectContaining({ method: "GET", credentials: "include", signal: read.signal }),
    );
  });
});
