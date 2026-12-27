import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AUTH_WORKER_URL,
  completeCustomTokenSignIn,
  createTelegramAuthTicket,
  hasTelegramInitData,
  pollTelegramAuthTicket,
  signInWithGoogleFallback,
  signInWithTelegramWorker,
} from '../lib/auth';
import type { TelegramAuthTicket } from '../lib/auth';
import {
  DEMO_ADMIN_SESSION,
  DEMO_ATTENDEE_SESSION,
  saveDemoRole,
} from '../lib/demoStore';
import { formatCountdown } from '../lib/format';
import type { AuthSession } from '../types';

interface AuthGateProps {
  mode: 'organizer' | 'attendee';
  meetingTitle?: string;
  onSignedIn: (session: AuthSession) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({ mode, meetingTitle, onSignedIn }) => {
  const [busy, setBusy] = useState<'telegram' | 'ticket' | 'google' | 'token' | null>(null);
  const [error, setError] = useState<string>('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [customTokenInput, setCustomTokenInput] = useState('');

  // QR/ticket login state for regular browsers (when Telegram initData is absent)
  const [ticket, setTicket] = useState<TelegramAuthTicket | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [ticketStatus, setTicketStatus] = useState<'idle' | 'waiting' | 'signing_in'>('idle');
  const activePollRef = useRef(false);

  const inTelegramWebApp = hasTelegramInitData();

  const clearTicket = useCallback(() => {
    activePollRef.current = false;
    setTicket(null);
    setTicketStatus('idle');
    setSecondsLeft(0);
  }, []);

  const startTicketFlow = useCallback(async () => {
    setError('');
    setBusy('ticket');
    clearTicket();
    try {
      const nextTicket = await createTelegramAuthTicket();
      setTicket(nextTicket);
      setSecondsLeft(Math.max(0, Math.ceil((nextTicket.expires_at - Date.now()) / 1000)));
      setTicketStatus('waiting');
      activePollRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start Telegram QR login.');
    } finally {
      setBusy(null);
    }
  }, [clearTicket]);

  // Countdown + polling loop for active ticket
  useEffect(() => {
    if (!ticket || ticketStatus !== 'waiting') return;
    let cancelled = false;

    const countdownId = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((ticket.expires_at - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left <= 0 && !cancelled) {
        cancelled = true;
        clearTicket();
        setError('Login QR code expired. Tap "Sign in with Telegram" to generate a new one.');
      }
    }, 1000);

    const pollId = window.setInterval(async () => {
      if (cancelled || !activePollRef.current) return;
      try {
        const result = await pollTelegramAuthTicket(ticket.ticket_id, ticket.poll_secret);
        if (cancelled || !activePollRef.current) return;

        if (result.state === 'authenticated') {
          cancelled = true;
          activePollRef.current = false;
          setTicketStatus('signing_in');
          try {
            const session = await completeCustomTokenSignIn(
              result.customToken,
              result.profileHint,
            );
            onSignedIn(session);
          } catch (signInErr) {
            clearTicket();
            setError(
              signInErr instanceof Error
                ? signInErr.message
                : 'Failed to finalize Firebase sign-in.',
            );
          }
        } else if (result.state === 'expired') {
          cancelled = true;
          clearTicket();
          setError(result.message);
        }
      } catch (pollErr) {
        if (!cancelled) {
          console.warn('Telegram auth status poll warning:', pollErr);
        }
      }
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(countdownId);
      window.clearInterval(pollId);
    };
  }, [ticket, ticketStatus, clearTicket, onSignedIn]);

  const handlePrimaryTelegram = async () => {
    if (inTelegramWebApp) {
      setError('');
      setBusy('telegram');
      try {
        const session = await signInWithTelegramWorker();
        onSignedIn(session);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Mini App sign-in failed. Try QR login or Google Sign-In below.',
        );
      } finally {
        setBusy(null);
      }
      return;
    }

    await startTicketFlow();
  };

  const handleGoogle = async () => {
    clearTicket();
    setError('');
    setBusy('google');
    try {
      const session = await signInWithGoogleFallback();
      onSignedIn(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleManualToken = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customTokenInput.trim();
    if (!trimmed) {
      setError('Paste a Firebase custom token returned by your Telegram auth worker.');
      return;
    }
    clearTicket();
    setError('');
    setBusy('token');
    try {
      const session = await completeCustomTokenSignIn(trimmed);
      setCustomTokenInput('');
      onSignedIn(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Custom token was rejected.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#090C10] text-slate-100 flex flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-md space-y-8">
        <div className="space-y-2">
          <div className="text-sm font-semibold tracking-wide text-teal-400">RadAttend</div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-50">
            {mode === 'attendee'
              ? meetingTitle || 'Meeting Check-In'
              : 'Onsite Attendance Console'}
          </h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            {mode === 'attendee'
              ? 'Verify your identity to record your attendance timestamp. No dashboard or setup required.'
              : 'Sign in with Telegram or Google to manage meetings, live check-in tiers, and attendance exports.'}
          </p>
        </div>

        <div className="rounded-2xl bg-[#10151C] border border-slate-800/80 p-6 space-y-4">
          {ticket ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-slate-100">
                    {ticketStatus === 'signing_in'
                      ? 'Completing sign-in...'
                      : 'Approve in Telegram'}
                  </div>
                  <p className="text-xs text-slate-400">
                    Scan with your phone or open the bot link below and press Start.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={clearTicket}
                  aria-label="Cancel Telegram login"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-col items-center gap-3 py-1">
                <div className="rounded-2xl bg-white p-4">
                  <QRCodeSVG
                    value={ticket.deep_link}
                    size={188}
                    level="M"
                    bgColor="#FFFFFF"
                    fgColor="#090C10"
                  />
                </div>
                <div className="text-xs text-slate-400 font-mono tabular-nums">
                  {ticketStatus === 'signing_in'
                    ? 'Verified · Refreshing claims...'
                    : `Expires in ${formatCountdown(secondsLeft)}`}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <a
                  href={ticket.deep_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[46px] flex-1 flex items-center justify-center gap-2 rounded-xl bg-teal-400 px-4 text-sm font-semibold text-[#041614] hover:bg-teal-300 transition-colors whitespace-nowrap"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>Open in Telegram</span>
                </a>
                <button
                  type="button"
                  onClick={() => void startTicketFlow()}
                  disabled={busy === 'ticket' || ticketStatus === 'signing_in'}
                  aria-label="Generate new QR code"
                  className="min-h-[46px] min-w-[46px] flex items-center justify-center rounded-xl bg-[#090C10] border border-slate-700 text-slate-300 hover:text-teal-300 hover:border-slate-600 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${busy === 'ticket' ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy !== null}
              onClick={handlePrimaryTelegram}
              className="min-h-[48px] w-full flex items-center justify-center gap-2 rounded-xl bg-teal-400 px-4 py-3 text-sm font-semibold text-[#041614] hover:bg-teal-300 active:scale-[0.99] transition-all disabled:opacity-60 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {busy === 'telegram'
                  ? 'Connecting Telegram...'
                  : busy === 'ticket'
                    ? 'Creating login QR...'
                    : inTelegramWebApp
                      ? 'Continue with Telegram'
                      : 'Sign in with Telegram'}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={busy !== null}
            onClick={handleGoogle}
            className="min-h-[48px] w-full flex items-center justify-center gap-2 rounded-xl bg-[#161D26] border border-slate-700/80 px-4 py-3 text-sm font-medium text-slate-100 hover:bg-slate-800/80 active:scale-[0.99] transition-all disabled:opacity-60 cursor-pointer"
          >
            <span>{busy === 'google' ? 'Opening Google...' : 'Continue with Google'}</span>
            <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-950/40 border border-rose-500/30 px-4 py-3 text-xs text-rose-200 leading-relaxed"
            >
              {error}
            </div>
          )}

          <div className="pt-3 border-t border-slate-800/70 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-300">Quick preview accounts</span>
              <span className="text-slate-500">Local sample data</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  clearTicket();
                  saveDemoRole('admin');
                  onSignedIn(DEMO_ADMIN_SESSION);
                }}
                className="min-h-[48px] rounded-xl bg-[#090C10] border border-slate-700/80 px-3 py-2 text-left hover:border-teal-400/60 transition-colors cursor-pointer disabled:opacity-60"
              >
                <div className="text-xs font-semibold text-teal-300">Mock Admin</div>
                <div className="text-[11px] font-mono text-slate-400 truncate">
                  admin@radattend.demo · tg:900001
                </div>
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  clearTicket();
                  saveDemoRole('attendee');
                  onSignedIn(DEMO_ATTENDEE_SESSION);
                }}
                className="min-h-[48px] rounded-xl bg-[#090C10] border border-slate-700/80 px-3 py-2 text-left hover:border-slate-500 transition-colors cursor-pointer disabled:opacity-60"
              >
                <div className="text-xs font-semibold text-slate-200">Mock Attendee</div>
                <div className="text-[11px] font-mono text-slate-400 truncate">
                  attendee@radattend.demo · tg:900042
                </div>
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/70">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="min-h-[40px] flex items-center gap-2 text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{showAdvanced ? 'Hide custom token sign-in' : 'Use Telegram custom token'}</span>
            </button>

            {showAdvanced && (
              <form onSubmit={handleManualToken} className="mt-3 space-y-3">
                <p className="text-xs text-slate-400 leading-relaxed">
                  Paste a Firebase Custom Token issued by{' '}
                  <span className="font-mono text-slate-300 break-all">{AUTH_WORKER_URL}</span>.
                </p>
                <textarea
                  rows={3}
                  value={customTokenInput}
                  onChange={(e) => setCustomTokenInput(e.target.value)}
                  placeholder="eyJhbGciOiJSUzI1NiIs..."
                  className="w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 py-2.5 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
                />
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="min-h-[44px] w-full rounded-xl bg-slate-800 px-4 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {busy === 'token' ? 'Verifying token...' : 'Sign in with token'}
                </button>
              </form>
            )}
          </div>
        </div>

        <p className="text-xs text-slate-500">
          Timezone default: Asia/Phnom_Penh (UTC+7)
          {mode === 'organizer' ? ' · Admin access verified by role claim' : ''}
        </p>
      </div>
    </div>
  );
};
