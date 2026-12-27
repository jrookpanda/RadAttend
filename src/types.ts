export type CheckinMode =
  | 'basic_link'
  | 'rotating_link'
  | 'code'
  | 'location'
  | 'qr_strict';

export type MeetingStatus = 'draft' | 'active' | 'closed';

export type AttendanceStatus = 'present' | 'late' | 'needs_review' | 'excused';

export type ModeUsed = CheckinMode | 'manual';

export interface MeetingVenue {
  lat: number | null;
  lng: number | null;
  radius_m: number;
  accuracy_threshold_m: number;
}

export interface MeetingWindow {
  opens_at: string;
  late_after_min: number;
  closes_at: string;
}

export interface Meeting {
  id: string;
  title: string;
  room: string;
  timezone: 'Asia/Phnom_Penh';
  checkin_mode: CheckinMode;
  rotation_enabled: boolean;
  rotation_interval_sec: number;
  rotation_grace_sec: number;
  venue: MeetingVenue;
  window: MeetingWindow;
  require_checkout: boolean;
  status: MeetingStatus;
  created_by: string;
  created_at: Date | null;
  updated_at: Date | null;
}

export interface AttendanceRecord {
  uid: string;
  telegram_id: string;
  display_name: string;
  username: string;
  checked_in_at: Date | null;
  checked_out_at: Date | null;
  updated_at: Date | null;
  status: AttendanceStatus;
  mode_used: ModeUsed;
  distance_m: number | null;
  accuracy_m: number | null;
  notes: string;
  verification_proof: string;
}

export interface AuthSession {
  uid: string;
  displayName: string;
  username: string;
  telegramId: string;
  email: string | null;
  emailVerified: boolean;
  role: string | null;
  appId: string | null;
  isAdmin: boolean;
  provider: 'telegram' | 'google' | 'other';
  idToken: string;
  isDemo?: boolean;
}

export interface RotationPayload {
  meetingId: string;
  mode: CheckinMode;
  intervalSec: number;
  graceSec: number;
  bucket: number;
  currentToken: string;
  currentCode: string;
  nextPreviewToken: string;
  nextPreviewCode: string;
  validUntil: string;
  graceUntil: string;
  serverNow: string;
  nextRotationInSec: number;
}

export const MODE_LABELS: Record<CheckinMode, string> = {
  basic_link: 'Barebone link',
  rotating_link: 'Rotating link',
  code: 'Room code',
  location: 'Geofence',
  qr_strict: 'Strict QR + GPS',
};

export const MODE_DESCRIPTIONS: Record<CheckinMode, string> = {
  basic_link: 'Single-tap link or QR scan with no rotation and no GPS prompt.',
  rotating_link: 'Simple link/QR check-in backed by a server-verified expiring token.',
  code: 'Attendees enter the short 6-digit rotating room code shown onsite.',
  location: 'Verifies GPS radius against venue coordinates and soft-flags exceptions.',
  qr_strict: 'Combines expiring server-verified QR token with GPS geofence verification.',
};

export const STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: 'Present',
  late: 'Late',
  needs_review: 'Needs review',
  excused: 'Excused',
};

export const MEETING_STATUS_LABELS: Record<MeetingStatus, string> = {
  draft: 'Draft',
  active: 'Active',
  closed: 'Closed',
};
