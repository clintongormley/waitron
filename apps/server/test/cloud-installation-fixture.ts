import { generateKeyPairSync, randomUUID, sign, createHash } from "node:crypto";
import { expect } from "vitest";
import { cloudFixture, type MachineHandler } from "./cloud-fixture.js";
import { createCloudConnection, type CloudConnection } from "../src/cloud-client.js";
export type ServiceState = "unconfigured" | "provisioning" | "ready" | "failed";
export async function installationFixture(
  capture?: MachineHandler,
  options: {
    unpaired?: boolean;
    snapshots?: () => ServiceState;
    cloudBeforeVersion2?: boolean;
    declineEmergencySpare?: boolean;
    translation?: MachineHandler;
    email?: MachineHandler;
    emailConfiguration?: true;
    startupRenewal?: true;
    paidMailFailures?: true;
    sameTaxIdBodies?: string[];
    resumePaidMail?: string;
    managementOrigin?: string;
    environment?: "test" | "production";
    billing?: MachineHandler;
    emergency?: MachineHandler;
    staffCertificate?: MachineHandler;
    ownerRecovery?: MachineHandler;
    addressLookup?: MachineHandler;
    errorReport?: MachineHandler;
    staffReport?: MachineHandler;
    tunnel?: MachineHandler;
    translationState?: () => ServiceState;
    remoteAccess?: () => { state: ServiceState; configuration: object };
  } = {},
) {
  const issuer = generateKeyPairSync("ed25519");
  const keyId = createHash("sha256")
    .update(issuer.publicKey.export({ type: "spki", format: "der" }))
    .digest("base64url");
  const requests: unknown[][] = [];
  const refreshes: unknown[] = [];
  const replies = new Map<string, unknown>();
  let lose = false,
    offline = false,
    revoked = false,
    emergencyChart: string | undefined,
    replacementChart: string | undefined,
    wentLive: true | undefined,
    patch: Record<string, unknown> = {},
    delay = async () => {},
    failure = "",
    failureStatus = 401;
  // Contract, "Seeing the service": any other configuration body is an invalid proof.
  const configurationBodies = options.cloudBeforeVersion2
    ? ["{}"]
    : [
        "{}",
        '{"servicesVersion":2}',
        ...(options.sameTaxIdBodies ?? []),
        ...(options.paidMailFailures ? ['{"servicesVersion":2,"paidMailFailures":true}'] : []),
        ...(options.resumePaidMail
          ? [JSON.stringify({ servicesVersion: 2, resumePaidMail: options.resumePaidMail })]
          : []),
      ];
  // Cloud's `readBody` takes any address stated in this exact text, usable or not.
  const statesAddress = (text: unknown) => {
    if (options.cloudBeforeVersion2) return false;
    let managementOrigin: unknown;
    try {
      ({ managementOrigin } = JSON.parse(String(text)));
    } catch {
      return false;
    }
    return (
      typeof managementOrigin === "string" &&
      JSON.stringify({ servicesVersion: 2, managementOrigin }) === text
    );
  };
  const services = (four: boolean) => [
    ...["continuous_backup", "remote_access", "retained_snapshots"].map((service) => ({
      service,
      state:
        service === "remote_access"
          ? (options.remoteAccess?.().state ?? "unconfigured")
          : service === "retained_snapshots"
            ? (options.snapshots?.() ?? "unconfigured")
            : "unconfigured",
      configuration:
        service === "remote_access"
          ? (options.remoteAccess?.().configuration ?? { secret: "adapter-only" })
          : { secret: "adapter-only" },
      health: "unknown",
      failure: null,
      observedAt: null,
    })),
    ...(four
      ? [
          {
            service: "content_translation",
            state: (options.translationState ?? (() => "ready"))(),
            configuration: {},
            health: "unknown",
            failure: null,
            observedAt: null,
          },
        ]
      : []),
  ];
  const f = await cloudFixture(async (values, saved, req, res, sent) => {
    requests.push(values);
    if (values[2] === "address-lookup" && options.addressLookup) {
      await options.addressLookup(values, saved, req, res, sent);
      return;
    }
    if (String(values[2]).startsWith("owner-recovery-") && options.ownerRecovery) {
      await options.ownerRecovery(values, saved, req, res, sent);
      return;
    }
    if (values[2] === "emergency-hosting-display") {
      if (options.emergency) await options.emergency(values, saved, req, res, sent);
      else {
        res.writeHead(503);
        res.end(JSON.stringify({ error: "unavailable" }));
      }
      return;
    }
    if (values[2] === "tunnel-provision") {
      if (options.tunnel) await options.tunnel(values, saved, req, res, sent);
      else {
        res.writeHead(503);
        res.end(JSON.stringify({ error: "unavailable" }));
      }
      return;
    }
    if (String(values[2]).startsWith("backup-") && capture) {
      await capture(values, saved, req, res, sent);
      return;
    }
    if (String(values[2]).startsWith("email-") && options.email) {
      await options.email(values, saved, req, res, sent);
      return;
    }
    if (String(values[2]).startsWith("translation-") && options.translation) {
      await options.translation(values, saved, req, res, sent);
      return;
    }
    if (String(values[2]).startsWith("staff-certificate-") && options.staffCertificate) {
      await options.staffCertificate(values, saved, req, res, sent);
      return;
    }
    if (
      (values[2] === "staff-report" || values[2] === "staff-description") &&
      options.staffReport
    ) {
      await options.staffReport(values, saved, req, res, sent);
      return;
    }
    if (values[2] === "error-report" && options.errorReport) {
      await options.errorReport(values, saved, req, res, sent);
      return;
    }
    if (values[2] === "billing-display" && options.billing) {
      await options.billing(values, saved, req, res, sent);
      return;
    }
    expect(req.url).toBe(`/api/installations/${values[2]}`);
    const lifecycle = saved.lifecycle as { pending: { operationId: string } };
    const savedOperation = lifecycle?.pending?.operationId === values[4];
    // An email grant lookup saves no operation, and can arrive while a refresh is waiting on its own.
    if (options.startupRenewal && !savedOperation && values[2] === "renew") {
      const { emergencySpare } = saved;
      expect(["{}", JSON.stringify({ emergencySpare })]).toContain(values[7]);
    } else if (options.emailConfiguration && !savedOperation) {
      expect(values[2]).toBe("configuration");
      if (!statesAddress(values[7])) expect(configurationBodies).toContain(values[7]);
    } else expect(lifecycle.pending.operationId).toBe(values[4]);
    if (values[2] === "configuration" && savedOperation) refreshes.push(values[7]);
    await delay();
    if (offline) {
      res.writeHead(503);
      res.end("{}");
      return;
    }
    if (
      failure ||
      (options.declineEmergencySpare && values[2] === "renew" && values[7] !== "{}") ||
      (values[2] === "configuration" &&
        !configurationBodies.includes(String(values[7])) &&
        !statesAddress(values[7]))
    ) {
      res.writeHead(failureStatus);
      res.end(JSON.stringify({ error: failure || "invalid_proof" }));
      return;
    }
    const operation = String(values[4]);
    if (revoked && !(values[2] === "revoke" && replies.has(operation))) {
      if (lose) {
        lose = false;
        req.socket.destroy();
        return;
      }
      res.writeHead(403);
      res.end(JSON.stringify({ error: "revoked", emergencyChart, replacementChart, wentLive }));
      return;
    }
    if (!replies.has(operation)) {
      const view = (saved.view as { registration: Record<string, string> }).registration;
      const now = Date.now();
      const leaseBytes = Buffer.from(
        JSON.stringify([
          "waitron-cloud-access-v1",
          values[1],
          keyId,
          randomUUID(),
          view.installationId,
          view.venueId,
          saved.environment,
          saved.publicKey,
          now,
          now + 3600000,
          "control",
        ]),
      );
      const lease = {
        payload: leaseBytes.toString("base64url"),
        signature: sign(null, leaseBytes, issuer.privateKey).toString("base64url"),
      };
      if (values[2] === "revoke") revoked = true;
      replies.set(operation, {
        ...view,
        environment: saved.environment,
        revision: 0,
        revokedAt: revoked ? new Date().toISOString() : null,
        lastContactAt: new Date().toISOString(),
        leaseExpiresAt: new Date(now + 3600000).toISOString(),
        services: services(values[2] === "configuration" && values[7] !== "{}"),
        ...(values[2] === "renew" ? { lease } : {}),
      });
    }
    if (lose) {
      lose = false;
      req.socket.destroy();
      return;
    }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ ...(replies.get(operation) as object), ...patch }));
  }, options.environment);
  const connectionOptions = {
    ...f.options,
    ...(options.managementOrigin ? { managementOrigin: options.managementOrigin } : {}),
  };
  const client = createCloudConnection(connectionOptions);
  if (!options.unpaired) {
    await client.start();
    f.approve();
    const approved = await client.check();
    await client.complete(
      {
        requestId: approved.requestId!,
        organisationId: f.organisationId,
        legalBusinessId: f.legalBusinessId,
      },
      async () => {},
    );
  }
  return {
    ...f,
    options: connectionOptions,
    client,
    pairingRequests: f.requests,
    requests,
    /** The bodies of the regular `configuration` refreshes, without the email grant lookups. */
    refreshes,
    replies,
    lose: () => {
      lose = true;
    },
    offline: () => {
      offline = true;
    },
    online: () => {
      offline = false;
    },
    revoke: (chart?: string) => {
      revoked = true;
      emergencyChart = chart;
    },
    replaceByLiveBox: (chart?: string) => {
      replacementChart = chart;
      revoked = true;
      wentLive = true;
    },
    isRevoked: () => revoked,
    /** Cloud accepts another pairing after a stop. */
    acceptAgain: () => {
      revoked = false;
      f.forgetPairings();
    },
    patch: (v: Record<string, unknown>) => {
      patch = v;
    },
    delay: (fn: () => Promise<void>) => {
      delay = fn;
    },
    fail: (code: string, status = 401) => {
      failure = code;
      failureStatus = status;
    },
  };
}

export function outsideInstallation(staffHostname: string) {
  return installationFixture(undefined, {
    environment: "production",
    remoteAccess: () => ({ state: "ready", configuration: { staffHostname } }),
  });
}

export async function whileCloudBusy<T>(
  client: CloudConnection,
  stop: () => Promise<T>,
  check: () => Promise<void>,
) {
  let release!: () => void;
  const hold = new Promise<void>((resolve) => (release = resolve));
  let turn!: Promise<unknown>;
  await new Promise<void>((locked) => {
    turn = client.setRemoteAccess(true, () => {
      locked();
      return hold;
    });
  });
  const result = stop();
  try {
    await check();
  } finally {
    release();
    await Promise.all([turn, result]);
  }
  return result;
}
