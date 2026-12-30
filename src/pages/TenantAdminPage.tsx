import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Plus, Save, Trash2 } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { ErrorState, LoadingState, PermissionDeniedState } from '../components/StateFeedback';
import { apiRequest, ApiError } from '../lib/api';
import { roleLabel } from '../lib/format';
import { TenantBootstrap, User, UserRole, WorkflowLevel } from '../types/domain';

export const TenantAdminPage: React.FC = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  const [bootstrap, setBootstrap] = useState<TenantBootstrap | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; status?: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<'settings' | 'workflow' | 'locations' | 'users'>('settings');

  // Editable settings
  const [campusName, setCampusName] = useState('');
  const [campusLat, setCampusLat] = useState(12.9716);
  const [campusLng, setCampusLng] = useState(77.5946);
  const [radius, setRadius] = useState(750);
  const [repairSla, setRepairSla] = useState(24);
  const [allowFallback, setAllowFallback] = useState(true);
  const [requireSelfie, setRequireSelfie] = useState(true);
  const [retentionDays, setRetentionDays] = useState(30);
  const [finalLabel, setFinalLabel] = useState('Campus Director');
  const [locating, setLocating] = useState(false);

  // Editable workflow levels
  const [levels, setLevels] = useState<WorkflowLevel[]>([]);

  // New location
  const [newBlock, setNewBlock] = useState('');
  const [newFloor, setNewFloor] = useState('');
  const [newRoom, setNewRoom] = useState('');

  // New user
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPassword, setUPassword] = useState('Password@123');
  const [uRole, setURole] = useState<UserRole>('REPORTER');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [boot, usr] = await Promise.all([
        apiRequest<TenantBootstrap>(`/api/t/${slug}/bootstrap`),
        apiRequest<{ users: User[] }>(`/api/t/${slug}/admin/users`),
      ]);
      setBootstrap(boot);
      setUsers(usr.users);
      setCampusName(boot.settings.campus_name);
      setCampusLat(boot.settings.campus_lat);
      setCampusLng(boot.settings.campus_lng);
      setRadius(boot.settings.campus_radius_meters);
      setRepairSla(boot.settings.default_repair_sla_hours);
      setAllowFallback(boot.settings.allow_location_fallback);
      setRequireSelfie(boot.settings.require_selfie);
      setRetentionDays(boot.settings.selfie_retention_days);
      setFinalLabel(boot.settings.final_authority_label);
      setLevels(boot.workflow_levels);
    } catch (err) {
      setError({
        message: err instanceof Error ? err.message : 'Unable to load settings.',
        status: err instanceof ApiError ? err.status : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setNotice('Geolocation is not supported in this browser.');
      return;
    }
    setLocating(true);
    setNotice(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCampusLat(Number(pos.coords.latitude.toFixed(6)));
        setCampusLng(Number(pos.coords.longitude.toFixed(6)));
        setNotice('Filled campus latitude & longitude from your current location. Click Save College Settings to apply.');
        setLocating(false);
      },
      () => {
        setNotice('Could not read GPS location. Enter latitude and longitude manually (e.g., from Google Maps).');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const saveSettings = async () => {
    setNotice(null);
    await apiRequest(`/api/t/${slug}/admin/settings`, {
      method: 'PATCH',
      body: JSON.stringify({
        campus_name: campusName.trim() || undefined,
        campus_lat: Number(campusLat),
        campus_lng: Number(campusLng),
        campus_radius_meters: Number(radius),
        default_repair_sla_hours: Number(repairSla),
        allow_location_fallback: allowFallback,
        require_selfie: requireSelfie,
        selfie_retention_days: Number(retentionDays),
        final_authority_label: finalLabel,
      }),
    });
    setNotice('Tenant settings saved.');
    await load();
  };

  const saveWorkflow = async () => {
    setNotice(null);
    await apiRequest(`/api/t/${slug}/admin/workflow-levels`, {
      method: 'PUT',
      body: JSON.stringify({
        levels: levels.map((l) => ({
          id: l.id,
          name: l.name,
          assigned_role: l.assigned_role,
          assigned_group_label: l.assigned_group_label,
          review_timeout_minutes: Number(l.review_timeout_minutes),
          notify_roles: l.notify_roles.length > 0 ? l.notify_roles : [l.assigned_role],
          can_assign_technician: l.can_assign_technician,
          active: l.active,
        })),
      }),
    });
    setNotice('Dynamic escalation levels updated for this college.');
    await load();
  };

  const addLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bootstrap) return;
    await apiRequest(`/api/t/${slug}/admin/locations`, {
      method: 'POST',
      body: JSON.stringify({
        campus: bootstrap.settings.campus_name,
        block: newBlock,
        floor: newFloor,
        room_or_area: newRoom,
      }),
    });
    setNewBlock('');
    setNewFloor('');
    setNewRoom('');
    setNotice('Campus location added.');
    await load();
  };

  const addUser = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest(`/api/t/${slug}/admin/users`, {
      method: 'POST',
      body: JSON.stringify({
        full_name: uName,
        email: uEmail,
        password: uPassword,
        role: uRole,
      }),
    });
    setUName('');
    setUEmail('');
    setNotice('User account created in this college tenant.');
    await load();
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
        <PermissionDeniedState message={error.message} />
      </AppLayout>
    );
  }
  if (error || !bootstrap) {
    return (
      <AppLayout tenantSlug={slug}>
        <ErrorState message={error?.message || 'Failed to load.'} onRetry={() => void load()} />
      </AppLayout>
    );
  }

  return (
    <AppLayout
      tenant={bootstrap.tenant}
      tenantSlug={slug}
      unreadCount={bootstrap.unread_notifications}
    >
      <div className="mb-5">
        <h1 className="text-2xl font-bold text-slate-900">College Settings</h1>
        <p className="text-sm text-slate-600">
          Configure geofence, privacy policies, dynamic escalation levels, locations, and users for{' '}
          <strong>{bootstrap.tenant.name}</strong> only.
        </p>
      </div>

      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}

      <div className="mb-5 flex flex-wrap gap-2">
        {(
          [
            ['settings', 'Geofence & Policies'],
            ['workflow', 'Escalation Levels & Timers'],
            ['locations', 'Buildings & Rooms'],
            ['users', 'Users & Roles'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === key
                ? 'bg-brand-600 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'settings' && (
        <div className="card space-y-4 p-6">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Campus Center Coordinates</h3>
                <p className="text-xs text-slate-500">
                  Used for the near-campus geofence check when students submit complaints.
                </p>
              </div>
              <button
                type="button"
                onClick={useCurrentLocation}
                disabled={locating}
                className="btn-secondary text-xs"
              >
                {locating ? 'Getting GPS…' : 'Use My Current Location'}
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="label">Campus Name</label>
                <input
                  type="text"
                  className="input"
                  value={campusName}
                  onChange={(e) => setCampusName(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Campus Latitude</label>
                <input
                  type="number"
                  step="0.000001"
                  className="input"
                  value={campusLat}
                  onChange={(e) => setCampusLat(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="label">Campus Longitude</label>
                <input
                  type="number"
                  step="0.000001"
                  className="input"
                  value={campusLng}
                  onChange={(e) => setCampusLng(Number(e.target.value))}
                />
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Campus Radius (meters; 500–1000 proposed)</label>
              <input
                type="number"
                className="input"
                min={100}
                max={10000}
                value={radius}
                onChange={(e) => setRadius(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="label">Default Technician Repair SLA (hours)</label>
              <input
                type="number"
                className="input"
                min={1}
                max={720}
                value={repairSla}
                onChange={(e) => setRepairSla(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="label">Final Authority Label</label>
              <input
                type="text"
                className="input"
                value={finalLabel}
                onChange={(e) => setFinalLabel(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Selfie Retention (days)</label>
              <input
                type="number"
                className="input"
                min={1}
                max={365}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="space-y-2 pt-2 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={allowFallback}
                onChange={(e) => setAllowFallback(e.target.checked)}
              />
              <span>Allow fallback explanation when GPS permission is denied or uncertain</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={requireSelfie}
                onChange={(e) => setRequireSelfie(e.target.checked)}
              />
              <span>Require live reporter selfie on complaint submission (no face recognition)</span>
            </label>
          </div>

          <button type="button" onClick={() => void saveSettings()} className="btn-primary">
            <Save className="h-4 w-4" />
            Save College Settings
          </button>
        </div>
      )}

      {tab === 'workflow' && (
        <div className="card space-y-4 p-6">
          <p className="text-xs text-slate-600">
            Configure ordered review levels and timeouts independently for this college. When a
            review timer expires, the scheduler promotes the report to the next active level.
          </p>
          <div className="space-y-3">
            {levels.map((lvl, idx) => (
              <div
                key={lvl.id || idx}
                className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-12 sm:items-end"
              >
                <div className="sm:col-span-4">
                  <label className="label">Level {idx + 1} Name</label>
                  <input
                    className="input text-xs"
                    value={lvl.name}
                    onChange={(e) => {
                      const next = [...levels];
                      next[idx] = { ...lvl, name: e.target.value };
                      setLevels(next);
                    }}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="label">Assigned Role</label>
                  <select
                    className="input text-xs"
                    value={lvl.assigned_role}
                    onChange={(e) => {
                      const next = [...levels];
                      next[idx] = {
                        ...lvl,
                        assigned_role: e.target.value as UserRole,
                        notify_roles: [e.target.value as UserRole],
                      };
                      setLevels(next);
                    }}
                  >
                    <option value="LEVEL_OFFICER">Level Officer</option>
                    <option value="DEPT_MANAGER">Dept. Manager</option>
                    <option value="TENANT_ADMIN">Tenant Admin</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="label">Timeout (minutes)</label>
                  <input
                    type="number"
                    min={5}
                    className="input text-xs"
                    value={lvl.review_timeout_minutes}
                    onChange={(e) => {
                      const next = [...levels];
                      next[idx] = { ...lvl, review_timeout_minutes: Number(e.target.value) };
                      setLevels(next);
                    }}
                  />
                </div>
                <div className="flex items-center justify-end gap-2 sm:col-span-2">
                  {levels.length > 1 && (
                    <button
                      type="button"
                      className="btn-secondary px-2 py-2 text-rose-600"
                      aria-label="Remove level"
                      onClick={() => setLevels(levels.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary text-xs"
              onClick={() =>
                setLevels([
                  ...levels,
                  {
                    id: `temp_${Date.now()}`,
                    tenant_id: bootstrap.tenant.id,
                    order_index: levels.length + 1,
                    name: `Level ${levels.length + 1} Reviewer`,
                    assigned_role: 'DEPT_MANAGER',
                    assigned_group_label: 'Escalation Group',
                    review_timeout_minutes: 360,
                    notify_roles: ['DEPT_MANAGER'],
                    next_level_id: null,
                    can_assign_technician: true,
                    active: true,
                  },
                ])
              }
            >
              <Plus className="h-3.5 w-3.5" />
              Add Level
            </button>
            <button type="button" onClick={() => void saveWorkflow()} className="btn-primary text-xs">
              <Save className="h-3.5 w-3.5" />
              Save Escalation Chain
            </button>
          </div>
        </div>
      )}

      {tab === 'locations' && (
        <div className="space-y-5">
          <form onSubmit={addLocation} className="card grid gap-3 p-5 sm:grid-cols-4 sm:items-end">
            <div>
              <label className="label">Block / Building</label>
              <input
                className="input text-xs"
                required
                value={newBlock}
                onChange={(e) => setNewBlock(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Floor</label>
              <input
                className="input text-xs"
                required
                value={newFloor}
                onChange={(e) => setNewFloor(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Room / Area</label>
              <input
                className="input text-xs"
                required
                value={newRoom}
                onChange={(e) => setNewRoom(e.target.value)}
              />
            </div>
            <button type="submit" className="btn-primary text-xs">
              <Plus className="h-3.5 w-3.5" />
              Add Location
            </button>
          </form>

          <div className="card divide-y divide-slate-100">
            {bootstrap.locations.map((loc) => (
              <div key={loc.id} className="flex items-center justify-between px-5 py-3 text-sm">
                <span>
                  <strong>{loc.block}</strong> · {loc.floor} · {loc.room_or_area}
                </span>
                <span className="text-xs text-slate-400">{loc.campus}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-5">
          <form onSubmit={addUser} className="card grid gap-3 p-5 sm:grid-cols-5 sm:items-end">
            <div>
              <label className="label">Full Name</label>
              <input className="input text-xs" required value={uName} onChange={(e) => setUName(e.target.value)} />
            </div>
            <div>
              <label className="label">Email</label>
              <input
                type="email"
                className="input text-xs"
                required
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Role</label>
              <select className="input text-xs" value={uRole} onChange={(e) => setURole(e.target.value as UserRole)}>
                <option value="REPORTER">Student / Faculty</option>
                <option value="LEVEL_OFFICER">Level Officer</option>
                <option value="TECHNICIAN">Technician</option>
                <option value="DEPT_MANAGER">Dept. Manager</option>
                <option value="TENANT_ADMIN">Tenant Admin</option>
              </select>
            </div>
            <div>
              <label className="label">Temp Password</label>
              <input
                className="input text-xs"
                required
                minLength={8}
                value={uPassword}
                onChange={(e) => setUPassword(e.target.value)}
              />
            </div>
            <button type="submit" className="btn-primary text-xs">
              Add User
            </button>
          </form>

          <div className="card overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">{u.full_name}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{u.email}</td>
                    <td className="px-4 py-3">{roleLabel(u.role)}</td>
                    <td className="px-4 py-3">{u.active ? 'Active' : 'Inactive'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AppLayout>
  );
};
