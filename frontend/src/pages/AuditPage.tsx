import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { api } from "../lib/api";
import type { AuditItem } from "../types";

export const AuditPage = () => {
  const [action, setAction] = useState("");
  const auditQuery = useQuery({
    queryKey: ["audits", action],
    queryFn: async () => {
      const { data } = await api.get<AuditItem[]>("/audits", {
        params: {
          limit: 200,
          action: action || undefined,
        },
      });
      return data;
    },
    refetchInterval: 10000,
  });

  return (
    <div className="page-grid">
      <section className="card">
        <h2>审计日志（保留 90 天）</h2>
        <div className="filter-row">
          <input
            placeholder="按 action 过滤，如 qa.answered"
            value={action}
            onChange={(event) => setAction(event.target.value)}
          />
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>时间</th>
                <th>动作</th>
                <th>资源</th>
                <th>追踪ID</th>
              </tr>
            </thead>
            <tbody>
              {auditQuery.data?.map((row) => (
                <tr key={row.id}>
                  <td>{new Date(row.created_at).toLocaleString()}</td>
                  <td>{row.action}</td>
                  <td>
                    {row.resource_type}:{row.resource_id}
                  </td>
                  <td>{row.trace_id.slice(0, 12)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
