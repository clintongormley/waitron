import type { CloudConnectionStatus } from "./cloud-client.js";
import type { SavedCloudState } from "./cloud-client-types.js";
import {
  remoteAccessListed,
  remoteCertificateHostnameFrom,
  validStaffHostname,
} from "./cloud-tunnel.js";
import type { TlsIdentity } from "./tls.js";

export type CustomerMenuCloudStatus =
  | { status: "ready"; origin: string }
  | { status: "disconnected" | "remote_off" | "plan_required" | "waiting" | "unavailable" };

export function customerMenuAdmitted(
  state: SavedCloudState | undefined,
  identity: TlsIdentity | undefined,
): boolean {
  return (
    state?.environment === "production" &&
    identity !== undefined &&
    identity.hostname === remoteCertificateHostnameFrom(state) &&
    identity.expiresAt > Date.now()
  );
}

export function projectCustomerMenuCloudStatus(
  state: SavedCloudState | undefined,
  view: CloudConnectionStatus,
  identity: TlsIdentity | undefined,
): CustomerMenuCloudStatus {
  if (!view.registration) return { status: "disconnected" };
  if (view.remoteAccessEnabled === false) return { status: "remote_off" };
  if (view.remoteAccessPlanRequired) return { status: "plan_required" };
  const service = state?.lifecycle?.view?.services.find(
    ({ service }) => service === "remote_access",
  );
  if (
    view.installation?.state !== "active" ||
    service?.state !== "ready" ||
    !(state?.environment === "production"
      ? customerMenuAdmitted(state, identity)
      : remoteAccessListed(state))
  )
    return { status: "waiting" };
  const { publicHostname } = service.configuration;
  return validStaffHostname(publicHostname)
    ? { status: "ready", origin: `https://${publicHostname}` }
    : { status: "waiting" };
}
