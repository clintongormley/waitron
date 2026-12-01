import type { SignedMembershipDocument } from "@waitron/membership";
import { boxExchange, type BoxLookup } from "./mirror-bundle-fetch.js";

// The route answers with an acknowledgement or one short error.
const MAX_CHART_ANSWER_BYTES = 64 * 1024;

export async function postMembershipChart(
  base: string,
  chart: SignedMembershipDocument,
  options: { ca: string; signal: AbortSignal; lookup?: BoxLookup },
): Promise<{ status: number; accepted: boolean }> {
  const { status, text } = await boxExchange(
    new URL(`${base}/api/node/membership`),
    {
      method: "POST",
      trust: { ca: options.ca, rejectUnauthorized: true },
      signal: options.signal,
      lookup: options.lookup,
      body: JSON.stringify({ document: chart }),
    },
    MAX_CHART_ANSWER_BYTES,
  );
  return {
    status,
    accepted: status === 200 && Boolean((JSON.parse(text) as { accepted?: unknown }).accepted),
  };
}
