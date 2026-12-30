import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Layers,
  Play,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { FeatureLabel } from '../components/FeatureLabel';
import { PriorityBadge } from '../components/PriorityBadge';
import { ErrorState, LoadingState, PermissionDeniedState } from '../components/StateFeedback';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest, ApiError } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Incident, TenantBootstrap } from '../types/domain';

interface DashboardResponse {
  stats: {
    total: number;
    open: number;
    assigned: number;
    overdue: number;
    overdue_review: number;
    overdue_repair: number;
    awaiting_verification: number;
    resolved: number;
  };
  repeat_issues: Array<{ label: string; count: number }>;
  recent_incidents: Incident[];
}

export const DashboardPage: React.FC = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  const { user } = useAuth();
  const [bootstrap, setBootstrap] = useState<TenantBootstrap | null>(null);
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; status?: number } | null>(null);
  const [escMsg, setEscMsg] = useState<string | null>(null);
  const [runningEsc, setRunningEsc] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [boot, dash] = await Promise.all([
        apiRequest<TenantBootstrap>(`/api/t/${slug}/bootstrap`),
        apiRequest<DashboardResponse>(`/api/t/${slug}/dashboard`),
      ]);
      setBootstrap(boot);
      setData(dash);
    } catch (err) {
      setError({
        message: err instanceof Error ? err.message : 'Failed to load dashboard.',
        status: err instanceof ApiError ? err.status : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const triggerEscalation = async () => {
    setRunningEsc(true);
    setEscMsg(null);
    try {
      const res = await apiRequest<{
        summary: {
          review_escalations: number;
          final_authority_alerts: number;
          tech_overdue_alerts: number;
          notifications_created: number;
        };
      }>(`/api/t/${slug}/escalation/run`, { method: 'POST' });
      const s = res.summary;
      setEscMsg(
        `Scheduler executed: ${s.review_escalations} review escalation(s), ${s.tech_overdue_alerts} technician overdue alert(s), ${s.final_authority_alerts} final-authority alert(s), ${s.notifications_created} new notification(s). Safe to retry — duplicates prevented.`
      );
      await load();
    } catch (err) {
      setEscMsg(err instanceof Error ? err.message : 'Escalation run failed.');
    } finally {
      setRunningEsc(false);
    }
  };

  if (loading) {
    return (
      <AppLayout tenantSlug={slug}>
        <LoadingState />
      </AppLayout>
    );
  }

  if (error?.status === 403) {
    return (
      <AppLayout tenantSlug={slug}>
        <PermissionDeniedState
          message={error.message}
          action={
            <Link to={`/t/${slug}/login`} className="btn-primary">
              Switch account
            </Link>
          }
        />
      </AppLayout>
    );
  }

  if (error || !bootstrap || !data) {
    return (
      <AppLayout tenantSlug={slug}>
        <ErrorState message={error?.message || 'Unable to load workspace.'} onRetry={() => void load()} />
      </AppLayout>
    );
  }

  const canRunEscalation =
    user?.role === 'TENANT_ADMIN' || user?.role === 'DEPT_MANAGER' || user?.role === 'SUPER_ADMIN';
  const canSubmit = user?.role === 'REPORTER' || user?.role === 'TENANT_ADMIN';

  return (
    <AppLayout
      tenant={bootstrap.tenant}
      tenantSlug={slug}
      unreadCount={bootstrap.unread_notifications}
    >
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{bootstrap.tenant.name}</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Campus: <span className="font-medium">{bootstrap.settings.campus_name}</span> · Radius:{' '}
            <span className="font-medium">{bootstrap.settings.campus_radius_meters} m</span> ·{' '}
            {bootstrap.workflow_levels.filter((w) => w.active).length} active escalation levels
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRunEscalation && (
            <button
              type="button"
              onClick={() => void triggerEscalation()}
              disabled={runningEsc}
              className="btn-secondary text-xs"
            >
              {runningEsc ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              Run Escalation Check
            </button>
          )}
          {canSubmit && (
            <Link to={`/t/${slug}/new`} className="btn-primary">
              <PlusCircle className="h-4 w-4" />
              New Complaint
            </Link>
          )}
        </div>
      </div>

      {escMsg && (
        <div className="mb-5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs font-medium text-indigo-950">
          {escMsg}
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {[
          { label: 'Open / Review', value: data.stats.open, icon: <Clock className="h-4 w-4 text-sky-600" /> },
          { label: 'Assigned / Active', value: data.stats.assigned, icon: <Wrench className="h-4 w-4 text-amber-600" /> },
          {
            label: 'Overdue (SLA)',
            value: data.stats.overdue,
            icon: <AlertTriangle className="h-4 w-4 text-rose-600" />,
            sub: `${data.stats.overdue_review} review · ${data.stats.overdue_repair} repair`,
          },
          {
            label: 'Awaiting Verify',
            value: data.stats.awaiting_verification,
            icon: <ShieldCheck className="h-4 w-4 text-cyan-600" />,
          },
          {
            label: 'Resolved / Closed',
            value: data.stats.resolved,
            icon: <CheckCircle2 className="h-4 w-4 text-emerald-600" />,
          },
        ].map((card) => (
          <div key={card.label} className="card p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-600">
              <span>{card.label}</span>
              {card.icon}
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{card.value}</p>
            {card.sub && <p className="mt-0.5 text-[11px] text-slate-500">{card.sub}</p>}
          </div>
        ))}
      </div>

      {/* Configured workflow strip */}
      <div className="card mt-6 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Layers className="h-4 w-4 text-brand-600" />
            College-Specific Escalation Chain
          </h2>
          <FeatureLabel kind="LIVE" label="Dynamic per tenant" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {bootstrap.workflow_levels
            .filter((w) => w.active)
            .map((wl, idx, arr) => (
              <React.Fragment key={wl.id}>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <p className="font-semibold text-slate-900">
                    L{wl.order_index}: {wl.name}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Timeout: {wl.review_timeout_minutes >= 60 ? `${Math.round(wl.review_timeout_minutes / 60)}h` : `${wl.review_timeout_minutes}m`}
                  </p>
                </div>
                {idx < arr.length - 1 && <ArrowRight className="h-4 w-4 text-slate-400" />}
              </React.Fragment>
            ))}
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        {/* Recent incidents */}
        <div className="card lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">Recent Incidents</h2>
            <Link
              to={`/t/${slug}/incidents`}
              className="text-xs font-medium text-brand-600 hover:text-brand-700"
            >
              View all →
            </Link>
          </div>
          {data.recent_incidents.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">No incidents visible yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.recent_incidents.map((inc) => (
                <li key={inc.id}>
                  <Link
                    to={`/t/${slug}/incidents/${inc.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-slate-50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-500">
                          {inc.reference_code}
                        </span>
                        <PriorityBadge priority={inc.priority} compact />
                      </div>
                      <p className="mt-0.5 truncate text-sm font-medium text-slate-900">
                        {inc.title}
                      </p>
                      <p className="text-xs text-slate-500">
                        {inc.block} · {inc.room_or_area} · Updated {formatDateTime(inc.updated_at)}
                      </p>
                    </div>
                    <StatusBadge status={inc.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Repeat issues */}
        <div className="card p-5">
          <h2 className="text-sm font-semibold text-slate-900">Repeat Issues</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Blocks &amp; categories with 2+ logged reports
          </p>
          {data.repeat_issues.length === 0 ? (
            <p className="mt-6 text-center text-xs text-slate-500">No repeat hotspots detected.</p>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {data.repeat_issues.map((ri) => (
                <li
                  key={ri.label}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <span className="font-medium text-slate-800">{ri.label}</span>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                    {ri.count} reports
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </AppLayout>
  );
};
