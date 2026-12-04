import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import {
  encodeMachine,
  encodeEmergencyHandover,
  encodeEmergencySpareRenewal,
  readEmergencySpareRenewal,
  verifyEmergencyHandover,
  encodePlannedHandoverConfirmation,
  readMachineClaims,
  verifyMachine,
  verifyPlannedHandoverConfirmation,
  InstallationError,
  type MachineClaims,
  type Endorsement,
} from "../index.js";
const keys = generateKeyPairSync("ed25519"),
  other = generateKeyPairSync("ed25519");
const publicKey = keys.publicKey.export({ type: "spki", format: "der" }).toString("base64url");
const now = 1_800_000_000_000;
const claims: MachineClaims = {
  origin: "https://cloud.example.test",
  action: "configuration",
  installationId: randomUUID(),
  operationId: randomUUID(),
  issuedAt: now,
  lease: "{}",
  body: "{}",
};
const proof = (c = claims) => {
  const bytes = encodeMachine(c);
  return {
    payload: bytes.toString("base64url"),
    signature: sign(null, bytes, keys.privateKey).toString("base64url"),
  };
};
const check = (p: unknown = proof(), at = now) =>
  verifyMachine(p, publicKey, claims.origin, "configuration", at);

describe("planned handover confirmation", () => {
  const confirmation = {
    origin: claims.origin,
    venueId: randomUUID(),
    sourceInstallationId: claims.installationId,
    operationId: claims.operationId,
    successorNodeId: randomUUID(),
    successorCloudPublicKey: other.publicKey
      .export({ type: "spki", format: "der" })
      .toString("base64url"),
    successorTunnelPublicKey: Buffer.alloc(32, 1).toString("base64"),
    challengeNonce: Buffer.alloc(32, 2).toString("base64url"),
  };
  const wire = [
    "waitron-cloud-planned-handover-v1",
    confirmation.origin,
    confirmation.venueId,
    confirmation.sourceInstallationId,
    confirmation.operationId,
    confirmation.successorNodeId,
    confirmation.successorCloudPublicKey,
    confirmation.successorTunnelPublicKey,
    confirmation.challengeNonce,
  ];
  function signConfirmation(values = wire) {
    const bytes = Buffer.from(JSON.stringify(values));
    return {
      payload: bytes.toString("base64url"),
      signature: sign(null, bytes, keys.privateKey).toString("base64url"),
    };
  }
  const checkConfirmation = (signed: unknown, key = publicKey, origin = claims.origin) =>
    verifyPlannedHandoverConfirmation(signed, key, origin);

  it("delivers A's signed confirmation in the agreed field order", () => {
    expect(encodePlannedHandoverConfirmation(confirmation)).toEqual(
      Buffer.from(JSON.stringify(wire)),
    );
    expect(checkConfirmation(signConfirmation())).toEqual(confirmation);
  });

  it("refuses an altered challenge, a different Cloud origin or the successor's key as signer", () => {
    const altered = signConfirmation([
      ...wire.slice(0, -1),
      Buffer.alloc(32, 3).toString("base64url"),
    ]);
    const signed = signConfirmation();
    expect(() => checkConfirmation({ ...signed, payload: altered.payload })).toThrow(
      InstallationError,
    );
    expect(() => checkConfirmation(signed, publicKey, "https://other.test")).toThrow(
      InstallationError,
    );
    expect(() => checkConfirmation(signed, confirmation.successorCloudPublicKey)).toThrow(
      InstallationError,
    );
  });

  it("refuses well-signed confirmations with invalid claim formats", () => {
    for (const [index, value] of [
      [0, "waitron-cloud-machine-v1"],
      [2, "wrong venue id"],
      [3, "wrong installation id"],
      [4, "wrong operation id"],
      [5, "wrong node id"],
      [6, confirmation.successorCloudPublicKey + "="],
      [6, Buffer.alloc(32).toString("base64url")],
      [7, Buffer.alloc(31).toString("base64")],
      [7, confirmation.successorTunnelPublicKey.slice(0, -2) + "F="],
      [8, Buffer.alloc(31).toString("base64url")],
      [8, confirmation.challengeNonce + "="],
      [9, "extra"],
    ] as const) {
      const invalid = [...wire];
      invalid[index] = value;
      expect(() => checkConfirmation(signConfirmation(invalid))).toThrow(InstallationError);
    }
  });

  it("authenticates both signed successor requests in the v1 machine envelope", () => {
    const action = "planned-handover";
    for (const body of [
      JSON.stringify(["planned-handover-challenge", confirmation.successorCloudPublicKey]),
      JSON.stringify(["planned-handover-submit", signConfirmation()]),
    ]) {
      const operationId = randomUUID();
      const request = { ...claims, operationId, action, lease: "", body };
      const bytes = encodeMachine(request);
      expect(bytes.toString()).toBe(
        JSON.stringify([
          "waitron-cloud-machine-v1",
          claims.origin,
          "planned-handover",
          claims.installationId,
          operationId,
          now,
          "",
          body,
        ]),
      );
      const signed = {
        payload: bytes.toString("base64url"),
        signature: sign(null, bytes, other.privateKey).toString("base64url"),
      };
      const verifySuccessorRequest = (key: string) =>
        verifyMachine(signed, key, claims.origin, action, now);
      expect(verifySuccessorRequest(confirmation.successorCloudPublicKey)).toEqual(request);
      expect(() => verifySuccessorRequest(publicKey)).toThrow(InstallationError);
    }
  });

  it("refuses signed handover requests with a lease, a different tag or malformed encodings", () => {
    const challenge = ["planned-handover-challenge", confirmation.successorCloudPublicKey];
    const submit = signConfirmation();
    for (const patch of [
      { body: JSON.stringify(challenge), lease: "{}" },
      { body: JSON.stringify([...challenge, "extra"]) },
      { body: JSON.stringify(["other", challenge[1]]) },
      { body: JSON.stringify(challenge) + " " },
      { body: JSON.stringify([challenge[0], challenge[1] + "="]) },
      {
        body: JSON.stringify([
          "planned-handover-submit",
          { ...submit, signature: submit.signature + "=" },
        ]),
      },
    ]) {
      const signed = proof({ ...claims, action: "planned-handover", lease: "", ...patch });
      expect(() => readMachineClaims(signed)).toThrow(InstallationError);
    }
  });
});

