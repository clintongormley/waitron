import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { newCloudHandoverKeys, readCloudHandoverKeys } from "./cloud-handover-keys.js";

const keys = {
  successorCloudPublicKey: newCloudHandoverKeys().successorCloudPublicKey,
  successorTunnelPublicKey: randomBytes(32).toString("base64"),
};

it("reads a well-formed pair of successor keys", () => {
  expect(readCloudHandoverKeys(keys)).toEqual(keys);
});

it.each([
  ["a Cloud key that is a number", "successorCloudPublicKey", 7],
  ["a tunnel key that is a number", "successorTunnelPublicKey", 7],
  ["a missing tunnel key", "successorTunnelPublicKey", undefined],
] as const)("reads %s as no keys", (_, field, value) => {
  expect(readCloudHandoverKeys({ ...keys, [field]: value })).toBeUndefined();
});
