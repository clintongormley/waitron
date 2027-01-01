import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkServerIdentity } from "node:tls";
import { expect, onTestFinished } from "vitest";
import { startCustomerMenuListener } from "../customer-menu-public.js";
import { mintSelfSignedServerCert } from "../self-signed-cert.js";
import { guestBuild } from "./guest-build.js";

const hostname = "staff.waitron.local";

/** The guests' real listener over `view`, and how a guest reaches it. */
export async function customerMenuHttps(
  view: Parameters<typeof startCustomerMenuListener>[1],
  publicOrigin: () => Promise<string | undefined>,
) {
  const stateDir = await mkdtemp(join(tmpdir(), "wt-customer-"));
  onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
  const socketPath = join(stateDir, "customer-menu.sock");
  const root = await guestBuild();
  await mkdir(join(stateDir, "cloud"));
  await writeFile(join(root, "THIRD-PARTY-NOTICES.txt"), "Notices");
  let ca: string;
  async function install() {
    const cert = mintSelfSignedServerCert({
      now: new Date(),
      hostnames: [hostname],
      ipAddresses: [],
    });
    await writeFile(join(stateDir, "cloud/staff.key"), cert.serverKeyPem);
    await writeFile(join(stateDir, "cloud/staff.crt"), cert.serverCertPem);
    ca = cert.caCertPem;
  }
  await install();
  let remoteAccess = true;
  let serving = true;
  const listener = startCustomerMenuListener(
    { root, socketPath, stateDir },
    view,
    () => {},
    async () => remoteAccess,
    () => serving,
    publicOrigin,
  );
  onTestFinished(() => listener?.close());
  expect(listener?.isListening()).toBe(true);
  return {
    setRemoteAccess(enabled: boolean) {
      remoteAccess = enabled;
    },
    stepDown: () => {
      serving = false;
    },
    async renew() {
      await install();
      listener!.checkNow();
    },
    send(
      path: string,
      {
        method = "GET",
        host = hostname,
        servername = hostname,
        headers,
        body: sent,
      }: {
        method?: string;
        host?: string;
        servername?: string;
        headers?: Record<string, string>;
        body?: string;
      } = {},
    ) {
      return new Promise<{ status: number; body: string; headers: Record<string, unknown> }>(
        (resolve, reject) => {
          const req = request(
            {
              socketPath,
              path,
              method,
              servername,
              checkServerIdentity: (_name, certificate) =>
                checkServerIdentity(hostname, certificate),
              ca,
              agent: false,
              headers: { ...headers, Host: host },
            },
            async (res) => {
              let body = "";
              for await (const chunk of res) body += chunk;
              resolve({ status: res.statusCode!, body, headers: res.headers });
            },
          );
          req
            .on("error", reject)
            .setTimeout(4000, () => req.destroy(new Error("Customer request timed out")));
          req.end(sent);
        },
      );
    },
  };
}
