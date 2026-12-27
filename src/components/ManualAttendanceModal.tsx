import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { manualAddDemoAttendance } from '../lib/demoStore';
import { manualAddAttendance } from '../lib/meetings';
import type { AttendanceRecord, AttendanceStatus } from '../types';

interface ManualAttendanceModalProps {
  open: boolean;
  meetingId: string;
  editingRecord: AttendanceRecord | null;
  isDemo?: boolean;
  onClose: () => void;
}

export const ManualAttendanceModal: React.FC<ManualAttendanceModalProps> = ({
  open,
  meetingId,
  editingRecord,
  isDemo = false,
  onClose,
}) => {
  const [telegramId, setTelegramId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [status, setStatus] = useState<AttendanceStatus>('present');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editingRecord) {
      setTelegramId(editingRecord.telegram_id || editingRecord.uid);
      setDisplayName(editingRecord.display_name);
      setUsername(editingRecord.username);
      setStatus(editingRecord.status);
      setNotes(editingRecord.notes);
    } else {
      setTelegramId('');
      setDisplayName('');
      setUsername('');
      setStatus('present');
      setNotes('');
    }
  }, [open, editingRecord]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('Enter the attendee name.');
      return;
    }

    const rawId = telegramId.trim();
    const uid = editingRecord
      ? editingRecord.uid
      : /^\d+$/.test(rawId)
        ? `tg:${rawId}`
        : rawId
          ? rawId.replace(/[^a-zA-Z0-9_\-:]/g, '')
          : `manual-${Date.now()}`;

    const cleanTgId = /^\d+$/.test(rawId)
      ? rawId
      : editingRecord?.telegram_id || '';

    setSaving(true);
    setError('');
    try {
      const payload = {
        meetingId,
        uid,
        telegram_id: cleanTgId,
        display_name: displayName.trim(),
        username: username.replace(/^@/, '').trim(),
        status,
        notes: notes.trim(),
      };
      if (isDemo) {
        manualAddDemoAttendance(payload);
      } else {
        await manualAddAttendance(payload);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save record.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-center lg:justify-center bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={editingRecord ? 'Edit attendance record' : 'Add manual attendance'}
    >
      <div className="w-full lg:max-w-md rounded-t-3xl lg:rounded-2xl bg-[#10151C] border border-slate-800 overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-slate-700 mx-auto mt-3 lg:hidden" />

        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/80">
          <h2 className="text-base font-semibold text-slate-50">
            {editingRecord ? 'Override attendance' : 'Manual check-in'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">Display name</span>
            <input
              type="text"
              required
              maxLength={120}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Dr. Sokha Chan"
              className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Telegram ID</span>
              <input
                type="text"
                maxLength={64}
                disabled={Boolean(editingRecord)}
                value={telegramId}
                onChange={(e) => setTelegramId(e.target.value)}
                placeholder="123456789"
                className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-sm font-mono tabular-nums text-slate-100 placeholder:text-slate-600 disabled:opacity-60 focus:outline-none focus:border-teal-400"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Username</span>
              <input
                type="text"
                maxLength={64}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="sokhachan"
                className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">Status</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as AttendanceStatus)}
              className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-sm text-slate-100 focus:outline-none focus:border-teal-400"
            >
              <option value="present">Present</option>
              <option value="late">Late</option>
              <option value="needs_review">Needs review</option>
              <option value="excused">Excused</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">Notes</span>
            <textarea
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional reason or clinical duty note"
              className="w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
            />
          </label>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-950/40 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 pb-safe">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-300 hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 rounded-xl bg-teal-400 text-sm font-semibold text-[#041614] hover:bg-teal-300 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save record'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
