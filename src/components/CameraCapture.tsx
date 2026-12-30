import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, ShieldCheck, VideoOff } from 'lucide-react';
import { FeatureLabel } from './FeatureLabel';

export interface CapturedImage {
  dataUrl: string;
  source: 'LIVE_CAMERA' | 'DEV_SIMULATION';
}

interface CameraCaptureProps {
  title: string;
  description: string;
  facingMode?: 'user' | 'environment';
  privacyNotice?: string;
  value: CapturedImage | null;
  onChange: (img: CapturedImage | null) => void;
  testLabel?: string;
}

/**
 * Strictly live-camera capture component.
 * By design, there is NO gallery or `<input type="file">` picker anywhere in this component.
 * Only in local dev (`import.meta.env.DEV`), if no webcam is available, a clearly labeled
 * synthetic test frame generator is provided so testers can complete the flow on headless desktops.
 */
export const CameraCapture: React.FC<CameraCaptureProps> = ({
  title,
  description,
  facingMode = 'environment',
  privacyNotice,
  value,
  onChange,
  testLabel = 'Local Test Capture',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'active' | 'denied' | 'unavailable'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => stopStream, [stopStream]);

  const startCamera = useCallback(async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraState('unavailable');
      setErrorMsg('Live camera API is unavailable in this browser or context (requires HTTPS or localhost).');
      return;
    }
    setCameraState('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facingMode }, width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraState('active');
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraState('denied');
        setErrorMsg('Camera permission was denied. Allow camera access in your browser settings and retry.');
      } else {
        setCameraState('unavailable');
        setErrorMsg('No live camera device was found on this computer.');
      }
    }
  }, [facingMode]);

  const takeSnapshot = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    const maxW = 960;
    const scale = Math.min(1, maxW / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    stopStream();
    setCameraState('idle');
    onChange({ dataUrl, source: 'LIVE_CAMERA' });
  };

  const generateDevTestFrame = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 420;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const grad = ctx.createLinearGradient(0, 0, 640, 420);
    grad.addColorStop(0, facingMode === 'user' ? '#312e81' : '#1e293b');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 640, 420);

    ctx.strokeStyle = facingMode === 'user' ? '#818cf8' : '#38bdf8';
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 8]);
    ctx.strokeRect(20, 20, 600, 380);
    ctx.setLineDash([]);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(testLabel, 320, 175);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('LOCAL-DEV SYNTHETIC CAMERA FRAME', 320, 215);
    ctx.fillText(new Date().toLocaleString(), 320, 248);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('No gallery picker allowed • Used only when webcam is absent in dev', 320, 360);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    stopStream();
    setCameraState('idle');
    onChange({ dataUrl, source: 'DEV_SIMULATION' });
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
          <p className="text-xs text-slate-600">{description}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <FeatureLabel kind="LIVE" label="Live Camera Only" />
        </div>
      </div>

      {privacyNotice && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-950">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
          <p>{privacyNotice}</p>
        </div>
      )}

      {value ? (
        <div className="space-y-2">
          <div className="relative overflow-hidden rounded-lg border border-slate-300 bg-slate-900">
            <img
              src={value.dataUrl}
              alt={`${title} preview`}
              className="mx-auto max-h-60 w-full object-contain"
            />
            <span className="absolute bottom-2 left-2 rounded bg-slate-900/80 px-2 py-0.5 text-[11px] font-medium text-white">
              {value.source === 'LIVE_CAMERA' ? 'Captured from live camera' : 'Dev simulation frame'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              onChange(null);
              void startCamera();
            }}
            className="btn-secondary text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retake with camera
          </button>
        </div>
      ) : cameraState === 'active' ? (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-lg bg-slate-900">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`max-h-64 w-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={takeSnapshot} className="btn-primary">
              <Camera className="h-4 w-4" />
              Capture Photo
            </button>
            <button
              type="button"
              onClick={() => {
                stopStream();
                setCameraState('idle');
              }}
              className="btn-secondary"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-lg border border-dashed border-slate-300 bg-white p-5 text-center">
          {(cameraState === 'denied' || cameraState === 'unavailable') && (
            <div className="mx-auto mb-2 flex max-w-md items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-left text-xs text-amber-900">
              <VideoOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void startCamera()}
              disabled={cameraState === 'starting'}
              className="btn-primary"
            >
              <Camera className="h-4 w-4" />
              {cameraState === 'starting' ? 'Opening camera…' : 'Open Live Camera'}
            </button>

            {import.meta.env.DEV && (
              <button
                type="button"
                onClick={generateDevTestFrame}
                className="btn-secondary text-xs"
                title="Only shown in local development when a physical webcam is unavailable"
              >
                Local Dev: Simulate Camera Frame
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            Gallery uploads and file pickers are intentionally disabled for submission integrity.
          </p>
        </div>
      )}
    </div>
  );
};
