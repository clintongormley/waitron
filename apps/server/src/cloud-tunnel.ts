import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { AppError } from "@waitron/shared";
import type { CloudInstallationCredentials, SavedCloudState } from "./cloud-client-types.js";
import { writeFileDurable } from "./fs-atomic.js";
import "./errors.js";

const ROTATE_KEY = "rotate-key";

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const key = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[A-Za-z0-9+/]{43}=$/.test(value) &&
  Buffer.from(value, "base64").toString("base64") === value;
const missing = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT";
function refused(cause: unknown): never {
  throw Object.assign(new AppError("cloud.tunnel_unavailable", {}), { cause });
}

export async function readTunnelPublicKey(directory: string): Promise<string | undefined> {
  try {
    const rotation = await lstat(join(directory, ROTATE_KEY)).catch((error: unknown) => {
      if (missing(error)) return null;
      throw error;
    });
    if (rotation !== null) return undefined;
    const file = await open(
      join(directory, "public-key"),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > 45) throw new Error();
      const bytes = Buffer.alloc(46),
        { bytesRead } = await file.read(bytes, 0, 46, 0);
      const publicKey = bytes.subarray(0, bytesRead).toString("utf8").trim();
      if (bytesRead > 45 || !key(publicKey)) throw new Error();
      return publicKey;
    } finally {
      await file.close();
    }
  } catch (error) {
    if (missing(error)) return undefined;
    refused(error);
  }
}

export async function requestTunnelKeyRotation(directory: string | undefined): Promise<void> {
  if (directory === undefined) return;
  await writeTunnelConfiguration(directory);
  try {
    await rm(join(directory, "public-key"), { force: true });
    await writeFileDurable(join(directory, ROTATE_KEY), "", 0o644);
  } catch (error) {
    if (!missing(error)) throw error;
  }
}

export async function freshHandoverTunnelKey(
  directory: string,
  stopping: AbortSignal,
): Promise<string | undefined> {
  const signal = AbortSignal.any([stopping, AbortSignal.timeout(8_000)]);
  try {
    if (!(await lstat(directory)).isDirectory()) return;
    // A damaged old key must not stop the request for its replacement.
    const previous = await readTunnelPublicKey(directory).catch(() => undefined);
    signal.throwIfAborted();
    await requestTunnelKeyRotation(directory);
    while (!signal.aborted) {
      const current = await readTunnelPublicKey(directory);
      if (current !== undefined && current !== previous && !signal.aborted) return current;
      await sleep(100, undefined, { signal });
    }
  } catch {
    // A companion that cannot publish a usable key must not keep the local handover waiting.
  }
}

export function validStaffHostname(hostname: unknown): hostname is string {
  return (
    typeof hostname === "string" &&
    hostname.length <= 253 &&
    hostname.includes(".") &&
    !/^\d+(\.\d+){3}$/.test(hostname) &&
    hostname.split(".").every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))
  );
}

export function remoteAccessEnabledFor(state: CloudInstallationCredentials): boolean {
  return state.remoteAccessEnabled ?? state.environment === "test";
}

export function remoteAccessListed(state: CloudInstallationCredentials | undefined): boolean {
  const service = state?.lifecycle?.view?.services.find((s) => s.service === "remote_access");
  return (
    !!state?.view?.registration &&
    remoteAccessEnabledFor(state) &&
    !state.lifecycle?.revoked &&
    state.lifecycle?.pending?.action !== "revoke" &&
    !!service &&
    ["provisioning", "ready"].includes(service.state)
  );
}

export function staffHostnameFrom(state: SavedCloudState | undefined): string | undefined {
  return state?.environment === "test" ? remoteCertificateHostnameFrom(state) : undefined;
}

export function remoteCertificateHostnameFrom(
  state: SavedCloudState | undefined,
): string | undefined {
  if (!state || !remoteAccessListed(state)) return undefined;
  const configuration = state.lifecycle?.view?.services.find(
    (s) => s.service === "remote_access",
  )?.configuration;
  return object(configuration) && validStaffHostname(configuration.staffHostname)
    ? configuration.staffHostname
    : undefined;
}

export function placedForAnotherKey(
  { peerPublicKey }: Record<string, unknown>,
  publicKey: string,
): boolean {
  return key(peerPublicKey) && peerPublicKey !== publicKey;
}

export function tunnelPlacement(
  p: unknown,
  { installationId, venueId }: { installationId: string; venueId: string },
  peerPublicKey: string,
) {
  if (
    !object(p) ||
    p.installationId !== installationId ||
    p.venueId !== venueId ||
    p.peerPublicKey !== peerPublicKey ||
    !key(p.gatewayPublicKey) ||
    p.port !== 443 ||
    typeof p.address !== "string" ||
    !/^10\.77\.(0|[1-9]\d{0,2})\.([1-9]\d{0,2})$/.test(p.address) ||
    Number(p.address.split(".")[2]) > 255 ||
    Number(p.address.split(".")[3]) < 2 ||
    Number(p.address.split(".")[3]) > 254 ||
    typeof p.endpoint !== "string" ||
    p.endpoint.length > 259 ||
    !p.endpoint.endsWith(":51820") ||
    !p.endpoint
      .slice(0, -6)
      .split(".")
      .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
    return;
  return { address: p.address, gatewayPublicKey: p.gatewayPublicKey, endpoint: p.endpoint };
}

export async function writeTunnelConfiguration(
  directory: string | undefined,
  state?: SavedCloudState,
): Promise<void> {
  if (!directory) return;
  try {
    if (!(await lstat(directory)).isDirectory()) throw new Error();
  } catch (error) {
    if (missing(error)) return;
    refused(error);
  }
  const path = join(directory, "peer.json");
  const service = state?.lifecycle?.view?.services.find((s) => s.service === "remote_access");
  if (!state?.view?.registration || !remoteAccessListed(state)) {
    try {
      await rm(path, { force: true });
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (
          entry.isFile() &&
          /^peer\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/.test(
            entry.name,
          )
        )
          await rm(join(directory, entry.name), { force: true });
      }
    } catch (error) {
      refused(error);
    }
    return;
  }
  let peer: { address: string; gatewayPublicKey: string; endpoint: string };
  try {
    const publicKey = await readTunnelPublicKey(directory);
    if (publicKey === undefined) {
      await rm(path, { force: true });
      return;
    }
    const configuration = service!.configuration;
    if (configuration.version !== 1) throw new Error();
    if (placedForAnotherKey(configuration, publicKey)) {
      await rm(path, { force: true });
      return;
    }
    const placement = tunnelPlacement(configuration, state.view.registration, publicKey);
    if (!placement) throw new Error();
    peer = placement;
  } catch (error) {
    try {
      await rm(path, { force: true });
    } catch (removeError) {
      refused(removeError);
    }
    refused(error);
  }
  const temporary = join(directory, "peer." + randomUUID() + ".tmp");
  try {
    const file = await open(temporary, "wx", 0o644);
    try {
      await file.writeFile(JSON.stringify(peer));
      await file.chmod(0o644);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  } catch (error) {
    refused(error);
  } finally {
    try {
      await rm(temporary, { force: true });
    } catch (error) {
      refused(error);
    }
  }
}
