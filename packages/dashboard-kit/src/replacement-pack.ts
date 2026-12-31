import {
  confirmedPack,
  confirmFreshSignIn,
  passwordLogin,
  logout,
  makeRecoveryPack,
  markRecoveryPackReceived,
  getRecoveryPackStatus,
} from "./recovery-pack.js";
import { BOX_WORK_LIMIT_MS, createRequest, type FetchLike } from "./request.js";

export async function replacementPack(
  credentials: { email: string; password: string },
  locale: string,
  origin = location.origin,
  fetchImpl: FetchLike = fetch,
) {
  if (new URL(origin).protocol !== "https:") throw { code: "recovery.pack_connection_insecure" };
  const request = createRequest({ fetchImpl });
  const login = await passwordLogin(request, credentials);
  if (!login || "changeRequired" in login || !login.personId) throw { code: "password.invalid" };
  try {
    await confirmFreshSignIn(request, { method: "password", password: credentials.password });
    const made = await makeRecoveryPack(request, { locale, newMasterKey: true });
    const masterKey = made.masterKey;
    if (!masterKey) throw { code: "recovery.pack_invalid" };
    try {
      await markRecoveryPackReceived(request, made.number, masterKey.key);
    } catch (error) {
      const after = await getRecoveryPackStatus(request);
      if (!confirmedPack(after, masterKey.name, made.number)) throw error;
    }
    return { masterKey, pdf: made.pdf, signOut: () => logout(request) };
  } catch (error) {
    await logout(request);
    throw error;
  }
}

export async function markPackUsed(
  masterKey: string,
  origin = location.origin,
  fetchImpl: FetchLike = fetch,
) {
  if (new URL(origin).protocol !== "https:") return false;
  try {
    const response = await fetchImpl("/api/backup/recovery-pack/used", {
      method: "POST",
      mode: "same-origin",
      redirect: "error",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ masterKey }),
      signal: AbortSignal.timeout(BOX_WORK_LIMIT_MS),
    });
    return response.status === 204;
  } catch {
    return false;
  }
}
