import { findAdministrativeArea, type AddressAutocompleteProvider } from "@waitron/country";
import { makeBrowserUuid } from "@waitron/shared";
import { getCountryPack } from "./registry.js";

export type CloudAddressOperation =
  | { kind: "available" }
  | { kind: "suggest"; workflowId: string; query: string; language: "en" | "es" }
  | ({ kind: "validate"; workflowId: string } & (
      { selectedText: string } | { selectedPlaceId: string }
    ));

export interface CloudAddressReply {
  available?: boolean;
  candidates?: { text: string; placeId?: string }[];
  fields?: {
    addressLine1: string;
    addressLine2: string | null;
    postalCode: string;
    city: string;
    province: string;
    countryCode: "ES";
  };
}

const attribution = "Google Maps";

export async function cloudAddressProvider(
  lookup: (operation: CloudAddressOperation, signal?: AbortSignal) => Promise<CloudAddressReply>,
  language: () => "en" | "es",
  { allowPartial = false }: { allowPartial?: boolean } = {},
): Promise<AddressAutocompleteProvider | undefined> {
  if (!(await lookup({ kind: "available" })).available) return;
  const workflows = new Map<string, { id: string; placeIds: Set<string> }>();
  const spain = getCountryPack("ES")!;
  return {
    async suggest({ query, sessionToken }, ...options) {
      const workflow = workflows.get(sessionToken) ?? {
        id: makeBrowserUuid(),
        placeIds: new Set<string>(),
      };
      workflows.set(sessionToken, workflow);
      try {
        const { candidates } = await lookup(
          { kind: "suggest", workflowId: workflow.id, query, language: language() },
          ...options,
        );
        return (candidates ?? []).map(({ text, placeId }) => {
          if (placeId !== undefined) workflow.placeIds.add(placeId);
          return { id: placeId ?? text, label: text, secondaryLabel: attribution };
        });
      } catch (error) {
        if (
          (error as { code?: unknown } | null)?.code === "cloud.address_lookup_expired" &&
          workflows.get(sessionToken) === workflow
        )
          workflows.delete(sessionToken);
        throw error;
      }
    },
    async resolve({ suggestionId, sessionToken }, ...options) {
      const workflow = workflows.get(sessionToken);
      if (workflow === undefined) throw new Error("No address search");
      workflows.delete(sessionToken);
      const selected = workflow.placeIds.has(suggestionId)
        ? { selectedPlaceId: suggestionId }
        : { selectedText: suggestionId };
      const { fields } = await lookup(
        { kind: "validate", workflowId: workflow.id, ...selected },
        ...options,
      );
      if (
        fields === undefined ||
        (!allowPartial &&
          (!fields.addressLine1.trim() || !fields.postalCode.trim() || !fields.city.trim()))
      )
        throw new Error("Incomplete address fields");
      const area = findAdministrativeArea(spain, fields.province);
      return {
        attribution,
        lines: fields.addressLine2
          ? [fields.addressLine1, fields.addressLine2]
          : [fields.addressLine1],
        locality: fields.city,
        postalCode: fields.postalCode,
        countryCode: fields.countryCode,
        ...(area && { administrativeAreaCode: area.code }),
      };
    },
  };
}
