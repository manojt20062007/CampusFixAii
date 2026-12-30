import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, MapPin, MapPinOff, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { LocationVerificationStatus, TenantSettings } from '../types/domain';

export interface LocationCheckValue {
  lat?: number;
  lng?: number;
  accuracy_meters?: number;
  status: 'CHECKED' | 'DENIED' | 'UNAVAILABLE' | 'UNCERTAIN';
  displayStatus: LocationVerificationStatus;
  distance_meters: number | null;
  fallback_reason: string;
}

interface LocationCheckProps {
  tenantSlug: string;
  settings: TenantSettings;
  value: LocationCheckValue | null;
  onChange: (val: LocationCheckValue) => void;
}

export const LocationCheck: React.FC<LocationCheckProps> = ({
  tenantSlug,
  settings,
  value,
  onChange,
}) => {
  const [checking, setChecking] = useState(false);

  const runCheck = () => {
    if (!navigator.geolocation) {
      onChange({
        status: 'UNAVAILABLE',
        displayStatus: 'UNAVAILABLE',
        distance_meters: null,
        fallback_reason: value?.fallback_reason || '',
      });
      return;
    }

    setChecking(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const accuracy = Math.round(pos.coords.accuracy);
        try {
          const res = await apiRequest<{
            status: LocationVerificationStatus;
            distance_meters: number;
            accuracy_meters: number | null;
          }>(`/api/t/${tenantSlug}/location/check`, {
            method: 'POST',
            body: JSON.stringify({ lat, lng, accuracy_meters: accuracy }),
          });
          onChange({
            lat,
            lng,
            accuracy_meters: accuracy,
            status: res.status === 'UNCERTAIN' ? 'UNCERTAIN' : 'CHECKED',
            displayStatus: res.status,
            distance_meters: res.distance_meters,
            fallback_reason: value?.fallback_reason || '',
          });
        } catch {
          onChange({
            status: 'UNAVAILABLE',
            displayStatus: 'UNAVAILABLE',
            distance_meters: null,
            fallback_reason: value?.fallback_reason || '',
          });
        } finally {
          setChecking(false);
        }
      },
      (err) => {
        setChecking(false);
        const denied = err.code === err.PERMISSION_DENIED;
        onChange({
          status: denied ? 'DENIED' : 'UNAVAILABLE',
          displayStatus: denied ? 'DENIED' : 'UNAVAILABLE',
          distance_meters: null,
          fallback_reason: value?.fallback_reason || '',
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const simulateOnCampusDev = async () => {
    setChecking(true);
    try {
      const lat = settings.campus_lat + 0.0012;
      const lng = settings.campus_lng + 0.0008;
      const res = await apiRequest<{
        status: LocationVerificationStatus;
        distance_meters: number;
      }>(`/api/t/${tenantSlug}/location/check`, {
        method: 'POST',
        body: JSON.stringify({ lat, lng, accuracy_meters: 18 }),
      });
      onChange({
        lat,
        lng,
        accuracy_meters: 18,
        status: 'CHECKED',
        displayStatus: res.status,
        distance_meters: res.distance_meters,
        fallback_reason: '',
      });
    } finally {
      setChecking(false);
    }
  };

  const isVerified = value?.displayStatus === 'VERIFIED_NEAR_CAMPUS';
  const needsFallback = Boolean(value && !isVerified);

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">
            Near-Campus Check ({settings.campus_radius_meters} m radius)
          </h4>
          <p className="text-xs text-slate-600">
            One-time submission check only — no continuous tracking. Exact indoor location is
            recorded via Block / Floor / Room below.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={runCheck}
            disabled={checking}
            className="btn-secondary text-xs"
          >
            {checking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : value ? (
              <RefreshCw className="h-3.5 w-3.5" />
            ) : (
              <MapPin className="h-3.5 w-3.5" />
            )}
            {checking ? 'Checking…' : value ? 'Retry GPS Check' : 'Check My Location'}
          </button>
          {import.meta.env.DEV && (
            <button
              type="button"
              onClick={() => void simulateOnCampusDev()}
              disabled={checking}
              className="btn-secondary text-xs"
              title="Local-dev helper to simulate coordinates near the configured campus center"
            >
              Dev: Test Near-Campus Coords
            </button>
          )}
        </div>
      </div>

      {value && (
        <div
          className={`mt-3 flex items-start gap-2 rounded-lg border p-3 text-xs ${
            isVerified
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : value.displayStatus === 'OUTSIDE_RADIUS'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
        >
          {isVerified ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : value.displayStatus === 'DENIED' || value.displayStatus === 'UNAVAILABLE' ? (
            <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
          )}
          <div className="flex-1">
            {isVerified ? (
              <p className="font-medium">
                Verified near campus ({value.distance_meters} m from {settings.campus_name} center;
                accuracy ±{value.accuracy_meters} m).
              </p>
            ) : value.displayStatus === 'OUTSIDE_RADIUS' ? (
              <p className="font-medium">
                Location not verified: device appears {value.distance_meters} m away (outside the{' '}
                {settings.campus_radius_meters} m campus radius).
              </p>
            ) : value.displayStatus === 'DENIED' ? (
              <p className="font-medium">
                Location permission denied. Your location is NOT marked as verified.
              </p>
            ) : value.displayStatus === 'UNCERTAIN' ? (
              <p className="font-medium">
                GPS reading is uncertain (±{value.accuracy_meters} m accuracy). Retry outdoors or
                use fallback note.
              </p>
            ) : (
              <p className="font-medium">
                Location unavailable on this device. Your location is NOT marked as verified.
              </p>
            )}
          </div>
        </div>
      )}

      {needsFallback && settings.allow_location_fallback && (
        <div className="mt-3">
          <label className="label" htmlFor="loc-fallback">
            Fallback explanation (tenant-configured fallback enabled)
          </label>
          <input
            id="loc-fallback"
            type="text"
            className="input"
            placeholder={settings.location_fallback_note}
            value={value?.fallback_reason || ''}
            onChange={(e) =>
              onChange({
                ...value!,
                fallback_reason: e.target.value,
              })
            }
          />
        </div>
      )}
    </div>
  );
};
