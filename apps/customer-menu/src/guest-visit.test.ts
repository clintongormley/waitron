import { expect, it, onTestFinished, vi } from "vitest";
import { guestVisit, linkRefusal } from "./guest-visit.js";
import { mountCustomerMenu } from "./main.js";

it("keeps the original pass through reload, even after expiry, until a fresh scan", async () => {
  const tableCode = crypto.randomUUID();
  const url = location.href;
  history.replaceState(null, "", "/_order/t/" + tableCode + "?ignored");
  const key = "guest-visit:" + tableCode;
  const data = document.createElement("script");
  data.type = "application/json";
  data.id = "customer-menu-data";
  data.textContent = JSON.stringify({
    menu: { name: "Lunch", language: "en", languages: ["en"], members: [] },
    order: { place: "garden", label: "Garden", visit: true },
    defaultLanguage: "en",
    photos: "none",
    photoUrls: {},
  });
  let main = document.createElement("main");
  main.id = "customer-menu";
  document.body.append(data, main);
  const navigation = vi
    .spyOn(PerformanceNavigationTiming.prototype, "type", "get")
    .mockReturnValue("navigate");
  const post = vi
    .spyOn(window, "fetch")
    .mockImplementation(async () =>
      Response.json({ pass: "original.visit.pass", endsAt: "2000-01-01T00:00:00Z", table: {} }),
    );
  onTestFinished(() => {
    vi.restoreAllMocks();
    sessionStorage.removeItem(key);
    main.remove();
    data.remove();
    history.replaceState(null, "", url);
  });
  mountCustomerMenu(document);
  await expect
    .poll(() => sessionStorage.getItem(key), { timeout: 1000 })
    .toBe("original.visit.pass");
  expect(post).toHaveBeenCalledWith("/_order/api/visits", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tableCode }),
  });
  mountCustomerMenu(document);
  const reopen = () => {
    main.remove();
    main = document.createElement("main");
    main.id = "customer-menu";
    document.body.append(main);
    mountCustomerMenu(document);
  };
  navigation.mockReturnValue("reload");
  reopen();
  expect(post).toHaveBeenCalledOnce();
  expect(await guestVisit(main)).toBe("original.visit.pass");
  navigation.mockReturnValue("navigate");
  post.mockResolvedValueOnce(Response.json({ pass: "next.visit.pass" }));
  reopen();
  expect(await guestVisit(main)).toBe("next.visit.pass");
  post.mockResolvedValueOnce(new Response(null, { status: 404 }));
  reopen();
  expect(await guestVisit(main)).toBeNull();
  expect(sessionStorage.getItem(key)).toBeNull();
  navigation.mockReturnValue("reload");
  reopen();
  expect(await guestVisit(main)).toBe("original.visit.pass");
  navigation.mockReturnValue("navigate");
  post.mockRejectedValueOnce(new TypeError("Offline"));
  reopen();
  expect(await guestVisit(main)).toBeNull();
  expect(sessionStorage.getItem(key)).toBeNull();
});

it("keeps its visit on reload and starts again from the link", async () => {
  const link = "k".repeat(88) + "." + "s".repeat(43);
  const url = location.href;
  history.replaceState(null, "", "/_order/o/" + link);
  const navigation = vi
    .spyOn(PerformanceNavigationTiming.prototype, "type", "get")
    .mockReturnValue("navigate");
  const opened = (pass: string, billId: string) =>
    Response.json({ pass, table: { bill: { billId } } });
  const post = vi.spyOn(window, "fetch").mockResolvedValueOnce(opened("first.pass", "first"));
  const saved = () =>
    ["visit", "bill"].map((kind) => sessionStorage.getItem(`guest-${kind}:${link}`));
  onTestFinished(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    for (const kind of ["visit", "bill"]) sessionStorage.removeItem(`guest-${kind}:${link}`);
    history.replaceState(null, "", url);
  });
  const open = () => guestVisit(document.createElement("main"));
  expect(await open()).toBe("first.pass");
  expect(post.mock.lastCall![1]!.body).toBe(JSON.stringify({ billLink: link }));
  navigation.mockReturnValue("reload");
  expect(await open()).toBe("first.pass");
  expect(post).toHaveBeenCalledOnce();
  expect(saved()).toEqual(["first.pass", "first.pass:first"]);
  navigation.mockReturnValue("navigate");
  post.mockResolvedValueOnce(opened("second.pass", "joined"));
  expect(await open()).toBe("second.pass");
  expect(saved()).toEqual(["second.pass", "second.pass:joined"]);
  vi.stubGlobal("sessionStorage", undefined);
  for (const type of ["navigate", "reload"] as const) {
    navigation.mockReturnValue(type);
    const main = document.createElement("main");
    expect([await guestVisit(main), linkRefusal(main)]).toEqual([null, "checkFailed"]);
  }
});
