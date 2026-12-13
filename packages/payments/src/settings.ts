import {
  defineSettingsDocument,
  readSettings,
  saveSettings,
  type Database,
  type Transaction,
} from "@waitron/db";
import type { ModulePermission, ModuleProvisioning } from "@waitron/module";

export const PAYMENTS_PERMISSIONS: readonly ModulePermission[] = [
  { permission: "payments.providers.manage", defaultHolders: [] },
];
export const OTHER_CARD_MACHINE_DESTINATIONS = ["connected_account", "other"] as const;
export type OtherCardMachineDestination = (typeof OTHER_CARD_MACHINE_DESTINATIONS)[number];
export const OTHER_CARD_MACHINE_NAME_MAX = 60;
export interface OtherCardMachine {
  id: string;
  name: string;
  paysInto: OtherCardMachineDestination;
}
interface PaymentsDocument {
  providers: Record<string, boolean>;
  tipsEnabled: boolean;
  otherCardMachines: OtherCardMachine[];
}

const MACHINE_KEYS = ["id", "name", "paysInto"];

export function otherCardMachineFault(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "id";
  const entry = value as Record<string, unknown>;
  const extra = Object.keys(entry).find((key) => !MACHINE_KEYS.includes(key));
  if (extra !== undefined) return extra;
  if (typeof entry.id !== "string" || entry.id === "") return "id";
  if (
    typeof entry.name !== "string" ||
    entry.name !== entry.name.trim() ||
    entry.name === "" ||
    entry.name.length > OTHER_CARD_MACHINE_NAME_MAX
  )
    return "name";
  if (!OTHER_CARD_MACHINE_DESTINATIONS.includes(entry.paysInto as OtherCardMachineDestination))
    return "paysInto";
  return null;
}

export function otherCardMachineNameKey(name: string): string {
  return name.normalize("NFC").toLowerCase();
}

function parseOtherCardMachines(value: unknown): OtherCardMachine[] | null {
  if (!Array.isArray(value) || value.some((entry) => otherCardMachineFault(entry) !== null))
    return null;
  const machines = value as OtherCardMachine[];
  const ids = new Set(machines.map((machine) => machine.id));
  const names = new Set(machines.map((machine) => otherCardMachineNameKey(machine.name)));
  if (ids.size !== machines.length || names.size !== machines.length) return null;
  return machines.map(({ id, name, paysInto }) => ({ id, name, paysInto }));
}

export const PAYMENTS_SETTINGS = defineSettingsDocument<PaymentsDocument>({
  module: "payments",
  version: 1,
  transfers: ["tipsEnabled", "otherCardMachines"] satisfies (keyof PaymentsDocument)[],
  defaults: () => ({
    providers: {},
    tipsEnabled: false,
    otherCardMachines: [],
  }),
  parse(doc) {
    if (typeof doc !== "object" || doc === null || Array.isArray(doc))
      return { ok: false, field: "doc" };
    const value = doc as Record<string, unknown>;
    const extra = Object.keys(value).find(
      (key) => !["providers", "tipsEnabled", "otherCardMachines"].includes(key),
    );
    if (extra !== undefined) return { ok: false, field: extra };
    const { tipsEnabled = false } = value;
    if (typeof tipsEnabled !== "boolean") return { ok: false, field: "tipsEnabled" };
    if (
      typeof value.providers !== "object" ||
      value.providers === null ||
      Array.isArray(value.providers)
    )
      return { ok: false, field: "providers" };
    if (Object.values(value.providers).some((enabled) => typeof enabled !== "boolean"))
      return { ok: false, field: "providers" };
    const otherCardMachines = parseOtherCardMachines(
      value.otherCardMachines === undefined ? [] : value.otherCardMachines,
    );
    if (otherCardMachines === null) return { ok: false, field: "otherCardMachines" };
    return {
      ok: true,
      doc: {
        providers: { ...value.providers } as Record<string, boolean>,
        tipsEnabled,
        otherCardMachines,
      },
    };
  },
});

export function readPaymentsSettings(db: Database | Transaction) {
  return readSettings(db, PAYMENTS_SETTINGS);
}

export const PAYMENTS_PROVISIONING: ModuleProvisioning = {
  seed: {
    summary: "Enable tips for the new venue",
    async run(tx) {
      const { doc, revision } = await readPaymentsSettings(tx);
      if (revision !== 0) return "Kept the venue's payment settings";
      await saveSettings(tx, PAYMENTS_SETTINGS, {
        doc: { ...doc, tipsEnabled: true },
        expectedRevision: revision,
        personId: null,
      });
      return "Enabled tips for the new venue";
    },
  },
};
