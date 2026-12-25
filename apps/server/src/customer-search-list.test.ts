import { DatabaseSync } from "node:sqlite";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { collectionSchedule, withTransaction, workingOrders } from "@waitron/db";
import { seedVenue, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import * as search from "./testing/customer-search.js";
import {
  addGuest,
  changeGuest,
  CUSTOMER_SEARCH_VENUE,
  guestOf,
  moment,
  running,
  saveGuest,
  saveManyGuests,
  type searchListFor,
} from "./testing/customer-search.js";

const suite = useVenueDb(CUSTOMER_SEARCH_VENUE);
const openList = (options?: Parameters<typeof searchListFor>[1]) =>
  search.openList(suite.db, options);
const readyList = (options?: Parameters<typeof searchListFor>[1]) =>
  search.readyList(suite.db, options);
const expectSameWhenBuiltAgain = (held: ReturnType<typeof searchListFor>) =>
  search.expectSameWhenBuiltAgain(suite.db, held);

const deleteGuest = (orderId: string) =>
  withTransaction(suite.db, async (tx) => {
    await tx.delete(collectionSchedule).where(eq(collectionSchedule.orderId, orderId));
  });

describe("finding a guest", () => {
  beforeEach(() => seedVenue(suite.db));

  it("finds Li Bo and Bo Li either way round", async () => {
    const liBo = await saveGuest(suite.db, "Li Bo");
    const { list } = await readyList();
    const boLi = await saveGuest(suite.db, "Bo Li");
    await saveGuest(suite.db, "Bo Derek");
    const both = [liBo, boLi].sort();
    expect((await list.find("li bo"))?.sort()).toEqual(both);
    expect((await list.find("Bo Li"))?.sort()).toEqual(both);
    expect(await list.find("li bo derek")).toEqual([]);
  });

  it("one or two letters match only the start of a word", async () => {
    const julia = await saveGuest(suite.db, "Julia Obon");
    const { list } = await readyList();
    for (const start of ["j", "ju", "o", "ob"]) expect(await list.find(start)).toEqual([julia]);
    for (const inside of ["u", "li", "bo", "n"]) expect(await list.find(inside)).toEqual([]);
    expect(await list.find("uli bon")).toEqual([julia]);
  });

  it("finds a name without its accents and an email as it is typed", async () => {
    const guest = await saveGuest(suite.db, "Zoë Noël", "Pepper.G@Example.org");
    const { list } = await readyList();
    for (const typed of ["noel", "NOËL zoe", "pepper.g@example.org", "pepper noe"])
      expect(await list.find(typed)).toEqual([guest]);
  });

  it("looks for a typed email whole, never for its words apart", async () => {
    const whole = await saveGuest(suite.db, "Ana", "marta.ruiz12@mail.example.com");
    // Every word typed, but not in a row.
    const spread = await withTransaction(suite.db, async (tx) => {
      const { id } = await seedWorkingOrder(tx, { label: "Marta Ruiz12" });
      await guestOf(tx, id, "Bruno", "bruno@mail.example.com");
      return id;
    });
    const mixed = await saveGuest(suite.db, "Ruiz12 Marta", "hello@mail.example.com");
    const { list } = await readyList();
    const typed = ["marta.ruiz12@mail.example.com", "Marta.Ruiz12@mail.exa", "ruiz12@mail"];
    for (const text of typed) expect(await list.find(text), text).toEqual([whole]);
    expect(await list.find("marta.ruiz12@mail.example.com ana")).toEqual([whole]);
    expect(await list.find("uiz12@mail.example.com")).toEqual([]);
    const all = [whole, spread, mixed].sort();
    for (const text of ["marta.ruiz12", "marta ruiz12 mail example com", "@mail.example.com"])
      expect((await list.find(text))?.sort(), text).toEqual(all);
    await deleteGuest(whole);
    for (const text of typed) expect(await list.find(text), text).toEqual([]);
  });

  it("takes number words in a row as one phone, and one by one as well", async () => {
    const together = await saveGuest(suite.db, "Guest 612345678");
    const apart = await saveGuest(suite.db, "Room 612 at 345");
    const { list } = await readyList();
    const spaced = await saveGuest(suite.db, "Lucia +34 700 111 222");
    // "345" starts with "34", so the second stands for every piece typed.
    for (const typed of ["+34 612 345", "612 345"])
      expect((await list.find(typed))?.sort(), typed).toEqual([together, apart].sort());
    await deleteGuest(together);
    expect(await list.find("612 345")).toEqual([apart]);
    expect(await list.find("lucia +34 700 111 222")).toEqual([spaced]);
  });

  it("takes typed quotes, stars and search commands as text", async () => {
    const marta = await saveGuest(suite.db, "Marta Ruiz", "marta@example.com");
    const { list, failures } = await readyList();
    expect(await list.find(`"mar*" 'ruiz' ; --`)).toEqual([marta]);
    for (const typed of [
      `marta" OR "ruiz`,
      "marta OR ruiz",
      "line:marta",
      "NEAR(marta ruiz)",
      "^x",
    ])
      expect(await list.find(typed)).toEqual([]);
    for (const typed of [`"*"`, "( )", "  "]) expect(await list.find(typed)).toEqual([]);
    expect(failures).toEqual([]);
  });
});

describe("following what is saved", () => {
  it("a sale saved between two batches is found", async () => {
    const ids = await saveManyGuests(suite.db, 300);
    let pauses = 0;
    let late = "";
    const held = openList({
      pause: async () => {
        if (++pauses !== 2) return;
        await changeGuest(suite.db, ids[0]!, { name: "Marta Early" });
        await deleteGuest(ids[1]!);
        late = await saveGuest(suite.db, "Marta Late");
      },
    });
    const build = held.list.refresh(running());
    expect(held.list.state()).toBe("preparing");
    expect(await held.list.find("marta")).toBeUndefined();
    await build;
    expect(pauses).toBeGreaterThan(2);
    // Before any search, which would write the changes itself.
    const built = held.lines().filter(({ line }) => String(line).includes("marta"));
    expect(built.map(({ id }) => id).sort()).toEqual([ids[0], late].sort());
    expect((await held.list.find("marta"))?.sort()).toEqual([ids[0], late].sort());
    expect(await held.list.find("regular")).toHaveLength(298);
    await expectSameWhenBuiltAgain(held);
  });

  it("writes many changes in steps before it answers", async () => {
    let pauses = 0;
    const held = await readyList({ pause: async () => void pauses++ });
    pauses = 0;
    await saveManyGuests(suite.db, 300);
    expect(await held.list.find("regular")).toHaveLength(300);
    expect(pauses).toBeGreaterThan(0);
    await expectSameWhenBuiltAgain(held);
  });

  it("follows a guest moved to another order when the change takes two steps", async () => {
    const ids = await saveManyGuests(suite.db, 300);
    const held = await readyList();
    const [moved, taken] = [ids[0]!, ids[299]!];
    await deleteGuest(moved);
    await withTransaction(suite.db, (tx) => tx.update(collectionSchedule).set({ email: "" }));
    await changeGuest(suite.db, taken, { orderId: moved, name: "Marta" });
    expect(await held.list.find("marta")).toEqual([moved]);
    expect(held.failures).toEqual([]);
    await expectSameWhenBuiltAgain(held);
  });

  describe("one guest", () => {
    beforeEach(() => seedVenue(suite.db));

    it("a sale that fails leaves no words", async () => {
      const held = await readyList();
      const id = await saveGuest(suite.db, "Ana");
      const written = moment();
      const refuse = moment();
      const sale = withTransaction(suite.db, async (tx) => {
        await tx.update(collectionSchedule).set({ name: "Marta" });
        await addGuest(tx, "Marta");
        written.come();
        await refuse.reached;
        throw new Error("the sale fails");
      });
      const failed = expect(sale).rejects.toThrow("the sale fails");
      await written.reached;
      try {
        expect(await held.list.find("marta")).toEqual([]);
        expect(await held.list.find("ana")).toEqual([id]);
      } finally {
        refuse.come();
        await failed;
      }
      expect(await held.list.find("marta")).toEqual([]);
      expect(await held.list.find("ana")).toEqual([id]);
      await expectSameWhenBuiltAgain(held);
    });

    it("a blanked guest is no longer found", async () => {
      const id = await saveGuest(suite.db, "Marta Ruiz", "marta@example.org");
      const held = await readyList();
      await changeGuest(suite.db, id, { name: "" });
      expect(await held.list.find("ruiz")).toEqual([]);
      expect(await held.list.find("marta")).toEqual([id]);
      await changeGuest(suite.db, id, { email: "" });
      expect(await held.list.find("marta")).toEqual([]);
      expect(held.lines()).toEqual([]);
      await expectSameWhenBuiltAgain(held);
    });

    it("a deleted row's place, taken by a new row, finds only the new one", async () => {
      await saveGuest(suite.db, "Ana");
      const old = await saveGuest(suite.db, "Marta");
      const held = await readyList();
      const place = () =>
        suite.db.get<{ n: number }>(sql`select max(rowid) as n from working_orders`)!.n;
      const deleteOrder = async (id: string) => {
        await deleteGuest(id);
        await withTransaction(suite.db, (tx) =>
          tx.delete(workingOrders).where(eq(workingOrders.id, id)),
        );
      };
      const before = place();
      await deleteOrder(old);
      const taker = await saveGuest(suite.db, "Bruno");
      expect(place()).toBe(before);
      expect(await held.list.find("marta")).toEqual([]);
      expect(await held.list.find("bruno")).toEqual([taker]);
      await deleteOrder(taker);
      expect(await held.list.find("bruno")).toEqual([]);
      await expectSameWhenBuiltAgain(held);
    });
  });
});

describe("when the list fails", () => {
  beforeEach(() => seedVenue(suite.db));

  it("the sale is saved, the search has no answer, and the next pass builds the list", async () => {
    const held = await readyList();
    held.opened[0]!.close();
    const id = await saveGuest(suite.db, "Marta");
    expect(held.list.state()).toBe("ready");
    expect(await held.list.find("marta")).toBeUndefined();
    expect(held.failures).toHaveLength(1);
    expect(held.list.state()).toBe("failed");
    expect(await held.list.find("marta")).toBeUndefined();
    await held.list.refresh(running());
    expect(held.list.state()).toBe("ready");
    expect(await held.list.find("marta")).toEqual([id]);
    expect(held.failures).toHaveLength(1);
  });

  it("a pass that cannot write what changed throws the list away", async () => {
    const held = await readyList();
    held.opened[0]!.close();
    await saveGuest(suite.db, "Marta");
    await expect(held.list.refresh(running())).rejects.toThrow("database is not open");
    expect(held.list.state()).toBe("failed");
  });

  it("a list that cannot be set up closes its database, and the next pass builds it", async () => {
    let first = true;
    const held = openList({
      open: () => {
        const memory = new DatabaseSync(":memory:");
        if (first) memory.exec("create table lines (key)");
        first = false;
        return memory;
      },
    });
    await expect(held.list.refresh(running())).rejects.toThrow("lines already exists");
    expect(held.list.state()).toBe("failed");
    expect(held.opened[0]!.isOpen).toBe(false);
    await held.list.refresh(running());
    expect(held.list.state()).toBe("ready");
  });

  it("a search under way when the list closes has no answer and is no failure", async () => {
    const reached = moment();
    const goOn = moment();
    let hold = false;
    const held = await readyList({
      pause: async () => {
        if (!hold) return;
        reached.come();
        await goOn.reached;
      },
    });
    await withTransaction(suite.db, async (tx) => {
      for (let i = 0; i < 300; i++) await addGuest(tx, `Regular ${i}`);
    });
    hold = true;
    const search = held.list.find("regular");
    await reached.reached;
    held.list.close();
    goOn.come();
    expect(await search).toBeUndefined();
    expect(held.failures).toEqual([]);
    expect(held.list.state()).toBe("preparing");
    expect(held.opened[0]!.isOpen).toBe(false);
  });
});
