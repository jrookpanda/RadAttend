import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProd = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);

// Load Firebase web config for project ID & database ID
interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig: FirebaseAppletConfig = JSON.parse(
  fs.readFileSync(configPath, 'utf-8'),
);

// Server-side HMAC secret (in-memory CSPRNG fallback when ROTATION_SECRET is unset)
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
function getRotationSecret(): string {
  const configured = process.env.ROTATION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_FALLBACK_SECRET;
}
const usingEphemeralSecret =
  !process.env.ROTATION_SECRET || process.env.ROTATION_SECRET.trim().length < 16;

// Cache Google public x509 certs for Firebase ID token verification (zero IAM required)
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (Object.keys(cachedCerts).length > 0 && now < certsExpiresAt) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Firebase signing certificates');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + Math.max(60, maxAgeSec - 30) * 1000;
  return cachedCerts;
}

function base64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

interface VerifiedClaims {
  sub: string;
  uid: string;
  email?: string;
  email_verified?: boolean;
  role?: string;
  app_id?: string;
  [key: string]: unknown;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm');
  }

  const certs = await getGooglePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const validSig = verifier.verify(cert, base64UrlToBuffer(sigB64));
  if (!validSig) {
    throw new Error('Invalid token signature');
  }

  const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf-8')) as Record<
    string,
    unknown
  >;
  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;

  if (payload.aud !== firebaseConfig.projectId) {
    throw new Error('Invalid token audience');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Invalid token issuer');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new Error('Invalid token issued-at time');
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    throw new Error('Invalid token subject');
  }

  return {
    ...payload,
    sub: payload.sub,
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    email_verified: payload.email_verified === true,
    role: typeof payload.role === 'string' ? payload.role : undefined,
    app_id: typeof payload.app_id === 'string' ? payload.app_id : undefined,
  };
}

