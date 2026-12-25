"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { clientsQueryKey } from "@/hooks/use-clients";
import { messageForError } from "@/lib/api-error";
import type { CatalogRate, RateKind } from "@/lib/schemas/rates";
import type { RateFields } from "@/lib/rate-changes";

export const ratesQueryKey = ["rates"] as const;

/** Every item and hourly rate of the user. Also changed from other forms, so it re-reads on each visit. */
export function useRates() {
  return useQuery({
    queryKey: ratesQueryKey,
    refetchOnMount: "always",
    queryFn: async (): Promise<CatalogRate[]> => {
      const res = await fetch("/api/rates");
      const body = await res.json();
      if (!body.success) throw new Error("rates request failed");
      return body.data;
    },
  });
}

export type RateWrite =
  | { type: "add"; clientId: string; kind: RateKind; fields: RateFields }
  | { type: "update"; id: string; fields: RateFields }
  | { type: "remove"; id: string };

/** Add / edit / remove one rate. Rejects with a message ready to show. */
export function useWriteRate() {
  const queryClient = useQueryClient();
  const t = useTranslations();
  return useMutation({
    mutationFn: async (write: RateWrite): Promise<void> => {
      const url = write.type === "add" ? "/api/rates" : `/api/rates/${write.id}`;
      const method = write.type === "add" ? "POST" : write.type === "update" ? "PATCH" : "DELETE";
      const payload =
        write.type === "add"
          ? { ...write.fields, clientId: write.clientId, kind: write.kind }
          : write.type === "update"
            ? write.fields
            : undefined;
      let body;
      try {
        const res = await fetch(url, {
          method,
          ...(payload ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) } : {}),
        });
        body = await res.json();
      } catch (error) {
        console.error("Error saving rate:", error);
        throw new Error(t("errors.SERVER_ERROR"));
      }
      if (!body.success) throw new Error(messageForError(body, t));
    },
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: clientsQueryKey });
      await queryClient.invalidateQueries({ queryKey: ratesQueryKey });
    },
  });
}
