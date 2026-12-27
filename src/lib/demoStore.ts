import type { MeetingInput } from './meetings';
import type { VerifyCheckinResponse } from './rotation';
import type {
  AttendanceRecord,
  AttendanceStatus,
  AuthSession,
  CheckinMode,
  Meeting,
  MeetingVenue,
  ModeUsed,
  RotationPayload,
} from '../types';

const STORAGE_KEY = 'radattend_demo_state_v1';
const DEMO_SESSION_KEY = 'radattend_demo_role_v1';

export const DEMO_ADMIN_SESSION: AuthSession = {
  uid: 'tg:900001',
  displayName: 'Dr. Vathana (Mock Admin)',
  username: 'vathana_admin',
  telegramId: '900001',
  email: 'admin@radattend.demo',
  emailVerified: true,
  role: 'admin',
  appId: 'radattend',
  isAdmin: true,
  provider: 'telegram',
  idToken: 'demo-admin-token',
  isDemo: true,
};

export const DEMO_ATTENDEE_SESSION: AuthSession = {
  uid: 'tg:900042',
  displayName: 'Dr. Sokha Chan (Mock Attendee)',
  username: 'sokha_rad',
  telegramId: '900042',
  email: 'attendee@radattend.demo',
  emailVerified: true,
  role: 'attendee',
  appId: 'radattend',
  isAdmin: false,
  provider: 'telegram',
  idToken: 'demo-attendee-token',
  isDemo: true,
};

