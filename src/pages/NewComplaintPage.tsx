import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Sparkles } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { CameraCapture, CapturedImage } from '../components/CameraCapture';
import { FeatureLabel } from '../components/FeatureLabel';
import { LocationCheck, LocationCheckValue } from '../components/LocationCheck';
import { PriorityBadge } from '../components/PriorityBadge';
import { ErrorState, LoadingState } from '../components/StateFeedback';
import { apiRequest } from '../lib/api';
import { PriorityLevel, TenantBootstrap } from '../types/domain';

interface PreviewSuggestion {
  source: 'RULE_BASED' | 'ML_TRAINED' | 'AI_ASSISTED';
  suggested_category: string;
  suggested_priority: PriorityLevel;
  suggested_department_id: string;
  suggested_department_name: string;
  confidence_label: 'LOW' | 'MEDIUM' | 'HIGH';
  rationale: string;
}

export const NewComplaintPage: React.FC = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  const navigate = useNavigate();

  const [bootstrap, setBootstrap] = useState<TenantBootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [locationId, setLocationId] = useState('');
  const [block, setBlock] = useState('');
  const [floor, setFloor] = useState('');
  const [roomOrArea, setRoomOrArea] = useState('');
  const [category, setCategory] = useState('');
  const [priority, setPriority] = useState<PriorityLevel | ''>('');
  const [departmentId, setDepartmentId] = useState('');

  const [locationCheck, setLocationCheck] = useState<LocationCheckValue | null>(null);
  const [issuePhoto, setIssuePhoto] = useState<CapturedImage | null>(null);
  const [selfiePhoto, setSelfiePhoto] = useState<CapturedImage | null>(null);

  const [suggestion, setSuggestion] = useState<PreviewSuggestion | null>(null);
  const [suggestLoading, setSuggestLoading] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<TenantBootstrap>(`/api/t/${slug}/bootstrap`)
      .then((res) => {
        setBootstrap(res);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Unable to load form.'))
      .finally(() => setLoading(false));
  }, [slug]);

  const handleSelectPresetLocation = (id: string) => {
    setLocationId(id);
    const found = bootstrap?.locations.find((l) => l.id === id);
    if (found) {
      setBlock(found.block);
      setFloor(found.floor);
      setRoomOrArea(found.room_or_area);
    }
  };

  const runSuggestionPreview = async () => {
    if (!title.trim()) return;
    setSuggestLoading(true);
    try {
      const res = await apiRequest<{ suggestion: PreviewSuggestion }>(
        `/api/t/${slug}/suggestions/preview`,
        {
          method: 'POST',
          body: JSON.stringify({
            title,
            description,
            block,
            floor,
            room_or_area: roomOrArea,
            issue_photo_data_url: issuePhoto?.dataUrl,
          }),
        }
      );
      setSuggestion(res.suggestion);
      if (!category) setCategory(res.suggestion.suggested_category);
      if (!priority) setPriority(res.suggestion.suggested_priority);
      if (!departmentId) setDepartmentId(res.suggestion.suggested_department_id);
    } catch {
      // non-fatal; AI/rule preview is advisory
    } finally {
      setSuggestLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!bootstrap) return;
    if (!locationCheck) {
      setSubmitError('Please run the near-campus location check (or enter fallback if unavailable).');
      return;
    }
    if (!issuePhoto) {
      setSubmitError('Please capture an issue photo using the live camera.');
      return;
    }
    if (bootstrap.settings.require_selfie && !selfiePhoto) {
      setSubmitError('Please capture the reporter selfie using the live camera.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ incident: { id: string } }>(`/api/t/${slug}/incidents`, {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          campus: bootstrap.settings.campus_name,
          block,
          floor,
          room_or_area: roomOrArea,
          location_id: locationId || null,
          category: category || undefined,
          priority: priority || undefined,
          department_id: departmentId || undefined,
          location_check: {
            lat: locationCheck.lat,
            lng: locationCheck.lng,
            accuracy_meters: locationCheck.accuracy_meters,
            status: locationCheck.status,
            fallback_reason: locationCheck.fallback_reason || undefined,
          },
          issue_photo_data_url: issuePhoto.dataUrl,
          issue_photo_source: issuePhoto.source,
          selfie_data_url: selfiePhoto?.dataUrl,
          selfie_source: selfiePhoto?.source || 'LIVE_CAMERA',
        }),
      });
      navigate(`/t/${slug}/incidents/${res.incident.id}`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to submit complaint.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AppLayout tenantSlug={slug}>
        <LoadingState message="Loading complaint form…" />
      </AppLayout>
    );
  }

  if (loadError || !bootstrap) {
    return (
      <AppLayout tenantSlug={slug}>
        <ErrorState message={loadError || 'Unable to load tenant configuration.'} />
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
        <Link
          to={`/t/${slug}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to dashboard
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Submit Infrastructure Complaint</h1>
        <p className="text-sm text-slate-600">
          Report issues for <span className="font-medium">{bootstrap.settings.campus_name}</span>.
          A unique reference ID, server timestamp, and audit event are generated on submission.
        </p>
      </div>

      {submitError && (
        <div
          role="alert"
          className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
        >
          {submitError}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Step 1: Location check */}
        <LocationCheck
          tenantSlug={slug}
          settings={bootstrap.settings}
          value={locationCheck}
          onChange={setLocationCheck}
        />

        {/* Step 2: Structured location */}
        <div className="card space-y-4 p-5">
          <h3 className="text-sm font-semibold text-slate-900">Structured Issue Location</h3>
          {bootstrap.locations.length > 0 && (
            <div>
              <label className="label" htmlFor="preset-loc">
                Quick-fill from campus directory (optional)
              </label>
              <select
                id="preset-loc"
                className="input"
                value={locationId}
                onChange={(e) => handleSelectPresetLocation(e.target.value)}
              >
                <option value="">— Select saved block / room —</option>
                {bootstrap.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.block} · {loc.floor} · {loc.room_or_area}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="loc-block">
                Block / Building *
              </label>
              <input
                id="loc-block"
                className="input"
                required
                placeholder="e.g., Block A (Science)"
                value={block}
                onChange={(e) => setBlock(e.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="loc-floor">
                Floor *
              </label>
              <input
                id="loc-floor"
                className="input"
                required
                placeholder="e.g., Floor 2"
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="loc-room">
                Room / Area *
              </label>
              <input
                id="loc-room"
                className="input"
                required
                placeholder="e.g., Room 204 - Physics Lab"
                value={roomOrArea}
                onChange={(e) => setRoomOrArea(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Step 3: Issue details + Rule/AI suggestion */}
        <div className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Problem Details</h3>
            <button
              type="button"
              onClick={() => void runSuggestionPreview()}
              disabled={!title.trim() || suggestLoading}
              className="btn-secondary text-xs"
            >
              <Sparkles className="h-3.5 w-3.5 text-brand-600" />
              {suggestLoading ? 'Analyzing…' : 'Get Category / Priority Suggestion'}
            </button>
          </div>

          <div>
            <label className="label" htmlFor="inc-title">
              Complaint Title *
            </label>
            <input
              id="inc-title"
              className="input"
              required
              minLength={5}
              placeholder="e.g., Sparking power socket near lab bench 3"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <label className="label" htmlFor="inc-desc">
              Description *
            </label>
            <textarea
              id="inc-desc"
              className="input min-h-[100px]"
              required
              minLength={10}
              placeholder="Describe what is broken, safety risk, and when it started…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {suggestion && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <FeatureLabel
                  kind={
                    suggestion.source === 'AI_ASSISTED'
                      ? 'AI_ASSISTED'
                      : suggestion.source === 'ML_TRAINED'
                      ? 'ML_TRAINED'
                      : 'RULE_BASED'
                  }
                />
                <span className="font-semibold">
                  Suggested: {suggestion.suggested_category} · {suggestion.suggested_department_name}
                </span>
                <PriorityBadge priority={suggestion.suggested_priority} compact />
              </div>
              <p className="text-amber-900">{suggestion.rationale}</p>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="inc-cat">
                Category (optional override)
              </label>
              <select
                id="inc-cat"
                className="input"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">Auto-suggest on submit</option>
                {bootstrap.settings.categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="inc-pri">
                Priority (optional override)
              </label>
              <select
                id="inc-pri"
                className="input"
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityLevel | '')}
              >
                <option value="">Auto-suggest on submit</option>
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="inc-dept">
                Department (optional override)
              </label>
              <select
                id="inc-dept"
                className="input"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
              >
                <option value="">Auto-route on submit</option>
                {bootstrap.departments
                  .filter((d) => d.active)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        </div>

        {/* Step 4: Live Camera Evidence (NO gallery picker!) */}
        <div className="grid gap-5 lg:grid-cols-2">
          <CameraCapture
            title="Issue Photo (Required) *"
            description="Point the camera at the infrastructure problem."
            facingMode="environment"
            value={issuePhoto}
            onChange={setIssuePhoto}
            testLabel="Issue Photo Frame"
          />

          {bootstrap.settings.require_selfie && (
            <CameraCapture
              title="Reporter Selfie (Required) *"
              description="Live selfie capture — restricted access, no face recognition."
              facingMode="user"
              privacyNotice={bootstrap.settings.selfie_privacy_notice}
              value={selfiePhoto}
              onChange={setSelfiePhoto}
              testLabel="Reporter Selfie Frame"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
          <Link to={`/t/${slug}`} className="btn-secondary">
            Cancel
          </Link>
          <button type="submit" disabled={submitting} className="btn-primary">
            <CheckCircle2 className="h-4 w-4" />
            {submitting ? 'Validating & submitting…' : 'Submit Complaint'}
          </button>
        </div>
      </form>
    </AppLayout>
  );
};
