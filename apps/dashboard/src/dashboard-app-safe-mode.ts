import { signInInPlace, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import type { DashboardApi } from "./api/client.js";
import { codeMessage, codeOf } from "./i18n/codes.js";
import { t } from "./i18n/t.js";
import { RestartWait } from "./restart-dialog.js";

export async function allowed(
  permissions: string[],
  continuation: DashboardPermissionContinuation,
) {
  if (permissions.includes("node.manage")) return true;
  return (
    (await signInInPlace(continuation, "node.manage", "permission_sign_in.end_safe_mode")) ===
    "signed-in"
  );
}

export function partsUnavailable(code: string, roleCut: boolean, ended: boolean) {
  return !roleCut && !ended && code !== "management_session.required" && code !== "node.reset";
}

export async function turnOn(api: DashboardApi, parts: string[]) {
  try {
    await api.endSafeMode(parts);
    return new RestartWait();
  } catch (error) {
    const code = codeOf(error);
    return code === "node.read_only" ? t("mode.safe.read_only") : codeMessage(code);
  }
}
