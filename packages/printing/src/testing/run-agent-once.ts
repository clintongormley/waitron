import type { Transaction } from "@waitron/db";
import { printSendFailureCode, type PrinterTarget, type Transport } from "@waitron/print-agent";
import { claimPrintJobs, reportPrintJob } from "../runtime.js";

export async function runAgentOnce(deps: {
  tx: Transaction;
  agentId: string;
  visibleKeys: string[];
  transport: Transport;
}): Promise<{ claimed: number; delivered: number; failed: number }> {
  const { tx, agentId, visibleKeys, transport } = deps;

  const claimed = await claimPrintJobs(tx, agentId, { visibleKeys });

  let delivered = 0;
  let failed = 0;
  for (const job of claimed) {
    const target: PrinterTarget = {
      id: job.printer_id,
      transport: job.transport,
      host: job.host,
      port: job.port,
      devicePath: job.local_key,
    };
    // Only the send is inside the `try`: a refused `done` report is not a delivery failure, so it
    // must not use up an attempt or record a printer error.
    try {
      await transport.send(target, new Uint8Array(job.payload));
    } catch (error) {
      await reportPrintJob(tx, {
        agentId,
        jobId: job.id,
        outcome: { status: "failed", error: printSendFailureCode(error) },
      });
      failed += 1;
      continue;
    }
    await reportPrintJob(tx, { agentId, jobId: job.id, outcome: { status: "done" } });
    delivered += 1;
  }
  return { claimed: claimed.length, delivered, failed };
}
