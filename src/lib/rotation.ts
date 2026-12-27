import type { CheckinMode, MeetingVenue, RotationPayload } from '../types';
import { auth } from './firebase';

async function getBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  return user.getIdToken();
}

export async function issueRotationToken(params: {
  meetingId: string;
  mode: CheckinMode;
  intervalSec: number;
  graceSec: number;
}): Promise<RotationPayload> {
  const idToken = await getBearerToken();
  const resp = await fetch('/api/rotation/issue', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });
  const data = (await resp.json().catch(() => ({}))) as Partial<RotationPayload> & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || 'Could not generate rotating check-in token.');
  }
  return data as RotationPayload;
}

export interface VerifyCheckinResponse {
  valid: boolean;
  errorCode?: string;
  reason?: string;
  distance_m?: number | null;
  accuracy_m?: number | null;
  suggestedStatus?: 'present' | 'late' | 'needs_review';
  flagReason?: string;
  verificationProof?: string;
  verifiedAt?: string;
}

export async function verifyCheckinOnServer(params: {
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
}): Promise<VerifyCheckinResponse> {
  const idToken = await getBearerToken();
  const resp = await fetch('/api/rotation/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });
  const data = (await resp.json().catch(() => ({}))) as VerifyCheckinResponse;
  if (!resp.ok) {
    return {
      valid: false,
      errorCode: data.errorCode,
      reason: data.reason || 'Verification failed. Please try again.',
    };
  }
  return data;
}
