import type { Transaction } from "@waitron/db";
import type { AppError, DeleteImpactRefusal } from "@waitron/shared";

/** A module's part in warning about or removing tables. */
export interface TableRemoval {
  moveZoneBookings?(tx: Transaction, zone: string, department: string, at: Date): Promise<void>;
  /**
   * At `expectedAt`, the parties still to sit down whose stay is not over. Null: everybody of those
   * days, seated guests and stays that are over included.
   */
  bookingsOnTables?(
    tx: Transaction,
    tableIds: readonly string[],
    fromDate: string,
    throughDate: string,
    expectedAt: Date | null,
  ): Promise<
    readonly {
      id: string;
      tableId: string;
      guestName: string;
      partySize: number;
      date: string;
      time: string;
    }[]
  >;
  deleteRefusals?(
    tx: Transaction,
    tableIds: readonly string[],
    now: Date,
    departmentId?: string | null,
  ): Promise<readonly DeleteImpactRefusal[]>;
  /**
   * The refusal for each of `tableIds` this module still needs; a table it lets go of has no entry.
   * A throw is not a refusal: it fails the caller, the till's floor read included.
   */
  refuse(
    tx: Transaction,
    tableIds: readonly string[],
    now: Date,
  ): Promise<ReadonlyMap<string, AppError>>;
  /** Lets go of every row naming the table, keeping `label` as text where history needs it. */
  release(tx: Transaction, tableId: string, label: string): Promise<void>;
}
