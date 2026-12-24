import type { ProvisionBody } from "./api/client.js";
import type { DeepPartial } from "./setup-app.js";

export function saveSetupCloudReturn(
  storage: Storage,
  draft: DeepPartial<ProvisionBody>,
  locale: string | undefined,
) {
  const { admin, ...venue } = draft.venue ?? {};
  storage.setItem(
    "waitron-setup-cloud-return",
    JSON.stringify({
      mode: draft.mode,
      admin: {
        firstNames: admin?.firstNames,
        lastNames: admin?.lastNames,
        displayName: admin?.displayName,
        email: admin?.email,
      },
      venue,
      registeredAddress: draft.registeredAddress,
      demoVenueNameSource: draft.demoVenueNameSource,
      locale,
    }),
  );
}

function savedObject(value: unknown): object | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : undefined;
}

export function readSetupCloudReturn(storage: Storage, allowDemo: boolean, allowLive: boolean) {
  const outcome = storage.getItem("waitron-setup-cloud-result");
  if (!outcome) return;
  storage.removeItem("waitron-setup-cloud-result");
  const saved = storage.getItem("waitron-setup-cloud-return");
  storage.removeItem("waitron-setup-cloud-return");
  if (!saved) return;
  let data: {
    mode?: unknown;
    locale?: unknown;
    admin?: Record<string, unknown>;
    venue?: unknown;
    registeredAddress?: unknown;
    demoVenueNameSource?: unknown;
  } | null;
  try {
    data = JSON.parse(saved);
  } catch {
    return;
  }
  if (!data) return;
  const { mode, locale, admin } = data;
  if (mode !== "prepare" && !(mode === "demo" && allowDemo) && !(mode === "live" && allowLive))
    return;
  const tab = storage.getItem("waitron-setup-cloud-tab");
  const heldAdmin =
    tab &&
    typeof admin?.firstNames === "string" &&
    typeof admin.lastNames === "string" &&
    typeof admin.displayName === "string" &&
    typeof admin.email === "string"
      ? {
          firstNames: admin.firstNames,
          lastNames: admin.lastNames,
          displayName: admin.displayName,
          email: admin.email,
          password: "",
          pin: "",
        }
      : undefined;
  const registeredAddress = savedObject(data.registeredAddress);
  const demoVenueNameSource =
    data.demoVenueNameSource === "automatic" || data.demoVenueNameSource === "custom"
      ? data.demoVenueNameSource
      : undefined;
  const draft: DeepPartial<ProvisionBody> = {
    mode,
    ...(heldAdmin && {
      ...(registeredAddress && { registeredAddress }),
      ...(demoVenueNameSource && { demoVenueNameSource }),
      venue: { ...savedObject(data.venue), admin: heldAdmin },
    }),
  };
  return { outcome, locale, tab, heldAdmin, draft } as const;
}
