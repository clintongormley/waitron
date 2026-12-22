# Shared Cloud signing formats, the Spanish tax number check and the relay's failure reasons

Use `@waitron/contract` inside Waitron when you need the bytes that a box and Cloud
sign and verify, Waitron's check of a Spanish tax number, or the reasons Cloud's email relay gives
for a failed message. The package exports the `waitron-cloud-pair-v3`, `waitron-cloud-pair-v4`, `waitron-cloud-pair-v5`, `waitron-cloud-pair-demo-v1`,
`waitron-cloud-machine-v1`, `waitron-cloud-planned-handover-v1`,
`waitron-cloud-emergency-handover-v1` and `waitron-cloud-access-v1` formats and the relay's
failure reasons for Node.js, and, for Node.js or a browser, the check Waitron uses for a Spanish
tax number.
It has no runtime dependencies on other Waitron packages.

Use `pairingPayload` and `verifyPairingProof` for v3 pairing requests. Pass an empty
`venueId` to request a new Cloud venue, or its existing Cloud UUID to pair again.
Put the venue's display name in `venueName` on `start` through `pairingVenueName`,
which trims it and keeps at most 120 Unicode code points; send it empty on `status` and `complete`,
or when the venue has no name.

Use `pairingV4Payload` and `verifyPairingV4Proof` for the test-only Cloud sign-in
round trip. Give the encoder the tuple for the action you are signing. Supply
trimmed, well-formed Unicode for the venue fields, with no control characters
or line or paragraph separators. Use empty strings for missing address fields
or tax number. The venue name allows 120 Unicode code points. Each address line
and the city allow 200, the postcode 20 and the province 100. The tax number
allows 32 UTF-16 code units and the legal name allows 200. The encoder serializes
the tuple as supplied. The verifier checks its shape, field limits, signature
and 8,192-character encoded payload limit.
`isPairingV4Profile` checks a `complete` action's business profile against the same
field rules on its own.
The receiving app checks the configured callback and box key, accepts the
one-use code and decides whether the account may register the venue.

For Cloud sign-in in setup outside Demo, or from an installed Prepare box, use
`pairingV5Payload` and `verifyPairingV5Proof`.
Give them the same action tuples and claim fields as v4. The v5 encoder writes
`waitron-cloud-pair-v5` as the first field of the signed array. Each verifier
accepts only the marker for its own version.

For demo setup, use `pairingDemoPayload` and `verifyPairingDemoProof` with `PairingDemoClaims`.
The signed array is `["waitron-cloud-pair-demo-v1", origin, action, requestId, publicKey, "test", issuedAt, args]`.
Give `args` the tuple for the action you are signing.

| Action     | Arguments                                      |
| ---------- | ---------------------------------------------- |
| `start`    | `[redirectUri, state, codeChallenge]`          |
| `redeem`   | `[code, codeVerifier]`                         |
| `status`   | `[]`                                           |
| `complete` | `[countryCode, venueName, address, legalName]` |

Use the same address tuple and field limits as v5. Supply a non-empty legal name.
Cloud must record the demo marker when the attempt starts and check the same marker,
request ID and box key on later actions. Cloud checks the callback, binds the verified account
and enforces the one-demo rule.

For an installed box, use `encodeMachine` and `verifyMachine`. `readMachineClaims` returns unverified
claims. For ordinary machine requests, verify them with the stored installation key. Use `createLeaseIssuer` to sign access leases and give
`verifyLease` your trusted issuer keys. Keep the venue, installation, environment
and permission checks in the application that receives the claims.

For planned handover, use `encodePlannedHandoverConfirmation` to write the bytes the old box signs.
Check the confirmation with `verifyPlannedHandoverConfirmation` and the old box’s registered Cloud key.
Use the promoted box’s new Cloud public key to verify its two machine requests. Take the key from the
challenge request for the challenge and from the verified confirmation for the submission. Use the
old box’s installation ID in both requests. On submission, check the request’s origin and installation
ID against the confirmation. Give each request a fresh ID and carry the handover ID inside the confirmation.

## Emergency handover