export function saveDemoRole(role: 'admin' | 'attendee' | null): void {
  try {
    if (!role) {
      sessionStorage.removeItem(DEMO_SESSION_KEY);
    } else {
      sessionStorage.setItem(DEMO_SESSION_KEY, role);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadSavedDemoSession(): AuthSession | null {
  try {
    const role = sessionStorage.getItem(DEMO_SESSION_KEY);
    if (role === 'admin') return DEMO_ADMIN_SESSION;
    if (role === 'attendee') return DEMO_ATTENDEE_SESSION;
    return null;
  } catch {
    return null;
  }
}

interface StoredMeeting extends Omit<Meeting, 'created_at' | 'updated_at'> {
  created_at: string;
  updated_at: string;
}

interface StoredAttendance extends Omit<AttendanceRecord, 'checked_in_at' | 'checked_out_at' | 'updated_at'> {
  checked_in_at: string;
  checked_out_at: string | null;
  updated_at: string;
}

interface DemoDbState {
  meetings: StoredMeeting[];
  attendance: Record<string, StoredAttendance[]>;
}

function buildSeedState(): DemoDbState {
  const now = Date.now();
  const min = (m: number) => new Date(now - m * 60_000).toISOString();
  const inMin = (m: number) => new Date(now + m * 60_000).toISOString();

  return {
    meetings: [
      {
        id: 'mtg-demo-morning',
        title: 'Morning Radiology Briefing',
        room: 'Control Room B',
        timezone: 'Asia/Phnom_Penh',
        checkin_mode: 'basic_link',
        rotation_enabled: false,
        rotation_interval_sec: 0,
        rotation_grace_sec: 0,
        venue: { lat: null, lng: null, radius_m: 150, accuracy_threshold_m: 100 },
        window: { opens_at: min(45), late_after_min: 15, closes_at: inMin(90) },
        require_checkout: false,
        status: 'active',
        created_by: DEMO_ADMIN_SESSION.uid,
        created_at: min(120),
        updated_at: min(20),
      },
      {
        id: 'mtg-demo-safety',
        title: 'Radiation Safety Huddle',
        room: 'CT Suite 2 Annex',
        timezone: 'Asia/Phnom_Penh',
        checkin_mode: 'rotating_link',
        rotation_enabled: true,
        rotation_interval_sec: 600,
        rotation_grace_sec: 60,
        venue: { lat: null, lng: null, radius_m: 150, accuracy_threshold_m: 100 },
        window: { opens_at: min(30), late_after_min: 10, closes_at: inMin(60) },
        require_checkout: true,
        status: 'active',
        created_by: DEMO_ADMIN_SESSION.uid,
        created_at: min(360),
        updated_at: min(15),
      },
      {
        id: 'mtg-demo-linac',
        title: 'LINAC Calibration Review',
        room: 'Bunker Console A',
        timezone: 'Asia/Phnom_Penh',
        checkin_mode: 'code',
        rotation_enabled: true,
        rotation_interval_sec: 120,
        rotation_grace_sec: 30,
        venue: { lat: null, lng: null, radius_m: 120, accuracy_threshold_m: 80 },
        window: { opens_at: min(15), late_after_min: 10, closes_at: inMin(120) },
        require_checkout: false,
        status: 'active',
        created_by: DEMO_ADMIN_SESSION.uid,
        created_at: min(720),
        updated_at: min(10),
      },
      {
        id: 'mtg-demo-rounds',
        title: 'Interventional Oncology Rounds',
        room: 'Angio Theater 1',
        timezone: 'Asia/Phnom_Penh',
        checkin_mode: 'qr_strict',
        rotation_enabled: true,
        rotation_interval_sec: 300,
        rotation_grace_sec: 45,
        venue: { lat: 11.5564, lng: 104.9282, radius_m: 150, accuracy_threshold_m: 100 },
        window: { opens_at: min(60), late_after_min: 15, closes_at: inMin(45) },
        require_checkout: true,
        status: 'active',
        created_by: DEMO_ADMIN_SESSION.uid,
        created_at: min(1440),
        updated_at: min(5),
      },
    ],
    attendance: {
      'mtg-demo-morning': [
        {
          uid: 'tg:810201',
          telegram_id: '810201',
          display_name: 'Dr. Dara Seng',
          username: 'daraseng',
          checked_in_at: min(38),
          checked_out_at: null,
          updated_at: min(38),
          status: 'present',
          mode_used: 'basic_link',
          distance_m: null,
          accuracy_m: null,
          notes: '',
          verification_proof: 'demo_proof_01',
        },
        {
          uid: 'tg:810202',
          telegram_id: '810202',
          display_name: 'Dr. Sreyleak Lim',
          username: 'sreyleak_ir',
          checked_in_at: min(34),
          checked_out_at: null,
          updated_at: min(34),
          status: 'present',
          mode_used: 'basic_link',
          distance_m: null,
          accuracy_m: null,
          notes: '',
          verification_proof: 'demo_proof_02',
        },
        {
          uid: 'tg:810203',
          telegram_id: '810203',
          display_name: 'Rithy Chea',
          username: 'rithy_radtech',
          checked_in_at: min(21),
          checked_out_at: null,
          updated_at: min(21),
          status: 'late',
          mode_used: 'basic_link',
          distance_m: null,
          accuracy_m: null,
          notes: 'Arrived after MRI handoff',
          verification_proof: 'demo_proof_03',
        },
        {
          uid: 'tg:810204',
          telegram_id: '810204',
          display_name: 'Dr. Borey Keo',
          username: 'borey_keo',
          checked_in_at: min(40),
          checked_out_at: null,
          updated_at: min(30),
          status: 'excused',
          mode_used: 'manual',
          distance_m: null,
          accuracy_m: null,
          notes: 'On-call emergency CT coverage',
          verification_proof: 'manual_admin',
        },
      ],
      'mtg-demo-safety': [
        {
          uid: 'tg:810301',
          telegram_id: '810301',
          display_name: 'Dr. Navy Meas',
          username: 'navy_mp',
          checked_in_at: min(25),
          checked_out_at: null,
          updated_at: min(25),
          status: 'present',
          mode_used: 'rotating_link',
          distance_m: null,
          accuracy_m: null,
          notes: '',
          verification_proof: 'demo_proof_04',
        },
        {
          uid: 'tg:810302',
          telegram_id: '810302',
          display_name: 'Vichea Heng',
          username: 'vichea_dosim',
          checked_in_at: min(17),
          checked_out_at: min(2),
          updated_at: min(2),
          status: 'present',
          mode_used: 'rotating_link',
          distance_m: null,
          accuracy_m: null,
          notes: '',
          verification_proof: 'demo_proof_05',
        },
      ],
      'mtg-demo-rounds': [
        {
          uid: 'tg:810401',
          telegram_id: '810401',
          display_name: 'Dr. Piseth Nou',
          username: 'piseth_nou',
          checked_in_at: min(52),
          checked_out_at: null,
          updated_at: min(52),
          status: 'present',
          mode_used: 'qr_strict',
          distance_m: 38,
          accuracy_m: 14,
          notes: '',
          verification_proof: 'demo_proof_06',
        },
        {
          uid: 'tg:810402',
          telegram_id: '810402',
          display_name: 'Dr. Kanha Ros',
          username: 'kanha_ros',
          checked_in_at: min(46),
          checked_out_at: null,
          updated_at: min(46),
          status: 'needs_review',
          mode_used: 'qr_strict',
          distance_m: 265,
          accuracy_m: 28,
          notes: 'Outside geofence (265m > 150m radius)',
          verification_proof: 'demo_proof_07',
        },
        {
          uid: 'tg:810403',
          telegram_id: '810403',
          display_name: 'Maly Chhoun',
          username: 'maly_nurse',
          checked_in_at: min(39),
          checked_out_at: null,
          updated_at: min(39),
          status: 'needs_review',
          mode_used: 'qr_strict',
          distance_m: null,
          accuracy_m: null,
          notes: 'Location permission denied or unavailable',
          verification_proof: 'demo_proof_08',
        },
      ],
      'mtg-demo-linac': [
        {
          uid: 'tg:810501',
          telegram_id: '810501',
          display_name: 'Samnang Touch',
          username: 'samnang_phys',
          checked_in_at: min(12),
          checked_out_at: null,
          updated_at: min(12),
          status: 'present',
          mode_used: 'code',
          distance_m: null,
          accuracy_m: null,
          notes: '',
          verification_proof: 'demo_proof_09',
        },
      ],
    },
  };
}

let memoryState: DemoDbState | null = null;
const listeners = new Set<() => void>();

function readState(): DemoDbState {
  if (memoryState) return memoryState;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      memoryState = JSON.parse(raw) as DemoDbState;
      return memoryState;
    }
  } catch {
    // Fallback to fresh seed
  }
  memoryState = buildSeedState();
  persistState(memoryState);
  return memoryState;
}

function persistState(state: DemoDbState): void {
  memoryState = state;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota/storage errors
  }
  for (const fn of listeners) {
    fn();
  }
}

