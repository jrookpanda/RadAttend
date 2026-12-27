import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Copy, Check, LogOut, ShieldAlert } from 'lucide-react';
import { AttendeeCheckinView } from './components/AttendeeCheckinView';
import { AuthGate } from './components/AuthGate';
import { OrganizerConsole } from './components/OrganizerConsole';
import { getTelegramWebApp, hydrateAuthSession, signOutSession } from './lib/auth';
import {
  DEMO_ADMIN_SESSION,
  DEMO_ATTENDEE_SESSION,
  getDemoMeetings,
  loadSavedDemoSession,
  saveDemoRole,
} from './lib/demoStore';
import { auth } from './lib/firebase';
import type { AuthSession } from './types';
import { MODE_LABELS } from './types';

interface ParsedRoute {
  view: 'organizer' | 'checkin';
  meetingId: string;
  token: string;
}

function parseTelegramStartParam(raw: string | undefined): { meetingId: string; token: string } | null {
  if (!raw || !raw.startsWith('m_')) return null;
  const rest = raw.slice(2);
  const splitIdx = rest.indexOf('_t_');
  if (splitIdx >= 0) {
    return {
      meetingId: rest.slice(0, splitIdx),
      token: rest.slice(splitIdx + 3),
    };
  }
  return { meetingId: rest, token: '' };
}

function parseCurrentRoute(): ParsedRoute {
  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);

  const match = path.match(/^\/checkin\/([^/]+)/);
  if (match) {
    return {
      view: 'checkin',
      meetingId: decodeURIComponent(match[1]),
      token: params.get('t') || params.get('token') || '',
    };
  }

  const queryMeeting = params.get('meeting') || params.get('meetingId');
  if (queryMeeting) {
    return {
      view: 'checkin',
      meetingId: queryMeeting,
      token: params.get('t') || params.get('token') || '',
    };
  }

  const tgStart = parseTelegramStartParam(getTelegramWebApp()?.initDataUnsafe?.start_param);
  if (tgStart?.meetingId) {
    return {
      view: 'checkin',
      meetingId: tgStart.meetingId,
      token: tgStart.token,
    };
  }

  return { view: 'organizer', meetingId: '', token: '' };
}

