import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  pairingDemoPayload,
  pairingPayload,
  pairingV4Payload,
  pairingV5Payload,
  pairingVenueName,
  PAIRING_VENUE_NAME_MAX,
  verifyPairingDemoProof,
  verifyPairingProof,
  verifyPairingV4Proof,
  verifyPairingV5Proof,
  encodeMachine,
  encodeEmergencyHandover,
  verifyEmergencyHandover,
  verifyMachine,
  encodePlannedHandoverConfirmation,
  verifyPlannedHandoverConfirmation,
  createLeaseIssuer,
  verifyLease,
  validateSpanishNif,
  RELAY_FAILED_REASONS,
  type PairingDemoClaims,
  type PairingV4Action,
  type PairingV4Claims,
  type PlannedHandoverConfirmation,
} from "@waitron/contract";
import { validateSpanishNif as validateSpanishNifFromEntry } from "@waitron/contract/spanish-nif";
const keys = generateKeyPairSync("ed25519");
const publicKey = keys.publicKey.export({ type: "spki", format: "der" }).toString("base64url");
const origin = "https://cloud.example.test",
  now = 1_800_000_000_000;
const id = (n: number) => `${n}2345678-1234-4234-8234-123456789abc`;
const pair = {
  origin,
  action: "start" as const,
  requestId: id(1),
  publicKey,
  venueId: "",
  environment: "test" as const,
  code: "12345678",
  organisationId: "",
  legalBusinessId: "",
  issuedAt: now,
  venueName: "Bar Pepe",
};
const bytes = pairingPayload(pair);
assert.equal(
  bytes.toString(),
  JSON.stringify([
    "waitron-cloud-pair-v3",
    origin,
    "start",
    id(1),
    publicKey,
    "",
    "test",
    "12345678",
    "",
    "",
    now,
    "Bar Pepe",
  ]),
);
assert.equal(pairingVenueName(` ${"😀".repeat(121)} `), "😀".repeat(PAIRING_VENUE_NAME_MAX));
assert.deepEqual(
  verifyPairingProof(
    bytes.toString("base64url"),
    sign(null, bytes, keys.privateKey).toString("base64url"),
    origin,
    "start",
    now,
  ),
  pair,
);
const status: PairingV4Action = "status";
const pairV4: PairingV4Claims = {
  origin,
  requestId: id(1),
  publicKey,
  issuedAt: now,
  action: status,
  args: [],
};
const bytesV4 = pairingV4Payload(pairV4);
assert.equal(
  bytesV4.toString(),
  JSON.stringify(["waitron-cloud-pair-v4", origin, status, id(1), publicKey, "test", now, []]),
);
assert.deepEqual(
  verifyPairingV4Proof(
    bytesV4.toString("base64url"),
    sign(null, bytesV4, keys.privateKey).toString("base64url"),
    origin,
    status,
    now,
  ),
  pairV4,
);
const bytesV5 = pairingV5Payload(pairV4);
assert.equal(
  bytesV5.toString(),
  JSON.stringify(["waitron-cloud-pair-v5", origin, status, id(1), publicKey, "test", now, []]),
);
assert.deepEqual(
  verifyPairingV5Proof(
    bytesV5.toString("base64url"),
    sign(null, bytesV5, keys.privateKey).toString("base64url"),
    origin,
    status,
    now,
  ),
  pairV4,
);
const pairDemo: PairingDemoClaims = {
  ...pairV4,
  action: "complete",
  args: ["ES", "Demo Cafe", ["High Street", "", "12345", "Madrid", ""], "Demo Cafe Ltd"],
};
const bytesDemo = pairingDemoPayload(pairDemo);
assert.deepEqual(
  verifyPairingDemoProof(
    bytesDemo.toString("base64url"),
    sign(null, bytesDemo, keys.privateKey).toString("base64url"),
    origin,
    "complete",
    now,
  ),
  pairDemo,
);
const claims = {
  origin,
  action: "configuration" as const,
  installationId: id(3),
  operationId: id(4),
  issuedAt: now,
  lease: "{}",
  body: "{}",
};
const machine = encodeMachine(claims),
  envelope = {
    payload: machine.toString("base64url"),
    signature: sign(null, machine, keys.privateKey).toString("base64url"),
  };