export function resetDemoStore(): void {
  persistState(buildSeedState());
}

function toMeeting(m: StoredMeeting): Meeting {
  return {
    ...m,
    created_at: new Date(m.created_at),
    updated_at: new Date(m.updated_at),
  };
}

function toAttendance(r: StoredAttendance): AttendanceRecord {
  return {
    ...r,
    checked_in_at: new Date(r.checked_in_at),
    checked_out_at: r.checked_out_at ? new Date(r.checked_out_at) : null,
    updated_at: new Date(r.updated_at),
  };
}

export function subscribeDemoMeetings(onData: (meetings: Meeting[]) => void): () => void {
  const emit = () => {
    const list = [...readState().meetings]
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .map(toMeeting);
    onData(list);
  };
  listeners.add(emit);
  emit();
  return () => {
    listeners.delete(emit);
  };
}

export function getDemoMeetings(): Meeting[] {
  return readState().meetings.map(toMeeting);
}

export function getDemoMeetingById(meetingId: string): Meeting | null {
  const found = readState().meetings.find((m) => m.id === meetingId);
  return found ? toMeeting(found) : null;
}

export function createDemoMeeting(input: MeetingInput, creatorUid: string): string {
  const id = `mtg-demo-${Math.random().toString(36).slice(2, 8)}`;
  const nowIso = new Date().toISOString();
  const state = readState();
  const next: StoredMeeting = {
    id,
    title: input.title.trim().slice(0, 120),
    room: input.room.trim().slice(0, 120),
    timezone: 'Asia/Phnom_Penh',
    checkin_mode: input.checkin_mode,
    rotation_enabled: input.rotation_enabled,
    rotation_interval_sec: input.rotation_enabled ? Math.max(15, input.rotation_interval_sec || 600) : 0,
    rotation_grace_sec: input.rotation_enabled ? Math.max(0, input.rotation_grace_sec || 0) : 0,
    venue: { ...input.venue },
    window: { ...input.window },
    require_checkout: input.require_checkout,
    status: input.status,
    created_by: creatorUid,
    created_at: nowIso,
    updated_at: nowIso,
  };
  persistState({
    meetings: [next, ...state.meetings],
    attendance: { ...state.attendance, [id]: [] },
  });
  return id;
}

