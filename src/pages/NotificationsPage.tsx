import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Bell, Check } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { EmptyState, ErrorState, LoadingState } from '../components/StateFeedback';
import { apiRequest } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { NotificationItem, TenantBootstrap } from '../types/domain';

export const NotificationsPage: React.FC = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  const [bootstrap, setBootstrap] = useState<TenantBootstrap | null>(null);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [boot, res] = await Promise.all([
        apiRequest<TenantBootstrap>(`/api/t/${slug}/bootstrap`),
        apiRequest<{ notifications: NotificationItem[] }>(`/api/t/${slug}/notifications`),
      ]);
      setBootstrap(boot);
      setItems(res.notifications);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (id: string) => {
    await apiRequest(`/api/t/${slug}/notifications/${id}/read`, { method: 'PATCH' });
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  if (loading) {
    return (
      <AppLayout tenantSlug={slug}>
        <LoadingState />
      </AppLayout>
    );
  }

  if (error || !bootstrap) {
    return (
      <AppLayout tenantSlug={slug}>
        <ErrorState message={error || 'Failed to load.'} onRetry={() => void load()} />
      </AppLayout>
    );
  }

  const unreadCount = items.filter((i) => !i.read).length;

  return (
    <AppLayout tenant={bootstrap.tenant} tenantSlug={slug} unreadCount={unreadCount}>
      <div className="mb-5">
        <h1 className="text-2xl font-bold text-slate-900">Notifications</h1>
        <p className="text-sm text-slate-600">
          Review assignments, escalations, technician overdue alerts, and verification updates.
        </p>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="No notifications yet"
          description="Escalation alerts, new assignments, and resolution approvals will appear here."
        />
      ) : (
        <div className="card divide-y divide-slate-100">
          {items.map((n) => (
            <div
              key={n.id}
              className={`flex flex-wrap items-start justify-between gap-3 p-4 ${
                n.read ? 'bg-white' : 'bg-brand-50/40'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 rounded-lg p-2 ${
                    n.read ? 'bg-slate-100 text-slate-500' : 'bg-brand-100 text-brand-700'
                  }`}
                >
                  <Bell className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                  <p className="mt-0.5 text-xs text-slate-600">{n.message}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{formatDateTime(n.created_at)}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {n.incident_id && (
                  <Link
                    to={`/t/${slug}/incidents/${n.incident_id}`}
                    className="btn-secondary text-xs"
                  >
                    Open
                  </Link>
                )}
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => void markRead(n.id)}
                    className="btn-secondary text-xs"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Mark read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </AppLayout>
  );
};
