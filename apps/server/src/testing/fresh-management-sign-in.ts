import { dashboardSessions, type Transaction } from "@waitron/db";
import { hashSessionToken } from "@waitron/identity";
import { eq } from "drizzle-orm";

export async function setFreshManagementSignIn(
  tx: Transaction,
  cookieOrToken: string,
  fresh = true,
  proofMethod: "password" | "passkey" | "recovery-code" = "password",
): Promise<void> {
  const token = cookieOrToken.includes("=") ? cookieOrToken.split("=")[1]! : cookieOrToken;
  await tx
    .update(dashboardSessions)
    .set({
      // A minute ago, so it never reads as the proof the login itself wrote.
      provedAt: fresh ? new Date(Date.now() - 60_000).toISOString() : null,
      proofMethod: fresh ? proofMethod : null,
    })
    .where(eq(dashboardSessions.tokenHash, hashSessionToken(token)));
}
