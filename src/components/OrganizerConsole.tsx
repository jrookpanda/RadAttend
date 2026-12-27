import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  LogOut,
  Pencil,
  Plus,
  QrCode,
  Search,
  Trash2,
  UserPlus,
  Users,
  Calendar,
} from 'lucide-react';
import {
  createDemoMeeting,
  deleteDemoAttendanceRecord,
  deleteDemoMeeting,
  resetDemoStore,
  subscribeDemoAttendance,
  subscribeDemoMeetings,
  updateDemoAttendanceStatus,
  updateDemoMeeting,
} from '../lib/demoStore';
import {
  exportAttendanceCsv,
  formatDateTimeUTC7,
  formatIntervalShort,
} from '../lib/format';
import {
  createMeeting,
  deleteAttendanceRecord,
  deleteMeeting,
  subscribeAttendance,
  subscribeMeetings,
  updateAttendanceStatus,
  updateMeeting,
} from '../lib/meetings';
import type { MeetingInput } from '../lib/meetings';
import type {
  AttendanceRecord,
  AttendanceStatus,
  AuthSession,
  Meeting,
} from '../types';
import { MEETING_STATUS_LABELS, MODE_LABELS, STATUS_LABELS } from '../types';
import { ManualAttendanceModal } from './ManualAttendanceModal';
import { MeetingModal } from './MeetingModal';
import { ShareDrawer } from './ShareDrawer';

interface OrganizerConsoleProps {
  session: AuthSession;
  onSignOut: () => void;
  onOpenCheckinRoute: (path: string) => void;
  onSwitchDemoRole?: (role: 'admin' | 'attendee') => void;
}

const STATUS_TEXT_COLOR: Record<AttendanceStatus, string> = {
  present: 'text-emerald-400',
  late: 'text-amber-400',
  needs_review: 'text-rose-400',
  excused: 'text-slate-400',
};

