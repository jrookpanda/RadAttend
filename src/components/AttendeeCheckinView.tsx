import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  LogOut,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import {
  getDemoMeetingById,
  getDemoOwnAttendance,
  recordDemoAttendance,
  recordDemoCheckout,
  verifyDemoCheckin,
} from '../lib/demoStore';
import { formatDateTimeUTC7 } from '../lib/format';
import {
  fetchMeetingById,
  fetchOwnAttendance,
  recordAttendance,
  recordCheckout,
} from '../lib/meetings';
import { verifyCheckinOnServer } from '../lib/rotation';
import type { AttendanceRecord, AuthSession, Meeting } from '../types';
import { MEETING_STATUS_LABELS, MODE_LABELS, STATUS_LABELS } from '../types';

interface AttendeeCheckinViewProps {
  meetingId: string;
  tokenParam: string;
  session: AuthSession;
  onSignOut: () => void;
  onBackToConsole?: () => void;
  onSwitchDemoRole?: (role: 'admin' | 'attendee') => void;
}

interface GeoResult {
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  denied: boolean;
}

function requestGeolocation(): Promise<GeoResult> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({ lat: null, lng: null, accuracyM: null, denied: true });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyM: pos.coords.accuracy,
          denied: false,
        });
      },
      () => {
        resolve({ lat: null, lng: null, accuracyM: null, denied: true });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 },
    );
  });
}

