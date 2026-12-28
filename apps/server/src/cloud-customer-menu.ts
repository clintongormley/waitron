import type { CloudConnection, CloudConnectionStatus } from "./cloud-client.js";
import type { SavedCloudState } from "./cloud-client-types.js";
import {
  remoteAccessListed,
  remoteCertificateHostnameFrom,
  validStaffHostname,
} from "./cloud-tunnel.js";
import type { TlsIdentity } from "./tls.js";

export type CustomerMenuCloudStatus =
  | { status: "ready"; origin: string; publicAddressUrl?: string }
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
  purpose?: "table-codes" | { orderOrigin: string },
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
  const { publicHostname, publicHostnames } = service.configuration;
  if (!validStaffHostname(publicHostname)) return { status: "waiting" };
  const orderOrigin = typeof purpose === "object" ? purpose.orderOrigin : undefined;
  if (orderOrigin && Array.isArray(publicHostnames)) {
    for (const host of publicHostnames) {
      if (!validStaffHostname(host)) continue;
      const origin = `https://${host}`;
      if (origin === orderOrigin) return { status: "ready", origin };
    }
  }
  const { showAddressReminder, publicAddressUrl } = service.configuration;
  const origin = `https://${publicHostname}`;
  if (
    purpose === "table-codes" &&
    showAddressReminder === true &&
    state?.venueId &&
    publicAddressUrl === `${state.origin}/account/remote-access/${state.venueId}#public-address`
  )
    return { status: "ready", origin, publicAddressUrl };
  return { status: "ready", origin };
}

export function customerMenuOriginFor(connection: CloudConnection | undefined) {
  return async (orderOrigin?: string) => {
    const status = await connection?.customerMenuStatus(orderOrigin ? { orderOrigin } : undefined);
    return status?.status === "ready" ? status.origin : undefined;
  };
}
