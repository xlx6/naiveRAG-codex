import { Link, NavLink } from "react-router-dom";
import type { ReactNode } from "react";

export const KbWorkspaceHeader = ({
  kbId,
  name,
  description,
  action,
}: {
  kbId: string;
  name: string;
  description?: string | null;
  action?: ReactNode;
}) => {
  return (
    <section className="card kb-workspace-header">
      <div className="kb-workspace-top">
        <div>
          <Link to="/kbs" className="back-link">
            ← 返回知识库列表
          </Link>
          <h2>{name}</h2>
          <p>{description || "暂无描述"}</p>
        </div>
        {action ? <div className="kb-workspace-action">{action}</div> : null}
      </div>
      <div className="kb-subnav">
        <NavLink to={`/kbs/${kbId}/chat`}>聊天工作台</NavLink>
        <NavLink to={`/kbs/${kbId}/docs`}>文档入库台</NavLink>
      </div>
    </section>
  );
};
