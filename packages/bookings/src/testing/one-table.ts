import { diningTables, type Transaction } from "@waitron/db";
import { seedPerson, seedZone } from "@waitron/db/testing/seed.js";
import type { BookingRoom } from "@waitron/module";
import { bookingSlot, seedBooking } from "./booking-slot.js";
import { fakeCore } from "./fake-core.js";

export const businessDay = "2027-01-08";
export const at = (time: string) => new Date(businessDay + "T" + time + "Z");

export async function oneTable(tx: Transaction) {
  const createdBy = await seedPerson(tx);
  const { id: zoneId, departmentId } = await seedZone(tx, { name: "Dining" });
  const [table] = await tx
    .insert(diningTables)
    .values({ zoneId, label: "12", onFloor: true })
    .returning();
  const id = table!.id;
  const inUse: { tableIds: string[]; since: Date; bookingId: string | null }[] = [];
  const units = [{ tableIds: [id], zoneId, seats: 4, order: 0 }];
  const room: BookingRoom = {
    ...fakeCore({ nodeId: "unused" }).bookingRoom,
    async read(_, { arrivals }) {
      return {
        layoutOf: new Map([...arrivals.keys()].map((key) => [key, "front"])),
        layouts: new Map([["front", { units, tables: [] }]]),
        inUse,
      };
    },
  };
  const book = async (time: string, status?: "booked" | "requested") =>
    seedBooking(tx, {
      status,
      ...(await bookingSlot(tx, businessDay, time)),
      departmentId,
      createdBy,
      partySize: 2,
      contactName: "Taylor",
      chosenBy: "waitron",
    });
  const ask = { departmentId, businessDay, now: at("18:00"), steps: 100 };
  return { room, book, ask, id, inUse, units, zoneId, createdBy };
}
