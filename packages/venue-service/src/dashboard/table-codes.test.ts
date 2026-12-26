import { createRequest, setLocale } from "@waitron/dashboard-kit";
import { expect, it, vi } from "vitest";
import { VenueServiceApi, type TableCodeSheet } from "./client.js";
import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import { printTableCodes, tableLabels } from "./table-codes-print.js";

it("saves only the chosen area's mode and requests its sheet separately from replacing the codes of some tables", async () => {
  const areas = [{ id: "room", name: "Dining room", mode: "off", tablePayFirst: false }];
  const sheet = {
    venueName: "Garden",
    note: "Order from your phone",
    origin: "https://garden.example",
    tables: [{ id: "table-door", label: "Door", code: "D3" }],
  };
  const printers = [{ id: "p-bar", name: "Bar", paperWidth: "80mm" }];
  const empty = () => new Response(null, { status: 204 });
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(areas))
    .mockResolvedValueOnce(empty())
    .mockResolvedValueOnce(Response.json(sheet))
    .mockResolvedValueOnce(empty())
    .mockResolvedValueOnce(Response.json(printers))
    .mockResolvedValueOnce(Response.json({ queued: 2 }, { status: 202 }));
  const api = new VenueServiceApi(createRequest({ fetchImpl }));
  expect(await api.tableOrderingAreas()).toEqual(areas);
  await api.saveTableOrdering("room", "once_seated");
  expect(await api.tableCodeSheet("room")).toEqual(sheet);
  await api.replaceTableCodes(["table-door", "table-2"]);
  expect(await api.tableCodePrinters()).toEqual(printers);
  expect(await api.printTableCodesOn("p-bar", ["table-2", "table-door"])).toEqual({ queued: 2 });
  expect(
    fetchImpl.mock.calls.map(([url, options]) => [url, options?.method, options?.body]),
  ).toEqual([
    ["/management-api/venue-service/table-ordering", "GET", undefined],
    ["/management-api/venue-service/table-ordering/room", "PUT", '{"mode":"once_seated"}'],
    ["/management-api/zones/room/table-codes", "POST", undefined],
    ["/management-api/table-codes/replace", "POST", '{"tables":["table-door","table-2"]}'],
    ["/management-api/table-codes/printers", "GET", undefined],
    [
      "/management-api/table-codes/print",
      "POST",
      '{"printerId":"p-bar","tables":["table-2","table-door"]}',
    ],
  ]);
});

it("pairs each table with its own public order link and leaves a missing address unprintable", async () => {
  setLocale("en");
  const tables = [
    { id: "t10", label: "Table 10", code: "A7" },
    { id: "t2", label: "Table 2", code: "D3" },
  ];
  expect(await tableLabels({ origin: null, tables })).toEqual([]);
  const labels = await tableLabels({
    venueName: "Garden",
    note: "The words the box sent",
    origin: "https://garden.example",
    tables,
  });
  expect(labels).toEqual([
    {
      name: "Garden",
      code: "Table 2",
      note: "The words the box sent",
      qr: await qrPngDataUrl("https://garden.example/_order/t/D3", 512),
    },
    {
      name: "Garden",
      code: "Table 10",
      note: "The words the box sent",
      qr: await qrPngDataUrl("https://garden.example/_order/t/A7", 512),
    },
  ]);
});

it("prints the selected area's current codes each time", async () => {
  setLocale("en");
  const origin = "https://garden.example";
  const sheet = (code: string) =>
    Response.json({
      venueName: "Garden",
      note: "Order from your phone",
      origin,
      tables: [{ label: "Door", code }],
    });
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(sheet("D3"))
    .mockResolvedValueOnce(sheet("B9"));
  const api = new VenueServiceApi(createRequest({ fetchImpl }));
  const images: string[] = [];
  const print = (view: Window) => {
    images.push(view.document.querySelector("section img")!.getAttribute("src")!);
    view.dispatchEvent(new Event("afterprint"));
  };
  for (const code of ["D3", "B9"]) {
    expect(await printTableCodes(api, [{ zoneId: "garden" }], print)).toBe("printed");
    const qr = await qrPngDataUrl(origin + "/_order/t/" + code, 512);
    await vi.waitFor(() => expect(images.at(-1)).toBe(qr));
  }
  expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual(
    Array(2).fill("/management-api/zones/garden/table-codes"),
  );
});

const sheetOf = (...tables: { label: string; code: string }[]) => ({
  venueName: "Garden",
  note: "Order from your phone",
  origin: "https://garden.example",
  tables: tables.map((table) => ({ id: `id of ${table.label}`, ...table })),
});

function sheetsApi(sheets: Record<string, TableCodeSheet | Error>) {
  return {
    tableCodeSheet: async (id: string) => {
      const sheet = sheets[id]!;
      if (sheet instanceof Error) throw sheet;
      return sheet;
    },
  };
}

const twoZones = [{ zoneId: "room" }, { zoneId: "deck" }];
const roomSheet = sheetOf({ label: "Table 10", code: "A7" }, { label: "Table 2", code: "D3" });

it("prints two zones as one sheet, in number order", async () => {
  setLocale("en");
  const api = sheetsApi({
    room: roomSheet,
    deck: sheetOf(
      { label: "Table 3", code: "B9" },
      { label: "Table 1", code: "C4" },
      { label: "Table 20", code: "E5" },
    ),
  });
  const printed: (string | null)[][] = [];
  const print = (view: Window) => {
    printed.push(
      [...view.document.querySelectorAll("section p:nth-of-type(2)")].map((p) => p.textContent),
    );
    view.dispatchEvent(new Event("afterprint"));
  };
  expect(await printTableCodes(api, twoZones, print)).toBe("printed");
  await vi.waitFor(() =>
    expect(printed).toEqual([["Table 1", "Table 2", "Table 3", "Table 10", "Table 20"]]),
  );
  const named = [{ zoneId: "room" }, { zoneId: "deck", tables: ["Table 3", "Table 99"] }];
  expect(await printTableCodes(api, named, print)).toBe("printed");
  await vi.waitFor(() => expect(printed[1]).toEqual(["Table 2", "Table 3", "Table 10"]));
  expect(printed).toHaveLength(2);
});

it("prints nothing when the second of two zones fails", async () => {
  const failure = new Error("offline");
  const api = sheetsApi({ room: roomSheet, deck: failure });
  await expect(printTableCodes(api, twoZones)).rejects.toBe(failure);
  expect(document.querySelector("iframe")).toBeNull();
});

it("prints nothing when one zone has no address", async () => {
  const api = sheetsApi({ room: roomSheet, deck: { origin: null, tables: [] } });
  expect(await printTableCodes(api, twoZones, () => {})).toBe("no_address");
  expect(document.querySelector("iframe")).toBeNull();
});

it("never calls the printer with no labels", async () => {
  const api = sheetsApi({ room: roomSheet, deck: sheetOf() });
  for (const zones of [[{ zoneId: "deck" }], [{ zoneId: "room", tables: ["Table 99"] }]]) {
    expect(await printTableCodes(api, zones, () => {})).toBe("no_tables");
    expect(document.querySelector("iframe")).toBeNull();
  }
});
