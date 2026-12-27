import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import type {
  AttendanceRecord,
  AttendanceStatus,
  CheckinMode,
  Meeting,
  MeetingStatus,
  MeetingVenue,
  MeetingWindow,
  ModeUsed,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  if (typeof val === 'string') {
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function mapMeeting(id: string, data: Record<string, unknown>): Meeting {
  const venue = (data.venue || {}) as Partial<MeetingVenue>;
  const win = (data.window || {}) as Partial<MeetingWindow>;
  return {
    id,
    title: String(data.title || '').slice(0, 120),
    room: String(data.room || '').slice(0, 120),
    timezone: 'Asia/Phnom_Penh',
    checkin_mode: (data.checkin_mode as CheckinMode) || 'basic_link',
    rotation_enabled: Boolean(data.rotation_enabled),
    rotation_interval_sec: Number(data.rotation_interval_sec ?? 0),
    rotation_grace_sec: Number(data.rotation_grace_sec ?? 60),
    venue: {
      lat: typeof venue.lat === 'number' ? venue.lat : null,
      lng: typeof venue.lng === 'number' ? venue.lng : null,
      radius_m: typeof venue.radius_m === 'number' ? venue.radius_m : 150,
      accuracy_threshold_m:
        typeof venue.accuracy_threshold_m === 'number' ? venue.accuracy_threshold_m : 100,
    },
    window: {
      opens_at: typeof win.opens_at === 'string' ? win.opens_at : '',
      late_after_min: typeof win.late_after_min === 'number' ? win.late_after_min : 15,
      closes_at: typeof win.closes_at === 'string' ? win.closes_at : '',
    },
    require_checkout: Boolean(data.require_checkout),
    status: (data.status as MeetingStatus) || 'active',
    created_by: String(data.created_by || ''),
    created_at: toDate(data.created_at),
    updated_at: toDate(data.updated_at),
  };
}

function mapAttendance(uid: string, data: Record<string, unknown>): AttendanceRecord {
  return {
    uid: String(data.uid || uid),
    telegram_id: String(data.telegram_id || ''),
    display_name: String(data.display_name || ''),
    username: String(data.username || ''),
    checked_in_at: toDate(data.checked_in_at),
    checked_out_at: toDate(data.checked_out_at),
    updated_at: toDate(data.updated_at),
    status: (data.status as AttendanceStatus) || 'present',
    mode_used: (data.mode_used as ModeUsed) || 'basic_link',
    distance_m: typeof data.distance_m === 'number' ? data.distance_m : null,
    accuracy_m: typeof data.accuracy_m === 'number' ? data.accuracy_m : null,
    notes: String(data.notes || ''),
    verification_proof: String(data.verification_proof || ''),
  };
}

export interface MeetingInput {
  title: string;
  room: string;
  checkin_mode: CheckinMode;
  rotation_enabled: boolean;
  rotation_interval_sec: number;
  rotation_grace_sec: number;
  venue: MeetingVenue;
  window: MeetingWindow;
  require_checkout: boolean;
  status: MeetingStatus;
}

function sanitizeMeetingPayload(input: MeetingInput) {
  const interval = input.rotation_enabled
    ? Math.max(15, Math.min(3600, Math.round(input.rotation_interval_sec || 600)))
    : 0;
  const grace = input.rotation_enabled
    ? Math.max(0, Math.min(300, Math.round(input.rotation_grace_sec || 60)))
    : 0;
  return {
    title: input.title.trim().slice(0, 120),
    room: input.room.trim().slice(0, 120),
    timezone: 'Asia/Phnom_Penh' as const,
    checkin_mode: input.checkin_mode,
    rotation_enabled: Boolean(input.rotation_enabled),
    rotation_interval_sec: interval,
    rotation_grace_sec: grace,
    venue: {
      lat: typeof input.venue.lat === 'number' && !Number.isNaN(input.venue.lat) ? input.venue.lat : null,
      lng: typeof input.venue.lng === 'number' && !Number.isNaN(input.venue.lng) ? input.venue.lng : null,
      radius_m: Math.max(10, Math.min(5000, Math.round(input.venue.radius_m || 150))),
      accuracy_threshold_m: Math.max(
        10,
        Math.min(1000, Math.round(input.venue.accuracy_threshold_m || 100)),
      ),
    },
    window: {
      opens_at: (input.window.opens_at || '').slice(0, 64),
      late_after_min: Math.max(0, Math.min(720, Math.round(input.window.late_after_min || 0))),
      closes_at: (input.window.closes_at || '').slice(0, 64),
    },
    require_checkout: Boolean(input.require_checkout),
    status: input.status,
  };
}

function generateMeetingId(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const arr = new Uint8Array(10);
  crypto.getRandomValues(arr);
  let suffix = '';
  for (let i = 0; i < arr.length; i += 1) {
    suffix += chars[arr[i] % chars.length];
  }
  return `mtg-${suffix}`;
}

export function subscribeMeetings(
  onData: (meetings: Meeting[]) => void,
  onError: (err: Error) => void,
): () => void {
  const q = query(collection(db, 'meetings'), orderBy('created_at', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => mapMeeting(d.id, d.data() as Record<string, unknown>));
      onData(list);
    },
    (error) => {
      onError(error);
      handleFirestoreError(error, OperationType.LIST, 'meetings');
    },
  );
}

export async function fetchMeetingById(meetingId: string): Promise<Meeting | null> {
  const path = `meetings/${meetingId}`;
  try {
    const snap = await getDoc(doc(db, 'meetings', meetingId));
    if (!snap.exists()) return null;
    return mapMeeting(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createMeeting(input: MeetingInput, creatorUid: string): Promise<string> {
  const id = generateMeetingId();
  const path = `meetings/${id}`;
  const clean = sanitizeMeetingPayload(input);
  try {
    await setDoc(doc(db, 'meetings', id), {
      ...clean,
      created_by: creatorUid,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMeeting(meetingId: string, input: MeetingInput): Promise<void> {
  const path = `meetings/${meetingId}`;
  const clean = sanitizeMeetingPayload(input);
  try {
    await updateDoc(doc(db, 'meetings', meetingId), {
      title: clean.title,
      room: clean.room,
      checkin_mode: clean.checkin_mode,
      rotation_enabled: clean.rotation_enabled,
      rotation_interval_sec: clean.rotation_interval_sec,
      rotation_grace_sec: clean.rotation_grace_sec,
      venue: clean.venue,
      window: clean.window,
      require_checkout: clean.require_checkout,
      status: clean.status,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMeeting(meetingId: string): Promise<void> {
  const path = `meetings/${meetingId}`;
  try {
    await deleteDoc(doc(db, 'meetings', meetingId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeAttendance(
  meetingId: string,
  onData: (records: AttendanceRecord[]) => void,
  onError: (err: Error) => void,
): () => void {
  const colPath = `meetings/${meetingId}/attendance`;
  const q = query(collection(db, 'meetings', meetingId, 'attendance'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapAttendance(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => {
          const ta = a.checked_in_at?.getTime() ?? 0;
          const tb = b.checked_in_at?.getTime() ?? 0;
          return tb - ta;
        });
      onData(list);
    },
    (error) => {
      onError(error);
      handleFirestoreError(error, OperationType.LIST, colPath);
    },
  );
}

export async function fetchOwnAttendance(
  meetingId: string,
  uid: string,
): Promise<AttendanceRecord | null> {
  const path = `meetings/${meetingId}/attendance/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'meetings', meetingId, 'attendance', uid));
    if (!snap.exists()) return null;
    return mapAttendance(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export interface CheckinWriteInput {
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
}

export async function recordAttendance(input: CheckinWriteInput): Promise<AttendanceRecord> {
  const path = `meetings/${input.meetingId}/attendance/${input.uid}`;
  const docRef = doc(db, 'meetings', input.meetingId, 'attendance', input.uid);
  try {
    // Idempotent check: if already checked in, return existing receipt without duplicating
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      return mapAttendance(existing.id, existing.data() as Record<string, unknown>);
    }
    await setDoc(docRef, {
      uid: input.uid.slice(0, 128),
      telegram_id: input.telegram_id.slice(0, 64),
      display_name: (input.display_name.trim() || 'Attendee').slice(0, 120),
      username: input.username.replace(/^@/, '').trim().slice(0, 64),
      checked_in_at: serverTimestamp(),
      checked_out_at: null,
      updated_at: serverTimestamp(),
      status: input.status,
      mode_used: input.mode_used,
      distance_m: typeof input.distance_m === 'number' ? Math.max(0, Math.round(input.distance_m)) : null,
      accuracy_m: typeof input.accuracy_m === 'number' ? Math.max(0, Math.round(input.accuracy_m)) : null,
      notes: (input.notes || '').slice(0, 500),
      verification_proof: (input.verification_proof || '').slice(0, 128),
    });
    const created = await getDoc(docRef);
    return mapAttendance(created.id, created.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordCheckout(meetingId: string, uid: string): Promise<AttendanceRecord> {
  const path = `meetings/${meetingId}/attendance/${uid}`;
  const docRef = doc(db, 'meetings', meetingId, 'attendance', uid);
  try {
    await updateDoc(docRef, {
      checked_out_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    const updated = await getDoc(docRef);
    return mapAttendance(updated.id, updated.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateAttendanceStatus(
  meetingId: string,
  uid: string,
  status: AttendanceStatus,
  notes?: string,
): Promise<void> {
  const path = `meetings/${meetingId}/attendance/${uid}`;
  const patch: Record<string, unknown> = {
    status,
    updated_at: serverTimestamp(),
  };
  if (typeof notes === 'string') {
    patch.notes = notes.slice(0, 500);
  }
  try {
    await updateDoc(doc(db, 'meetings', meetingId, 'attendance', uid), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function manualAddAttendance(input: {
  meetingId: string;
  uid: string;
  telegram_id: string;
  display_name: string;
  username: string;
  status: AttendanceStatus;
  notes: string;
}): Promise<void> {
  const safeUid = input.uid.trim().replace(/[^a-zA-Z0-9_\-:]/g, '').slice(0, 128);
  const path = `meetings/${input.meetingId}/attendance/${safeUid}`;
  const docRef = doc(db, 'meetings', input.meetingId, 'attendance', safeUid);
  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await updateDoc(docRef, {
        display_name: input.display_name.trim().slice(0, 120),
        username: input.username.replace(/^@/, '').trim().slice(0, 64),
        telegram_id: input.telegram_id.trim().slice(0, 64),
        status: input.status,
        notes: input.notes.trim().slice(0, 500),
        mode_used: 'manual',
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        uid: safeUid,
        telegram_id: input.telegram_id.trim().slice(0, 64),
        display_name: input.display_name.trim().slice(0, 120),
        username: input.username.replace(/^@/, '').trim().slice(0, 64),
        checked_in_at: serverTimestamp(),
        checked_out_at: null,
        updated_at: serverTimestamp(),
        status: input.status,
        mode_used: 'manual',
        distance_m: null,
        accuracy_m: null,
        notes: input.notes.trim().slice(0, 500),
        verification_proof: 'manual_admin',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAttendanceRecord(meetingId: string, uid: string): Promise<void> {
  const path = `meetings/${meetingId}/attendance/${uid}`;
  try {
    await deleteDoc(doc(db, 'meetings', meetingId, 'attendance', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
