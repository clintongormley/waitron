import { expect, it } from "vitest";
import { correctionRoutes } from "./kitchen-ticket-plan.js";

it("heads each printer's correction with its own bills in number order and each table once", () => {
  const printer = { paperWidth: "80mm", resolution: "180dpi" } as const;
  const header = { partyId: "party", partyName: null, takeAway: false };
  const routes = correctionRoutes(
    new Map([
      ["hot", [{ orderId: "a" }, { orderId: "c" }]],
      ["cold", [{ orderId: "a" }, { orderId: "b" }]],
    ]),
    new Map([
      ["hot", { name: "Hot" }],
      ["cold", { name: "Cold" }],
    ]),
    [
      { ...printer, stationId: "hot", printerId: "both" },
      { ...printer, stationId: "cold", printerId: "both" },
      { ...printer, stationId: "cold", printerId: "salads" },
    ],
    new Map([
      ["a", { ...header, orderNumber: "10", tableLabel: "Patio" }],
      ["b", { ...header, orderNumber: "2", tableLabel: "Patio" }],
      ["c", { ...header, orderNumber: "11", tableLabel: "Bar" }],
    ]),
  );
  expect(routes).toMatchObject([
    {
      printers: [{ printerId: "both" }],
      stationIds: ["cold", "hot"],
      orderNumbers: ["2", "10", "11"],
      tableLabel: "Patio · Bar",
    },
    {
      printers: [{ printerId: "salads" }],
      stationIds: ["cold"],
      orderNumbers: ["2", "10"],
      tableLabel: "Patio",
    },
  ]);
});