export function updateDemoMeeting(meetingId: string, input: MeetingInput): void {
  const state = readState();
  const nowIso = new Date().toISOString();
  const meetings = state.meetings.map((m) =>
    m.id === meetingId
      ? {
          ...m,
          title: input.title.trim().slice(0, 120),
          room: input.room.trim().slice(0, 120),
          checkin_mode: input.checkin_mode,
          rotation_enabled: input.rotation_enabled,
          rotation_interval_sec: input.rotation_enabled
            ? Math.max(15, input.rotation_interval_sec || 600)
            : 0,
          rotation_grace_sec: input.rotation_enabled ? Math.max(0, input.rotation_grace_sec || 0) : 0,
          venue: { ...input.venue },
          window: { ...input.window },
          require_checkout: input.require_checkout,
          status: input.status,
          updated_at: nowIso,
        }
      : m,
  );
  persistState({ ...state, meetings });
}

export function deleteDemoMeeting(meetingId: string): void {
  const state = readState();
  const { [meetingId]: _removed, ...restAttendance } = state.attendance;
  persistState({
    meetings: state.meetings.filter((m) => m.id !== meetingId),
    attendance: restAttendance,
  });
}

export function subscribeDemoAttendance(
  meetingId: string,
  onData: (rows: AttendanceRecord[]) => void,
): () => void {
  const emit = () => {
    const rows = [...(readState().attendance[meetingId] || [])]
      .sort((a, b) => Date.parse(b.checked_in_at) - Date.parse(a.checked_in_at))
      .map(toAttendance);
    onData(rows);
  };
  listeners.add(emit);
  emit();
  return () => {
    listeners.delete(emit);
  };
}

export function getDemoOwnAttendance(meetingId: string, uid: string): AttendanceRecord | null {
  const found = (readState().attendance[meetingId] || []).find((r) => r.uid === uid);
  return found ? toAttendance(found) : null;
}

export function recordDemoAttendance(input: {
  meetingId: string;
  uid: string;
  telegram_id: string;
  display_name: string;
  username: string;
  status: AttendanceStatus;
  mode_used: ModeUsed;
  distance_m: number | null;
  accuracy_m: number | null;
  notes: string;
  verification_proof: string;
}): AttendanceRecord {
  const state = readState();
  const list = state.attendance[input.meetingId] || [];
  const existing = list.find((r) => r.uid === input.uid);
  if (existing) return toAttendance(existing);

  const nowIso = new Date().toISOString();
  const record: StoredAttendance = {
    uid: input.uid,
    telegram_id: input.telegram_id,
    display_name: input.display_name,
    username: input.username,
    checked_in_at: nowIso,
    checked_out_at: null,
    updated_at: nowIso,
    status: input.status,
    mode_used: input.mode_used,
    distance_m: input.distance_m,
    accuracy_m: input.accuracy_m,
    notes: input.notes,
    verification_proof: input.verification_proof,
  };
  persistState({
    ...state,
    attendance: {
      ...state.attendance,
      [input.meetingId]: [record, ...list],
    },
  });
  return toAttendance(record);
}

