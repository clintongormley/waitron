import type { EmergencySpare } from "@waitron/contract";
import { codeOf } from "@waitron/server-kit";
import type { CloudConnectionOptions, SavedCloudState } from "./cloud-client-types.js";
import type { CloudHandoverSuccessor } from "./cloud-handover-sender.js";
import { renewCloudHandover } from "./cloud-installation.js";
import type { CloudSignInState } from "./cloud-sign-in.js";
import { sameEmergencySpareSource, type EmergencySpareBinding } from "./cloud-emergency-spare.js";
import { remoteAccessEnabledFor, tunnelPlacement } from "./cloud-tunnel.js";

export const canHandOver = (state: SavedCloudState) =>
  !!state.view?.registration &&
  !state.lifecycle?.revoked &&
  state.lifecycle?.pending?.action !== "revoke";

export function cloudHandoverConnection({
  options,
  readState,
  run,
  save,
}: {
  options: CloudConnectionOptions;
  readState: () => Promise<SavedCloudState | CloudSignInState | undefined>;
  run: <T>(work: () => Promise<T>, wait?: boolean, signal?: AbortSignal) => Promise<T>;
  save: (state: SavedCloudState) => Promise<void>;
}) {
  const { origin, environment } = options;
  function sourceOf(state: SavedCloudState | CloudSignInState | undefined) {
    if (!options.validateEmergencySpare || state?.version !== 2 || !canHandOver(state)) return;
    const { venueId, installationId: sourceInstallationId } = state.view!.registration!;
    return {
      origin,
      venueId,
      sourceInstallationId,
      ...(!remoteAccessEnabledFor(state) && { remoteAccess: false as const }),
    };
  }
  return {
    async emergencySpareSource() {
      return sourceOf(await readState());
    },
    async rememberEmergencySpare(
      binding: EmergencySpareBinding,
      spare: EmergencySpare | undefined,
    ) {
      if (!options.validateEmergencySpare) return;
      await run(async () => {
        const state = await readState();
        const source = sourceOf(state);
        if (
          state?.version !== 2 ||
          !source ||
          !sameEmergencySpareSource(source, binding) ||
          JSON.stringify(state.emergencySpare) === JSON.stringify(spare) ||
          (spare && !(await options.validateEmergencySpare!(spare)))
        )
          return;
        if (spare) state.emergencySpare = spare;
        else if (state.emergencySpare?.nodeId === binding.nodeId) delete state.emergencySpare;
        else return;
        await save(state);
      }).catch((error: unknown) => {
        if (codeOf(error) !== "cloud.busy") throw error;
      });
    },
    plannedHandoverOrigin: origin,
    async plannedHandoverVenue(readVenueId = options.readVenueId) {
      if (await readState()) return null;
      return readVenueId();
    },
    async adoptPlannedHandover(
      {
        venueId,
        installationId,
        operationId: requestId,
        privateKey,
        publicKey,
        tunnelPublicKey,
        remoteAccess,
      }: CloudHandoverSuccessor,
      authorized: () => Promise<boolean>,
      signal: AbortSignal,
    ) {
      if (await readState()) return false;
      const credentials = { origin, environment, privateKey, publicKey };
      const { registration, lifecycle } = await renewCloudHandover(
        credentials,
        { venueId, installationId },
        signal,
      );
      const remote = lifecycle.view.services.find(({ service }) => service === "remote_access");
      if (
        remote?.state !== "unconfigured" &&
        (!remote ||
          !["provisioning", "ready"].includes(remote.state) ||
          remote.configuration.version !== 1 ||
          !tunnelPlacement(remote.configuration, registration, tunnelPublicKey))
      )
        return false;
      return run(
        async () => {
          if ((await readState()) || !(await authorized()) || signal.aborted) return false;
          const { organisationId, legalBusinessId } = registration;
          await save({
            ...credentials,
            venueId,
            requestId,
            lifecycle,
            version: 2,
            code: "",
            signedIn: true,
            remoteAccessEnabled: remoteAccess ?? true,
            view: {
              requestId,
              venueId,
              environment,
              state: "complete",
              registration,
              organisationId,
              legalBusinessId,
              expiresAt: lifecycle.view.leaseExpiresAt!,
            },
          });
          return true;
        },
        true,
        signal,
      );
    },
  };
}
