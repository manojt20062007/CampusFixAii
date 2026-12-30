import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Building2, Camera, Clock, MapPin, Shield } from 'lucide-react';
import { FeatureLabel } from '../components/FeatureLabel';
import { apiRequest } from '../lib/api';

interface PublicTenant {
  slug: string;
  name: string;
  short_name: string;
  city: string;
  status: 'ACTIVE' | 'SUSPENDED';
}

export const LandingPage: React.FC = () => {
  const [tenants, setTenants] = useState<PublicTenant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ tenants: PublicTenant[] }>('/api/public/tenants')
      .then((res) => setTenants(res.tenants))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to reach API server.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white shadow-sm">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">CampusFix AI</h1>
              <p className="text-xs text-slate-500">Multi-Tenant Campus Infrastructure SaaS</p>
            </div>
          </div>
          <Link to="/super/login" className="btn-secondary text-xs">
            <Shield className="h-3.5 w-3.5" />
            SaaS Super Admin
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <section className="mx-auto max-w-3xl text-center">
          <div className="mb-3 flex items-center justify-center gap-2">
            <FeatureLabel kind="LOCAL_MOCK" label="Local Testing Build" />
            <FeatureLabel kind="RULE_BASED" label="Rule-based Triage" />
            <FeatureLabel kind="FUTURE" label="Custom Subdomains Future" />
          </div>
          <h2 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Report, Route, Repair, and Verify Campus Infrastructure Issues
          </h2>
          <p className="mt-3 text-base text-slate-600">
            One platform serving multiple isolated colleges via tenant paths (
            <code className="rounded bg-slate-200/70 px-1.5 py-0.5 text-sm">/t/college-a</code>,{' '}
            <code className="rounded bg-slate-200/70 px-1.5 py-0.5 text-sm">/t/college-b</code>).
            Every protected API enforces authenticated tenant membership and role permissions.
          </p>
        </section>

        <section className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {loading ? (
            <div className="col-span-full rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Loading college portals…
            </div>
          ) : error ? (
            <div className="col-span-full rounded-xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-800">
              {error} — Ensure the backend API is running on port 3001 (`npm run dev`).
            </div>
          ) : (
            tenants.map((t) => (
              <div key={t.slug} className="card flex flex-col justify-between p-6">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-brand-50 px-2 py-0.5 font-mono text-xs font-semibold text-brand-700">
                      /t/{t.slug}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        t.status === 'ACTIVE'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                  <h3 className="mt-3 text-lg font-semibold text-slate-900">{t.name}</h3>
                  <p className="mt-1 text-sm text-slate-500">{t.city}</p>
                </div>
                <Link
                  to={`/t/${t.slug}/login`}
                  className="btn-primary mt-5 w-full"
                >
                  Enter {t.short_name} Portal
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            ))
          )}
        </section>

        <section className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: <Shield className="h-5 w-5 text-brand-600" />,
              title: 'Strict Tenant Isolation',
              desc: 'Tenant slug picks context only; every API checks session membership, role, and tenant_id.',
            },
            {
              icon: <MapPin className="h-5 w-5 text-emerald-600" />,
              title: 'Near-Campus Geofence',
              desc: 'One-time configurable radius check (500 m – 1 km) with explicit fallback if GPS fails.',
            },
            {
              icon: <Camera className="h-5 w-5 text-indigo-600" />,
              title: 'Live Camera Evidence',
              desc: 'No gallery picker for issue, selfie, or after-repair photos. Restricted selfie access.',
            },
            {
              icon: <Clock className="h-5 w-5 text-amber-600" />,
              title: 'Dynamic Escalation',
              desc: 'Each college defines its own review levels, timers, and separate technician repair SLAs.',
            },
          ].map((f) => (
            <div key={f.title} className="card p-5">
              <div className="mb-2.5 inline-flex rounded-lg bg-slate-100 p-2">{f.icon}</div>
              <h4 className="text-sm font-semibold text-slate-900">{f.title}</h4>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{f.desc}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
};