it("encodes literal v1 bytes while the checker authenticates its routing fields", () => {
  expect(encodeMachine(claims).toString()).toBe(
    JSON.stringify([
      "waitron-cloud-machine-v1",
      claims.origin,
      "configuration",
      claims.installationId,
      claims.operationId,
      now,
      "{}",
      "{}",
    ]),
  );
  expect(check()).toEqual(claims);
  expect(readMachineClaims(proof())).toEqual(claims);
  for (const change of [
    { origin: "https://other.test" },
    { action: "report" as const },
    { installationId: randomUUID() },
    { operationId: randomUUID() },
    { issuedAt: now + 1 },
    { lease: "" },
    { body: '{"x":1}' },
  ])
    expect(() =>
      check({ ...proof({ ...claims, ...change }), signature: proof().signature }),
    ).toThrow(InstallationError);
  expect(() =>
    verifyMachine(proof(), publicKey, "https://other.test", "configuration", now),
  ).toThrow(InstallationError);
  expect(() => verifyMachine(proof(), publicKey, claims.origin, "report", now)).toThrow(
    InstallationError,
  );
  expect(() =>
    check({
      ...proof(),
      signature: sign(null, encodeMachine(claims), other.privateKey).toString("base64url"),
    }),
  ).toThrow(InstallationError);
});
it.each([-60000, 60000])("accepts the inclusive %i ms clock allowance", (delta) =>
  expect(check(proof(), now + delta)).toEqual(claims),
);
it.each([-60001, 60001])("refuses a request %i ms from the clock", (delta) =>
  expect(() => check(proof(), now + delta)).toThrow(InstallationError),
);
it("enforces the 12000-character encoded payload limit on valid signed claims", () => {
  const value = { ...claims, lease: "x".repeat(4096), body: '"'.repeat(2366) + "a" };
  const boundary = proof(value);
  expect(boundary.payload).toHaveLength(12000);
  expect(readMachineClaims(boundary)).toEqual(value);
  expect(check(boundary)).toEqual(value);
  const oversized = proof({ ...value, body: value.body + "a" });
  expect(oversized.payload).toHaveLength(12002);
  expect(() => readMachineClaims(oversized)).toThrow(InstallationError);
  expect(() => check(oversized)).toThrow(InstallationError);
});
it.each([
  "billing-display",
  "renew",
  "report",
  "revoke",
  "backup-reserve",
  "backup-publish",
  "backup-stream-configure",
  "backup-stream-observe",
  "staff-certificate-submit",
  "staff-certificate-status",
  "email-submit",
  "email-status",
  "email-cancel",
  "translation-submit",
  "translation-status",
  "translation-collect",
  "translation-release",
  "translation-abandon",
  "address-lookup",
  "tunnel-provision",
  "error-report",
  "release-held",
  "staff-report",
  "staff-description",
] as const)("keeps %s in the existing namespace and binds its action", (action) => {
  const value = { ...claims, action },
    signed = proof(value);
  expect(verifyMachine(signed, publicKey, claims.origin, action, now)).toEqual(value);
  expect(() => check(signed)).toThrow(InstallationError);
});
it("refuses a translation release proof as an abandon, and an abandon proof as a release", () => {
  for (const [signedFor, verifiedAs] of [
    ["translation-release", "translation-abandon"],
    ["translation-abandon", "translation-release"],
  ] as const)
    expect(() =>
      verifyMachine(
        proof({ ...claims, action: signedFor }),
        publicKey,
        claims.origin,
        verifiedAs,
        now,
      ),
    ).toThrowError(expect.objectContaining({ code: "invalid_proof" }));
});
it.each(["unknown", "guest-menu-publish", "guest-menu-status", "guest-menu-withdraw"])(
  "refuses the %s action in signed routing claims",
  (action) => {
    const bytes = encodeMachine({ ...claims, action });
    const signed = {
      payload: bytes.toString("base64url"),
      signature: sign(null, bytes, keys.privateKey).toString("base64url"),
    };
    expect(() => readMachineClaims(signed)).toThrowError(
      expect.objectContaining({ code: "invalid_proof" }),
    );
  },
);
it.each([
  { operationId: "bad" },
  { installationId: "bad" },
  { action: "unknown" },
  { issuedAt: 1.5 },
  { issuedAt: -1 },
  { origin: "ftp://other.test" },
  { origin: "https://cloud.example.test/path" },
  { body: "x".repeat(4097) },
  { lease: "x".repeat(4097) },
])("refuses invalid claims %j", (change) =>
  expect(() => check(proof({ ...claims, ...change } as MachineClaims))).toThrow(InstallationError),
);
it("keeps encoder-only adapter values and both string-cap boundaries", () => {
  expect(
    JSON.parse(
      encodeMachine({ ...claims, action: "adapter-action", installationId: undefined }).toString(),
    ).slice(2, 4),
  ).toEqual(["adapter-action", null]);
  const value = { ...claims, body: "x".repeat(4096), lease: "" };
  expect(check(proof(value))).toEqual(value);
  const leased = { ...claims, lease: "x".repeat(4096), body: "" };
  expect(check(proof(leased))).toEqual(leased);
});
it("refuses noncanonical envelopes, encoding, signatures and shapes", () => {
  for (const value of [
    null,
    [],
    { ...proof(), extra: true },
    { payload: "x", signature: "y" },
    { ...proof(), payload: proof().payload + "=" },
    { ...proof(), signature: proof().signature + "=" },
  ])
    expect(() => check(value)).toThrow(InstallationError);
  for (const value of [
    [],
    {},
    ["v2"],
    [...JSON.parse(encodeMachine(claims).toString()), "extra"],
  ]) {
    const bytes = Buffer.from(JSON.stringify(value));
    expect(() =>
      check({
        payload: bytes.toString("base64url"),
        signature: sign(null, bytes, keys.privateKey).toString("base64url"),
      }),
    ).toThrow(InstallationError);
  }
  const bytes = Buffer.from(" " + encodeMachine(claims).toString());
  expect(() =>
    check({
      payload: bytes.toString("base64url"),
      signature: sign(null, bytes, keys.privateKey).toString("base64url"),
    }),
  ).toThrow(InstallationError);
});

