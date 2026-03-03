import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { api } from "../lib/api";
import type { Conversation, DocumentItem, KnowledgeBase } from "../types";

export const useKbWorkspace = (kbId: string) => {
  const kbQuery = useQuery({
    queryKey: ["kb", kbId],
    queryFn: async () => {
      const { data } = await api.get<KnowledgeBase>(`/kbs/${kbId}`);
      return data;
    },
    enabled: Boolean(kbId),
  });

  const docQuery = useQuery({
    queryKey: ["docs", kbId],
    queryFn: async () => {
      const { data } = await api.get<DocumentItem[]>(`/kbs/${kbId}/documents`);
      return data;
    },
    enabled: Boolean(kbId),
    refetchInterval: 8000,
  });

  const conversationsQuery = useQuery({
    queryKey: ["conversations"],
    queryFn: async () => {
      const { data } = await api.get<Conversation[]>("/conversations");
      return data;
    },
    refetchInterval: 10000,
  });

  const kbConversations = useMemo(
    () => (conversationsQuery.data ?? []).filter((conv) => conv.kb_id === kbId),
    [conversationsQuery.data, kbId],
  );

  return {
    kbQuery,
    docQuery,
    conversationsQuery,
    kbConversations,
  };
};
