import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppLayout } from "./components/AppLayout";
import { useMe } from "./lib/session";
import { useApplyTheme } from "./lib/theme";
import { BoardPage } from "./pages/BoardPage";
import { DashboardPage } from "./pages/DashboardPage";
import { IssueDetailPage } from "./pages/IssueDetailPage";
import { IssueListPage } from "./pages/IssueListPage";
import { MembersPage } from "./pages/MembersPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { SearchPage } from "./pages/SearchPage";
import { SignInPage } from "./pages/SignInPage";

function LoadingScreen() {
  return (
    <main className="center-screen">
      <div className="loading-card">Loading VerityGate tasks…</div>
    </main>
  );
}

function Protected() {
  const location = useLocation();
  const me = useMe();
  if (me.isLoading) return <LoadingScreen />;
  if (!me.data) return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  return <AppLayout user={me.data} />;
}

export default function App() {
  const me = useMe();
  useApplyTheme(me.data);

  return (
    <Routes>
      <Route path="/signin" element={<SignInPage />} />
      <Route path="/login" element={<Navigate to="/signin" replace />} />
      <Route element={<Protected />}>
        <Route index element={<ProjectsPage />} />
        <Route path="/projects/:projectKey" element={<IssueListPage />} />
        <Route path="/projects/:projectKey/board" element={<BoardPage />} />
        <Route path="/projects/:projectKey/members" element={<MembersPage />} />
        <Route path="/issues/:issueKey" element={<IssueDetailPage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/dashboard" element={<DashboardPage section="overview" />} />
        <Route path="/dashboard/users" element={<DashboardPage section="users" />} />
        <Route path="/dashboard/projects" element={<DashboardPage section="projects" />} />
        <Route path="/dashboard/issues" element={<DashboardPage section="issues" />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
