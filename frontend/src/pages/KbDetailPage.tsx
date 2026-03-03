import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";

import { api, streamQa } from "../lib/api";
import type { Citation, Conversation, DocumentItem, Job, KnowledgeBase, Message } from "../types";

const toCitationArray = (items: Array<Record<string, unknown>>): Citation[] =>
  items.map((item, index) => ({
    doc_id: String(item.doc_id ?? ""),
    doc_name: String(item.doc_name ?? ""),
    chunk_id: String(item.chunk_id ?? `chunk-${index}`),
    snippet: String(item.snippet ?? ""),
    page: item.page ? Number(item.page) : null,
    score: Number(item.score ?? 0),
  }));

export const KbDetailPage = () => {
  const { kbId = "" } = useParams();
  const queryClient = useQueryClient();
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [jobIds, setJobIds] = useState<string[]>([]);
  const [jobs, setJobs] = useState<Record<string, Job>>({});

  const [selectedConversationId, setSelectedConversationId] = useState<string | null | undefined>();
  const [question, setQuestion] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingAnswer, setStreamingAnswer] = useState("");
  const [streamingCitations, setStreamingCitations] = useState<Citation[]>([]);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);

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
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [jobIds, kbId, queryClient]);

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
    },
  });

  const deleteDocMutation = useMutation({
    mutationFn: async (docId: string) => {
      await api.delete(`/documents/${docId}`);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["docs", kbId] });
    },
  });

  const handleAsk = async () => {
    const text = question.trim();
    if (!text || isStreaming) return;

    setQuestion("");
    setPendingQuestion(text);
    setStreamingAnswer("");
    setStreamingCitations([]);
    setIsStreaming(true);
    try {
      await streamQa(
        kbId,
        { question: text, conversation_id: selectedConversationId ?? undefined, top_k: 8, stream: true },
        (delta) => setStreamingAnswer((prev) => prev + delta),
        async (payload) => {
          setSelectedConversationId(payload.conversation_id);
          setStreamingCitations(toCitationArray(payload.citations));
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
    <div className="detail-layout">
      <section className="card">
        <Link to="/kbs" className="back-link">
          ← 返回知识库列表
        </Link>
        <h2>{kbQuery.data?.name ?? "知识库"}</h2>
        <p>{kbQuery.data?.description || "暂无描述"}</p>
      </section>

      <section className="card">
        <h3>文档上传与状态</h3>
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
                <th>大小</th>
                <th>状态</th>
                <th>更新时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {docQuery.data?.map((doc) => (
                <tr key={doc.id}>
                  <td>{doc.filename}</td>
                  <td>{(doc.size / 1024).toFixed(1)} KB</td>
                  <td>{doc.status}</td>
                  <td>{new Date(doc.updated_at).toLocaleString()}</td>
                  <td className="row-actions">
                    <button type="button" onClick={() => deleteDocMutation.mutate(doc.id)}>
                      删除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {jobIds.length ? (
          <div className="job-list">
            <h4>任务队列</h4>
            {jobIds.map((id) => {
              const job = jobs[id];
              return (
                <div key={id} className="job-row">
                  <span>{id.slice(0, 8)}</span>
                  <span>{job?.status ?? "pending"}</span>
                  <span>{job?.progress ?? 0}%</span>
                  {job?.status === "failed" ? (
                    <button type="button" onClick={() => retryMutation.mutate(job.id)}>
                      重试
                    </button>
                  ) : null}
                  {job?.error_message ? <small>{job.error_message}</small> : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </section>

      <section className="chat-section">
        <div className="card conversations">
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
          <button type="button" onClick={() => setSelectedConversationId(undefined)}>
            + 新会话
          </button>
        </div>
        <div className="card chat-panel">
          <h3>问答</h3>
          <div className="chat-history">
            {mergedMessages.map((msg) => (
              <div className={`chat-bubble ${msg.role}`} key={msg.id}>
                <strong>{msg.role === "user" ? "你" : "助手"}</strong>
                <p>{msg.content}</p>
                {msg.citations_json.length ? (
                  <div className="citations">
                    {msg.citations_json.map((citation) => (
                      <span key={citation.chunk_id}>
                        {citation.doc_name} {citation.page ? `p.${citation.page}` : ""}
                      </span>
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
        </div>
      </section>
    </div>
  );
};
