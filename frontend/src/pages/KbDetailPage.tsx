import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";

import { CitationSourceDrawer } from "../components/CitationSourceDrawer";
import { ProgressStepper } from "../components/ProgressStepper";
import { StatusPill } from "../components/StatusPill";
import { TracePanel } from "../components/TracePanel";
import { api, streamQa } from "../lib/api";
import type {
  Citation,
  ChunkSourceResponse,
  Conversation,
  DocumentChunkStatusResponse,
  DocumentItem,
  Job,
  KnowledgeBase,
  Message,
  QaDebugTrace,
} from "../types";

const toCitationArray = (items: Array<Record<string, unknown>>): Citation[] =>
  items.map((item, index) => ({
    doc_id: String(item.doc_id ?? ""),
    doc_name: String(item.doc_name ?? ""),
    chunk_id: String(item.chunk_id ?? `chunk-${index}`),
    snippet: String(item.snippet ?? ""),
    page: item.page === null || item.page === undefined ? null : Number(item.page),
    score: Number(item.score ?? 0),
  }));

export const KbDetailPage = () => {
  const { kbId = "" } = useParams();
  const queryClient = useQueryClient();
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [jobIds, setJobIds] = useState<string[]>([]);
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const [docView, setDocView] = useState<"jobs" | "chunks">("jobs");
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [chunkOffset, setChunkOffset] = useState(0);

  const [selectedConversationId, setSelectedConversationId] = useState<string | null | undefined>();
  const [question, setQuestion] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingAnswer, setStreamingAnswer] = useState("");
  const [streamingCitations, setStreamingCitations] = useState<Citation[]>([]);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [debugEnabled, setDebugEnabled] = useState(false);
  const [trace, setTrace] = useState<QaDebugTrace | null>(null);
  const [traceSection, setTraceSection] = useState<"vector" | "keyword" | "rrf" | "rerank">("vector");

  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);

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

  const effectiveSelectedDocId = useMemo(() => {
    const docs = docQuery.data ?? [];
    if (!docs.length) return null;
    if (selectedDocId && docs.some((doc) => doc.id === selectedDocId)) {
      return selectedDocId;
    }
    return docs[0].id;
  }, [docQuery.data, selectedDocId]);

  const chunkStatusQuery = useQuery({
    queryKey: ["doc-chunks", effectiveSelectedDocId, chunkOffset],
    queryFn: async () => {
      const { data } = await api.get<DocumentChunkStatusResponse>(`/documents/${effectiveSelectedDocId}/chunks`, {
        params: { offset: chunkOffset, limit: 20 },
      });
      return data;
    },
    enabled: Boolean(effectiveSelectedDocId),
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
  const resolvedConversationId =
    selectedConversationId === undefined ? kbConversations[0]?.id : (selectedConversationId ?? undefined);

  const messagesQuery = useQuery({
    queryKey: ["messages", resolvedConversationId],
    queryFn: async () => {
      const { data } = await api.get<Message[]>(`/conversations/${resolvedConversationId}/messages`);
      return data;
    },
    enabled: Boolean(resolvedConversationId),
    refetchInterval: 5000,
  });

  useEffect(() => {
    if (!jobIds.length) {
      return;
    }
    const timer = setInterval(async () => {
      const responses = await Promise.all(
        jobIds.map(async (id) => {
          try {
            const { data } = await api.get<Job>(`/jobs/${id}`);
            return data;
          } catch {
            return null;
          }
        }),
      );
      const map: Record<string, Job> = {};
      let allDone = true;
      for (const row of responses) {
        if (!row) continue;
        map[row.id] = row;
        if (!["completed", "failed"].includes(row.status)) {
          allDone = false;
        }
      }
      setJobs((prev) => ({ ...prev, ...map }));
      if (allDone) {
        await queryClient.invalidateQueries({ queryKey: ["docs", kbId] });
        if (effectiveSelectedDocId) {
          await queryClient.invalidateQueries({ queryKey: ["doc-chunks", effectiveSelectedDocId] });
        }
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [jobIds, kbId, queryClient, effectiveSelectedDocId]);

  const uploadMutation = useMutation({
    mutationFn: async () => {
      const formData = new FormData();
      selectedFiles.forEach((file) => formData.append("files", file));
      const { data } = await api.post<{ job_ids: string[] }>(`/kbs/${kbId}/documents:upload`, formData);
      return data;
    },
    onSuccess: (data) => {
      setJobIds((prev) => Array.from(new Set([...prev, ...data.job_ids])));
      setSelectedFiles([]);
      void queryClient.invalidateQueries({ queryKey: ["docs", kbId] });
    },
  });

  const retryMutation = useMutation({
    mutationFn: async (jobId: string) => {
      await api.post(`/jobs/${jobId}/retry`);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["docs", kbId] });
      if (effectiveSelectedDocId) {
        await queryClient.invalidateQueries({ queryKey: ["doc-chunks", effectiveSelectedDocId] });
      }
    },
  });

  const deleteDocMutation = useMutation({
    mutationFn: async (docId: string) => {
      await api.delete(`/documents/${docId}`);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["docs", kbId] });
      if (effectiveSelectedDocId) {
        await queryClient.invalidateQueries({ queryKey: ["doc-chunks", effectiveSelectedDocId] });
      }
    },
  });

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
          setSelectedConversationId(payload.conversation_id);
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

  return (
    <div className="detail-page">
      <section className="card hero-card">
        <div>
          <Link to="/kbs" className="back-link">
            ← 返回知识库列表
          </Link>
          <h2>{kbQuery.data?.name ?? "知识库"}</h2>
          <p>{kbQuery.data?.description || "暂无描述"}</p>
        </div>
        <div className="hero-metrics">
          <div>
            <strong>{docQuery.data?.length ?? 0}</strong>
            <span>文档数</span>
          </div>
          <div>
            <strong>{kbConversations.length}</strong>
            <span>会话数</span>
          </div>
        </div>
      </section>

      <section className="detail-grid">
        <div className="left-column">
          <section className="card">
            <div className="section-head">
              <h3>文档与入库</h3>
              <div className="view-switch">
                <button type="button" className={docView === "jobs" ? "active" : ""} onClick={() => setDocView("jobs")}>
                  任务状态
                </button>
                <button
                  type="button"
                  className={docView === "chunks" ? "active" : ""}
                  onClick={() => setDocView("chunks")}
                >
                  切分结果
                </button>
              </div>
            </div>
            <div className="upload-row">
              <input
                multiple
                type="file"
                accept=".md,.txt,.pdf"
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  setSelectedFiles(Array.from(event.target.files ?? []))
                }
              />
              <button
                type="button"
                disabled={!selectedFiles.length || uploadMutation.isPending}
                onClick={() => uploadMutation.mutate()}
              >
                {uploadMutation.isPending ? "上传中..." : "上传并入库"}
              </button>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>文件</th>
                    <th>状态</th>
                    <th>大小</th>
                    <th>更新时间</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {docQuery.data?.map((doc) => (
                    <tr
                      key={doc.id}
                      className={effectiveSelectedDocId === doc.id ? "row-selected" : ""}
                      onClick={() => {
                        setSelectedDocId(doc.id);
                        setChunkOffset(0);
                      }}
                    >
                      <td>{doc.filename}</td>
                      <td>
                        <StatusPill status={doc.status} />
                      </td>
                      <td>{(doc.size / 1024).toFixed(1)} KB</td>
                      <td>{new Date(doc.updated_at).toLocaleString()}</td>
                      <td className="row-actions">
                        <button type="button" className="btn-ghost" onClick={() => deleteDocMutation.mutate(doc.id)}>
                          删除
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {docView === "jobs" && jobIds.length ? (
              <div className="job-list">
                <h4>任务队列</h4>
                {jobIds.map((id) => {
                  const job = jobs[id];
                  return (
                    <div key={id} className="job-row">
                      <span>{id.slice(0, 8)}</span>
                      <StatusPill status={job?.status ?? "pending"} />
                      <span>{job?.progress ?? 0}%</span>
                      {job?.status === "failed" ? (
                        <button type="button" className="btn-ghost" onClick={() => retryMutation.mutate(job.id)}>
                          重试
                        </button>
                      ) : (
                        <span>-</span>
                      )}
                      {job?.error_message ? <small>{job.error_message}</small> : null}
                    </div>
                  );
                })}
              </div>
            ) : null}

            {docView === "chunks" ? (
              <div className="chunk-panel">
                <div className="chunk-head">
                  <h4>切分状态</h4>
                  {chunkStatusQuery.data?.latest_job ? (
                    <StatusPill status={chunkStatusQuery.data.latest_job.status} />
                  ) : (
                    <span>暂无任务</span>
                  )}
                </div>
                {chunkStatusQuery.data?.latest_job ? (
                  <ProgressStepper
                    status={chunkStatusQuery.data.latest_job.status}
                    progress={chunkStatusQuery.data.latest_job.progress}
                  />
                ) : null}
                <p className="chunk-stat">
                  总分块: <strong>{chunkStatusQuery.data?.total_chunks ?? 0}</strong>
                </p>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>token</th>
                        <th>page</th>
                        <th>片段预览</th>
                      </tr>
                    </thead>
                    <tbody>
                      {chunkStatusQuery.data?.items.map((chunk) => (
                        <tr key={chunk.chunk_id}>
                          <td>{chunk.chunk_index}</td>
                          <td>{chunk.token_count}</td>
                          <td>{chunk.page ?? "-"}</td>
                          <td>{chunk.snippet}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="pagination">
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={chunkOffset === 0}
                    onClick={() => setChunkOffset((prev) => Math.max(0, prev - 20))}
                  >
                    上一页
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={!chunkStatusQuery.data || chunkOffset + 20 >= chunkStatusQuery.data.total_chunks}
                    onClick={() => setChunkOffset((prev) => prev + 20)}
                  >
                    下一页
                  </button>
                </div>
              </div>
            ) : null}
          </section>
        </div>

        <div className="middle-column">
          <section className="card conversations">
            <h3>会话</h3>
            {kbConversations.map((conv) => (
              <button
                key={conv.id}
                className={conv.id === resolvedConversationId ? "selected" : ""}
                onClick={() => setSelectedConversationId(conv.id)}
                type="button"
              >
                {conv.title}
              </button>
            ))}
            <button type="button" className="new-conv" onClick={() => setSelectedConversationId(undefined)}>
              + 新会话
            </button>
          </section>

          <section className="card chat-panel">
            <div className="section-head">
              <h3>问答</h3>
              <label className="debug-toggle">
                <input
                  type="checkbox"
                  checked={debugEnabled}
                  onChange={(event) => setDebugEnabled(event.target.checked)}
                />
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
              <textarea
                placeholder="请输入问题..."
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
              />
              <button type="button" disabled={!question.trim() || isStreaming} onClick={handleAsk}>
                {isStreaming ? "生成中..." : "提问"}
              </button>
            </div>
          </section>
        </div>

        <div className="right-column">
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