export const AttendeeCheckinView: React.FC<AttendeeCheckinViewProps> = ({
  meetingId,
  tokenParam,
  session,
  onSignOut,
  onBackToConsole,
  onSwitchDemoRole,
}) => {
  const isDemo = Boolean(session.isDemo);
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [receipt, setReceipt] = useState<AttendanceRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [roomCode, setRoomCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');

    if (isDemo) {
      const mtg = getDemoMeetingById(meetingId);
      if (!mtg) {
        setLoadError('Sample meeting not found.');
      } else {
        setMeeting(mtg);
        setReceipt(getDemoOwnAttendance(meetingId, session.uid));
      }
      setLoading(false);
      return;
    }

    Promise.all([
      fetchMeetingById(meetingId),
      fetchOwnAttendance(meetingId, session.uid),
    ])
      .then(([mtg, existingReceipt]) => {
        if (!active) return;
        if (!mtg) {
          setLoadError('Meeting not found. Check the link or ask the organizer for a new QR code.');
        } else {
          setMeeting(mtg);
          setReceipt(existingReceipt);
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : 'Unable to load meeting details.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [meetingId, session.uid, isDemo]);

  const handleCheckIn = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!meeting) return;
    setActionError('');
    setSubmitting(true);

    try {
      const needsLocation =
        meeting.checkin_mode === 'location' || meeting.checkin_mode === 'qr_strict';
      let geo: GeoResult = { lat: null, lng: null, accuracyM: null, denied: false };
      if (needsLocation) {
        geo = await requestGeolocation();
      }

      const verifyParams = {
        meetingId: meeting.id,
        mode: meeting.checkin_mode,
        rotationEnabled: meeting.rotation_enabled,
        intervalSec: meeting.rotation_interval_sec,
        graceSec: meeting.rotation_grace_sec,
        token: tokenParam || undefined,
        code: meeting.checkin_mode === 'code' ? roomCode.trim() : undefined,
        lat: geo.lat,
        lng: geo.lng,
        accuracyM: geo.accuracyM,
        locationPermissionDenied: geo.denied,
        venue: meeting.venue,
        lateAfterMin: meeting.window.late_after_min,
        opensAt: meeting.window.opens_at,
      };
      const verification = isDemo
        ? verifyDemoCheckin(verifyParams)
        : await verifyCheckinOnServer(verifyParams);

      if (!verification.valid) {
        setActionError(verification.reason || 'Check-in link could not be verified.');
        return;
      }

      const writePayload = {
        meetingId: meeting.id,
        uid: session.uid,
        telegram_id: session.telegramId,
        display_name: session.displayName,
        username: session.username,
        status: verification.suggestedStatus || 'present',
        mode_used: meeting.checkin_mode,
        distance_m: verification.distance_m ?? null,
        accuracy_m: verification.accuracy_m ?? null,
        notes: verification.flagReason || '',
        verification_proof: verification.verificationProof || '',
      };
      const saved = isDemo
        ? recordDemoAttendance(writePayload)
        : await recordAttendance(writePayload);
      setReceipt(saved);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to record your check-in. Try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckOut = async () => {
    if (!meeting || !receipt) return;
    setActionError('');
    setCheckingOut(true);
    try {
      const updated = isDemo
        ? recordDemoCheckout(meeting.id, session.uid)
        : await recordCheckout(meeting.id, session.uid);
      setReceipt(updated);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to record check-out.',
      );
    } finally {
      setCheckingOut(false);
    }
  };

  const requiresToken =
    meeting &&
    meeting.checkin_mode !== 'code' &&
    (meeting.rotation_enabled ||
      meeting.checkin_mode === 'rotating_link' ||
      meeting.checkin_mode === 'qr_strict');

  return (
    <div className="min-h-screen bg-[#090C10] text-slate-100 flex flex-col">
      <header className="h-14 px-5 flex items-center justify-between border-b border-slate-800/70">
        <div className="flex items-center gap-3">
          {onBackToConsole && (
            <button
              type="button"
              onClick={onBackToConsole}
              aria-label="Back to organizer console"
              className="min-h-[40px] min-w-[40px] -ml-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <span className="text-sm font-semibold tracking-wide text-teal-400">RadAttend</span>
        </div>
        <div className="flex items-center gap-3">
          {isDemo && onSwitchDemoRole && (
            <button
              type="button"
              onClick={() => onSwitchDemoRole('admin')}
              className="min-h-[40px] text-xs font-medium text-teal-300 hover:text-teal-200 cursor-pointer whitespace-nowrap"
            >
              Switch to Admin
            </button>
          )}
          <button
            type="button"
            onClick={onSignOut}
            className="min-h-[40px] flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{isDemo ? 'Exit preview' : 'Sign out'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 py-8">
        <div className="w-full max-w-md space-y-6">
          {loading ? (
            <div className="rounded-2xl bg-[#10151C] border border-slate-800 p-8 text-center text-sm text-slate-400">
              Loading meeting...
            </div>
          ) : loadError || !meeting ? (
            <div className="rounded-2xl bg-[#10151C] border border-slate-800 p-6 space-y-3">
              <AlertTriangle className="w-6 h-6 text-rose-400" />
              <h1 className="text-lg font-semibold text-slate-50">Link unavailable</h1>
              <p className="text-sm text-slate-400 leading-relaxed">{loadError}</p>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#10151C] border border-slate-800/90 p-6 space-y-6">
              {/* Meeting Title & Quiet Metadata */}
              <div className="space-y-1.5">
                <div className="text-xs text-slate-400">
                  {MEETING_STATUS_LABELS[meeting.status]}
                  {meeting.room ? ` · ${meeting.room}` : ''}
                  {` · ${MODE_LABELS[meeting.checkin_mode]}`}
                </div>
                <h1 className="text-2xl font-semibold tracking-tight text-slate-50">
                  {meeting.title}
                </h1>
                <p className="text-xs text-slate-400">
                  Signed in as <span className="text-slate-200 font-medium">{session.displayName}</span>
                  {session.username ? ` (@${session.username})` : ''}
                </p>
              </div>

              {/* Existing Receipt */}
              {receipt ? (
                <div className="space-y-5 pt-4 border-t border-slate-800/80">
                  <div className="flex items-start gap-3">
                    {receipt.status === 'needs_review' ? (
                      <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1">
                      <h2 className="text-base font-semibold text-slate-50">
                        {receipt.status === 'needs_review'
                          ? 'Check-in recorded (pending review)'
                          : 'Attendance confirmed'}
                      </h2>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Status: <span className="text-slate-200 font-medium">{STATUS_LABELS[receipt.status]}</span>
                        {receipt.notes ? ` · ${receipt.notes}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#090C10] border border-slate-800/80 divide-y divide-slate-800/70 text-xs">
                    <div className="px-4 py-3 flex items-center justify-between gap-2">
                      <span className="text-slate-400">Checked in (UTC+7)</span>
                      <span className="font-mono tabular-nums text-slate-100">
                        {formatDateTimeUTC7(receipt.checked_in_at)}
                      </span>
                    </div>
                    {meeting.require_checkout && (
                      <div className="px-4 py-3 flex items-center justify-between gap-2">
                        <span className="text-slate-400">Checked out (UTC+7)</span>
                        <span className="font-mono tabular-nums text-slate-100">
                          {receipt.checked_out_at
                            ? formatDateTimeUTC7(receipt.checked_out_at)
                            : 'Not yet'}
                        </span>
                      </div>
                    )}
                    {receipt.distance_m != null && (
                      <div className="px-4 py-3 flex items-center justify-between gap-2">
                        <span className="text-slate-400">Venue distance</span>
                        <span className="font-mono tabular-nums text-slate-200">
                          {receipt.distance_m}m
                        </span>
                      </div>
                    )}
                  </div>

                  {meeting.require_checkout && !receipt.checked_out_at && (
                    <button
                      type="button"
                      disabled={checkingOut}
                      onClick={() => void handleCheckOut()}
                      className="min-h-[48px] w-full rounded-xl bg-teal-400 text-sm font-semibold text-[#041614] hover:bg-teal-300 active:scale-[0.99] transition-all disabled:opacity-60 cursor-pointer"
                    >
                      {checkingOut ? 'Recording check-out...' : 'Check Out'}
                    </button>
                  )}
                </div>
              ) : meeting.status !== 'active' ? (
                <div className="rounded-xl bg-[#090C10] border border-slate-800 p-4 text-sm text-slate-300">
                  {meeting.status === 'draft'
                    ? 'This meeting has not opened for check-ins yet.'
                    : 'Check-ins are closed for this meeting.'}
                </div>
              ) : (
                <form onSubmit={handleCheckIn} className="space-y-4 pt-4 border-t border-slate-800/80">
                  {meeting.checkin_mode === 'code' && (
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">
                        6-digit room code
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        required
                        value={roomCode}
                        onChange={(e) => setRoomCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="min-h-[52px] w-full rounded-xl bg-[#090C10] border border-slate-700 px-4 text-center text-2xl font-mono tracking-[0.28em] tabular-nums text-slate-50 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
                      />
                    </label>
                  )}

                  {requiresToken && !tokenParam && (
                    <div className="rounded-xl bg-amber-950/30 border border-amber-500/30 px-4 py-3 text-xs text-amber-200 leading-relaxed">
                      This link is missing its rotating verification token. Scan the live QR code displayed by the organizer.
                    </div>
                  )}

                  {(meeting.checkin_mode === 'location' || meeting.checkin_mode === 'qr_strict') && (
                    <div className="flex items-start gap-2.5 text-xs text-slate-400">
                      <MapPin className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                      <span>
                        GPS location will be checked once when you tap Check In. Denied or out-of-range pings are flagged for organizer review.
                      </span>
                    </div>
                  )}

                  {actionError && (
                    <div
                      role="alert"
                      className="rounded-xl bg-rose-950/40 border border-rose-500/30 px-4 py-3 text-xs text-rose-200 leading-relaxed"
                    >
                      {actionError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[52px] w-full rounded-xl bg-teal-400 text-sm font-semibold text-[#041614] hover:bg-teal-300 active:scale-[0.99] transition-all disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>{submitting ? 'Checking in...' : 'Check In'}</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
