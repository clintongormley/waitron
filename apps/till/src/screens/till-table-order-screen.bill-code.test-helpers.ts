import { page } from "vitest/browser";
import { zone } from "../../test/party-app-fixture.js";
import { stalledRead } from "../../test/stalled-read.js";
import { TillApi } from "../api/client.js";
import type { TabLine } from "../api/kitchen-api.js";
import {
  openTableMenu,
  partyBill,
  switcherParty,
} from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { mount, resized } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

export const guestLink = (billId: string) => `https://guest.example/_order/o/${billId}.signed`;
export const codeRow = page.getByRole("button", { name: "Show QR code" });
export const codeSheet = page.getByRole("dialog", { name: "Show QR code" });
export const failedLine = page.getByText("Request unsuccessful, please try again.");
export const tryAgain = page.getByRole("button", { name: "Try again" });

const dish: TabLine = {
  customerName: "Beer",
  changesAfterSending: null,
  id: "line-1",
  name: "Beer",
  lineNo: 1,
  productId: "beer",
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "3.00",
  stationId: null,
  movable: false,
  groupId: null,
  servedAt: null,
  courseId: null,
  sentAt: "2026-12-13T20:00:00.000Z",
  firedAt: null,
  state: null,
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
};

export type Answer = "link" | "refused" | "silent";

/** A box that answers link requests with `answers` in turn, then the link, and nothing else. */
export function box(...answers: Answer[]) {
  const asked: { path: string; signal?: AbortSignal | null }[] = [];
  const api = new TillApi("", async (path, init) => {
    if (!String(path).endsWith("/link")) return stalledRead(init?.signal);
    asked.push({ path: `${init?.method} ${String(path)}`, signal: init?.signal });
    const answer = answers.shift() ?? "link";
    if (answer === "silent") return stalledRead(init?.signal);
    if (answer === "refused")
      return Response.json(
        { error: { code: "management.request_invalid", params: { field: "billId" } } },
        { status: 400 },
      );
    return Response.json({ url: guestLink(String(path).split("/").at(-2)!) });
  });
  return { api, asked };
}

export const twoBills = () => [partyBill("wo-1", 1, "38.50"), partyBill("wo-2", 2, "3.00")];

export async function billScreen(
  over: Partial<TillTableOrderScreen> = {},
  theme?: "light" | "dark",
) {
  const { el, host } = await mount({
    api: box().api,
    party: switcherParty,
    bills: twoBills(),
    orderId: "wo-2",
    lines: [dish],
    zoneId: "z1",
    zones: [{ ...zone, showsBillCodes: true }],
    ...over,
  });
  if (theme) host.setAttribute("data-theme", theme);
  await resized(el);
  return el;
}

export async function showCode(el: TillTableOrderScreen) {
  await openTableMenu(el);
  await codeRow.click();
}
