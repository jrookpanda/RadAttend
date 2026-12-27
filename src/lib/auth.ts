import {
  signInWithCustomToken,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import type { AuthSession } from '../types';
import { auth, db, googleProvider } from './firebase';

const DEFAULT_WORKER_URL = 'https://radsafe-auth.vann-cool.workers.dev';
export const AUTH_WORKER_URL = (
  import.meta.env.VITE_AUTH_WORKER_URL || DEFAULT_WORKER_URL
).replace(/\/+$/, '');

interface TelegramBridgeUser {
  id?: string | number;
  first_name?: string;
  last_name?: string;
  username?: string;
  name?: string;
  display_name?: string;
}

interface TelegramAuthBridgeResponse {
  status?: string;
  firebase_custom_token?: string;
  customToken?: string;
  custom_token?: string;
  token?: string;
  firebaseToken?: string;
  user?: TelegramBridgeUser;
  profile?: TelegramBridgeUser;
  telegram_user?: TelegramBridgeUser;
  displayName?: string;
  display_name?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
  username?: string;
  telegram_id?: string | number;
  tg_id?: string | number;
  error?: string;
  message?: string;
}

export interface TelegramAuthTicket {
  ticket_id: string;
  deep_link: string;
  poll_secret: string;
  expires_at: number;
}

export type TelegramTicketPollResult =
  | { state: 'waiting' }
  | { state: 'expired'; message: string }
  | {
      state: 'authenticated';
      customToken: string;
      profileHint: { displayName?: string; username?: string; telegramId?: string };
    };

interface TelegramWebApp {
  initData?: string;
  initDataUnsafe?: {
    user?: TelegramBridgeUser;
    start_param?: string;
  };
  ready?: () => void;
  expand?: () => void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

export function getTelegramWebApp(): TelegramWebApp | null {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp ?? null;
}

export function hasTelegramInitData(): boolean {
  return Boolean(getTelegramWebApp()?.initData?.trim());
}

export function extractTelegramIdFromUid(uid: string): string {
  return uid.startsWith('tg:') ? uid.slice(3) : '';
}

function resolveTelegramName(
  uid: string,
  profile?: TelegramBridgeUser | null,
  explicitName?: string,
): string {
  if (explicitName && explicitName.trim().length > 0) {
    return explicitName.trim().slice(0, 120);
  }
  if (profile) {
    const combined = [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim();
    if (combined) return combined.slice(0, 120);
    if (profile.display_name?.trim()) return profile.display_name.trim().slice(0, 120);
    if (profile.name?.trim()) return profile.name.trim().slice(0, 120);
    if (profile.username?.trim()) return `@${profile.username.replace(/^@/, '').trim()}`;
  }
  const tgId = extractTelegramIdFromUid(uid);
  return tgId ? `Telegram (${tgId})` : 'Attendee';
}

function extractCustomToken(data: TelegramAuthBridgeResponse): string | null {
  const token =
    data.firebase_custom_token ||
    data.customToken ||
    data.custom_token ||
    data.firebaseToken ||
    data.token;
  return typeof token === 'string' && token.length > 20 ? token : null;
}

function extractProfileHint(
  data: TelegramAuthBridgeResponse,
  fallbackUser?: TelegramBridgeUser | null,
): { displayName?: string; username?: string; telegramId?: string } {
  const nested = data.user || data.profile || data.telegram_user || fallbackUser || null;
  const rawTgId = data.telegram_id ?? data.tg_id ?? nested?.id;
  const telegramId = rawTgId != null && String(rawTgId).trim() ? String(rawTgId).trim() : undefined;
  const topLevelCombined = [data.first_name, data.last_name].filter(Boolean).join(' ').trim();
  const explicitName =
    data.display_name || data.displayName || data.name || topLevelCombined || undefined;
  const resolved = resolveTelegramName(
    telegramId ? `tg:${telegramId}` : '',
    nested,
    explicitName,
  );
  const username = (data.username || nested?.username || '').replace(/^@/, '').trim() || undefined;
  return {
    displayName: resolved !== 'Attendee' ? resolved : undefined,
    username,
    telegramId,
  };
}

/**
 * Completes Telegram sign-in via Firebase Custom Token, forces ID token refresh
 * to read custom claims (`role`, `app_id`), and updates displayName if missing.
 */
export async function completeCustomTokenSignIn(
  customToken: string,
  profileHint?: { displayName?: string; username?: string; telegramId?: string },
): Promise<AuthSession> {
  const cred = await signInWithCustomToken(auth, customToken);
  const user = cred.user;

  // Force-refresh ID token immediately to pick up role & app_id custom claims
  const tokenResult = await user.getIdTokenResult(true);

  const hintName = profileHint?.displayName?.trim();
  if (!user.displayName || user.displayName.trim().length === 0 || (hintName && user.displayName !== hintName)) {
    const resolvedName = resolveTelegramName(
      user.uid,
      {
        username: profileHint?.username,
        display_name: hintName,
      },
      hintName,
    );
    try {
      await updateProfile(user, { displayName: resolvedName });
    } catch {
      // Non-fatal if profile update fails in restricted webviews
    }
  }

  return hydrateAuthSession(user, tokenResult.claims, tokenResult.token, profileHint?.username);
}

/**
 * Starts the browser-friendly radsafe-auth QR/ticket login flow.
 */
export async function createTelegramAuthTicket(): Promise<TelegramAuthTicket> {
  const response = await fetch('/api/telegram-auth/ticket', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: 'radattend' }),
  });

  const payload = (await response.json().catch(() => ({}))) as Partial<TelegramAuthTicket> & {
    error?: string;
    message?: string;
  };

  if (!response.ok) {
    throw new Error(
      payload.error || payload.message || `Could not start Telegram sign-in (${response.status}).`,
    );
  }

  if (
    typeof payload.ticket_id !== 'string' ||
    typeof payload.deep_link !== 'string' ||
    typeof payload.poll_secret !== 'string'
  ) {
    throw new Error('Auth worker returned an incomplete login ticket.');
  }

  return {
    ticket_id: payload.ticket_id,
    deep_link: payload.deep_link,
    poll_secret: payload.poll_secret,
    expires_at:
      typeof payload.expires_at === 'number' ? payload.expires_at : Date.now() + 120_000,
  };
}

