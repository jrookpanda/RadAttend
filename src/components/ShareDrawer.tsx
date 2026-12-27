import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, RefreshCw, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { issueDemoRotationToken } from '../lib/demoStore';
import {
  buildCheckinUrl,
  buildTelegramDeepLink,
  formatCountdown,
  formatIntervalShort,
} from '../lib/format';
import { issueRotationToken } from '../lib/rotation';
import type { Meeting, RotationPayload } from '../types';
import { MODE_LABELS } from '../types';

interface ShareDrawerProps {
  meeting: Meeting | null;
  isDemo?: boolean;
  onClose: () => void;
  onOpenPreview: (urlPath: string) => void;
}

export const ShareDrawer: React.FC<ShareDrawerProps> = ({
  meeting,
  isDemo = false,
  onClose,
  onOpenPreview,
}) => {
  const [rotation, setRotation] = useState<RotationPayload | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<'link' | 'tg' | 'code' | null>(null);

  const isRotating = Boolean(
    meeting &&
      (meeting.rotation_enabled ||
        meeting.checkin_mode === 'rotating_link' ||
        meeting.checkin_mode === 'code' ||
        meeting.checkin_mode === 'qr_strict'),
  );

  const fetchToken = useCallback(async () => {
    if (!meeting || !isRotating) return;
    setLoading(true);
    setError('');
    try {
      const interval = Math.max(15, meeting.rotation_interval_sec || 600);
      const grace = Math.max(0, meeting.rotation_grace_sec ?? 60);
      const params = {
        meetingId: meeting.id,
        mode: meeting.checkin_mode,
        intervalSec: interval,
        graceSec: grace,
      };
      const payload = isDemo
        ? issueDemoRotationToken(params)
        : await issueRotationToken(params);
      setRotation(payload);
      setRemainingSec(payload.nextRotationInSec);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to issue rotating token.');
    } finally {
      setLoading(false);
    }
  }, [meeting, isRotating, isDemo]);

  useEffect(() => {
    if (!meeting) {
      setRotation(null);
      setError('');
      return;
    }
    if (isRotating) {
      void fetchToken();
    } else {
      setRotation(null);
      setRemainingSec(0);
      setError('');
    }
  }, [meeting, isRotating, fetchToken]);

  useEffect(() => {
    if (!meeting || !isRotating || !rotation) return;
    const validUntilMs = Date.parse(rotation.validUntil);
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((validUntilMs - Date.now()) / 1000));
      setRemainingSec(left);
      if (left <= 0) {
        window.clearInterval(timer);
        void fetchToken();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [meeting, isRotating, rotation, fetchToken]);

  if (!meeting) return null;

  const activeToken =
    isRotating && meeting.checkin_mode !== 'code' ? rotation?.currentToken : undefined;
  const directUrl = buildCheckinUrl(meeting.id, activeToken);
  const previewPath = activeToken
    ? `/checkin/${encodeURIComponent(meeting.id)}?t=${encodeURIComponent(activeToken)}`
    : `/checkin/${encodeURIComponent(meeting.id)}`;
  const tgUrl = buildTelegramDeepLink(meeting.id, activeToken);

  const handleCopy = async (key: 'link' | 'tg' | 'code', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setError('Clipboard access blocked. Copy the link text manually.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:justify-end bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Share check-in link"
    >
      <div className="w-full lg:max-w-md lg:h-full max-h-[92vh] lg:max-h-none flex flex-col rounded-t-3xl lg:rounded-none lg:rounded-l-2xl bg-[#10151C] border-t lg:border-t-0 lg:border-l border-slate-800/90 overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-slate-700 mx-auto mt-3 lg:hidden" />

        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-800/80">
          <div className="min-w-0">
            <div className="text-xs text-slate-400">
              {MODE_LABELS[meeting.checkin_mode]}
              {isRotating ? ` · ${formatIntervalShort(meeting.rotation_interval_sec || 600)} rotation` : ''}
            </div>
            <h2 className="text-lg font-semibold text-slate-50 truncate">{meeting.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share drawer"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6 pb-safe">
          {/* QR Code Mat */}
          <div className="flex flex-col items-center gap-4">
            <div className="rounded-2xl bg-white p-5">
              {isRotating && loading && !rotation ? (
                <div className="w-[216px] h-[216px] flex items-center justify-center text-xs text-slate-600">
                  Generating QR...
                </div>
              ) : (
                <QRCodeSVG
                  value={directUrl}
                  size={216}
                  level="M"
                  bgColor="#FFFFFF"
                  fgColor="#090C10"
                />
              )}
            </div>

            {isRotating && (
              <div className="w-full flex items-center justify-between gap-3 px-1">
                <div>
                  <div className="text-xs text-slate-400">Rotates in</div>
                  <div className="text-2xl font-mono font-semibold tabular-nums text-teal-300">
                    {rotation ? formatCountdown(remainingSec) : '--:--'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-400">Grace window</div>
                  <div className="text-sm font-mono tabular-nums text-slate-200">
                    {meeting.rotation_grace_sec}s
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchToken()}
                  disabled={loading}
                  aria-label="Refresh rotating token"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#090C10] border border-slate-800 text-slate-300 hover:text-teal-300 hover:border-slate-700 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            )}
          </div>

          {/* 6-digit Room Code for code mode */}
          {meeting.checkin_mode === 'code' && rotation && (
            <div className="rounded-2xl bg-[#090C10] border border-slate-800 p-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs text-slate-400">Current room code</div>
                <div className="text-3xl font-mono font-semibold tracking-[0.18em] tabular-nums text-slate-50 mt-0.5">
                  {rotation.currentCode}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy('code', rotation.currentCode)}
                className="min-h-[44px] px-3.5 rounded-xl bg-slate-800 text-xs font-medium text-slate-100 hover:bg-slate-700 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-teal-300" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'code' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}

          {/* Organizer-Only Current / Next Preview */}
          {isRotating && rotation && (
            <div className="rounded-xl bg-[#090C10] border border-slate-800/80 divide-y divide-slate-800/70">
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-400">Current bucket</span>
                <span className="text-xs font-mono tabular-nums text-teal-300">
                  {meeting.checkin_mode === 'code' ? rotation.currentCode : rotation.currentToken}
                </span>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-400">Next preview (admin only)</span>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {meeting.checkin_mode === 'code' ? rotation.nextPreviewCode : rotation.nextPreviewToken}
                </span>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-950/40 border border-rose-500/30 px-4 py-3 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          {/* Direct Check-In Link */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-400">Direct check-in link</div>
            <div className="flex items-stretch gap-2">
              <input
                readOnly
                value={directUrl}
                className="min-h-[44px] flex-1 min-w-0 rounded-xl bg-[#090C10] border border-slate-800 px-3 text-xs font-mono text-slate-200 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleCopy('link', directUrl)}
                className="min-h-[44px] px-3.5 rounded-xl bg-teal-400 text-[#041614] text-xs font-semibold hover:bg-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'link' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'link' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {/* Telegram Deep Link */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-400">Telegram deep link (startapp)</div>
            <div className="flex items-stretch gap-2">
              <input
                readOnly
                value={tgUrl}
                className="min-h-[44px] flex-1 min-w-0 rounded-xl bg-[#090C10] border border-slate-800 px-3 text-xs font-mono text-slate-300 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleCopy('tg', tgUrl)}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#161D26] border border-slate-700 text-slate-100 text-xs font-medium hover:bg-slate-800 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'tg' ? <Check className="w-3.5 h-3.5 text-teal-300" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'tg' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPreview(previewPath);
            }}
            className="min-h-[44px] w-full flex items-center justify-center gap-2 rounded-xl bg-[#161D26] border border-slate-800 text-sm font-medium text-slate-100 hover:border-slate-700 transition-colors cursor-pointer"
          >
            <ExternalLink className="w-4 h-4 text-teal-300" />
            <span>Open attendee check-in screen</span>
          </button>
        </div>
      </div>
    </div>
  );
};
