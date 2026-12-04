import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import type {
  BluetoothCommandStatus,
  BluetoothFailureReason,
  BluetoothUnavailableReason,
  DiscoveredPrinter,
} from "../api/printing-api.js";

/** The agent's own PIN rule (`isBluetoothPin`, packages/print-agent/src/client.ts), repeated here
 * because the dashboard does not depend on that package. */
export const BLUETOOTH_PIN = /^[\x21-\x7e]{1,16}$/;

type CommandState = BluetoothCommandStatus["state"] | "no_answer";

/** The screen's own copy of a command's status: the server's copy leaves with the device's row. */
export type TrackedCommand = Omit<BluetoothCommandStatus, "state" | "expiresInMs" | "error"> & {
  state: CommandState;
  answerBy: number;
  deletedPrinter?: { name: string; agentName: string };
  /** A Pair's device as listed when its Pair dialog was opened, so its status keeps a row once the
   * scan loses it. */
  device?: DiscoveredPrinter;
  /** A success notice that has faded. */
  noticeGone?: true;
};

export const isProblem = ({ state }: TrackedCommand): boolean =>
  state === "failed" || state === "no_answer";

const COMMAND_TEXT: Record<BluetoothCommandStatus["kind"], Record<CommandState, StringKey>> = {
  pair: {
    pending: "printers.bluetooth_pairing",
    succeeded: "printers.bluetooth_paired",
    failed: "printers.bluetooth_pair_failed",
    no_answer: "printers.bluetooth_no_answer",
  },
  forget: {
    pending: "printers.bluetooth_forgetting",
    succeeded: "printers.bluetooth_forgotten",
    failed: "printers.bluetooth_forget_failed",
    no_answer: "printers.bluetooth_no_answer",
  },
};

const FAILURE_REASON_TEXT: Readonly<
  Record<Exclude<BluetoothFailureReason, "pairing_refused">, StringKey>
> = {
  wrong_pin: "printers.bluetooth_reason.wrong_pin",
  pin_needed: "printers.bluetooth_reason.pin_needed",
  pin_too_slow: "printers.bluetooth_reason.pin_too_slow",
  unsupported_method: "printers.bluetooth_reason.unsupported_method",
  not_found: "printers.bluetooth_reason.not_found",
  out_of_range: "printers.bluetooth_reason.out_of_range",
  timed_out: "printers.bluetooth_reason.timed_out",
  bluetooth_unavailable: "printers.bluetooth_reason.bluetooth_unavailable",
};

export const BLUETOOTH_UNAVAILABLE_TEXT: Readonly<Record<BluetoothUnavailableReason, StringKey>> = {
  no_controller: "printers.bluetooth_unavailable.no_controller",
  bluez_not_answering: "printers.bluetooth_unavailable.not_enabled",
  failed: "printers.bluetooth_unavailable.not_enabled",
  dbus_unreachable: "printers.bluetooth_unavailable.not_enabled",
};

const FAILURE_GENERAL_TEXT: Record<BluetoothCommandStatus["kind"], StringKey> = {
  pair: "printers.bluetooth_pair_failed_general",
  forget: "printers.bluetooth_forget_failed_general",
};

/** The agent's own error text is English for its log, so a failure is worded from its code alone. */
export function commandText({ kind, state, reason }: TrackedCommand): string {
  const text = t(COMMAND_TEXT[kind][state]);
  if (state !== "failed") return text;
  if (reason === "pairing_refused") return t("printers.bluetooth_reason.pairing_refused");
  const words =
    reason !== undefined && Object.hasOwn(FAILURE_REASON_TEXT, reason)
      ? FAILURE_REASON_TEXT[reason]
      : FAILURE_GENERAL_TEXT[kind];
  return `${text}: ${t(words)}`;
}

export const commandKey = (agentId: string, address: string): string =>
  `${agentId}:${address.toUpperCase()}`;