Use a signed `renew` with an empty lease when the current main box names a spare. Give
`encodeEmergencySpareRenewal` the current box's local node UUID and the spare's local node UUID
and public keys. The compact body uses this field order.

```json
{
  "emergencySpare": {
    "sourceNodeId": "<old node UUID>",
    "nodeId": "<spare node UUID>",
    "localPublicKey": "<base64 Ed25519 SPKI>",
    "cloudPublicKey": "<base64url Ed25519 SPKI>",
    "tunnelPublicKey": "<base64 WireGuard key>"
  }
}
```

Encode the local and 32-byte tunnel keys as padded base64. Encode the Cloud key as unpadded
base64url. Authenticate the renewal with the current installation's registered key before calling
`readEmergencySpareRenewal`. Pass no spare to encode `{}`. Each fresh renewal that names a spare
must start a new 24-hour permission, including when it names the same spare. A fresh renewal
that omits the spare removes the permission. Replaying a renewal leaves the expiry alone.

When the spare promotes locally, give `encodeEmergencyHandover` its signed membership chart
encoded from UTF-8 bytes to unpadded base64url. It writes the following compact JSON array.

```json
[
  "waitron-cloud-emergency-handover-v1",
  "<Cloud origin>",
  "<venue UUID>",
  "<old installation UUID>",
  "<operation UUID>",
  "<encoded chart>"
]
```

Sign the machine envelope for `emergency-handover` with the spare's Cloud key and an empty lease.
Use the same origin, installation ID and operation ID in the body and envelope. Call
`verifyEmergencyHandover` with the stored nomination, venue, origin, old installation ID and
current time in epoch milliseconds. It verifies the spare's Cloud signature and its local
signature over the canonical chart body. The spare must sign as the sole primary. The old node
must be sell-only, evicted or listed under `revoked`. The return value carries the exact chart
encoding so the receiving application can deliver it to the old box.

Allow at most 32,768 decoded chart bytes, 45,000 characters in the body, 61,000 characters in the
encoded payload and 65,536 bytes in the HTTP request. Keep the 4,096-character body and
12,000-character payload limits for other actions. If the chart exceeds the emergency limit,
the owner reconnects Cloud manually. On each authenticated lifecycle request from the old
installation retired by this move, Cloud must return HTTP 403 with the chart, including retries
and a renewal after its lease expires.

```json
{ "error": "revoked", "emergencyChart": "<encoded chart>" }
```

The format tests in `src/signing/installation-proof.test.ts` exercise the signed bytes, both keys
and the size boundary. The installed consumer exercises a signed request at the maximum chart size.

## Spanish tax numbers

Use `validateSpanishNif` to check a Spanish tax number (NIF) the way Waitron does. It ignores
spaces, hyphens and letter case. An accepted number returns `{ valid: true, normalized, kind }`,
where `normalized` is the number in upper case without spaces or hyphens and `kind` is `personal`,
`foreigner`, `tax-assigned-personal` or `entity`. A refused number returns
`{ valid: false, reason }`, where `reason` is `empty`, `format` or `checksum`.
In browser code import it from `@waitron/contract/spanish-nif` (`@waitron-io/contract/spanish-nif`
from the registry): that entry point loads none of the signing code, which needs `node:crypto`.

## Relayed email failures

`RELAY_FAILED_REASONS` lists the reasons Cloud's email relay may give when it reports a relayed
message's state as `failed`, and `RelayFailedReason` is their type. `recipient_refused` means the
receiving mail server refused the recipient's address.

## Checks

Run the unit tests and the independent installed-package checks:

```sh
pnpm --filter @waitron/contract test
pnpm --filter @waitron/contract test:package
```

The package check installs both a workspace tarball and a locally prepared
`@waitron-io/contract` tarball outside the workspace, checks their types and runs a
Node consumer. [Prepare a tarball](../../docs/developers/shared-ui-preparation.md#inspect-the-signing-package-locally)
when you need to inspect exact bytes. The shared publishing workflow checks and publishes both packages when either package
changes on main. Confirm its registry result before selecting a release; Cloud adoption
and an installation with Cloud’s own token remain separate checks.
