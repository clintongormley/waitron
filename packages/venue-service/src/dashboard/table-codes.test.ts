import { createRequest, setLocale } from "@waitron/dashboard-kit";
import { expect, it, vi } from "vitest";
import { t } from "./strings.js";
import { VenueServiceApi } from "./client.js";
import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import { printTableCodes, tableLabels } from "./table-codes-print.js";

it("saves only the chosen area's mode and requests its sheet separately from replacing all codes", async () => {
  const areas = [{ id: "room", name: "Dining room", mode: "off", tablePayFirst: false }];
  const sheet = {
    venueName: "Garden",
    language: "en",
    origin: "https://garden.example",
    tables: [{ label: "Door", code: "D3" }],
  };
  const empty = () => new Response(null, { status: 204 });
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(areas))
    .mockResolvedValueOnce(empty())
    .mockResolvedValueOnce(Response.json(sheet))
    .mockResolvedValueOnce(empty());
  const api = new VenueServiceApi(createRequest({ fetchImpl }));
  expect(await api.tableOrderingAreas()).toEqual(areas);
  await api.saveTableOrdering("room", "once_seated");
  expect(await api.tableCodeSheet("room")).toEqual(sheet);
  await api.replaceTableCodes();
  expect(
    fetchImpl.mock.calls.map(([url, options]) => [url, options?.method, options?.body]),
  ).toEqual([
    ["/management-api/venue-service/table-ordering", "GET", undefined],
    ["/management-api/venue-service/table-ordering/room", "PUT", '{"mode":"once_seated"}'],
    ["/management-api/zones/room/table-codes", "POST", undefined],
    ["/management-api/table-codes/replace", "POST", undefined],
  ]);
});

it("pairs each table with its own public order link and leaves a missing address unprintable", async () => {
  setLocale("en");
  const tables = [
    { label: "Table 10", code: "A7" },
    { label: "Table 2", code: "D3" },
  ];
  expect(await tableLabels({ origin: null, tables })).toEqual([]);
  const labels = await tableLabels({
    venueName: "Garden",
    language: "gl",
    origin: "https://garden.example",
    tables,
  });
  expect(labels).toEqual([
    {
      name: "Garden",
      code: "Table 2",
      note: t("table_codes.order", "gl-ES"),
      qr: await qrPngDataUrl("https://garden.example/_order/t/D3", 512),
    },
    {
      name: "Garden",
      code: "Table 10",
      note: t("table_codes.order", "gl-ES"),
      qr: await qrPngDataUrl("https://garden.example/_order/t/A7", 512),
    },
  ]);
});

it("prints the selected area's current codes each time and skips empty sheets", async () => {
  setLocale("en");
  const origin = "https://garden.example";
  const sheet = (code: string) =>
    Response.json({
      venueName: "Garden",
      language: "en",
      origin,
      tables: [{ label: "Door", code }],
    });
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(sheet("D3"))
    .mockResolvedValueOnce(sheet("B9"))
    .mockResolvedValueOnce(
      Response.json({ venueName: "Garden", language: "en", origin, tables: [] }),
    );
  const api = new VenueServiceApi(createRequest({ fetchImpl }));
  const images: string[] = [];
  const print = (view: Window) => {
    images.push(view.document.querySelector("section img")!.getAttribute("src")!);
    view.dispatchEvent(new Event("afterprint"));
  };
  for (const code of ["D3", "B9"]) {
    expect(await printTableCodes(api, "garden", print)).toBe(true);
    const qr = await qrPngDataUrl(origin + "/_order/t/" + code, 512);
    await vi.waitFor(() => expect(images.at(-1)).toBe(qr));
  }
  expect(await printTableCodes(api, "garden", print)).toBe("There are no tables in this area.");
  expect(document.querySelector("iframe")).toBeNull();
  expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual(
    Array(3).fill("/management-api/zones/garden/table-codes"),
  );
});
