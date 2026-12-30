function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const LOCAL_PASSKEY_CREDS_KEY = 'dharma_passkey_credentials_v1';

export interface SavedLocalPasskeyHint {
  credentialId: string;
  email: string;
  label: string;
  kind: 'webauthn' | 'portal_key';
}

export function saveLocalPasskeyHint(item: SavedLocalPasskeyHint): void {
  try {
    const existing = loadLocalPasskeyHints().filter((x) => x.credentialId !== item.credentialId);
    existing.unshift(item);
    window.localStorage.setItem(LOCAL_PASSKEY_CREDS_KEY, JSON.stringify(existing.slice(0, 12)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalPasskeyHints(): SavedLocalPasskeyHint[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_PASSKEY_CREDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedLocalPasskeyHint[]) : [];
  } catch {
    return [];
  }
}

export function removeLocalPasskeyHint(credentialId: string): void {
  try {
    const filtered = loadLocalPasskeyHints().filter((x) => x.credentialId !== credentialId);
    window.localStorage.setItem(LOCAL_PASSKEY_CREDS_KEY, JSON.stringify(filtered));
  } catch {
    // ignore
  }
}

export async function createDevicePasskeyCredential(params: {
  userId: string;
  email: string;
  displayName: string;
}): Promise<
  | { supported: true; credentialId: string; proofSecret: string }
  | { supported: false; reason: string }
> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials?.create) {
    return {
      supported: false,
      reason: 'Browser WebAuthn API is not supported here. Using Portal Passkey Code instead.',
    };
  }

  try {
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    const userBytes = new TextEncoder().encode(params.userId);
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: 'Dharmendra Working Portal',
          id: window.location.hostname,
        },
        user: {
          id: userBytes,
          name: params.email,
          displayName: params.displayName,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          residentKey: 'preferred',
          userVerification: 'preferred',
        },
        timeout: 30000,
      },
    })) as PublicKeyCredential | null;

    if (!cred) {
      return { supported: false, reason: 'Device passkey prompt was dismissed.' };
    }

    const credentialId = toBase64Url(new Uint8Array(cred.rawId));
    return {
      supported: true,
      credentialId,
      proofSecret: `WEBAUTHN:${credentialId}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'WebAuthn blocked in preview iframe';
    return {
      supported: false,
      reason: `Device biometric passkey blocked or unavailable in this browser frame (${msg}).`,
    };
  }
}

export async function verifyDevicePasskeyAssertion(
  allowCredentialIds: string[]
): Promise<
  | { ok: true; credentialId: string; proofSecret: string }
  | { ok: false; reason: string }
> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials?.get) {
    return { ok: false, reason: 'WebAuthn not supported in this browser.' };
  }
  try {
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    const cred = (await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: window.location.hostname,
        allowCredentials: allowCredentialIds.map((id) => ({
          type: 'public-key',
          id: fromBase64Url(id) as BufferSource,
        })),
        userVerification: 'preferred',
        timeout: 30000,
      },
    })) as PublicKeyCredential | null;

    if (!cred) {
      return { ok: false, reason: 'Passkey verification cancelled.' };
    }
    const credentialId = toBase64Url(new Uint8Array(cred.rawId));
    return {
      ok: true,
      credentialId,
      proofSecret: `WEBAUTHN:${credentialId}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'WebAuthn failed';
    return { ok: false, reason: msg };
  }
}