/**
 * Polls radsafe-auth GET /auth/status?ticket_id=... with X-Poll-Secret for firebase_custom_token.
 */
export async function pollTelegramAuthTicket(
  ticketId: string,
  pollSecret: string,
): Promise<TelegramTicketPollResult> {
  const url = `/api/telegram-auth/status?ticket_id=${encodeURIComponent(ticketId)}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'X-Poll-Secret': pollSecret,
    },
  });

  const payload = (await response.json().catch(() => ({}))) as TelegramAuthBridgeResponse;

  if (response.status === 404 || response.status === 410) {
    return { state: 'expired', message: 'Login QR code expired. Generate a new one to continue.' };
  }

  if (!response.ok) {
    throw new Error(payload.error || payload.message || `Status check failed (${response.status}).`);
  }

  const customToken = extractCustomToken(payload);
  if (customToken) {
    return {
      state: 'authenticated',
      customToken,
      profileHint: extractProfileHint(payload),
    };
  }

  const status = (payload.status || '').toLowerCase();
  if (status === 'expired' || status === 'cancelled' || status === 'denied' || status === 'error') {
    return {
      state: 'expired',
      message: payload.error || payload.message || 'Telegram login expired or was cancelled.',
    };
  }

  return { state: 'waiting' };
}

/**
 * Exchanges Telegram Mini App initData against the Cloudflare Worker gatekeeper.
 * Call only when running inside Telegram WebApp with initData available.
 */
export async function signInWithTelegramWorker(initDataOverride?: string): Promise<AuthSession> {
  const tgApp = getTelegramWebApp();
  const initData = initDataOverride ?? tgApp?.initData ?? '';

  if (!initData) {
    throw new Error('Telegram Mini App context is unavailable. Use the QR/ticket login flow instead.');
  }

  const response = await fetch('/api/telegram-auth/webapp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ initData, app_id: 'radattend' }),
  });

  let payload: TelegramAuthBridgeResponse = {};
  try {
    payload = (await response.json()) as TelegramAuthBridgeResponse;
  } catch {
    throw new Error('Auth bridge returned an unreadable response.');
  }

  if (!response.ok) {
    throw new Error(payload.error || payload.message || `Auth bridge rejected sign-in (${response.status}).`);
  }

  const customToken = extractCustomToken(payload);
  if (!customToken) {
    throw new Error('Auth bridge did not return a Firebase custom token. Try the Telegram QR login instead.');
  }

  const profileHint = extractProfileHint(payload, tgApp?.initDataUnsafe?.user || null);
  return completeCustomTokenSignIn(customToken, profileHint);
}

export async function signInWithGoogleFallback(): Promise<AuthSession> {
  const cred = await signInWithPopup(auth, googleProvider);
  const tokenResult = await cred.user.getIdTokenResult(true);
  return hydrateAuthSession(cred.user, tokenResult.claims, tokenResult.token);
}

export async function signOutSession(): Promise<void> {
  await signOut(auth);
}

const ALLOWED_APP_IDS = new Set(['radattend', 'radsafe']);

export async function hydrateAuthSession(
  user: User,
  claimsOverride?: Record<string, unknown>,
  tokenOverride?: string,
  usernameHint?: string,
): Promise<AuthSession> {
  let claims = claimsOverride;
  let idToken = tokenOverride;
  if (!claims || !idToken) {
    const res = await user.getIdTokenResult(false);
    claims = res.claims;
    idToken = res.token;
  }

  const role = typeof claims.role === 'string' ? claims.role : null;
  const appId = typeof claims.app_id === 'string' ? claims.app_id : null;
  const hasAdminClaim = role === 'admin' && (!appId || ALLOWED_APP_IDS.has(appId));

  let isAdminDoc = false;
  if (!hasAdminClaim) {
    const isTelegram = /^tg:[0-9]+$/.test(user.uid);
    if (isTelegram || user.emailVerified) {
      try {
        const snap = await getDoc(doc(db, 'admins', user.uid));
        isAdminDoc = snap.exists();
      } catch {
        isAdminDoc = false;
      }
    }
  }

  const telegramId =
    extractTelegramIdFromUid(user.uid) ||
    (typeof claims.telegram_id === 'string' || typeof claims.telegram_id === 'number'
      ? String(claims.telegram_id)
      : '');

  const claimedUsername =
    typeof claims.username === 'string' ? claims.username.replace(/^@/, '') : '';

  const fallbackName = telegramId
    ? `Telegram (${telegramId})`
    : user.email
      ? user.email.split('@')[0]
      : 'Attendee';

  const provider: AuthSession['provider'] = user.uid.startsWith('tg:')
    ? 'telegram'
    : user.providerData.some((p) => p.providerId === 'google.com')
      ? 'google'
      : 'other';

  return {
    uid: user.uid,
    displayName: (user.displayName || fallbackName).slice(0, 120),
    username: (usernameHint || claimedUsername || '').slice(0, 64),
    telegramId: telegramId.slice(0, 64),
    email: user.email,
    emailVerified: user.emailVerified,
    role,
    appId,
    isAdmin: hasAdminClaim || isAdminDoc,
    provider,
    idToken,
  };
}
