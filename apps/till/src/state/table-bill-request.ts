import type { TillApi } from "../api/client.js";
import type { TableParty } from "../api/floor-api.js";
import type { GroupCommand } from "../api/order-types.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "./draft-sync.js";
import type { FloorBillRequest } from "./floor-job-actions.js";

type BillAnswer = { revision: number };

export function tableBillRequests(
  getApi: () => TillApi,
  partyRequest: (
    party: TableParty,
    revision: number,
    send: (command: GroupCommand) => Promise<BillAnswer>,
    current: () => boolean,
  ) => Promise<number>,
  resend: (
    send: (signal: AbortSignal) => Promise<BillAnswer>,
    signal: AbortSignal,
    current: () => boolean,
  ) => Promise<BillAnswer>,
  floorCurrent: (scope: Parameters<FloorBillRequest>[2]) => boolean,
) {
  function send(party: TableParty, requested: boolean, current: () => boolean): Promise<number> {
    const api = getApi();
    const { signal, done } = limited(TABLE_REQUEST_LIMIT_MS);
    return partyRequest(
      party,
      party.revision,
      (command) =>
        resend(
          (attempt) => api.requestBill(party.id, { ...command, requested }, { signal: attempt }),
          signal,
          current,
        ),
      current,
    ).finally(done);
  }

  const fromFloor: FloorBillRequest = (party, requested, scope) =>
    send(party, requested, () => floorCurrent(scope));
  return { send, fromFloor };
}
