import type { Database, Transaction } from "@waitron/db";
import { authorize, type PinThrottle } from "@waitron/identity";
import { invalid } from "./bill-allocation.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import { overridePinAttempts, parseOverrideField } from "./till-request-fields.js";
import { isUuid } from "./till-session.js";
import "./errors.js";

/** A request's `lateSend`, as read from its body. */
export interface ParsedLateSend {
  menuIds: string[];
  stationIds?: string[];
  override?: { personId: string; pin: string };
}

/** The ended menus a request confirms, the stations that agreed when it names them, and who
 *  confirms them. */
export interface LateSendConfirmation {
  readonly menuIds: ReadonlySet<string>;
  readonly stationIds?: ReadonlySet<string>;
  /**
   * The person recorded as confirming, checked once: a later call with the same `needsManager` gets
   * the first answer, and one with a different value throws, since that answer did not ask for it.
   */
  confirm(tx: Transaction, needsManager: boolean): Promise<string>;
}

const PERMISSION = "venue.configure";

/** `lateSend` from a body, or undefined when it is absent; an explicit null is refused. */
export function parseLateSend(value: unknown): ParsedLateSend | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid("lateSend");
  }
  const { menuIds, stationIds, override } = value as {
    menuIds?: unknown;
    stationIds?: unknown;
    override?: unknown;
  };
  const ids = uuidList(menuIds);
  const stations = stationIds === undefined ? undefined : uuidList(stationIds);
  const parsed = parseOverrideField(override);
  return {
    menuIds: ids,
    ...(stations === undefined ? {} : { stationIds: stations }),
    ...(parsed === undefined ? {} : { override: parsed }),
  };
}

function uuidList(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every((id) => typeof id === "string" && isUuid(id))
  ) {
    throw invalid("lateSend");
  }
  return [...new Set((value as string[]).map((id) => id.toLowerCase()))];
}

/**
 * Runs `run` with the request's confirmation. When the sender lacks `venue.configure`, a
 * manager's PIN in it is checked by `withPinCheckAhead` before `run` opens its write transaction,
 * in turn with other override attempts for the same person on this device. A wrong PIN that no
 * confirmation went on to verify is still counted against the wrong-PIN limit, so a send that needs
 * no manager cannot be used to have the box check PINs without limit.
 */
export async function withLateSendCheck<T>(
  db: Database,
  session: { sessionId: string; personId: string; deviceId: string },
  pinThrottle: PinThrottle,
  parsed: ParsedLateSend | undefined,
  run: (late: LateSendConfirmation | undefined) => Promise<T>,
): Promise<T> {
  if (parsed === undefined) return run(undefined);
  const { override } = parsed;
  const authz = { sessionId: session.sessionId, permission: PERMISSION };
  const attempts = overridePinAttempts(pinThrottle, session.deviceId);
  const toCheck = await overrideToCheck(db, authz, override);
  return withPinCheckAhead(db, toCheck, attempts, async (checked) => {
    let confirmed: { needsManager: boolean; by: Promise<string> } | undefined;
    try {
      return await run({
        menuIds: new Set(parsed.menuIds),
        ...(parsed.stationIds === undefined ? {} : { stationIds: new Set(parsed.stationIds) }),
        confirm(tx, needsManager) {
          confirmed ??= {
            needsManager,
            by: needsManager
              ? authorize(tx, { ...authz, override: withCheck(override, checked) }, attempts).then(
                  (authorization) => authorization.authorizedBy,
                )
              : Promise.resolve(session.personId),
          };
          if (confirmed.needsManager !== needsManager) {
            throw new Error("a late-send confirmation was asked with a different setting");
          }
          return confirmed.by;
        },
      });
    } finally {
      if (checked?.matches === false && confirmed?.needsManager !== true) {
        attempts.throttle.recordFailure(attempts.slot, toCheck!.personId);
      }
    }
  });
}
