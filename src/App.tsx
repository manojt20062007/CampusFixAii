import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { LoadingState } from './components/StateFeedback';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { DashboardPage } from './pages/DashboardPage';
import { IncidentDetailPage } from './pages/IncidentDetailPage';
import { IncidentsListPage } from './pages/IncidentsListPage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { NewComplaintPage } from './pages/NewComplaintPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { SuperAdminPage } from './pages/SuperAdminPage';
import { TenantAdminPage } from './pages/TenantAdminPage';

const RequireTenantAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  const { slug } = useParams<{ slug: string }>();
  if (loading) return <div className="p-8"><LoadingState /></div>;
  if (!user) return <Navigate to={slug ? `/t/${slug}/login` : '/'} replace />;
  return <>{children}</>;
};

const RequireSuperAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-8"><LoadingState /></div>;
  if (!user || user.role !== 'SUPER_ADMIN') return <Navigate to="/super/login" replace />;
  return <>{children}</>;
};

export const App: React.FC = () => (
  <AuthProvider>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />

        {/* SaaS Super Admin */}
        <Route path="/super/login" element={<LoginPage isSuperAdmin />} />
        <Route
          path="/super"
          element={
            <RequireSuperAuth>
              <SuperAdminPage />
            </RequireSuperAuth>
          }
        />

        {/* Tenant-scoped portals: /t/:slug/... */}
        <Route path="/t/:slug/login" element={<LoginPage />} />
        <Route
          path="/t/:slug"
          element={
            <RequireTenantAuth>
              <DashboardPage />
            </RequireTenantAuth>
          }
        />
        <Route
          path="/t/:slug/new"
          element={
            <RequireTenantAuth>
              <NewComplaintPage />
            </RequireTenantAuth>
          }
        />
        <Route
          path="/t/:slug/incidents"
          element={
            <RequireTenantAuth>
              <IncidentsListPage />
            </RequireTenantAuth>
          }
        />
        <Route
          path="/t/:slug/incidents/:id"
          element={
            <RequireTenantAuth>
              <IncidentDetailPage />
            </RequireTenantAuth>
          }
        />
        <Route
          path="/t/:slug/notifications"
          element={
            <RequireTenantAuth>
              <NotificationsPage />
            </RequireTenantAuth>
          }
        />
        <Route
          path="/t/:slug/admin"
          element={
            <RequireTenantAuth>
              <TenantAdminPage />
            </RequireTenantAuth>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </AuthProvider>
);

export default App;
