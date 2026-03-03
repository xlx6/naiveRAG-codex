import { Navigate, Route, Routes, useParams } from "react-router-dom";

import { AppShell } from "./components/AppShell";
import { RequireAuth } from "./components/RequireAuth";
import { AuditPage } from "./pages/AuditPage";
import { KbChatPage } from "./pages/KbChatPage";
import { KbDocsPage } from "./pages/KbDocsPage";
import { KbListPage } from "./pages/KbListPage";
import { LoginPage } from "./pages/LoginPage";

const KbRootRedirect = () => {
  const { kbId = "" } = useParams();
  return <Navigate to={`/kbs/${kbId}/chat`} replace />;
};

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="/kbs" element={<KbListPage />} />
        <Route path="/kbs/:kbId" element={<KbRootRedirect />} />
        <Route path="/kbs/:kbId/chat" element={<KbChatPage />} />
        <Route path="/kbs/:kbId/docs" element={<KbDocsPage />} />
        <Route path="/audits" element={<AuditPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/kbs" replace />} />
    </Routes>
  );
}

export default App;
