import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

export interface GmailConnectedAccount {
  email: string;
  name: string;
}

// Keep OAuth access token strictly in JS memory ONLY (never localStorage or sessionStorage)
let gmailAccessToken: string | null = null;
let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;

function ensureAuth(): Auth {
  if (!firebaseApp) {
    firebaseApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  }
  if (!firebaseAuth) {
    firebaseAuth = getAuth(firebaseApp);
  }
  return firebaseAuth;
}

export function getGmailAccessToken(): string | null {
  return gmailAccessToken;
}

export function subscribeGmailAuth(
  callback: (account: GmailConnectedAccount | null, hasSendToken: boolean) => void
): () => void {
  try {
    const auth = ensureAuth();
    return onAuthStateChanged(auth, (user) => {
      if (user && user.email) {
        callback(
          {
            email: user.email,
            name: user.displayName || user.email.split('@')[0],
          },
          Boolean(gmailAccessToken)
        );
      } else {
        gmailAccessToken = null;
        callback(null, false);
      }
    });
  } catch {
    callback(null, false);
    return () => {};
  }
}

export async function connectGmailWithGoogle(): Promise<{
  email: string;
  name: string;
  accessToken: string;
}> {
  const auth = ensureAuth();
  const provider = new GoogleAuthProvider();
  provider.addScope(GMAIL_SEND_SCOPE);
  provider.setCustomParameters({
    prompt: 'consent select_account',
  });

  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken;
    if (!token) {
      throw new Error(
        'Google Sign-In completed, but Gmail send permission token was not granted. Please tick the Gmail permission checkbox when signing in.'
      );
    }
    gmailAccessToken = token;
    return {
      email: result.user.email || '',
      name: result.user.displayName || result.user.email || 'Google Account',
      accessToken: token,
    };
  } catch (err: unknown) {
    const e = err as { code?: string; message?: string };
    if (e?.code === 'auth/popup-blocked') {
      throw new Error(
        'Google Sign-In popup was blocked by your browser — Reason: Allow popups for this site and click Connect Gmail again.'
      );
    }
    if (e?.code === 'auth/popup-closed-by-user') {
      throw new Error('Google Sign-In popup was closed before completing authorization.');
    }
    if (e?.code === 'auth/unauthorized-domain') {
      throw new Error(
        `Domain unauthorized for Google OAuth (${window.location.hostname}) — Reason: Add this preview domain to Firebase Auth authorized domains or use the built-in Mail App button.`
      );
    }
    throw new Error(e?.message || 'Failed to connect Google account for Gmail.');
  }
}

export async function disconnectGmail(): Promise<void> {
  gmailAccessToken = null;
  try {
    const auth = ensureAuth();
    await signOut(auth);
  } catch {
    // ignore
  }
}

function encodeUtf8Header(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(bin)}?=`;
}

function base64UrlEncodeUtf8(raw: string): string {
  const bytes = new TextEncoder().encode(raw);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function sendEmailViaGmail(params: {
  to: string;
  subject: string;
  body: string;
}): Promise<{ messageId: string }> {
  if (!gmailAccessToken) {
    throw new Error(
      'Gmail session token not connected in memory — Reason: Click "Sign in with Google" to authorize Gmail sending for this session.'
    );
  }

  const cleanTo = params.to.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
    throw new Error('Invalid recipient email address.');
  }

  const mime = [
    `To: ${cleanTo}`,
    `Subject: ${encodeUtf8Header(params.subject.trim() || 'Message from Dharmendra Working Portal')}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.body,
  ].join('\r\n');

  const raw = base64UrlEncodeUtf8(mime);

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${gmailAccessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  const text = await res.text().catch(() => '');
  if (!res.ok) {
    if (res.status === 401) {
      gmailAccessToken = null;
      throw new Error(
        'Gmail OAuth session expired (401) — Reason: Please click "Sign in with Google" again to refresh your Gmail permission.'
      );
    }
    if (res.status === 403) {
      throw new Error(
        'Gmail permission denied (403) — Reason: Ensure the Gmail API is enabled in your Google Cloud project and you granted "Send email on your behalf".'
      );
    }
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } };
      if (parsed.error?.message) {
        throw new Error(`Gmail API error (${res.status}) — Reason: ${parsed.error.message}`);
      }
    } catch (inner) {
      if (inner instanceof Error && inner.message.startsWith('Gmail API error')) throw inner;
    }
    throw new Error(`Gmail send failed (${res.status}) — Reason: ${text || 'Unknown Gmail API error'}`);
  }

  const okJson = JSON.parse(text) as { id?: string };
  return { messageId: okJson.id || `gmail-${Date.now()}` };
}
