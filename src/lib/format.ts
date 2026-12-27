import type { AttendanceRecord, Meeting } from '../types';
import { MODE_LABELS, STATUS_LABELS } from '../types';

const PHNOM_PENH_TZ = 'Asia/Phnom_Penh';

/**
 * Formats a Date into `dd/mm/yyyy HH:mm` in Asia/Phnom_Penh (UTC+7).
 */
export function formatDateTimeUTC7(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: PHNOM_PENH_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return `${pick('day')}/${pick('month')}/${pick('year')} ${pick('hour')}:${pick('minute')}`;
}

export function formatDateOnlyUTC7(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: PHNOM_PENH_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return `${pick('day')}/${pick('month')}/${pick('year')}`;
}

export function formatIntervalShort(seconds: number): string {
  if (!seconds || seconds <= 0) return 'Off';
  if (seconds < 60) return `${seconds}s`;
  if (seconds % 60 === 0) return `${seconds / 60}m`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function buildCheckinUrl(meetingId: string, token?: string): string {
  const base = typeof window !== 'undefined' ? window.location.origin : '';
  const url = new URL(`/checkin/${encodeURIComponent(meetingId)}`, base || 'https://example.com');
  if (token) {
    url.searchParams.set('t', token);
  }
  return base ? url.toString() : `${url.pathname}${url.search}`;
}

export function buildTelegramDeepLink(meetingId: string, token?: string): string {
  const botUsername = (import.meta.env.VITE_TELEGRAM_BOT_USERNAME || '')
    .trim()
    .replace(/^@/, '');
  // Telegram startapp payloads support [A-Za-z0-9_-] up to 64 chars
  const rawParam = token ? `m_${meetingId}_t_${token}` : `m_${meetingId}`;
  const safeParam = rawParam.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  if (!botUsername) {
    return `https://t.me/<your_bot>?startapp=${safeParam}`;
  }
  return `https://t.me/${botUsername}?startapp=${safeParam}`;
}

function escapeCsvCell(value: unknown): string {
  const raw = value == null ? '' : String(value);
  // Neutralize spreadsheet formula injection while preserving normal text
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function exportAttendanceCsv(meeting: Meeting, rows: AttendanceRecord[]): void {
  const headers = [
    'Meeting',
    'Room',
    'UID',
    'Telegram ID',
    'Display Name',
    'Username',
    'Status',
    'Checked In (UTC+7)',
    'Checked Out (UTC+7)',
    'Mode Used',
    'Distance (m)',
    'GPS Accuracy (m)',
    'Notes',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        meeting.title,
        meeting.room,
        r.uid,
        r.telegram_id,
        r.display_name,
        r.username ? `@${r.username}` : '',
        STATUS_LABELS[r.status] || r.status,
        formatDateTimeUTC7(r.checked_in_at),
        formatDateTimeUTC7(r.checked_out_at),
        r.mode_used === 'manual' ? 'Manual' : MODE_LABELS[r.mode_used] || r.mode_used,
        r.distance_m ?? '',
        r.accuracy_m ?? '',
        r.notes,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const slug = meeting.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'attendance';
  const dateStamp = formatDateOnlyUTC7(new Date()).replace(/\//g, '-');

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `radattend-${slug}-${dateStamp}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
