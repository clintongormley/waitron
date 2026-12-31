import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { codeMessage, createRequest, t } from "@waitron/dashboard-kit";
import { BOOKINGS_DASHBOARD, bookingProfilePath } from "./index.js";
import type { BookingsScreen } from "./bookings-screen.js";

const containers: HTMLElement[] = [];
afterEach(() => {
  for (const c of containers.splice(0)) c.remove();
});

describe("BOOKINGS_DASHBOARD contribution", () => {
  it("keeps new and existing online booking profiles under their department", () => {
    const tab = "/venue-operations/department/bar%2Froom/view/online-booking";
    expect(bookingProfilePath("bar/room")).toBe(`${tab}/new`);
    expect(bookingProfilePath("bar/room", "new")).toBe(`${tab}/profile/new`);
    expect(bookingProfilePath("bar/room", "..")).toBe(`${tab}/profile/~..`);
  });

  it("declares the bookings screen's identity, nav placement and permission", () => {
    expect(BOOKINGS_DASHBOARD.module).toBe("bookings");
    expect(BOOKINGS_DASHBOARD.screen).toMatchObject({
      id: "bookings",
      navLabelKey: "nav.bookings",
      group: "overview",
      order: 20,
      icon: "event",
      requiresPermission: "booking.manage",
    });
  });

  it("declares its strings in both languages, including the nav label", () => {
    expect(BOOKINGS_DASHBOARD.strings.en["nav.bookings"]).toBe("Bookings");
    expect(BOOKINGS_DASHBOARD.strings.es["nav.bookings"]).toBe("Reservas");
  });

  it.each(["ca-ES", "ca-ES-valencia"])("labels the bookings navigation in %s", (locale) => {
    expect(t(BOOKINGS_DASHBOARD.screen.navLabelKey, locale)).toBe("Reserves");
  });

  it("words table.booked, which bookings declares, in both languages", () => {
    expect.soft(codeMessage("table.booked", "en")).toBe("This table has bookings.");
    expect.soft(codeMessage("table.booked", "es")).toBe("Esta mesa tiene reservas.");
  });

  it("create() renders a screen wired to the context request (it loads through it on connect)", async () => {
    // The rendered screen calls listBookings + listTables on connect — reaching the injected fetch is
    // proof create() handed it a BookingApi built on the module context's request.
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [],
      text: async () => "[]",
    } as Response);
    const handle = BOOKINGS_DASHBOARD.create({
      request: createRequest({ fetchImpl: fetchImpl as unknown as typeof fetch }),
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    containers.push(container);
    render(handle.render(), container);
    const screen = container.querySelector<BookingsScreen>("dashboard-bookings-screen")!;
    await screen.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/tables",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it.each([
    [["booking.manage", "venue.configure"], true],
    [["booking.manage"], false],
  ])(
    "offers the address search to the company fields only with venue.configure (%j)",
    async (permissions, offered) => {
      const request = vi.fn().mockResolvedValue([]);
      const handle = BOOKINGS_DASHBOARD.create({
        request,
        permissionContinuation: {
          snapshot: () => ({ accountGeneration: 1, authenticated: true, permissions }),
          subscribe: () => () => {},
          signIn: async () => "stopped",
          takeHandOver: () => undefined,
        },
      });
      const container = document.createElement("div");
      document.body.appendChild(container);
      containers.push(container);
      render(handle.render(), container);
      const screen = container.querySelector<BookingsScreen>("dashboard-bookings-screen")!;
      await screen.updateComplete;
      expect(screen.permissionContinuation?.snapshot().permissions).toBe(permissions);
      expect(screen.lookupAddress !== undefined).toBe(offered);
      if (offered) {
        await screen.lookupAddress!({ kind: "available" }, new AbortController().signal);
        expect(request).toHaveBeenCalledWith("/management-api/address-lookup", "POST", {
          kind: "available",
        });
      }
    },
  );
});
