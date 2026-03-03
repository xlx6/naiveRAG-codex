import { NavLink, Outlet } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

export const AppShell = () => {
  const { user, logout } = useAuth();
  return (
    <div className="shell">
      <aside className="sidebar">
        <h1>RAG Console</h1>
        <p className="hint">Qwen 知识库问答系统</p>
        <nav>
          <NavLink to="/kbs">知识库</NavLink>
          <NavLink to="/audits">审计日志</NavLink>
        </nav>
        <div className="sidebar-footer">
          <span>{user?.username}</span>
          <button onClick={logout} type="button">
            退出
          </button>
        </div>
      </aside>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
};
