import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, PlusCircle, Search } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { PriorityBadge } from '../components/PriorityBadge';
import { EmptyState, ErrorState, LoadingState } from '../components/StateFeedback';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../lib/api';
import { formatDateTime, formatRelativeDue } from '../lib/format';
import { Incident, TenantBootstrap } from '../types/domain';

const FILTERS = [
  { key: 'ALL', label: 'All' },
  { key: 'SUBMITTED,OPEN,REOPENED', label: 'Review Queue' },
  { key: 'ASSIGNED,ACCEPTED,IN_PROGRESS,ON_HOLD', label: 'Active Work' },
  { key: 'RESOLUTION_SUBMITTED', label: 'Verify Queue' },
  { key: 'RESOLVED,CLOSED', label: 'Resolved' },
  { key: 'OVERDUE', label: 'Overdue SLA' },
];

export const IncidentsListPage: React.FC = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  const { user } = useAuth();
  const [bootstrap, setBootstrap] = useState<TenantBootstrap | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterKey, setFilterKey] = useState('ALL');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (filterKey === 'OVERDUE') qs.set('overdue', 'true');
      else if (filterKey !== 'ALL') qs.set('status', filterKey);
      if (search.trim()) qs.set('q', search.trim());

      const [boot, res] = await Promise.all([
        apiRequest<TenantBootstrap>(`/api/t/${slug}/bootstrap`),
        apiRequest<{ incidents: Incident[] }>(`/api/t/${slug}/incidents?${qs.toString()}`),
      ]);
      setBootstrap(boot);
      setIncidents(res.incidents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load incidents.');
    } finally {
      setLoading(false);
    }
  }, [slug, filterKey, search]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppLayout
      tenant={bootstrap?.tenant}
      tenantSlug={slug}
      unreadCount={bootstrap?.unread_notifications}
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {user?.role === 'REPORTER'
              ? 'My Submitted Reports'
              : user?.role === 'TECHNICIAN'
              ? 'Technician Work Queue'
              : 'Incident Queues'}
          </h1>
          <p className="text-sm text-slate-600">
            Strictly scoped to your authenticated role and college tenant.
          </p>
        </div>
        {(user?.role === 'REPORTER' || user?.role === 'TENANT_ADMIN') && (
          <Link to={`/t/${slug}/new`} className="btn-primary">
            <PlusCircle className="h-4 w-4" />
            New Complaint
          </Link>
        )}
      </div>

      {/* Filters */}
      <div className="card mb-5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilterKey(f.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  filterKey === f.key
                    ? 'bg-brand-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              placeholder="Search ref, title, room…"
              className="input !pl-9 text-xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : incidents.length === 0 ? (
        <EmptyState
          title="No matching incidents"
          description="Try clearing the filter or search text, or submit a new complaint."
        />
      ) : (
        <div className="card overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Incident</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Level / Tech</th>
                <th className="px-4 py-3">Timers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {incidents.map((inc) => {
                const reviewDue = formatRelativeDue(inc.review_due_at);
                const repairDue = formatRelativeDue(inc.repair_due_at);
                return (
                  <tr key={inc.id} className="transition hover:bg-slate-50">
                    <td className="px-4 py-3.5">
                      <Link to={`/t/${slug}/incidents/${inc.id}`} className="block">
                        <span className="font-mono text-xs font-semibold text-brand-700">
                          {inc.reference_code}
                        </span>
                        <p className="font-medium text-slate-900">{inc.title}</p>
                        <p className="text-xs text-slate-500">
                          {inc.category} · {inc.department_name}
                        </p>
                      </Link>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      <p className="font-medium text-slate-800">{inc.block}</p>
                      <p>
                        {inc.floor} · {inc.room_or_area}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={inc.status} />
                    </td>
                    <td className="px-4 py-3.5">
                      <PriorityBadge priority={inc.priority} compact />
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {inc.assigned_technician_name ? (
                        <p className="font-medium text-slate-900">
                          Tech: {inc.assigned_technician_name}
                        </p>
                      ) : null}
                      {inc.current_level_name ? <p>Level: {inc.current_level_name}</p> : null}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {inc.is_review_overdue || inc.is_repair_overdue ? (
                        <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-2 py-0.5 font-semibold text-rose-800">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {inc.is_repair_overdue ? repairDue.label : reviewDue.label}
                        </span>
                      ) : inc.repair_due_at ? (
                        <span className="text-slate-600">Repair: {repairDue.label}</span>
                      ) : inc.review_due_at ? (
                        <span className="text-slate-600">Review: {reviewDue.label}</span>
                      ) : (
                        <span className="text-slate-400">{formatDateTime(inc.updated_at)}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </AppLayout>
  );
};
