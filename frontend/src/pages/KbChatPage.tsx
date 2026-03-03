import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { CitationSourceDrawer } from "../components/CitationSourceDrawer";
import { KbWorkspaceHeader } from "../components/KbWorkspaceHeader";
import { TracePanel } from "../components/TracePanel";
import { useKbWorkspace } from "../hooks/useKbWorkspace";
import { api, streamQa } from "../lib/api";
import type { Citation, ChunkSourceResponse, Message, QaDebugTrace } from "../types";
import "../styles/kb-chat.css";

const toCitationArray = (items: Array<Record<string, unknown>>): Citation[] =>
  items.map((item, index) => ({
    doc_id: String(item.doc_id ?? ""),
    doc_name: String(item.doc_name ?? ""),
    chunk_id: String(item.chunk_id ?? `chunk-${index}`),
    snippet: String(item.snippet ?? ""),
    page: item.page === null || item.page === undefined ? null : Number(item.page),
    score: Number(item.score ?? 0),
  }));

const readSession = (key: string): string | null => {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeSession = (key: string, value: string) => {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage write errors.
  }
};

const removeSession = (key: string) => {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage write errors.
  }
};

export const KbChatPage = () => {
  const { kbId = "" } = useParams();
  const queryClient = useQueryClient();
  const { kbQuery, docQuery, kbConversations } = useKbWorkspace(kbId);

  const conversationStorageKey = `kb:${kbId}:conversation_id`;
  const debugStorageKey = `kb:${kbId}:debug`;
  const persistedConversationId = kbId ? readSession(conversationStorageKey) : null;
  const persistedDebugEnabled = kbId ? readSession(debugStorageKey) === "1" : false;

  const [conversationOverrides, setConversationOverrides] = useState<Record<string, string | null | undefined>>({});
  const [debugOverrides, setDebugOverrides] = useState<Record<string, boolean | undefined>>({});
  const [question, setQuestion] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingAnswer, setStreamingAnswer] = useState("");
  const [streamingCitations, setStreamingCitations] = useState<Citation[]>([]);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [trace, setTrace] = useState<QaDebugTrace | null>(null);
  const [traceSection, setTraceSection] = useState<"vector" | "keyword" | "rrf" | "rerank">("vector");
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);

  const selectedConversationId = useMemo(() => {
    const localChoice = conversationOverrides[kbId];
    if (localChoice !== undefined) {
      return localChoice;
    }
    if (persistedConversationId && kbConversations.some((conv) => conv.id === persistedConversationId)) {
      return persistedConversationId;
    }
    return undefined;
  }, [conversationOverrides, kbConversations, kbId, persistedConversationId]);

  const resolvedConversationId =
    selectedConversationId === undefined ? kbConversations[0]?.id : (selectedConversationId ?? undefined);

  const debugEnabled = debugOverrides[kbId] ?? persistedDebugEnabled;

  const messagesQuery = useQuery({
    queryKey: ["messages", resolvedConversationId],
    queryFn: async () => {
      const { data } = await api.get<Message[]>(`/conversations/${resolvedConversationId}/messages`);
      return data;
    },
    enabled: Boolean(resolvedConversationId),
    refetchInterval: 5000,
  });

  const sourceQuery = useQuery({
    queryKey: ["chunk-source", activeCitation?.chunk_id],
    queryFn: async () => {
      const { data } = await api.get<ChunkSourceResponse>(`/chunks/${activeCitation?.chunk_id}`, {
        params: { window: 1 },
      });
      return data;
    },
    enabled: Boolean(activeCitation?.chunk_id),
  });

  const mergedMessages = useMemo(() => {
    const history = messagesQuery.data ?? [];
    const extra: Array<Pick<Message, "id" | "conversation_id" | "role" | "content" | "citations_json" | "created_at">> =
      [];
    if (pendingQuestion) {
      extra.push({
        id: "pending-user",
        conversation_id: resolvedConversationId ?? "",
        role: "user",
        content: pendingQuestion,
        citations_json: [],
        created_at: new Date().toISOString(),
      });
    }
    if (streamingAnswer) {
      extra.push({
        id: "pending-assistant",
        conversation_id: resolvedConversationId ?? "",
        role: "assistant",
        content: streamingAnswer,
        citations_json: streamingCitations,
        created_at: new Date().toISOString(),
      });
    }
    return [...history, ...extra];
  }, [messagesQuery.data, pendingQuestion, resolvedConversationId, streamingAnswer, streamingCitations]);

  const setConversation = (conversationId: string) => {
    setConversationOverrides((prev) => ({ ...prev, [kbId]: conversationId }));
    writeSession(conversationStorageKey, conversationId);
  };

  const createNewConversation = () => {
    setConversationOverrides((prev) => ({ ...prev, [kbId]: null }));
    removeSession(conversationStorageKey);
  };

  const setDebugMode = (enabled: boolean) => {
    setDebugOverrides((prev) => ({ ...prev, [kbId]: enabled }));
    writeSession(debugStorageKey, enabled ? "1" : "0");
  };

  const handleAsk = async () => {
    const text = question.trim();
    if (!text || isStreaming) return;

    setQuestion("");
    setPendingQuestion(text);
    setStreamingAnswer("");
    setStreamingCitations([]);
    setTrace(null);
    setIsStreaming(true);
    try {
      await streamQa(
        kbId,
        {
          question: text,
          conversation_id: selectedConversationId ?? undefined,
          top_k: 8,
          stream: true,
          debug: debugEnabled,
        },
        (delta) => setStreamingAnswer((prev) => prev + delta),
        (incomingTrace) => setTrace(incomingTrace),
        async (payload) => {
          setConversation(payload.conversation_id);
          setStreamingCitations(toCitationArray(payload.citations));
          if (payload.debug_trace) {
            setTrace(payload.debug_trace);
          }
          setIsStreaming(false);
          setPendingQuestion(null);
          await queryClient.invalidateQueries({ queryKey: ["conversations"] });
          await queryClient.invalidateQueries({ queryKey: ["messages", payload.conversation_id] });
        },
      );
    } catch {
      setIsStreaming(false);
      setPendingQuestion(null);
      setStreamingAnswer("流式回答失败，请稍后重试。");
    }
  };

  return (
    <div className="kb-chat-page">
      <KbWorkspaceHeader
        kbId={kbId}
        name={kbQuery.data?.name ?? "知识库"}
        description={kbQuery.data?.description}
        action={
          <div className="kb-workspace-action-stack">
            <div className="kb-metric">
              <strong>{docQuery.data?.length ?? 0}</strong>
              <span>文档</span>
            </div>
            <div className="kb-metric">
              <strong>{kbConversations.length}</strong>
              <span>会话</span>
            </div>
            <Link to={`/kbs/${kbId}/docs`} className="btn-ghost">
              前往文档入库台
            </Link>
          </div>
        }
      />

      <section className="kb-chat-layout">
        <aside className="card kb-chat-conversations">
          <h3>会话列表</h3>
          <div className="kb-chat-conversation-list">
            {kbConversations.map((conv) => (
              <button
                key={conv.id}
                className={conv.id === resolvedConversationId ? "selected" : ""}
                onClick={() => setConversation(conv.id)}
                type="button"
              >
                {conv.title}
              </button>
            ))}
          </div>
          <button type="button" className="new-conv" onClick={createNewConversation}>
            + 新会话
          </button>
        </aside>

        <section className="card kb-chat-main">
          <div className="section-head">
            <h3>问答</h3>
            <label className="debug-toggle">
              <input type="checkbox" checked={debugEnabled} onChange={(event) => setDebugMode(event.target.checked)} />
              调试模式
            </label>
          </div>
          <div className="chat-history">
            {mergedMessages.map((msg) => (
              <div className={`chat-bubble ${msg.role}`} key={msg.id}>
                <strong>{msg.role === "user" ? "你" : "助手"}</strong>
                <p>{msg.content}</p>
                {msg.citations_json.length ? (
                  <div className="citations">
                    {msg.citations_json.map((citation) => (
                      <button
                        key={citation.chunk_id}
                        type="button"
                        className="citation-chip"
                        onClick={() => setActiveCitation(citation)}
                      >
                        {citation.doc_name} {citation.page ? `p.${citation.page}` : ""}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          <div className="ask-box">
            <textarea placeholder="请输入问题..." value={question} onChange={(event) => setQuestion(event.target.value)} />
            <button type="button" disabled={!question.trim() || isStreaming} onClick={handleAsk}>
              {isStreaming ? "生成中..." : "提问"}
            </button>
          </div>
        </section>

        <div className="kb-chat-trace">
          <TracePanel trace={trace} activeSection={traceSection} onSectionChange={setTraceSection} />
        </div>
      </section>

      <CitationSourceDrawer
        open={Boolean(activeCitation)}
        citation={activeCitation}
        source={sourceQuery.data ?? null}
        loading={sourceQuery.isLoading}
        onClose={() => setActiveCitation(null)}
      />
    </div>
  );
};
