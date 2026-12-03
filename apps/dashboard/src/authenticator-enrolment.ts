import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import type { DashboardApi } from "./api/client.js";

export async function beginAuthenticator(api: Pick<DashboardApi, "beginTotp">) {
  const setup = await api.beginTotp({});
  const qr = await qrPngDataUrl(setup.uri, 240);
  return { setup, qr };
}
