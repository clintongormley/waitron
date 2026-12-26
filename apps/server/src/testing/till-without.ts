import { eq } from "drizzle-orm";
import { deviceProfiles, devices, type Database } from "@waitron/db";

/** Runs `check` while `venue`'s till has no cash drawer, or its profile may not take cash. */
export async function tillWithout(
  { db, deviceId }: { db: Database; deviceId: string },
  lacks: "drawer" | "cash",
  check: () => Promise<void>,
) {
  const device = eq(devices.id, deviceId);
  const [till] = await db
    .select({ drawer: devices.cashDrawerPrinterId, profile: deviceProfiles })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(device);
  const { drawer, profile } = till!;
  const set = async (cashDrawerPrinterId: string | null, capabilities: unknown) => {
    await db.update(devices).set({ cashDrawerPrinterId }).where(device);
    await db.update(deviceProfiles).set({ capabilities }).where(eq(deviceProfiles.id, profile.id));
  };
  const may = profile.capabilities as string[];
  if (lacks === "drawer") await set(null, may);
  else
    await set(
      drawer,
      may.filter((one) => one !== "take-cash"),
    );
  try {
    await check();
  } finally {
    await set(drawer, may);
  }
}
