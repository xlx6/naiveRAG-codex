import { Navigate, Route, Routes } from "react-router-dom";

import { AppShell } from "./components/AppShell";
import { RequireAuth } from "./components/RequireAuth";
import { AuditPage } from "./pages/AuditPage";
import { KbDetailPage } from "./pages/KbDetailPage";
import { KbListPage } from "./pages/KbListPage";
import { LoginPage } from "./pages/LoginPage";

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
        <Route path="/kbs/:kbId" element={<KbDetailPage />} />
        <Route path="/audits" element={<AuditPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/kbs" replace />} />
    </Routes>
  );
}

export default App;