export function recordDemoCheckout(meetingId: string, uid: string): AttendanceRecord {
  const state = readState();
  const nowIso = new Date().toISOString();
  const list = state.attendance[meetingId] || [];
  let updated: StoredAttendance | null = null;
  const nextList = list.map((r) => {
    if (r.uid === uid) {
      updated = { ...r, checked_out_at: nowIso, updated_at: nowIso };
      return updated;
    }
    return r;
  });
  persistState({
    ...state,
    attendance: { ...state.attendance, [meetingId]: nextList },
  });
  if (!updated) throw new Error('Attendance receipt not found.');
  return toAttendance(updated);
}

export function updateDemoAttendanceStatus(
  meetingId: string,
  uid: string,
  status: AttendanceStatus,
  notes?: string,
): void {
  const state = readState();
  const nowIso = new Date().toISOString();
  const list = (state.attendance[meetingId] || []).map((r) =>
    r.uid === uid
      ? {
          ...r,
          status,
          notes: typeof notes === 'string' ? notes : r.notes,
          updated_at: nowIso,
        }
      : r,
  );
  persistState({
    ...state,
    attendance: { ...state.attendance, [meetingId]: list },
  });
}

export function manualAddDemoAttendance(input: {
  meetingId: string;
  uid: string;
  telegram_id: string;
  display_name: string;
  username: string;
  status: AttendanceStatus;
  notes: string;
}): void {
  const state = readState();
  const nowIso = new Date().toISOString();
  const list = state.attendance[input.meetingId] || [];
  const existing = list.find((r) => r.uid === input.uid);
  const nextList = existing
    ? list.map((r) =>
        r.uid === input.uid
          ? {
              ...r,
              display_name: input.display_name,
              username: input.username,
              telegram_id: input.telegram_id,
              status: input.status,
              notes: input.notes,
              mode_used: 'manual' as const,
              updated_at: nowIso,
            }
          : r,
      )
    : [
        {
          uid: input.uid,
          telegram_id: input.telegram_id,
          display_name: input.display_name,
          username: input.username,
          checked_in_at: nowIso,
          checked_out_at: null,
          updated_at: nowIso,
          status: input.status,
          mode_used: 'manual' as const,
          distance_m: null,
          accuracy_m: null,
          notes: input.notes,
          verification_proof: 'manual_admin',
        },
        ...list,
      ];
  persistState({
    ...state,
    attendance: { ...state.attendance, [input.meetingId]: nextList },
  });
}

export function deleteDemoAttendanceRecord(meetingId: string, uid: string): void {
  const state = readState();
  const list = (state.attendance[meetingId] || []).filter((r) => r.uid !== uid);
  persistState({
    ...state,
    attendance: { ...state.attendance, [meetingId]: list },
  });
}