it("rejects a supported-size non-Ed25519 verifier and checks the default clock", () => {
  const ec = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  expect(() =>
    verifyMachine(
      proof(),
      ec.publicKey.export({ type: "spki", format: "der" }).toString("base64url"),
      claims.origin,
      "configuration",
      now,
    ),
  ).toThrow(InstallationError);
  vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    expect(() =>
      verifyMachine(
        proof({ ...claims, issuedAt: now - 60001 }),
        publicKey,
        claims.origin,
        "configuration",
      ),
    ).toThrow(InstallationError);
  } finally {
    vi.restoreAllMocks();
  }
});

it.each([1, "x".repeat(257)])("refuses an origin outside its wire type or size", (origin) => {
  expect(() => readMachineClaims(proof({ ...claims, origin } as MachineClaims))).toThrow(
    InstallationError,
  );
});

it("authenticates emergency-hosting-display separately from billing, and reads no code action", () => {
  const value = { ...claims, action: "emergency-hosting-display" as const },
    signed = proof(value);
  expect(verifyMachine(signed, publicKey, claims.origin, "emergency-hosting-display", now)).toEqual(
    value,
  );
  expect(() =>
    verifyMachine(signed, publicKey, claims.origin, "billing-display", now),
  ).toThrowError(expect.objectContaining({ code: "invalid_proof" }));
  expect(() =>
    readMachineClaims(
      proof({ ...claims, action: "emergency-hosting-code" } as unknown as MachineClaims),
    ),
  ).toThrow(InstallationError);
});

