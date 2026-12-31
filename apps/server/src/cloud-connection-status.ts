import type {
  CloudPairingView,
  CloudConnectionOptions,
  SavedCloudState,
} from "./cloud-client-types.js";
import { projectCloudInstallation, type CloudInstallationStatus } from "./cloud-installation.js";
import { remoteAccessEnabledFor, remoteCertificateHostnameFrom } from "./cloud-tunnel.js";

export interface CloudConnectionStatus extends Partial<Omit<CloudPairingView, "state">> {
  outsideDashboardEnabled?: boolean;
  outsideDashboardAddressAssigned?: boolean;
  outsideDashboardHostname?: string;
  remoteAccessEnabled?: boolean;
  sameTabSignIn?: true;
  demo?: true;
  configured?: false;
  remoteAccessPlanRequired?: true;
  /** This connection takes over from the preparation box, and waits only for its last press. */
  replacesPreparation?: true;
  automaticGoLive?:
    | "waiting"
    | "refused"
    | "transfer_pending"
    | "billing_business_change"
    | "permission_denied"
    | "backup_settings_missing";
  state: "not_connected" | "awaiting_cloud" | "awaiting_local" | "complete";
  code: string;
  installation?: CloudInstallationStatus;
  openCloudUrl?: string;
  signupUrl?: string;
  accountUrl?: string;
}

export function isCloudDemo(state: SavedCloudState): boolean {
  return state.demo === true || state.lifecycle?.view?.demoExpiresAt !== undefined;
}

export function projectCloudConnection(
  state: SavedCloudState,
  options: Pick<CloudConnectionOptions, "origin" | "nodeId">,
): CloudConnectionStatus {
  if (state.goLive?.automatic && !state.view?.registration)
    return {
      state: "awaiting_local",
      code: "",
      automaticGoLive: state.goLive.refused ? "refused" : (state.goLive.retryReason ?? "waiting"),
      ...(state.goLive.retryReason && { accountUrl: options.origin + "/account" }),
    };
  const installation = projectCloudInstallation(state);
  const remoteAccessEnabled = remoteAccessEnabledFor(state);
  const outsideDashboardEnabled =
    remoteAccessEnabled && state.outsideDashboardNode === options.nodeId;
  const hostname = remoteCertificateHostnameFrom(state);
  const planRequired =
    remoteAccessEnabled &&
    installation?.state === "active" &&
    state.lifecycle?.tunnelPlanRequired &&
    state.lifecycle.pending?.action !== "revoke" &&
    !installation.services.some((s) => s.service === "remote_access" && s.state !== "unconfigured");
  return {
    state: "awaiting_cloud",
    requestId: state.requestId,
    environment: state.environment,
    ...state.view,
    venueId: state.venueId,
    code: state.view?.state === "complete" ? "" : state.code,
    ...(state.goLive && state.view?.state === "awaiting_local"
      ? { replacesPreparation: true }
      : {}),
    ...(state.signedIn
      ? {}
      : {
          openCloudUrl: `${options.origin}/connect#request=${state.requestId}${(state.view?.state ?? "awaiting_cloud") === "awaiting_cloud" ? `&code=${state.code}` : ""}`,
        }),
    ...(state.view?.registration
      ? {
          installation,
          ...(isCloudDemo(state) ? { demo: true } : {}),
          remoteAccessEnabled,
          ...(options.nodeId && {
            outsideDashboardEnabled,
            outsideDashboardAddressAssigned: !!hostname,
            ...(outsideDashboardEnabled && {
              outsideDashboardHostname: hostname,
            }),
          }),
          ...(planRequired ? { remoteAccessPlanRequired: true } : {}),
          ...(installation?.state === "revoked" ? {} : { accountUrl: `${options.origin}/account` }),
        }
      : { signupUrl: `${options.origin}/signup` }),
  };
}