export const OrganizerConsole: React.FC<OrganizerConsoleProps> = ({
  session,
  onSignOut,
  onOpenCheckinRoute,
  onSwitchDemoRole,
}) => {
  const isDemo = Boolean(session.isDemo);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [meetingsLoading, setMeetingsLoading] = useState(true);
  const [meetingsError, setMeetingsError] = useState('');

  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [attendanceLoading, setAttendanceLoading] = useState(false);

  const [mobileTab, setMobileTab] = useState<'meetings' | 'roster'>('meetings');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AttendanceStatus>('all');

  const [meetingModalOpen, setMeetingModalOpen] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState<Meeting | null>(null);
  const [shareMeeting, setShareMeeting] = useState<Meeting | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [editingAttendance, setEditingAttendance] = useState<AttendanceRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setMeetingsLoading(true);
    setMeetingsError('');
    const handleData = (list: Meeting[]) => {
      setMeetings(list);
      setMeetingsLoading(false);
      setSelectedMeetingId((prev) => {
        if (prev && list.some((m) => m.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    };
    if (isDemo) {
      return subscribeDemoMeetings(handleData);
    }
    const unsub = subscribeMeetings(handleData, (err) => {
      setMeetingsError(err.message || 'Could not load meetings.');
      setMeetingsLoading(false);
    });
    return unsub;
  }, [isDemo]);

  useEffect(() => {
    if (!selectedMeetingId) {
      setAttendance([]);
      return;
    }
    setAttendanceLoading(true);
    const handleRows = (rows: AttendanceRecord[]) => {
      setAttendance(rows);
      setAttendanceLoading(false);
    };
    if (isDemo) {
      return subscribeDemoAttendance(selectedMeetingId, handleRows);
    }
    const unsub = subscribeAttendance(selectedMeetingId, handleRows, () => {
      setAttendanceLoading(false);
    });
    return unsub;
  }, [selectedMeetingId, isDemo]);

  const selectedMeeting = useMemo(
    () => meetings.find((m) => m.id === selectedMeetingId) ?? null,
    [meetings, selectedMeetingId],
  );

  const counts = useMemo(() => {
    let present = 0;
    let late = 0;
    let needsReview = 0;
    let excused = 0;
    for (const r of attendance) {
      if (r.status === 'present') present += 1;
      else if (r.status === 'late') late += 1;
      else if (r.status === 'needs_review') needsReview += 1;
      else if (r.status === 'excused') excused += 1;
    }
    return { total: attendance.length, present, late, needsReview, excused };
  }, [attendance]);

  const filteredAttendance = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return attendance.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.display_name.toLowerCase().includes(q) ||
        r.username.toLowerCase().includes(q) ||
        r.telegram_id.toLowerCase().includes(q) ||
        r.notes.toLowerCase().includes(q)
      );
    });
  }, [attendance, searchQuery, statusFilter]);

  const handleSaveMeeting = async (input: MeetingInput, editingId: string | null) => {
    if (isDemo) {
      if (editingId) {
        updateDemoMeeting(editingId, input);
      } else {
        const newId = createDemoMeeting(input, session.uid);
        setSelectedMeetingId(newId);
        setMobileTab('roster');
      }
      return;
    }
    if (editingId) {
      await updateMeeting(editingId, input);
    } else {
      const newId = await createMeeting(input, session.uid);
      setSelectedMeetingId(newId);
      setMobileTab('roster');
    }
  };

  const handleDeleteMeeting = async (id: string) => {
    if (isDemo) {
      deleteDemoMeeting(id);
    } else {
      await deleteMeeting(id);
    }
    setConfirmDeleteId(null);
    if (selectedMeetingId === id) {
      setSelectedMeetingId(null);
    }
  };

  const handleQuickApprove = async (record: AttendanceRecord) => {
    if (!selectedMeeting) return;
    const updatedNotes = record.notes
      ? `${record.notes} · Approved by organizer`
      : 'Approved by organizer';
    if (isDemo) {
      updateDemoAttendanceStatus(selectedMeeting.id, record.uid, 'present', updatedNotes);
      return;
    }
    await updateAttendanceStatus(selectedMeeting.id, record.uid, 'present', updatedNotes);
  };

  const handleDeleteRow = async (uid: string) => {
    if (!selectedMeeting) return;
    if (isDemo) {
      deleteDemoAttendanceRecord(selectedMeeting.id, uid);
      return;
    }
    await deleteAttendanceRecord(selectedMeeting.id, uid);
  };

  return (
    <div className="min-h-screen bg-[#090C10] text-slate-100 flex flex-col">
      {/* Top Bar (3-zone contract) */}
      <header className="sticky top-0 z-30 h-14 px-4 lg:px-8 flex items-center justify-between gap-8 border-b border-slate-800/80 bg-[#090C10]/95 backdrop-blur-md">
        <span className="text-base font-semibold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
          RadAttend
        </span>

        <nav className="hidden md:flex items-center gap-6 text-sm text-slate-400">
          <button
            type="button"
            onClick={() => setMobileTab('meetings')}
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Meetings
          </button>
          <button
            type="button"
            onClick={() => {
              if (selectedMeeting) setShareMeeting(selectedMeeting);
            }}
            disabled={!selectedMeeting}
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
          >
            Share QR
          </button>
          <button
            type="button"
            onClick={() => {
              if (selectedMeeting) exportAttendanceCsv(selectedMeeting, filteredAttendance);
            }}
            disabled={!selectedMeeting || filteredAttendance.length === 0}
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sign out
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setEditingMeeting(null);
              setMeetingModalOpen(true);
            }}
            className="min-h-[40px] px-4 rounded-xl bg-teal-400 text-xs font-semibold text-[#041614] hover:bg-teal-300 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New meeting</span>
          </button>
        </div>
      </header>

      {isDemo && (
        <div className="px-4 lg:px-8 py-2 bg-[#10151C] border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-300">
            Mock Admin preview · Changes stay in local browser storage
          </span>
          <div className="flex items-center gap-3">
            {onSwitchDemoRole && (
              <button
                type="button"
                onClick={() => onSwitchDemoRole('attendee')}
                className="font-medium text-teal-300 hover:text-teal-200 cursor-pointer whitespace-nowrap"
              >
                Switch to Mock Attendee
              </button>
            )}
            <button
              type="button"
              onClick={() => resetDemoStore()}
              className="text-slate-400 hover:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              Reset sample data
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-8 py-6 pb-24 lg:pb-10">
        {meetingsError && (
          <div
            role="alert"
            className="mb-6 rounded-xl bg-rose-950/40 border border-rose-500/30 px-4 py-3 text-xs text-rose-200"
          >
            {meetingsError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Meetings List Column */}
          <section
            aria-label="Meetings"
            className={`lg:col-span-4 space-y-4 ${mobileTab === 'roster' ? 'hidden lg:block' : 'block'}`}
          >
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-lg font-semibold text-slate-50">Meetings</h1>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {meetings.length} total
              </span>
            </div>

            {meetingsLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-24 rounded-2xl bg-[#10151C] border border-slate-800/60 animate-pulse"
                  />
                ))}
              </div>
            ) : meetings.length === 0 ? (
              <div className="rounded-2xl bg-[#10151C] border border-slate-800/80 p-6 space-y-3">
                <h2 className="text-sm font-semibold text-slate-100">No meetings yet</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Create your first onsite meeting with a barebone check-in link, rotating QR token, or geofence.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingMeeting(null);
                    setMeetingModalOpen(true);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-teal-400 text-xs font-semibold text-[#041614] hover:bg-teal-300 transition-colors cursor-pointer"
                >
                  Create first meeting
                </button>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#10151C] border border-slate-800/80 divide-y divide-slate-800/70 overflow-hidden">
                {meetings.map((m) => {
                  const isSelected = m.id === selectedMeetingId;
                  const rotationTag = m.rotation_enabled
                    ? `Rotates ${formatIntervalShort(m.rotation_interval_sec)}`
                    : 'No rotation';
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setSelectedMeetingId(m.id);
                        setMobileTab('roster');
                      }}
                      className={`w-full text-left px-4 py-4 transition-colors cursor-pointer flex flex-col gap-1.5 ${
                        isSelected ? 'bg-teal-400/[0.08]' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span
                          className={`text-sm font-semibold leading-snug ${
                            isSelected ? 'text-teal-200' : 'text-slate-100'
                          }`}
                        >
                          {m.title}
                        </span>
                        <span className="text-xs font-medium text-slate-400 shrink-0">
                          {MEETING_STATUS_LABELS[m.status]}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                        {m.room && (
                          <>
                            <span>{m.room}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{MODE_LABELS[m.checkin_mode]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{rotationTag}</span>
                        {m.require_checkout && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Check-out on</span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="pt-2 flex items-center justify-between text-xs text-slate-500">
              <span className="truncate">{session.displayName}</span>
              <button
                type="button"
                onClick={onSignOut}
                className="md:hidden min-h-[40px] flex items-center gap-1 text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </section>

          {/* Active Meeting & Live Attendance Column */}
          <section
            aria-label="Live attendance"
            className={`lg:col-span-8 space-y-6 ${mobileTab === 'meetings' ? 'hidden lg:block' : 'block'}`}
          >
            {!selectedMeeting ? (
              <div className="rounded-2xl bg-[#10151C] border border-slate-800/80 p-10 text-center space-y-2">
                <h2 className="text-base font-semibold text-slate-200">Select a meeting</h2>
                <p className="text-sm text-slate-400">
                  Choose a meeting from the list or create a new one to view live attendance and QR check-in links.
                </p>
              </div>
            ) : (
              <>
                {/* Meeting Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-800/80">
                  <div className="space-y-1.5 min-w-0">
                    <h2 className="text-2xl font-semibold tracking-tight text-slate-50">
                      {selectedMeeting.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                      {selectedMeeting.room && (
                        <>
                          <span>{selectedMeeting.room}</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{MODE_LABELS[selectedMeeting.checkin_mode]}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {selectedMeeting.rotation_enabled
                          ? `Rotation ${formatIntervalShort(selectedMeeting.rotation_interval_sec)} (grace ${selectedMeeting.rotation_grace_sec}s)`
                          : 'Static link'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>UTC+7</span>
                      {selectedMeeting.require_checkout && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Check-out required</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShareMeeting(selectedMeeting)}
                      className="min-h-[44px] px-4 rounded-xl bg-teal-400 text-xs font-semibold text-[#041614] hover:bg-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <QrCode className="w-4 h-4" />
                      <span>Share & QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMeeting(selectedMeeting);
                        setMeetingModalOpen(true);
                      }}
                      aria-label="Edit meeting"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#10151C] border border-slate-800 text-slate-300 hover:text-slate-50 hover:border-slate-700 transition-colors cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedMeeting.id)}
                      aria-label="Delete meeting"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#10151C] border border-slate-800 text-slate-400 hover:text-rose-300 hover:border-rose-500/40 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {confirmDeleteId === selectedMeeting.id && (
                  <div className="rounded-xl bg-rose-950/30 border border-rose-500/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-rose-200">
                      Delete &ldquo;{selectedMeeting.title}&rdquo;? Attendance docs should be exported first.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] px-3 rounded-lg text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMeeting(selectedMeeting.id)}
                        className="min-h-[36px] px-3 rounded-lg bg-rose-500 text-xs font-semibold text-white hover:bg-rose-400 cursor-pointer"
                      >
                        Confirm delete
                      </button>
                    </div>
                  </div>
                )}

                {/* Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-2 border-b border-slate-800/60">
                  <div>
                    <div className="text-xs text-slate-400">Checked in</div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-slate-50 mt-0.5">
                      {counts.total}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Present</div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-emerald-400 mt-0.5">
                      {counts.present}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Late</div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-amber-400 mt-0.5">
                      {counts.late}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Needs review</div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-rose-400 mt-0.5">
                      {counts.needsReview}
                    </div>
                  </div>
                </div>

                {/* Toolbar: Search, Filter Tabs, Manual Add, CSV */}
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search name, username, Telegram ID, or note..."
                        className="min-h-[44px] w-full rounded-xl bg-[#10151C] border border-slate-800 pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
                      />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAttendance(null);
                          setManualModalOpen(true);
                        }}
                        className="min-h-[44px] flex-1 sm:flex-none px-3.5 rounded-xl bg-[#10151C] border border-slate-800 text-xs font-medium text-slate-200 hover:border-slate-700 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4 text-teal-300" />
                        <span>Add manual</span>
                      </button>
                      <button
                        type="button"
                        disabled={filteredAttendance.length === 0}
                        onClick={() => exportAttendanceCsv(selectedMeeting, filteredAttendance)}
                        className="min-h-[44px] flex-1 sm:flex-none px-3.5 rounded-xl bg-[#10151C] border border-slate-800 text-xs font-medium text-slate-200 hover:border-slate-700 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        <span>CSV</span>
                      </button>
                    </div>
                  </div>

                  {/* Interactive Filter Segmented Controls */}
                  <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#10151C] border border-slate-800/70 w-fit">
                    {(
                      [
                        { id: 'all', label: `All (${counts.total})` },
                        { id: 'present', label: `Present (${counts.present})` },
                        { id: 'late', label: `Late (${counts.late})` },
                        { id: 'needs_review', label: `Needs review (${counts.needsReview})` },
                        { id: 'excused', label: `Excused (${counts.excused})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setStatusFilter(tab.id)}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-medium tabular-nums transition-colors whitespace-nowrap cursor-pointer ${
                          statusFilter === tab.id
                            ? 'bg-slate-800 text-slate-50'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live Attendance Table / Mobile Cards */}
                <div className="rounded-2xl bg-[#10151C] border border-slate-800/80 overflow-hidden">
                  {attendanceLoading ? (
                    <div className="p-8 text-center text-sm text-slate-400">
                      Loading attendance roster...
                    </div>
                  ) : filteredAttendance.length === 0 ? (
                    <div className="p-10 text-center space-y-3">
                      <div className="text-sm font-medium text-slate-200">
                        {attendance.length === 0
                          ? 'Waiting for first check-in'
                          : 'No attendees match your filter'}
                      </div>
                      <p className="text-xs text-slate-400">
                        {attendance.length === 0
                          ? 'Share the QR code or direct link to begin capturing live attendance.'
                          : 'Try clearing the search query or selecting a different status tab.'}
                      </p>
                      {attendance.length === 0 && (
                        <button
                          type="button"
                          onClick={() => setShareMeeting(selectedMeeting)}
                          className="min-h-[44px] px-4 rounded-xl bg-teal-400 text-xs font-semibold text-[#041614] hover:bg-teal-300 transition-colors cursor-pointer"
                        >
                          Show check-in QR
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Desktop Table */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                              <th className="py-3 px-4">Attendee</th>
                              <th className="py-3 px-4">Status</th>
                              <th className="py-3 px-4">Checked in (UTC+7)</th>
                              {selectedMeeting.require_checkout && (
                                <th className="py-3 px-4">Checked out</th>
                              )}
                              <th className="py-3 px-4">Notes</th>
                              <th className="py-3 px-4 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60 text-sm">
                            {filteredAttendance.map((row) => (
                              <tr
                                key={row.uid}
                                className="hover:bg-slate-800/30 transition-colors"
                              >
                                <td className="py-3 px-4 align-middle">
                                  <div className="font-medium text-slate-100">
                                    {row.display_name}
                                  </div>
                                  <div className="text-xs text-slate-400 font-mono tabular-nums">
                                    {row.username ? `@${row.username} · ` : ''}
                                    {row.telegram_id ? `TG ${row.telegram_id}` : row.uid.slice(0, 14)}
                                  </div>
                                </td>
                                <td className="py-3 px-4 align-middle">
                                  <span
                                    className={`text-xs font-semibold ${STATUS_TEXT_COLOR[row.status]}`}
                                  >
                                    {STATUS_LABELS[row.status]}
                                  </span>
                                  {row.distance_m != null && (
                                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                                      {row.distance_m}m away
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-4 align-middle font-mono text-xs tabular-nums text-slate-300 whitespace-nowrap">
                                  {formatDateTimeUTC7(row.checked_in_at)}
                                </td>
                                {selectedMeeting.require_checkout && (
                                  <td className="py-3 px-4 align-middle font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                                    {formatDateTimeUTC7(row.checked_out_at)}
                                  </td>
                                )}
                                <td className="py-3 px-4 align-middle text-xs text-slate-400 max-w-[220px] truncate">
                                  {row.notes || (row.mode_used === 'manual' ? 'Manual entry' : '—')}
                                </td>
                                <td className="py-3 px-4 align-middle">
                                  <div className="flex items-center justify-end gap-1.5">
                                    {row.status === 'needs_review' && (
                                      <button
                                        type="button"
                                        onClick={() => void handleQuickApprove(row)}
                                        className="min-h-[36px] px-3 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition-colors flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                        <span>Approve</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      aria-label={`Edit ${row.display_name}`}
                                      onClick={() => {
                                        setEditingAttendance(row);
                                        setManualModalOpen(true);
                                      }}
                                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Remove ${row.display_name}`}
                                      onClick={() => void handleDeleteRow(row.uid)}
                                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-300 hover:bg-rose-950/40 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile List Rows */}
                      <div className="md:hidden divide-y divide-slate-800/70">
                        {filteredAttendance.map((row) => (
                          <div key={row.uid} className="p-4 space-y-2.5">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-100 truncate">
                                  {row.display_name}
                                </div>
                                <div className="text-xs text-slate-400 font-mono tabular-nums">
                                  {formatDateTimeUTC7(row.checked_in_at)}
                                  {row.distance_m != null ? ` · ${row.distance_m}m` : ''}
                                </div>
                              </div>
                              <span
                                className={`text-xs font-semibold shrink-0 ${STATUS_TEXT_COLOR[row.status]}`}
                              >
                                {STATUS_LABELS[row.status]}
                              </span>
                            </div>

                            {row.notes && (
                              <p className="text-xs text-slate-400 leading-relaxed">{row.notes}</p>
                            )}

                            <div className="flex items-center gap-2 pt-1">
                              {row.status === 'needs_review' && (
                                <button
                                  type="button"
                                  onClick={() => void handleQuickApprove(row)}
                                  className="min-h-[40px] flex-1 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs font-semibold text-emerald-300 flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <Check className="w-4 h-4" />
                                  <span>Approve / Mark Present</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAttendance(row);
                                  setManualModalOpen(true);
                                }}
                                className="min-h-[40px] px-3.5 rounded-xl bg-[#090C10] border border-slate-800 text-xs font-medium text-slate-300 cursor-pointer"
                              >
                                Edit
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation (<= 15% viewport height) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#090C10]/95 backdrop-blur-md border-t border-slate-800/80 grid grid-cols-3 h-16 pb-safe"
      >
        <button
          type="button"
          onClick={() => setMobileTab('meetings')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium cursor-pointer ${
            mobileTab === 'meetings' ? 'text-teal-300' : 'text-slate-400'
          }`}
        >
          <Calendar className="w-5 h-5" />
          <span>Meetings</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('roster')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium cursor-pointer ${
            mobileTab === 'roster' ? 'text-teal-300' : 'text-slate-400'
          }`}
        >
          <Users className="w-5 h-5" />
          <span>Roster</span>
        </button>
        <button
          type="button"
          disabled={!selectedMeeting}
          onClick={() => {
            if (selectedMeeting) setShareMeeting(selectedMeeting);
          }}
          className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-slate-400 disabled:opacity-40 cursor-pointer"
        >
          <QrCode className="w-5 h-5" />
          <span>Share QR</span>
        </button>
      </nav>

      {/* Modals & Drawers */}
      <MeetingModal
        open={meetingModalOpen}
        editingMeeting={editingMeeting}
        onClose={() => {
          setMeetingModalOpen(false);
          setEditingMeeting(null);
        }}
        onSave={handleSaveMeeting}
      />

      <ShareDrawer
        meeting={shareMeeting}
        isDemo={isDemo}
        onClose={() => setShareMeeting(null)}
        onOpenPreview={(path) => onOpenCheckinRoute(path)}
      />

      {selectedMeeting && (
        <ManualAttendanceModal
          open={manualModalOpen}
          meetingId={selectedMeeting.id}
          editingRecord={editingAttendance}
          isDemo={isDemo}
          onClose={() => {
            setManualModalOpen(false);
            setEditingAttendance(null);
          }}
        />
      )}
    </div>
  );
};