assert.equal(
  machine.toString(),
  JSON.stringify([
    "waitron-cloud-machine-v1",
    origin,
    "configuration",
    id(3),
    id(4),
    now,
    "{}",
    "{}",
  ]),
);
assert.deepEqual(verifyMachine(envelope, publicKey, origin, "configuration", now), claims);
assert.throws(() => verifyMachine(envelope, publicKey, origin, "report", now));
const handover: PlannedHandoverConfirmation = {
  origin,
  venueId: id(2),
  sourceInstallationId: id(3),
  operationId: id(4),
  successorNodeId: id(6),
  successorCloudPublicKey: generateKeyPairSync("ed25519")
    .publicKey.export({ type: "spki", format: "der" })
    .toString("base64url"),
  successorTunnelPublicKey: Buffer.alloc(32, 1).toString("base64"),
  challengeNonce: Buffer.alloc(32, 2).toString("base64url"),
};
const handoverBytes = encodePlannedHandoverConfirmation(handover);
const confirmation = {
  payload: handoverBytes.toString("base64url"),
  signature: sign(null, handoverBytes, keys.privateKey).toString("base64url"),
};
assert.deepEqual(verifyPlannedHandoverConfirmation(confirmation, publicKey, origin), handover);
for (const action of [
  "owner-recovery-read",
  "owner-recovery-approve",
  "owner-recovery-refuse",
] as const) {
  const recoveryClaims = { ...claims, action },
    bytes = encodeMachine(recoveryClaims),
    signed = {
      payload: bytes.toString("base64url"),
      signature: sign(null, bytes, keys.privateKey).toString("base64url"),
    };
  assert.deepEqual(verifyMachine(signed, publicKey, origin, action, now), recoveryClaims);
  assert.throws(() => verifyMachine(signed, publicKey, origin, "configuration", now), {
    code: "invalid_proof",
  });
}
const issuer = createLeaseIssuer(
  keys.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url"),
);
const leaseClaims = {
  origin,
  leaseId: id(5),
  installationId: id(3),
  venueId: id(2),
  environment: "test" as const,
  publicKey,
  issuedAt: now,
  expiresAt: now + 3600000,
};
const lease = issuer.issue(leaseClaims);
assert.equal(
  Buffer.from(lease.payload, "base64url").toString(),
  JSON.stringify([
    "waitron-cloud-access-v1",
    origin,
    issuer.keyId,
    id(5),
    id(3),
    id(2),
    "test",
    publicKey,
    now,
    now + 3600000,
    "control",
  ]),
);
assert.deepEqual(verifyLease(lease, new Map([[issuer.keyId, issuer.publicKey]]), origin, now), {
  ...leaseClaims,
  keyId: issuer.keyId,
  audience: "control",
});
assert.throws(() => verifyLease(lease, new Map(), origin, now));

const spare = {
  sourceNodeId: id(1),
  nodeId: id(6),
  localPublicKey: keys.publicKey.export({ type: "spki", format: "der" }).toString("base64"),
  cloudPublicKey: publicKey,
  tunnelPublicKey: Buffer.alloc(32, 2).toString("base64"),
};
const machineProof = (input: Parameters<typeof encodeMachine>[0]) => {
  const bytes = encodeMachine(input);
  return {
    payload: bytes.toString("base64url"),
    signature: sign(null, bytes, keys.privateKey).toString("base64url"),
  };
};
const body = {
  nodes: [{ contactUrl: "https://spare.example.test", nodeId: id(6), standing: "serving-primary" }],
  revoked: [id(1)],
  term: 2,
};
const signedChart = () =>
  Buffer.from(
    JSON.stringify({
      body,
      signerNodeId: id(6),
      signature: sign(null, Buffer.from(JSON.stringify(body)), keys.privateKey).toString("base64"),
      endorsements: [],
    }),
  );
body.nodes[0].contactUrl += "x".repeat(32768 - signedChart().length);
const largestChart = signedChart();
assert.equal(largestChart.length, 32768);
const chart = largestChart.toString("base64url");
const handoverClaims = {
  origin,
  venueId: id(2),
  sourceInstallationId: id(3),
  operationId: id(4),
  chart,
};
const emergency = {
  ...claims,
  action: "emergency-handover",
  lease: "",
  body: encodeEmergencyHandover(handoverClaims),
};
assert.deepEqual(
  verifyEmergencyHandover(machineProof(emergency), { ...handoverClaims, spare }, now),
  handoverClaims,
);
assert.deepEqual(validateSpanishNif("b 1234567-4"), {
  valid: true,
  normalized: "B12345674",
  kind: "entity",
});
assert.deepEqual(validateSpanishNif("B12345678"), { valid: false, reason: "checksum" });
assert.equal(validateSpanishNifFromEntry, validateSpanishNif);
assert.doesNotMatch(
  readFileSync(fileURLToPath(import.meta.resolve("@waitron/contract/spanish-nif")), "utf8"),
  /^\s*import\b|\bfrom\s+["']/m,
);
assert.deepEqual(RELAY_FAILED_REASONS, ["payload_unavailable", "refused", "recipient_refused"]);
