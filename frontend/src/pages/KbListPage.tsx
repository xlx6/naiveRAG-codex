import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { api } from "../lib/api";
import type { KnowledgeBase } from "../types";

export const KbListPage = () => {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  const kbQuery = useQuery({
    queryKey: ["kbs"],
    queryFn: async () => {
      const { data } = await api.get<KnowledgeBase[]>("/kbs");
      return data;
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      await api.post("/kbs", { name, description });
    },
    onSuccess: async () => {
      setName("");
      setDescription("");
      await queryClient.invalidateQueries({ queryKey: ["kbs"] });
    },
    onError: () => setError("创建知识库失败"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (kbId: string) => {
      await api.delete(`/kbs/${kbId}`);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["kbs"] });
    },
  });

  return (
    <div className="page-grid">
      <section className="card">
        <h2>创建知识库</h2>
        <div className="form-grid">
          <input
            placeholder="知识库名称"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <textarea
            placeholder="描述（可选）"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          {error ? <div className="error">{error}</div> : null}
          <button
            type="button"
            disabled={!name.trim() || createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            {createMutation.isPending ? "创建中..." : "创建知识库"}
          </button>
        </div>
      </section>

      <section className="card">
        <h2>知识库列表</h2>
        {kbQuery.isLoading ? <p>加载中...</p> : null}
        {kbQuery.data?.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>名称</th>
                  <th>文档数</th>
                  <th>更新时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {kbQuery.data.map((kb) => (
                  <tr key={kb.id}>
                    <td>
                      <Link to={`/kbs/${kb.id}/chat`}>{kb.name}</Link>
                    </td>
                    <td>{kb.document_count}</td>
                    <td>{new Date(kb.updated_at).toLocaleString()}</td>
                    <td className="row-actions">
                      <Link to={`/kbs/${kb.id}/chat`}>进入</Link>
                      <button type="button" onClick={() => deleteMutation.mutate(kb.id)}>
                        删除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>暂无知识库</p>
        )}
      </section>
    </div>
  );
};
