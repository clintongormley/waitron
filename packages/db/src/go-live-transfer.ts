/** What going live copies inside one box beyond `CORE_CONFIGURATION_TRANSFER`. It holds pairing
 * secrets, so nothing that writes a file may read it. */
export const CORE_BOX_TRANSFER = {
  tables: [
    { name: "print_agents", omit: ["last_seen_at"] },
    {
      name: "devices",
      omit: ["last_seen_at", "battery_level", "battery_charging", "battery_reported_at"],
      references: ["card_reader_id"],
      clears: { card_reader_id: ["card_reader_id"] },
      jsonReferences: [{ column: "made_here_station_ids", paths: [["*"]] }],
    },
    {
      name: "device_approved_profiles",
      jsonReferences: [{ column: "zone_ids", paths: [["*"]] }],
    },
  ],
  columns: {
    floor_zones: {
      columns: ["order_device_ids"],
      jsonReferences: [{ column: "order_device_ids", paths: [["*"]] }],
    },
    dining_tables: { columns: ["order_code_generation", "order_code_hash"] },
    printers: {
      columns: ["poll_token_hash", "agent_id", "held_by_device_id", "held_at"],
      // `printers_held_pair_ck` allows both or neither.
      clears: { held_by_device_id: ["held_by_device_id", "held_at"] },
    },
    device_profiles: {
      columns: ["card_readers"],
      jsonReferences: [{ column: "card_readers", paths: [["ids", "*"], ["defaultId"]] }],
    },
  },
} as const;