async function isUserAdmin(claims: VerifiedClaims, rawBearerToken: string): Promise<boolean> {
  const allowedAppIds = new Set(['radattend', 'radsafe']);
  if (
    claims.role === 'admin' &&
    (!claims.app_id || allowedAppIds.has(claims.app_id))
  ) {
    return true;
  }

  // Fallback: check /admins/{uid} using the caller's own Bearer token (zero IAM)
  const isTelegram = /^tg:[0-9]+$/.test(claims.uid);
  if (!isTelegram && !claims.email_verified) {
    return false;
  }
  try {
    const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId);
    const uidEncoded = encodeURIComponent(claims.uid);
    const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${dbId}/documents/admins/${uidEncoded}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${rawBearerToken}` },
    });
    return resp.ok;
  } catch {
    return false;
  }
}

// Simple per-UID rate limiter for verification attempts (prevents 6-digit code brute-force)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now >= entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (rateBuckets.size > 2000) {
      for (const [k, v] of rateBuckets.entries()) {
        if (now >= v.resetAt) rateBuckets.delete(k);
      }
    }
    return true;
  }
  if (entry.count >= maxRequests) {
    return false;
  }
  entry.count += 1;
  return true;
}

// HMAC epoch-bucket token & room code helpers
function computeLinkToken(meetingId: string, intervalSec: number, bucket: number): string {
  const hmac = crypto.createHmac('sha256', getRotationSecret());
  hmac.update(`link:${meetingId}:${intervalSec}:${bucket}`);
  return hmac.digest('base64url').slice(0, 16);
}

function computeRoomCode(meetingId: string, intervalSec: number, bucket: number): string {
  const hmac = crypto.createHmac('sha256', getRotationSecret());
  hmac.update(`code:${meetingId}:${intervalSec}:${bucket}`);
  const digest = hmac.digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  const code = binary % 1_000_000;
  return String(code).padStart(6, '0');
}

function computeVerificationProof(
  uid: string,
  meetingId: string,
  mode: string,
  bucket: number,
): string {
  const hmac = crypto.createHmac('sha256', getRotationSecret());
  hmac.update(`proof:${uid}:${meetingId}:${mode}:${bucket}`);
  return `ra_${hmac.digest('base64url').slice(0, 20)}`;
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

// Validation schemas
const IssueSchema = z.object({
  meetingId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  mode: z.enum(['basic_link', 'rotating_link', 'code', 'location', 'qr_strict']),
  intervalSec: z.number().int().min(15).max(3600),
  graceSec: z.number().int().min(0).max(300),
});

const VerifySchema = z.object({
  meetingId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  mode: z.enum(['basic_link', 'rotating_link', 'code', 'location', 'qr_strict']),
  rotationEnabled: z.boolean().optional(),
  intervalSec: z.number().int().min(0).max(3600).optional(),
  graceSec: z.number().int().min(0).max(300).optional(),
  token: z.string().max(64).optional(),
  code: z.string().max(16).optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  accuracyM: z.number().min(0).max(100000).nullable().optional(),
  locationPermissionDenied: z.boolean().optional(),
  venue: z
    .object({
      lat: z.number().min(-90).max(90).nullable(),
      lng: z.number().min(-180).max(180).nullable(),
      radius_m: z.number().min(10).max(5000),
      accuracy_threshold_m: z.number().min(10).max(1000),
    })
    .optional(),
  lateAfterMin: z.number().min(0).max(720).optional(),
  opensAt: z.string().max(64).optional(),
});

interface AuthedRequest extends Request {
  claims?: VerifiedClaims;
  bearerToken?: string;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }
  try {
    const claims = await verifyFirebaseIdToken(token);
    req.claims = claims;
    req.bearerToken = token;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      serverNow: new Date().toISOString(),
      ephemeralSecretActive: usingEphemeralSecret,
    });
  });

  // Fixed-host same-origin proxy to radsafe-auth Cloudflare Worker (avoids CORS blocks on preview origins)
  const TELEGRAM_AUTH_WORKER_BASE = 'https://radsafe-auth.vann-cool.workers.dev';
  const TicketIdSchema = z.string().min(8).max(128).regex(/^[a-zA-Z0-9_-]+$/);

  app.post('/api/telegram-auth/ticket', async (req: Request, res: Response) => {
    const clientKey = `ticket:${req.ip || 'unknown'}`;
    if (!checkRateLimit(clientKey, 20, 60_000)) {
      res.status(429).json({ error: 'Too many login QR requests. Wait a moment and try again.' });
      return;
    }
    try {
      const upstream = await fetch(`${TELEGRAM_AUTH_WORKER_BASE}/auth/ticket`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app_id: 'radattend' }),
      });
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch {
      res.status(502).json({ error: 'Could not reach the Telegram auth worker.' });
    }
  });

  app.get('/api/telegram-auth/status', async (req: Request, res: Response) => {
    const parsedTicket = TicketIdSchema.safeParse(req.query.ticket_id);
    const pollSecret = typeof req.headers['x-poll-secret'] === 'string'
      ? req.headers['x-poll-secret'].trim()
      : '';
    if (!parsedTicket.success || !pollSecret || pollSecret.length > 256) {
      res.status(400).json({ error: 'Valid ticket_id and X-Poll-Secret header are required.' });
      return;
    }
    try {
      const upstream = await fetch(
        `${TELEGRAM_AUTH_WORKER_BASE}/auth/status?ticket_id=${encodeURIComponent(parsedTicket.data)}`,
        {
          method: 'GET',
          headers: { 'X-Poll-Secret': pollSecret },
        },
      );
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch {
      res.status(502).json({ error: 'Could not check Telegram login status.' });
    }
  });

  app.post('/api/telegram-auth/webapp', async (req: Request, res: Response) => {
    const initData = typeof req.body?.initData === 'string' ? req.body.initData : '';
    if (!initData || initData.length > 8192) {
      res.status(400).json({ error: 'Telegram initData is required.' });
      return;
    }
    try {
      const upstream = await fetch(`${TELEGRAM_AUTH_WORKER_BASE}/auth/telegram`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData, app_id: 'radattend' }),
      });
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch {
      res.status(502).json({ error: 'Could not reach the Telegram auth worker.' });
    }
  });

  // Admin-only endpoint: issues current rotating link token, 6-digit code, and next preview
  app.post('/api/rotation/issue', requireAuth, async (req: AuthedRequest, res: Response) => {
    const claims = req.claims!;
    const bearer = req.bearerToken!;
    const allowed = await isUserAdmin(claims, bearer);
    if (!allowed) {
      res.status(403).json({ error: 'Organizer admin privileges are required.' });
      return;
    }

    const parsed = IssueSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid rotation parameters.' });
      return;
    }

    const { meetingId, mode, intervalSec, graceSec } = parsed.data;
    const nowSec = Math.floor(Date.now() / 1000);
    const bucket = Math.floor(nowSec / intervalSec);
    const bucketEndSec = (bucket + 1) * intervalSec;
    const nextRotationInSec = Math.max(0, bucketEndSec - nowSec);

    res.json({
      meetingId,
      mode,
      intervalSec,
      graceSec,
      bucket,
      currentToken: computeLinkToken(meetingId, intervalSec, bucket),
      currentCode: computeRoomCode(meetingId, intervalSec, bucket),
      nextPreviewToken: computeLinkToken(meetingId, intervalSec, bucket + 1),
      nextPreviewCode: computeRoomCode(meetingId, intervalSec, bucket + 1),
      validUntil: new Date(bucketEndSec * 1000).toISOString(),
      graceUntil: new Date((bucketEndSec + graceSec) * 1000).toISOString(),
      serverNow: new Date(nowSec * 1000).toISOString(),
      nextRotationInSec,
    });
  });

  // Authenticated attendee endpoint: verifies token/code + server-side geofence
  app.post('/api/rotation/verify', requireAuth, async (req: AuthedRequest, res: Response) => {
    const claims = req.claims!;
    const clientKey = `${claims.uid}:${req.ip || 'unknown'}`;
    if (!checkRateLimit(clientKey, 20, 60_000)) {
      res.status(429).json({
        valid: false,
        reason: 'Too many verification attempts. Please wait a minute and try again.',
      });
      return;
    }

    const parsed = VerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ valid: false, reason: 'Invalid check-in request payload.' });
      return;
    }

    const data = parsed.data;
    const nowSec = Math.floor(Date.now() / 1000);
    const rotationActive =
      data.mode === 'rotating_link' ||
      data.mode === 'code' ||
      data.mode === 'qr_strict' ||
      (data.rotationEnabled === true && (data.intervalSec ?? 0) >= 15);

    let matchedBucket = 0;

    if (rotationActive) {
      const intervalSec = Math.max(15, data.intervalSec ?? 600);
      const graceSec = Math.min(300, Math.max(0, data.graceSec ?? 60));
      const currentBucket = Math.floor(nowSec / intervalSec);
      const secondsIntoBucket = nowSec % intervalSec;
      const candidateBuckets = [currentBucket];
      if (graceSec > 0 && secondsIntoBucket < graceSec) {
        candidateBuckets.push(currentBucket - 1);
      }

      if (data.mode === 'code') {
        const suppliedCode = (data.code || '').replace(/\s+/g, '');
        if (!/^\d{6}$/.test(suppliedCode)) {
          res.status(400).json({
            valid: false,
            errorCode: 'INVALID_CODE',
            reason: 'Enter the 6-digit rotating room code shown by the organizer.',
          });
          return;
        }
        let codeOk = false;
        for (const bucket of candidateBuckets) {
          if (safeEqualString(suppliedCode, computeRoomCode(data.meetingId, intervalSec, bucket))) {
            codeOk = true;
            matchedBucket = bucket;
            break;
          }
        }
        if (!codeOk) {
          res.status(403).json({
            valid: false,
            errorCode: 'EXPIRED_CODE',
            reason: 'That room code has expired or does not match. Ask the organizer for the current code.',
          });
          return;
        }
      } else {
        const suppliedToken = (data.token || '').trim();
        if (!suppliedToken) {
          res.status(400).json({
            valid: false,
            errorCode: 'MISSING_TOKEN',
            reason: 'This meeting requires a live rotating check-in link. Scan the latest QR code on screen.',
          });
          return;
        }
        let tokenOk = false;
        for (const bucket of candidateBuckets) {
          if (safeEqualString(suppliedToken, computeLinkToken(data.meetingId, intervalSec, bucket))) {
            tokenOk = true;
            matchedBucket = bucket;
            break;
          }
        }
        if (!tokenOk) {
          res.status(403).json({
            valid: false,
            errorCode: 'EXPIRED_LINK',
            reason: 'This check-in link has expired. Ask the organizer to show the latest QR code.',
          });
          return;
        }
      }
    }

    // Evaluate geofence for location & qr_strict modes (soft-flagging instead of dropping)
    const needsLocation = data.mode === 'location' || data.mode === 'qr_strict';
    let distanceM: number | null = null;
    let accuracyM: number | null = typeof data.accuracyM === 'number' ? Math.round(data.accuracyM) : null;
    const flagReasons: string[] = [];

    if (needsLocation) {
      const venue = data.venue;
      if (data.locationPermissionDenied || data.lat == null || data.lng == null) {
        flagReasons.push('Location permission denied or unavailable');
      } else if (venue && venue.lat != null && venue.lng != null) {
        distanceM = haversineMeters(data.lat, data.lng, venue.lat, venue.lng);
        if (distanceM > venue.radius_m) {
          flagReasons.push(`Outside geofence (${distanceM}m > ${venue.radius_m}m radius)`);
        }
        if (accuracyM != null && accuracyM > venue.accuracy_threshold_m) {
          flagReasons.push(`Low GPS accuracy (±${accuracyM}m > ±${venue.accuracy_threshold_m}m limit)`);
        }
      }
    }

    // Evaluate late window
    let isLate = false;
    if (data.opensAt && typeof data.lateAfterMin === 'number' && data.lateAfterMin > 0) {
      const opensMs = Date.parse(data.opensAt);
      if (!Number.isNaN(opensMs)) {
        const lateThresholdMs = opensMs + data.lateAfterMin * 60_000;
        if (Date.now() > lateThresholdMs) {
          isLate = true;
        }
      }
    }

    const suggestedStatus = flagReasons.length > 0 ? 'needs_review' : isLate ? 'late' : 'present';
    const proof = computeVerificationProof(claims.uid, data.meetingId, data.mode, matchedBucket);

    res.json({
      valid: true,
      distance_m: distanceM,
      accuracy_m: accuracyM,
      suggestedStatus,
      flagReason: flagReasons.join(' · '),
      verificationProof: proof,
      verifiedAt: new Date(nowSec * 1000).toISOString(),
    });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RadAttend server listening on http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start RadAttend server:', err);
  process.exit(1);
});
