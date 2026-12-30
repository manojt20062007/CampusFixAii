import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  Lock,
  MapPin,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Wrench,
  XCircle,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { CameraCapture, CapturedImage } from '../components/CameraCapture';
import { FeatureLabel } from '../components/FeatureLabel';
import { PriorityBadge } from '../components/PriorityBadge';
import { ErrorState, LoadingState, PermissionDeniedState } from '../components/StateFeedback';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest, ApiError, attachmentUrl } from '../lib/api';
import { formatDateTime, formatRelativeDue, roleLabel } from '../lib/format';
import {
  AIAssessment,
  Assignment,
  Attachment,
  Incident,
  IncidentEvent,
  PriorityLevel,
  TenantBootstrap,
  WorkflowLevel,
} from '../types/domain';

interface DetailPayload {
  incident: Incident;
  assignments: Assignment[];
  events: IncidentEvent[];
  attachments: Attachment[];
  ai_assessment: AIAssessment | null;
  workflow_levels: WorkflowLevel[];
  can_view_selfie: boolean;
}

export const IncidentDetailPage: React.FC = () => {
  const { slug = '', id = '' } = useParams<{ slug: string; id: string }>();
  const { user } = useAuth();

  const [bootstrap, setBootstrap] = useState<TenantBootstrap | null>(null);
  const [detail, setDetail] = useState<DetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; status?: number } | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Action states
  const [techId, setTechId] = useState('');
  const [slaHours, setSlaHours] = useState('24');
  const [assignNote, setAssignNote] = useState('');

  const [overrideCategory, setOverrideCategory] = useState('');
  const [overridePriority, setOverridePriority] = useState<PriorityLevel>('MEDIUM');
  const [overrideDeptId, setOverrideDeptId] = useState('');

  const [reasonText, setReasonText] = useState('');
  const [blockerReason, setBlockerReason] = useState('');
  const [revisedEta, setRevisedEta] = useState('');

  const [repairNotes, setRepairNotes] = useState('');
  const [afterPhoto, setAfterPhoto] = useState<CapturedImage | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [boot, det] = await Promise.all([
        apiRequest<TenantBootstrap>(`/api/t/${slug}/bootstrap`),
        apiRequest<DetailPayload>(`/api/t/${slug}/incidents/${id}`),
      ]);
      setBootstrap(boot);
      setDetail(det);
      setOverrideCategory(det.incident.category);
      setOverridePriority(det.incident.priority);
      setOverrideDeptId(det.incident.department_id);
      if (boot.technicians.length > 0 && !techId) {
        setTechId(boot.technicians[0].id);
      }
      setSlaHours(String(boot.settings.default_repair_sla_hours));
    } catch (err) {
      setError({
        message: err instanceof Error ? err.message : 'Unable to load incident.',
        status: err instanceof ApiError ? err.status : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [slug, id, techId]);

  useEffect(() => {
    void load();
  }, [load]);

  const runAction = async (fn: () => Promise<void>, successMessage: string) => {
    setBusy(true);
    setActionErr(null);
    setActionMsg(null);
    try {
      await fn();
      setActionMsg(successMessage);
      setReasonText('');
      await load();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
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
        <PermissionDeniedState message={error.message} />
      </AppLayout>
    );
  }

  if (error || !detail || !bootstrap) {
    return (
      <AppLayout tenantSlug={slug}>
        <ErrorState message={error?.message || 'Incident not found.'} onRetry={() => void load()} />
      </AppLayout>
    );
  }

  const { incident, assignments, events, attachments, ai_assessment } = detail;
  const activeAsg = assignments.find((a) => a.id === incident.active_assignment_id);
  const reviewDue = formatRelativeDue(incident.review_due_at);
  const repairDue = formatRelativeDue(activeAsg?.repair_due_at);

  const isReviewer =
    user?.role === 'LEVEL_OFFICER' || user?.role === 'DEPT_MANAGER' || user?.role === 'TENANT_ADMIN';
  const isVerifier = user?.role === 'DEPT_MANAGER' || user?.role === 'TENANT_ADMIN';
  const isAssignedTech = user?.role === 'TECHNICIAN' && activeAsg?.technician_id === user.id;
  const isReporterOwner = user?.role === 'REPORTER' && incident.reporter_id === user.id;

  return (
    <AppLayout
      tenant={bootstrap.tenant}
      tenantSlug={slug}
      unreadCount={bootstrap.unread_notifications}
    >
      <div className="mb-4">
        <Link
          to={`/t/${slug}/incidents`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to incident queue
        </Link>
      </div>

      {/* Header */}
      <div className="card mb-6 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-brand-700">
                {incident.reference_code}
              </span>
              <StatusBadge status={incident.status} />
              <PriorityBadge priority={incident.priority} />
              {incident.final_authority_reached && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-900">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Final Authority Alert
                </span>
              )}
            </div>
            <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{incident.title}</h1>
            <p className="mt-2 text-sm text-slate-700">{incident.description}</p>
          </div>

          <div className="grid shrink-0 gap-2 text-xs sm:text-right">
            <p className="text-slate-500">
              Reported by <strong className="text-slate-800">{incident.reporter_name}</strong>
            </p>
            <p className="text-slate-500">{formatDateTime(incident.created_at)}</p>
            <p className="text-slate-500">
              Dept: <strong className="text-slate-800">{incident.department_name}</strong> ·{' '}
              {incident.category}
            </p>
          </div>
        </div>

        {/* Location + separate timers */}
        <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
          <div className="rounded-lg bg-slate-50 p-3 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-slate-700">
              <MapPin className="h-3.5 w-3.5 text-brand-600" />
              Structured Location
            </p>
            <p className="mt-1 text-slate-900">
              {incident.block} · {incident.floor} · {incident.room_or_area}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Near-campus check: <strong>{incident.location_check_status}</strong>
              {incident.location_distance_meters !== null
                ? ` (${incident.location_distance_meters} m)`
                : ''}
            </p>
            {incident.location_fallback_reason && (
              <p className="mt-1 italic text-amber-800">
                Fallback: {incident.location_fallback_reason}
              </p>
            )}
          </div>

          <div className="rounded-lg bg-slate-50 p-3 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-slate-700">
              <Clock className="h-3.5 w-3.5 text-indigo-600" />
              Review SLA Timer (Level {incident.review_escalated_count + 1})
            </p>
            <p className="mt-1 text-slate-900">
              Current Level: <strong>{incident.current_level_name || '—'}</strong>
            </p>
            <p
              className={`mt-0.5 font-medium ${
                reviewDue.isOverdue ? 'text-rose-700' : 'text-slate-600'
              }`}
            >
              {incident.review_due_at ? reviewDue.label : 'Review timer stopped'}
            </p>
          </div>

          <div className="rounded-lg bg-slate-50 p-3 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-slate-700">
              <Wrench className="h-3.5 w-3.5 text-amber-600" />
              Technician Repair Timer
            </p>
            <p className="mt-1 text-slate-900">
              Assigned: <strong>{activeAsg?.technician_name || 'Not assigned'}</strong>
            </p>
            <p
              className={`mt-0.5 font-medium ${
                repairDue.isOverdue ? 'text-rose-700' : 'text-slate-600'
              }`}
            >
              {activeAsg?.repair_due_at ? repairDue.label : 'Not started'}
            </p>
          </div>
        </div>
      </div>

      {actionMsg && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          {actionMsg}
        </div>
      )}
      {actionErr && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-900"
        >
          {actionErr}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 columns */}
        <div className="space-y-6 lg:col-span-2">
          {/* AI / Rule suggestion & Duplicate candidates */}
          {ai_assessment && (
            <div className="card p-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Sparkles className="h-4 w-4 text-brand-600" />
                  Triage Suggestions (Advisory)
                </h2>
                <FeatureLabel
                  kind={
                    ai_assessment.source === 'AI_ASSISTED'
                      ? 'AI_ASSISTED'
                      : ai_assessment.source === 'ML_TRAINED'
                      ? 'ML_TRAINED'
                      : 'RULE_BASED'
                  }
                />
              </div>
              <p className="text-xs text-slate-700">
                Suggested <strong>{ai_assessment.suggested_category}</strong> →{' '}
                <strong>{ai_assessment.suggested_department_name}</strong> (Confidence:{' '}
                {ai_assessment.confidence_label})
              </p>
              <p className="mt-1 text-xs text-slate-500">{ai_assessment.rationale}</p>

              {isReviewer && (
                <div className="mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-4">
                  <select
                    className="input text-xs"
                    value={overrideCategory}
                    onChange={(e) => setOverrideCategory(e.target.value)}
                  >
                    {bootstrap.settings.categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    className="input text-xs"
                    value={overridePriority}
                    onChange={(e) => setOverridePriority(e.target.value as PriorityLevel)}
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="CRITICAL">Critical</option>
                  </select>
                  <select
                    className="input text-xs"
                    value={overrideDeptId}
                    onChange={(e) => setOverrideDeptId(e.target.value)}
                  >
                    {bootstrap.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    className="btn-secondary text-xs"
                    onClick={() =>
                      void runAction(
                        () =>
                          apiRequest(`/api/t/${slug}/incidents/${incident.id}/classify`, {
                            method: 'PATCH',
                            body: JSON.stringify({
                              category: overrideCategory,
                              priority: overridePriority,
                              department_id: overrideDeptId,
                            }),
                          }),
                        'Classification updated and logged.'
                      )
                    }
                  >
                    Update Triage
                  </button>
                </div>
              )}

              {/* Duplicate Candidates (authorized reviewers only; never auto-merged) */}
              {isReviewer && ai_assessment.duplicate_candidates.length > 0 && (
                <div className="mt-4 rounded-lg border border-fuchsia-200 bg-fuchsia-50 p-3">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-fuchsia-950">
                    <Copy className="h-3.5 w-3.5" />
                    Possible Duplicate Reports (never auto-merged)
                  </p>
                  <ul className="space-y-2">
                    {ai_assessment.duplicate_candidates.map((dup) => (
                      <li
                        key={dup.incident_id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded bg-white p-2 text-xs"
                      >
                        <div>
                          <Link
                            to={`/t/${slug}/incidents/${dup.incident_id}`}
                            className="font-mono font-semibold text-brand-700 hover:underline"
                          >
                            {dup.reference_code}
                          </Link>{' '}
                          — {dup.title} ({Math.round(dup.similarity_score * 100)}% match)
                          <p className="text-[11px] text-slate-500">{dup.reason}</p>
                        </div>
                        {['SUBMITTED', 'OPEN', 'REOPENED'].includes(incident.status) && (
                          <button
                            type="button"
                            disabled={busy}
                            className="btn-secondary text-[11px]"
                            onClick={() =>
                              void runAction(
                                () =>
                                  apiRequest(`/api/t/${slug}/incidents/${incident.id}/transition`, {
                                    method: 'POST',
                                    body: JSON.stringify({
                                      to_status: 'DUPLICATE_LINKED',
                                      duplicate_of_incident_id: dup.incident_id,
                                      reason: `Linked as duplicate of ${dup.reference_code} by reviewer.`,
                                    }),
                                  }),
                                `Linked as duplicate of ${dup.reference_code}.`
                              )
                            }
                          >
                            Link Duplicate
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Evidence gallery (protected endpoints) */}
          <div className="card p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">
              Evidence &amp; Attachments (Protected Access)
            </h2>
            {attachments.length === 0 ? (
              <p className="text-xs text-slate-500">No attachments stored.</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {attachments.map((att) => (
                  <div key={att.id} className="overflow-hidden rounded-lg border border-slate-200">
                    <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs">
                      <span className="font-semibold text-slate-800">
                        {att.kind === 'ISSUE_PHOTO'
                          ? 'Issue Photo'
                          : att.kind === 'REPORTER_SELFIE'
                          ? 'Reporter Selfie (Restricted)'
                          : 'After-Repair Proof'}
                      </span>
                      <span className="text-[10px] text-slate-500">{att.capture_source}</span>
                    </div>
                    {att.accessible ? (
                      <img
                        src={attachmentUrl(slug, att.id)}
                        alt={att.kind}
                        className="h-44 w-full bg-slate-900 object-contain"
                      />
                    ) : (
                      <div className="flex h-44 flex-col items-center justify-center bg-slate-100 p-4 text-center text-xs text-slate-600">
                        <Lock className="mb-2 h-6 w-6 text-slate-400" />
                        <p className="font-medium">Restricted under college privacy policy</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          No face recognition performed.
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Workflow / Audit Timeline */}
          <div className="card p-5">
            <h2 className="mb-4 text-sm font-semibold text-slate-900">
              Immutable Audit &amp; Escalation Timeline
            </h2>
            <ol className="space-y-4 border-l-2 border-slate-200 pl-4">
              {events.map((ev) => (
                <li key={ev.id} className="relative">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-brand-600 ring-4 ring-white" />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900">
                      {ev.event_type.replace(/_/g, ' ')}
                    </span>
                    <span className="text-slate-500">{formatDateTime(ev.created_at)}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {ev.actor_name} ({roleLabel(ev.actor_role)})
                    {ev.previous_state && ev.new_state
                      ? ` · ${ev.previous_state} → ${ev.new_state}`
                      : ''}
                  </p>
                  {ev.reason && <p className="mt-1 text-xs text-slate-800">{ev.reason}</p>}
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* Right Action Column */}
        <div className="space-y-5">
          {/* Reviewer / Manager Actions */}
          {isReviewer && ['SUBMITTED', 'OPEN', 'REOPENED'].includes(incident.status) && (
            <div className="card space-y-3 p-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <UserPlus className="h-4 w-4 text-brand-600" />
                Review &amp; Assign Technician
              </h3>

              {incident.status === 'SUBMITTED' && (
                <button
                  type="button"
                  disabled={busy}
                  className="btn-secondary w-full text-xs"
                  onClick={() =>
                    void runAction(
                      () =>
                        apiRequest(`/api/t/${slug}/incidents/${incident.id}/transition`, {
                          method: 'POST',
                          body: JSON.stringify({ to_status: 'OPEN', reason: 'Opened for review.' }),
                        }),
                      'Incident moved to Open Review.'
                    )
                  }
                >
                  Mark Open for Review
                </button>
              )}

              <div>
                <label className="label">Assign Technician</label>
                <select
                  className="input text-xs"
                  value={techId}
                  onChange={(e) => setTechId(e.target.value)}
                >
                  {bootstrap.technicians.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.full_name} ({t.email})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">Repair SLA (Hours)</label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  className="input text-xs"
                  value={slaHours}
                  onChange={(e) => setSlaHours(e.target.value)}
                />
              </div>
              <input
                type="text"
                className="input text-xs"
                placeholder="Assignment note (optional)"
                value={assignNote}
                onChange={(e) => setAssignNote(e.target.value)}
              />
              <button
                type="button"
                disabled={busy || !techId}
                className="btn-primary w-full text-xs"
                onClick={() =>
                  void runAction(
                    () =>
                      apiRequest(`/api/t/${slug}/incidents/${incident.id}/assign`, {
                        method: 'POST',
                        body: JSON.stringify({
                          technician_id: techId,
                          repair_sla_hours: Number(slaHours) || 24,
                          note: assignNote,
                        }),
                      }),
                    'Technician assigned and repair SLA timer started.'
                  )
                }
              >
                Assign Technician
              </button>

              <div className="border-t border-slate-100 pt-3">
                <label className="label">Reject Report (requires reason)</label>
                <input
                  type="text"
                  className="input text-xs"
                  placeholder="Why is this report rejected?"
                  value={reasonText}
                  onChange={(e) => setReasonText(e.target.value)}
                />
                <button
                  type="button"
                  disabled={busy || !reasonText.trim()}
                  className="btn-danger mt-2 w-full text-xs"
                  onClick={() =>
                    void runAction(
                      () =>
                        apiRequest(`/api/t/${slug}/incidents/${incident.id}/transition`, {
                          method: 'POST',
                          body: JSON.stringify({ to_status: 'REJECTED', reason: reasonText }),
                        }),
                      'Report rejected with reason logged.'
                    )
                  }
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Reject Report
                </button>
              </div>
            </div>
          )}

          {/* Technician Actions */}
          {isAssignedTech &&
            ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'ON_HOLD'].includes(incident.status) && (
              <div className="card space-y-4 p-5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Wrench className="h-4 w-4 text-amber-600" />
                  Technician Work Controls
                </h3>

                {incident.status === 'ASSIGNED' && (
                  <button
                    type="button"
                    disabled={busy}
                    className="btn-primary w-full text-xs"
                    onClick={() =>
                      void runAction(
                        () =>
                          apiRequest(`/api/t/${slug}/incidents/${incident.id}/transition`, {
                            method: 'POST',
                            body: JSON.stringify({ to_status: 'ACCEPTED' }),
                          }),
                        'Assignment accepted.'
                      )
                    }
                  >
                    Accept Assignment
                  </button>
                )}

                {['ACCEPTED', 'ON_HOLD'].includes(incident.status) && (
                  <button
                    type="button"
                    disabled={busy}
                    className="btn-primary w-full text-xs"
                    onClick={() =>
                      void runAction(
                        () =>
                          apiRequest(`/api/t/${slug}/incidents/${incident.id}/transition`, {
                            method: 'POST',
                            body: JSON.stringify({ to_status: 'IN_PROGRESS' }),
                          }),
                        'Marked work In Progress.'
                      )
                    }
                  >
                    Start / Resume Work
                  </button>
                )}

                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <label className="label">Record Blocker / Revised ETA</label>
                  <input
                    type="text"
                    className="input text-xs"
                    placeholder="e.g., Waiting for replacement MCB breaker"
                    value={blockerReason}
                    onChange={(e) => setBlockerReason(e.target.value)}
                  />
                  <input
                    type="text"
                    className="input text-xs"
                    placeholder="Revised ETA (e.g., Tomorrow 11 AM)"
                    value={revisedEta}
                    onChange={(e) => setRevisedEta(e.target.value)}
                  />
                  <button
                    type="button"
                    disabled={busy || blockerReason.trim().length < 5}
                    className="btn-secondary w-full text-xs"
                    onClick={() =>
                      void runAction(
                        () =>
                          apiRequest(`/api/t/${slug}/incidents/${incident.id}/blocker`, {
                            method: 'POST',
                            body: JSON.stringify({
                              blocker_reason: blockerReason,
                              revised_eta: revisedEta || undefined,
                            }),
                          }),
                        'Blocker and revised ETA logged.'
                      )
                    }
                  >
                    Save Blocker / ETA
                  </button>
                </div>

                {['ACCEPTED', 'IN_PROGRESS'].includes(incident.status) && (
                  <div className="space-y-3 border-t border-slate-100 pt-3">
                    <label className="label">Submit Repair Resolution</label>
                    <textarea
                      className="input min-h-[80px] text-xs"
                      placeholder="Describe repair steps, parts replaced, and safety checks…"
                      value={repairNotes}
                      onChange={(e) => setRepairNotes(e.target.value)}
                    />
                    <CameraCapture
                      title="After-Repair Evidence"
                      description="Live camera snapshot of completed repair."
                      facingMode="environment"
                      value={afterPhoto}
                      onChange={setAfterPhoto}
                      testLabel="After-Repair Proof Frame"
                    />
                    <button
                      type="button"
                      disabled={busy || repairNotes.trim().length < 10}
                      className="btn-primary w-full text-xs"
                      onClick={() =>
                        void runAction(
                          () =>
                            apiRequest(`/api/t/${slug}/incidents/${incident.id}/resolve`, {
                              method: 'POST',
                              body: JSON.stringify({
                                repair_notes: repairNotes,
                                after_repair_photo_data_url: afterPhoto?.dataUrl,
                                capture_source: afterPhoto?.source || 'LIVE_CAMERA',
                              }),
                            }),
                          'Resolution submitted for verifier approval.'
                        )
                      }
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Submit Resolution
                    </button>
                  </div>
                )}
              </div>
            )}

          {/* Verifier Approval / Rejection */}
          {isVerifier && incident.status === 'RESOLUTION_SUBMITTED' && (
            <div className="card space-y-3 p-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-cyan-600" />
                Verify Submitted Repair
              </h3>
              {activeAsg?.repair_notes && (
                <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                  <p className="font-semibold text-slate-900">Technician Notes:</p>
                  <p className="mt-1">{activeAsg.repair_notes}</p>
                </div>
              )}
              <input
                type="text"
                className="input text-xs"
                placeholder="Approval note or required rejection reason…"
                value={reasonText}
                onChange={(e) => setReasonText(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className="btn-primary flex-1 text-xs"
                  onClick={() =>
                    void runAction(
                      () =>
                        apiRequest(`/api/t/${slug}/incidents/${incident.id}/verify`, {
                          method: 'POST',
                          body: JSON.stringify({
                            decision: 'APPROVE',
                            reason: reasonText || 'Repair verified.',
                          }),
                        }),
                      'Repair approved and marked Resolved.'
                    )
                  }
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={busy || !reasonText.trim()}
                  className="btn-danger flex-1 text-xs"
                  onClick={() =>
                    void runAction(
                      () =>
                        apiRequest(`/api/t/${slug}/incidents/${incident.id}/verify`, {
                          method: 'POST',
                          body: JSON.stringify({ decision: 'REJECT', reason: reasonText }),
                        }),
                      'Repair rejected and returned to In Progress.'
                    )
                  }
                >
                  Reject
                </button>
              </div>
            </div>
          )}

          {/* Reporter close / reopen controls */}
          {(isReporterOwner || isVerifier) &&
            ['RESOLVED', 'CLOSED', 'REJECTED'].includes(incident.status) && (
              <div className="card space-y-3 p-5">
                <h3 className="text-sm font-semibold text-slate-900">Close / Reopen</h3>
                {incident.status === 'RESOLVED' && (
                  <button
                    type="button"
                    disabled={busy}
                    className="btn-primary w-full text-xs"
                    onClick={() =>
                      void runAction(
                        () =>
                          apiRequest(`/api/t/${slug}/incidents/${incident.id}/transition`, {
                            method: 'POST',
                            body: JSON.stringify({
                              to_status: 'CLOSED',
                              reason: 'Confirmed issue resolved.',
                            }),
                          }),
                        'Incident closed.'
                      )
                    }
                  >
                    Confirm &amp; Close
                  </button>
                )}
                <input
                  type="text"
                  className="input text-xs"
                  placeholder="Reason to reopen (required)…"
                  value={reasonText}
                  onChange={(e) => setReasonText(e.target.value)}
                />
                <button
                  type="button"
                  disabled={busy || !reasonText.trim()}
                  className="btn-secondary w-full text-xs"
                  onClick={() =>
                    void runAction(
                      () =>
                        apiRequest(`/api/t/${slug}/incidents/${incident.id}/transition`, {
                          method: 'POST',
                          body: JSON.stringify({ to_status: 'REOPENED', reason: reasonText }),
                        }),
                      'Incident reopened with history preserved.'
                    )
                  }
                >
                  Reopen Report
                </button>
              </div>
            )}
        </div>
      </div>
    </AppLayout>
  );
};
