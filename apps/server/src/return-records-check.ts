import { readNodeMembership } from "@waitron/db";
import { verifyEnvelope } from "@waitron/handover";
import { canonicalize, type CanonicalValue } from "@waitron/membership";
import { readPinnedPrimaryKey } from "@waitron/node-db";
import { AppError } from "@waitron/shared";
import { peerKeyOf } from "./handover-signing.js";
import { assertHeldDocumentReadable, assertHeldDocumentTrusted } from "./membership-trust.js";
import { returnVenue, type ReturnRecordsDeps } from "./return-records.js";
import "./errors.js";

export function refuseReturn(reason: string): never {
  throw new AppError("handover.return_refused", { reason });
}

export async function checkedSender(deps: ReturnRecordsDeps, raw: unknown) {
  const chart = await readNodeMembership(deps.db);
  await assertHeldDocumentTrusted(deps, chart);
  assertHeldDocumentReadable(chart);
  const verified = verifyEnvelope<Record<string, CanonicalValue>>(
    raw,
    "return-batch",
    await peerKeyOf(deps, chart),
  );
  if (!verified.valid) return refuseReturn("signature");
  const body = verified.body;
  const pinned = await readPinnedPrimaryKey(deps.node, deps.nodeId);
  if (
    pinned?.primaryNodeId !== verified.signerNodeId ||
    body.sourceNodeId !== verified.signerNodeId ||
    body.destinationNodeId !== deps.nodeId ||
    chart?.body.nodes.find((row) => row.standing === "serving-primary")?.nodeId !== deps.nodeId ||
    !chart.body.nodes.some(
      (row) => row.nodeId === verified.signerNodeId && row.standing !== "evicted",
    ) ||
    chart.body.revoked?.includes(verified.signerNodeId) ||
    canonicalize(body.venue!) !== canonicalize(await returnVenue(deps))
  )
    return refuseReturn("binding");
  return { body, chart, source: verified.signerNodeId };
}

export function checkedSeat(
  deps: Pick<ReturnRecordsDeps, "modules">,
  body: Record<string, CanonicalValue>,
) {
  if (
    body.payload === undefined ||
    typeof body.inventory !== "string" ||
    !/^[a-f0-9]{64}$/.test(body.inventory) ||
    typeof body.nonce !== "string" ||
    body.nonce.length > 64 ||
    typeof body.index !== "number" ||
    !Number.isSafeInteger(body.index) ||
    body.index < 0 ||
    typeof body.count !== "number" ||
    !Number.isSafeInteger(body.count) ||
    body.count <= body.index ||
    (body.part !== undefined && body.part !== "others") ||
    Buffer.byteLength(JSON.stringify(body.payload)) > 256 * 1024
  )
    return refuseReturn("batch");
  const seat = deps.modules.find((module) => module.name === body.module)?.handover?.returnRecords;
  if (!seat) return refuseReturn("module");
  return seat;
}
