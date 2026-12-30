import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Building2, Lock, Shield, UserCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../lib/api';
import { roleLabel } from '../lib/format';

interface DemoAccount {
  email: string;
  full_name: string;
  role: string;
  tenant_slug: string | null;
  tenant_name: string;
}

export const LoginPage: React.FC<{ isSuperAdmin?: boolean }> = ({ isSuperAdmin = false }) => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { login } = useAuth();

  const [tenantInfo, setTenantInfo] = useState<{
    name: string;
    short_name: string;
    city: string;
    status: string;
  } | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => {
    if (!isSuperAdmin && slug) {
      apiRequest<{ tenant: { name: string; short_name: string; city: string; status: string } }>(
        `/api/public/tenants/${slug}`
      )
        .then((res) => setTenantInfo(res.tenant))
        .catch(() => setError(`College portal '/t/${slug}' was not found.`));
    }
    if (import.meta.env.DEV) {
      apiRequest<{ accounts: DemoAccount[] }>('/api/dev/demo-accounts')
        .then((res) => {
          const filtered = isSuperAdmin
            ? res.accounts.filter((a) => a.role === 'SUPER_ADMIN')
            : res.accounts.filter((a) => a.tenant_slug === slug);
          setDemoAccounts(filtered);
        })
        .catch(() => undefined);
    }
  }, [slug, isSuperAdmin]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await login({
        email,
        password,
        tenantSlug: isSuperAdmin ? undefined : slug,
      });
      if (isSuperAdmin && res.user.role === 'SUPER_ADMIN') {
        navigate('/super');
      } else if (slug) {
        navigate(`/t/${slug}`);
      } else if (res.tenant) {
        navigate(`/t/${res.tenant.slug}`);
      } else {
        navigate('/super');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md">
        <Link
          to="/"
          className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to college directory
        </Link>

        <div className="card p-6 sm:p-8">
          <div className="mb-6 flex items-center gap-3">
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-xl text-white ${
                isSuperAdmin ? 'bg-slate-900' : 'bg-brand-600'
              }`}
            >
              {isSuperAdmin ? <Shield className="h-5 w-5" /> : <Building2 className="h-5 w-5" />}
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                {isSuperAdmin ? 'SaaS Super Admin' : tenantInfo?.name || `Sign in (${slug})`}
              </h1>
              <p className="text-xs text-slate-500">
                {isSuperAdmin
                  ? 'Platform-level tenant & admin management'
                  : `Portal path: /t/${slug} · Membership verified on server`}
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-800"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="label" htmlFor="login-email">
                College Email
              </label>
              <input
                id="login-email"
                type="email"
                required
                className="input"
                placeholder={isSuperAdmin ? 'superadmin@campusfix.dev' : `name@${slug}.edu`}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <label className="label" htmlFor="login-password">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                className="input"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <button type="submit" disabled={submitting} className="btn-primary w-full">
              <Lock className="h-4 w-4" />
              {submitting ? 'Verifying credentials…' : 'Sign in'}
            </button>
          </form>
        </div>

        {demoAccounts.length > 0 && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <UserCheck className="h-3.5 w-3.5" />
                Local-Dev Synthetic Test Accounts
              </h2>
              <span className="font-mono text-[11px] text-slate-500">Password@123</span>
            </div>
            <div className="space-y-1.5">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword('Password@123');
                  }}
                  className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs transition hover:border-brand-300 hover:bg-brand-50"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{acc.full_name}</p>
                    <p className="font-mono text-[11px] text-slate-500">{acc.email}</p>
                  </div>
                  <span className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 shadow-sm">
                    {roleLabel(acc.role)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
