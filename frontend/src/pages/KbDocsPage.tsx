import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { KbWorkspaceHeader } from "../components/KbWorkspaceHeader";
import { ProgressStepper } from "../components/ProgressStepper";
import { StatusPill } from "../components/StatusPill";
import { useKbWorkspace } from "../hooks/useKbWorkspace";
import { api } from "../lib/api";
import type { DocumentChunkStatusResponse, Job } from "../types";
import "../styles/kb-docs.css";

export const KbDocsPage = () => {
  const { kbId = "" } = useParams();
  const queryClient = useQueryClient();
  const { kbQuery, docQuery, kbConversations } = useKbWorkspace(kbId);

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [jobIds, setJobIds] = useState<string[]>([]);
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const [docView, setDocView] = useState<"jobs" | "chunks">("jobs");
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [chunkOffset, setChunkOffset] = useState(0);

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

  return (
    <div className="kb-docs-page">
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
            <Link to={`/kbs/${kbId}/chat`} className="btn-ghost">
              前往聊天工作台
            </Link>
          </div>
        }
      />

      <section className="card kb-docs-main">
        <div className="section-head">
          <h3>文档上传与索引</h3>
          <div className="view-switch">
            <button type="button" className={docView === "jobs" ? "active" : ""} onClick={() => setDocView("jobs")}>
              任务状态
            </button>
            <button type="button" className={docView === "chunks" ? "active" : ""} onClick={() => setDocView("chunks")}>
              切分结果
            </button>
          </div>
        </div>

        <div className="upload-row">
          <input
            multiple
            type="file"
            accept=".md,.txt,.pdf"
            onChange={(event: ChangeEvent<HTMLInputElement>) => setSelectedFiles(Array.from(event.target.files ?? []))}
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
      </section>

      {docView === "jobs" ? (
        <section className="card">
          <h3>入库任务</h3>
          {jobIds.length ? (
            <div className="job-list">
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
          ) : (
            <p className="hint">上传后可在这里查看任务进度。</p>
          )}
        </section>
      ) : (
        <section className="card">
          <div className="chunk-head">
            <h3>切分结果</h3>
            {chunkStatusQuery.data?.latest_job ? <StatusPill status={chunkStatusQuery.data.latest_job.status} /> : null}
          </div>
          {chunkStatusQuery.data?.latest_job ? (
            <ProgressStepper
              status={chunkStatusQuery.data.latest_job.status}
              progress={chunkStatusQuery.data.latest_job.progress}
            />
          ) : (
            <p className="hint">当前文档暂无可用分块。</p>
          )}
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
        </section>
      )}
    </div>
  );
};