it.each(["owner-recovery-read", "owner-recovery-approve", "owner-recovery-refuse"] as const)(
  "authenticates %s without allowing another recovery action",
  (action) => {
    const value = { ...claims, action },
      signed = proof(value);
    expect(verifyMachine(signed, publicKey, claims.origin, action, now)).toEqual(value);
    for (const otherAction of [
      "configuration",
      "owner-recovery-read",
      "owner-recovery-approve",
      "owner-recovery-refuse",
    ] as const) {
      if (otherAction !== action)
        expect(() =>
          verifyMachine(signed, publicKey, claims.origin, otherAction, now),
        ).toThrowError(expect.objectContaining({ code: "invalid_proof" }));
    }
  },
);

describe("emergency Cloud handover", () => {
  const id = (n: number) => `12345678-1234-4234-8234-${String(n).padStart(12, "0")}`;
  const local = generateKeyPairSync("ed25519");
  const spare = {
    sourceNodeId: id(1),
    nodeId: id(2),
    localPublicKey: local.publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    cloudPublicKey: publicKey,
    tunnelPublicKey: Buffer.alloc(32, 1).toString("base64"),
  };
  const expected = { origin: claims.origin, venueId: id(3), sourceInstallationId: id(4), spare };
  const node = (nodeId: string, standing: string) => ({
    contactUrl: "https://box.example.test",
    nodeId,
    standing,
  });
  const a = node(spare.sourceNodeId, "sell-only");
  const b = node(spare.nodeId, "serving-primary");
  const chartBytes = (nodes = [a, b], revoked?: string[], endorsements: Endorsement[] = []) => {
    const term = revoked ? Number.MAX_SAFE_INTEGER : 2;
    const body = revoked ? { nodes, revoked, term } : { nodes, term };
    return Buffer.from(
      JSON.stringify({
        body,
        signerNodeId: spare.nodeId,
        signature: sign(null, Buffer.from(JSON.stringify(body)), local.privateKey).toString(
          "base64",
        ),
        endorsements,
      }),
    );
  };
  const wireBody = (chart: Buffer, venueId = expected.venueId, origin = expected.origin) =>
    JSON.stringify([
      "waitron-cloud-emergency-handover-v1",
      origin,
      venueId,
      id(4),
      claims.operationId,
      chart.toString("base64url"),
    ]);
  const request = (body: string) => ({
    ...claims,
    installationId: id(4),
    action: "emergency-handover" as const,
    lease: "",
    body,
  });
  const read = (chart: Buffer) =>
    verifyEmergencyHandover(proof(request(wireBody(chart))), expected, now);

  it("authenticates A's compact renewal and recognizes a fresh omission", () => {
    const { sourceNodeId, nodeId, localPublicKey, cloudPublicKey, tunnelPublicKey } = spare;
    const body = `{"emergencySpare":{"sourceNodeId":"${sourceNodeId}","nodeId":"${nodeId}","localPublicKey":"${localPublicKey}","cloudPublicKey":"${cloudPublicKey}","tunnelPublicKey":"${tunnelPublicKey}"}}`;
    const renew = (body: string) => {
      const c = { ...claims, action: "renew" as const, lease: "", body };
      return verifyMachine(proof(c), publicKey, claims.origin, "renew", now);
    };
    expect(encodeEmergencySpareRenewal(spare)).toBe(body);
    expect(encodeEmergencySpareRenewal()).toBe("{}");
    expect(readEmergencySpareRenewal(renew(body))).toEqual(spare);
    expect(readEmergencySpareRenewal(renew("{}"))).toBeUndefined();
    for (const patch of [
      { sourceNodeId: spare.nodeId },
      { nodeId: "invalid" },
      { localPublicKey: spare.localPublicKey.slice(0, -1) },
      { cloudPublicKey: spare.cloudPublicKey + "=" },
      { tunnelPublicKey: Buffer.alloc(31).toString("base64") },
    ]) {
      const bad = JSON.stringify({ emergencySpare: { ...spare, ...patch } });
      expect(() => readEmergencySpareRenewal(renew(bad))).toThrow(InstallationError);
    }
    expect(() => readEmergencySpareRenewal(renew(body + " "))).toThrow(InstallationError);
    expect(() => readEmergencySpareRenewal({ ...renew(body), lease: "live" })).toThrow(
      InstallationError,
    );
  });

  it("pins the signed request body and returns the original chart for the old box", () => {
    const chart = chartBytes(),
      encoded = chart.toString("base64url");
    const body = {
      origin: expected.origin,
      venueId: id(3),
      sourceInstallationId: id(4),
      operationId: claims.operationId,
      chart: encoded,
    };
    expect(encodeEmergencyHandover(body)).toBe(wireBody(chart));
    expect(read(chart)).toEqual(body);
    expect(read(chartBytes([{ ...a, standing: "evicted" }, b]))).toBeDefined();
    expect(read(chartBytes([b], [a.nodeId]))).toBeDefined();
  });

  it("accepts a full membership chart at 32 KiB and refuses one more UTF-8 byte", () => {
    const nodes = [
      a,
      b,
      ...Array.from({ length: 6 }, (_, index) => node(id(10 + index), "serving-secondary")),
    ];
    const revoked = Array.from({ length: 256 }, (_, index) => id(20 + index));
    const endorsements = nodes.map(({ nodeId }) => ({
      nodeId,
      publicKey: spare.localPublicKey,
      endorsedBy: b.nodeId,
      signature: sign(null, Buffer.from(nodeId), local.privateKey).toString("base64"),
    }));
    const room = 32768 - chartBytes(nodes, revoked, endorsements).length;
    const longNodes = nodes.map((entry, index) => {
      const roomForUrl = Math.floor(room / nodes.length) + (index === 0 ? room % nodes.length : 0);
      return {
        ...entry,
        contactUrl:
          entry.contactUrl +
          "\u{10000}".repeat(Math.floor(roomForUrl / 4)) +
          "x".repeat(roomForUrl % 4),
      };
    });
    const exact = chartBytes(longNodes, revoked, endorsements);
    expect(exact).toHaveLength(32768);

    // A quote is accepted in a machine origin and is escaped in both JSON layers.
    const origin = "https://" + '"'.repeat(248);
    expect(new URL(origin).origin).toBe(origin);
    const largestRequest = (chart: Buffer) => ({
      ...request(wireBody(chart, expected.venueId, origin)),
      origin,
      issuedAt: Number.MAX_SAFE_INTEGER,
    });
    const signed = proof(largestRequest(exact));
    expect(Buffer.byteLength(JSON.stringify(signed))).toBeLessThanOrEqual(65536);
    expect(
      verifyEmergencyHandover(signed, { ...expected, origin }, Number.MAX_SAFE_INTEGER).chart,
    ).toBe(exact.toString("base64url"));

    const [first, ...others] = longNodes;
    const oversized = chartBytes(
      [{ ...first, contactUrl: first.contactUrl + "x" }, ...others],
      revoked,
      endorsements,
    );
    expect(() => readMachineClaims(proof(largestRequest(oversized)))).toThrow(InstallationError);
    expect(() => readMachineClaims(proof({ ...largestRequest(exact), action: "renew" }))).toThrow(
      InstallationError,
    );
  });

  it("refuses a chart with changed bytes, the wrong signer or a serving old box", () => {
    const changed = chartBytes().toString().replace('"term":2', '"term":3');
    const wrongSigner = chartBytes()
      .toString()
      .replace(`"signerNodeId":"${b.nodeId}"`, `"signerNodeId":"${a.nodeId}"`);
    for (const chart of [
      Buffer.from(changed),
      Buffer.from(wrongSigner),
      Buffer.from(chartBytes().toString().replace('"endorsements":[]', '"endorsements":[{}]')),
      chartBytes([b]),
      chartBytes([{ ...a, standing: "serving-secondary" }, b]),
      chartBytes([a, b, node(id(9), "serving-primary")]),
      chartBytes([a, b, a]),
    ])
      expect(() => read(chart)).toThrow(InstallationError);
  });

  it("refuses mismatched envelope fields, venue or nominated keys", () => {
    const chart = chartBytes(),
      machine = request(wireBody(chart)),
      signed = proof(machine);
    for (const patch of [
      { origin: "https://different.test" },
      { installationId: id(6) },
      { operationId: id(7) },
      { lease: "{}" },
    ])
      expect(() => readMachineClaims(proof({ ...machine, ...patch }))).toThrow(InstallationError);
    expect(() =>
      verifyEmergencyHandover(proof(request(wireBody(chart, id(8)))), expected, now),
    ).toThrow(InstallationError);
    expect(() =>
      verifyEmergencyHandover(signed, { ...expected, sourceInstallationId: id(6) }, now),
    ).toThrow(InstallationError);
    const wrongKey = other.publicKey.export({ type: "spki", format: "der" });
    for (const patch of [
      { cloudPublicKey: wrongKey.toString("base64url") },
      { localPublicKey: wrongKey.toString("base64") },
    ])
      expect(() =>
        verifyEmergencyHandover(signed, { ...expected, spare: { ...spare, ...patch } }, now),
      ).toThrow(InstallationError);
    const changed = proof(request(wireBody(chart, id(8))));
    expect(() =>
      verifyEmergencyHandover({ ...signed, payload: changed.payload }, expected, now),
    ).toThrow(InstallationError);
  });
});