export default function App() {
  const [route, setRoute] = useState<ParsedRoute>(() => parseCurrentRoute());
  const [authReady, setAuthReady] = useState(false);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [copiedUid, setCopiedUid] = useState(false);

  useEffect(() => {
    const tg = getTelegramWebApp();
    tg?.ready?.();
    tg?.expand?.();
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(parseCurrentRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const savedDemo = loadSavedDemoSession();
    if (savedDemo) {
      setSession(savedDemo);
      setAuthReady(true);
    }

    const unsub = onAuthStateChanged(auth, async (user) => {
      const currentDemo = loadSavedDemoSession();
      if (!user) {
        if (!currentDemo) {
          setSession(null);
        }
        setAuthReady(true);
        return;
      }
      saveDemoRole(null);
      try {
        const hydrated = await hydrateAuthSession(user);
        setSession(hydrated);
      } catch {
        setSession(null);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  const navigate = useCallback((nextPath: string) => {
    window.history.pushState({}, '', nextPath);
    setRoute(parseCurrentRoute());
  }, []);

  const handleSignOut = useCallback(async () => {
    saveDemoRole(null);
    if (session?.isDemo) {
      setSession(null);
      if (route.view === 'checkin') navigate('/');
      return;
    }
    await signOutSession();
    setSession(null);
  }, [session?.isDemo, route.view, navigate]);

  const handleSwitchDemoRole = useCallback(
    (role: 'admin' | 'attendee') => {
      saveDemoRole(role);
      setSession(role === 'admin' ? DEMO_ADMIN_SESSION : DEMO_ATTENDEE_SESSION);
      navigate('/');
    },
    [navigate],
  );

  const handleCopyUid = async () => {
    if (!session) return;
    try {
      await navigator.clipboard.writeText(session.uid);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#090C10] text-slate-400 flex items-center justify-center text-sm">
        Loading RadAttend...
      </div>
    );
  }

  // Attendee check-in route: never shows organizer dashboard
  if (route.view === 'checkin' && route.meetingId) {
    if (!session) {
      return <AuthGate mode="attendee" onSignedIn={setSession} />;
    }
    return (
      <AttendeeCheckinView
        meetingId={route.meetingId}
        tokenParam={route.token}
        session={session}
        onSignOut={handleSignOut}
        onBackToConsole={session.isAdmin ? () => navigate('/') : undefined}
        onSwitchDemoRole={session.isDemo ? handleSwitchDemoRole : undefined}
      />
    );
  }

  // Organizer route
  if (!session) {
    return <AuthGate mode="organizer" onSignedIn={setSession} />;
  }

  // Mock Attendee landing on root URL: show lightweight sample meeting check-in picker
  if (session.isDemo && !session.isAdmin) {
    const sampleMeetings = getDemoMeetings().filter((m) => m.status === 'active');
    return (
      <div className="min-h-screen bg-[#090C10] text-slate-100 flex flex-col">
        <header className="h-14 px-5 flex items-center justify-between border-b border-slate-800/70">
          <span className="text-sm font-semibold tracking-wide text-teal-400">RadAttend</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => handleSwitchDemoRole('admin')}
              className="min-h-[40px] text-xs font-medium text-teal-300 hover:text-teal-200 cursor-pointer"
            >
              Switch to Mock Admin
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[40px] text-xs text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              Exit preview
            </button>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center px-5 py-10">
          <div className="w-full max-w-md space-y-5">
            <div className="space-y-1.5">
              <div className="text-xs text-slate-400">Mock Attendee · {session.displayName}</div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-50">
                Choose a meeting to test check-in
              </h1>
              <p className="text-sm text-slate-400">
                Attendees normally reach this screen directly by scanning a QR code or opening a Telegram link.
              </p>
            </div>
            <div className="rounded-2xl bg-[#10151C] border border-slate-800/90 divide-y divide-slate-800/70 overflow-hidden">
              {sampleMeetings.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => navigate(`/checkin/${encodeURIComponent(m.id)}`)}
                  className="w-full text-left px-4 py-4 hover:bg-slate-800/40 transition-colors cursor-pointer space-y-1"
                >
                  <div className="text-sm font-semibold text-slate-100">{m.title}</div>
                  <div className="text-xs text-slate-400">
                    {m.room ? `${m.room} · ` : ''}
                    {MODE_LABELS[m.checkin_mode]}
                    {m.require_checkout ? ' · Check-out on' : ''}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Non-admin authenticated user opening root URL
  if (!session.isAdmin) {
    return (
      <div className="min-h-screen bg-[#090C10] text-slate-100 flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md rounded-2xl bg-[#10151C] border border-slate-800/90 p-6 space-y-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h1 className="text-lg font-semibold text-slate-50">Organizer access required</h1>
              <p className="text-sm text-slate-400 leading-relaxed">
                This account is signed in as an attendee. Open a meeting QR code or link to check in, or grant admin privileges to this UID.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#090C10] border border-slate-800/80 divide-y divide-slate-800/70 text-xs">
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-slate-400">Account</span>
              <span className="text-slate-200 truncate">{session.displayName}</span>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-slate-400">UID</span>
              <button
                type="button"
                onClick={handleCopyUid}
                className="flex items-center gap-1.5 font-mono text-teal-300 hover:text-teal-200 cursor-pointer"
              >
                <span className="truncate max-w-[180px]">{session.uid}</span>
                {copiedUid ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-slate-400">Role claim</span>
              <span className="font-mono text-slate-300">{session.role || 'none'}</span>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-slate-400">App ID claim</span>
              <span className="font-mono text-slate-300">{session.appId || 'none'}</span>
            </div>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            Organizers are authorized via the <span className="font-mono text-slate-400">role: &quot;admin&quot;</span> custom claim from your Telegram auth worker, or by creating an <span className="font-mono text-slate-400">admins/{'{uid}'}</span> document in Firestore.
          </p>

          <button
            type="button"
            onClick={handleSignOut}
            className="min-h-[44px] w-full flex items-center justify-center gap-2 rounded-xl bg-slate-800 text-sm font-medium text-slate-100 hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <OrganizerConsole
      session={session}
      onSignOut={handleSignOut}
      onOpenCheckinRoute={navigate}
      onSwitchDemoRole={session.isDemo ? handleSwitchDemoRole : undefined}
    />
  );
}
