import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Plus, Shield } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { ErrorState, LoadingState, PermissionDeniedState } from '../components/StateFeedback';
import { apiRequest, ApiError } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { AuditLog, Tenant } from '../types/domain';

export const SuperAdminPage: React.FC = () => {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; status?: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [slug, setSlug] = useState('');
  const [city, setCity] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('Password@123');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, lRes] = await Promise.all([
        apiRequest<{ tenants: Tenant[] }>('/api/super/tenants'),
        apiRequest<{ logs: AuditLog[] }>('/api/super/audit-logs'),
      ]);
      setTenants(tRes.tenants);
      setLogs(lRes.logs);
    } catch (err) {
      setError({
        message: err instanceof Error ? err.message : 'Unable to load platform console.',
        status: err instanceof ApiError ? err.status : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    await apiRequest('/api/super/tenants', {
      method: 'POST',
      body: JSON.stringify({
        name,
        short_name: shortName,
        slug: slug.toLowerCase(),
        city,
        admin_name: adminName,
        admin_email: adminEmail,
        admin_password: adminPassword,
      }),
    });
    setName('');
    setShortName('');
    setSlug('');
    setCity('');
    setAdminName('');
    setAdminEmail('');
    setNotice('Created new college tenant and initial Tenant Admin (action logged).');
    await load();
  };

  const toggleStatus = async (t: Tenant) => {
    const next = t.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await apiRequest(`/api/super/tenants/${t.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    setNotice(`Tenant ${t.slug} set to ${next} (action logged).`);
    await load();
  };

  if (loading) {
    return (
      <AppLayout>
        <LoadingState />
      </AppLayout>
    );
  }
  if (error?.status === 403 || error?.status === 401) {
    return (
      <AppLayout>
        <PermissionDeniedState
          message={error.message}
          action={
            <Link to="/super/login" className="btn-primary">
              Sign in as Super Admin
            </Link>
          }
        />
      </AppLayout>
    );
  }
  if (error) {
    return (
      <AppLayout>
        <ErrorState message={error.message} onRetry={() => void load()} />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="mb-6">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <Shield className="h-6 w-6 text-brand-600" />
          SaaS Super Admin Console
        </h1>
        <p className="text-sm text-slate-600">
          Manage college tenants, slugs, status, and initial administrators. Every privileged action
          is recorded in the audit log.
        </p>
      </div>

      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}

      {/* Tenant table */}
      <div className="card mb-6 overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
          <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">College</th>
              <th className="px-4 py-3">Slug / Path</th>
              <th className="px-4 py-3">Users</th>
              <th className="px-4 py-3">Incidents</th>
              <th className="px-4 py-3">Levels</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {tenants.map((t) => (
              <tr key={t.id}>
                <td className="px-4 py-3.5">
                  <p className="font-semibold text-slate-900">{t.name}</p>
                  <p className="text-slate-500">{t.city}</p>
                </td>
                <td className="px-4 py-3.5 font-mono text-brand-700">/t/{t.slug}</td>
                <td className="px-4 py-3.5">{t.user_count}</td>
                <td className="px-4 py-3.5">{t.incident_count}</td>
                <td className="px-4 py-3.5">{t.workflow_level_count}</td>
                <td className="px-4 py-3.5">
                  <span
                    className={`rounded-full px-2 py-0.5 font-semibold ${
                      t.status === 'ACTIVE'
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-rose-50 text-rose-800'
                    }`}
                  >
                    {t.status}
                  </span>
                </td>
                <td className="px-4 py-3.5 text-right">
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void toggleStatus(t)}
                      className="btn-secondary px-2.5 py-1 text-[11px]"
                    >
                      {t.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                    </button>
                    <Link
                      to={`/t/${t.slug}`}
                      className="btn-primary px-2.5 py-1 text-[11px]"
                    >
                      Open <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Create tenant */}
      <form onSubmit={handleCreate} className="card mb-6 space-y-4 p-6">
        <h2 className="text-sm font-semibold text-slate-900">Provision New College Tenant</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <input className="input text-xs" required placeholder="Full college name" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="input text-xs" required placeholder="Short name" value={shortName} onChange={(e) => setShortName(e.target.value)} />
          <input className="input text-xs font-mono" required placeholder="slug (e.g. college-c)" value={slug} onChange={(e) => setSlug(e.target.value)} />
          <input className="input text-xs" required placeholder="City" value={city} onChange={(e) => setCity(e.target.value)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <input className="input text-xs" required placeholder="Initial admin full name" value={adminName} onChange={(e) => setAdminName(e.target.value)} />
          <input type="email" className="input text-xs" required placeholder="admin@college-c.edu" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} />
          <input className="input text-xs" required minLength={8} placeholder="Temp password" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} />
          <button type="submit" className="btn-primary text-xs">
            <Plus className="h-3.5 w-3.5" />
            Create Tenant
          </button>
        </div>
      </form>

      {/* Audit log */}
      <div className="card p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Privileged Action Audit Log</h2>
        <div className="space-y-2 text-xs">
          {logs.map((l) => (
            <div
              key={l.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
            >
              <div>
                <span className="font-mono font-semibold text-slate-800">{l.action}</span> —{' '}
                <span className="text-slate-700">{l.details}</span>
              </div>
              <span className="text-[11px] text-slate-500">
                {l.actor_email} · {formatDateTime(l.created_at)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </AppLayout>
  );
};