// Local preview rotation token helpers (strictly for Mock/Preview UI design mode)
function hashDemoBucket(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function demoToken(meetingId: string, intervalSec: number, bucket: number): string {
  const a = hashDemoBucket(`demo:${meetingId}:${intervalSec}:${bucket}`).toString(36);
  const b = hashDemoBucket(`sig:${bucket}:${meetingId}`).toString(36);
  return `pv_${a}${b}`.slice(0, 14);
}

function demoCode(meetingId: string, intervalSec: number, bucket: number): string {
  return String(hashDemoBucket(`code:${meetingId}:${intervalSec}:${bucket}`) % 1_000_000).padStart(
    6,
    '0',
  );
}

export function issueDemoRotationToken(params: {
  meetingId: string;
  mode: CheckinMode;
  intervalSec: number;
  graceSec: number;
}): RotationPayload {
  const nowSec = Math.floor(Date.now() / 1000);
  const interval = Math.max(15, params.intervalSec || 600);
  const bucket = Math.floor(nowSec / interval);
  const bucketEndSec = (bucket + 1) * interval;
  return {
    meetingId: params.meetingId,
    mode: params.mode,
    intervalSec: interval,
    graceSec: params.graceSec,
    bucket,
    currentToken: demoToken(params.meetingId, interval, bucket),
    currentCode: demoCode(params.meetingId, interval, bucket),
    nextPreviewToken: demoToken(params.meetingId, interval, bucket + 1),
    nextPreviewCode: demoCode(params.meetingId, interval, bucket + 1),
    validUntil: new Date(bucketEndSec * 1000).toISOString(),
    graceUntil: new Date((bucketEndSec + params.graceSec) * 1000).toISOString(),
    serverNow: new Date(nowSec * 1000).toISOString(),
    nextRotationInSec: Math.max(0, bucketEndSec - nowSec),
  };
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function verifyDemoCheckin(params: {
  meetingId: string;
  mode: CheckinMode;
  rotationEnabled: boolean;
  intervalSec: number;
  graceSec: number;
  token?: string;
  code?: string;
  lat?: number | null;
  lng?: number | null;
  accuracyM?: number | null;
  locationPermissionDenied?: boolean;
  venue?: MeetingVenue;
  lateAfterMin?: number;
  opensAt?: string;
}): VerifyCheckinResponse {
  const nowSec = Math.floor(Date.now() / 1000);
  const rotationActive =
    params.mode === 'rotating_link' ||
    params.mode === 'code' ||
    params.mode === 'qr_strict' ||
    (params.rotationEnabled && params.intervalSec >= 15);

  if (rotationActive) {
    const interval = Math.max(15, params.intervalSec || 600);
    const grace = Math.min(300, Math.max(0, params.graceSec || 60));
    const currentBucket = Math.floor(nowSec / interval);
    const candidates = [currentBucket];
    if (grace > 0 && nowSec % interval < grace) {
      candidates.push(currentBucket - 1);
    }

    if (params.mode === 'code') {
      const code = (params.code || '').trim();
      const matched = candidates.some((b) => code === demoCode(params.meetingId, interval, b));
      if (!matched) {
        return {
          valid: false,
          errorCode: 'EXPIRED_CODE',
          reason: 'Preview room code does not match. Open the organizer Share & QR drawer to read the current 6-digit code.',
        };
      }
    } else if (params.token && params.token.trim().length > 0) {
      const matched = candidates.some(
        (b) => params.token!.trim() === demoToken(params.meetingId, interval, b),
      );
      if (!matched) {
        return {
          valid: false,
          errorCode: 'EXPIRED_LINK',
          reason: 'This preview check-in link has expired. Open the organizer Share & QR drawer for a fresh link.',
        };
      }
    }
  }

  let distanceM: number | null = null;
  const accuracyM = typeof params.accuracyM === 'number' ? Math.round(params.accuracyM) : null;
  const flags: string[] = [];

  if (params.mode === 'location' || params.mode === 'qr_strict') {
    if (params.locationPermissionDenied || params.lat == null || params.lng == null) {
      flags.push('Location permission denied or unavailable');
    } else if (params.venue && params.venue.lat != null && params.venue.lng != null) {
      distanceM = haversineMeters(params.lat, params.lng, params.venue.lat, params.venue.lng);
      if (distanceM > params.venue.radius_m) {
        flags.push(`Outside geofence (${distanceM}m > ${params.venue.radius_m}m radius)`);
      }
      if (accuracyM != null && accuracyM > params.venue.accuracy_threshold_m) {
        flags.push(`Low GPS accuracy (±${accuracyM}m > ±${params.venue.accuracy_threshold_m}m limit)`);
      }
    }
  }

  let isLate = false;
  if (params.opensAt && typeof params.lateAfterMin === 'number' && params.lateAfterMin > 0) {
    const opensMs = Date.parse(params.opensAt);
    if (!Number.isNaN(opensMs) && Date.now() > opensMs + params.lateAfterMin * 60_000) {
      isLate = true;
    }
  }

  return {
    valid: true,
    distance_m: distanceM,
    accuracy_m: accuracyM,
    suggestedStatus: flags.length > 0 ? 'needs_review' : isLate ? 'late' : 'present',
    flagReason: flags.join(' · '),
    verificationProof: `demo_rcpt_${nowSec}`,
    verifiedAt: new Date(nowSec * 1000).toISOString(),
  };
}
