# RadAttend Security Specification

## 1. Data Invariants

1. **Identity & Role Derivation**: Admin privileges are derived strictly from verified Firebase Auth custom claims (`role == 'admin'` with matching `app_id` claim when present) or a non-client-writable `/admins/{uid}` document. Hardcoded emails or UIDs are forbidden.
2. **Idempotent Attendance**: Every attendance receipt lives at `/meetings/{meetingId}/attendance/{uid}` and is keyed by the attendee's Firebase UID (`tg:<id>` or Google UID). Repeat scans read/update the existing receipt instead of duplicating records.
3. **Server-Side Rotation**: Rotating link tokens and 6-digit room codes are generated and verified on the Express backend using HMAC-SHA256 epoch buckets with `ROTATION_SECRET` and constant-time comparison. Attendees never receive the next bucket preview.
4. **Parent Sync**: Attendance records cannot be created unless the parent `/meetings/{meetingId}` exists; attendee self check-ins require the parent meeting status to be `'active'`.
5. **Immutable Audit Fields**: `created_by` and `created_at` on meetings, and `uid` and `checked_in_at` on attendance records, cannot be changed after creation. All timestamps must equal `request.time`.

## 2. Adversarial "Dirty Dozen" Payloads

1. Unauthenticated write to `/meetings/m1/attendance/tg:123` -> Denied (`isSignedIn()`).
2. Attendee attempts `list` on `/meetings` -> Denied (`allow list: if isAdmin()`).
3. Attendee attempts `get` on another user's `/meetings/m1/attendance/tg:999` -> Denied (`request.auth.uid == uid || isAdmin()`).
4. Attendee attempts `list` on `/meetings/m1/attendance` without scoping to `uid == request.auth.uid` -> Denied (`resource.data.uid == request.auth.uid || isAdmin()`).
5. Self-promotion via write to `/admins/{uid}` -> Denied (`allow create, update, delete: if false`).
6. Shadow field injection (`isVerified: true`) on attendance create -> Denied (`hasOnly(...)`).
7. Spoofed `uid` (`uid: 'tg:999'` written at path `/attendance/tg:123`) -> Denied (`data.uid == pathUid`).
8. Unverified Google email creating a meeting or checking in -> Denied (`isVerifiedOrTelegram()`).
9. Oversized ID poisoning (`1.5KB` meetingId) -> Denied (`isValidId()`).
10. Attendee sets `status: 'excused'` or `mode_used: 'manual'` on self check-in -> Denied.
11. Attendee updates own `status` from `'needs_review'` to `'present'` -> Denied (`affectedKeys().hasOnly(['checked_out_at', 'updated_at'])`).
12. Backdated client timestamp on `checked_in_at` -> Denied (`incoming().checked_in_at == request.time`).
