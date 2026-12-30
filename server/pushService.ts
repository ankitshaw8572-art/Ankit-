import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import * as webpush from 'web-push';
import type { CallRecord } from '../shared/types.ts';
import { db } from './db.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const VAPID_FILE = path.resolve(DATA_DIR, '.vapid_keys.json');

interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
  subject: string;
}

let cachedKeys: VapidKeyPair | null = null;
let configured = false;

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().trim();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  // Reject IPv4 private / link-local / loopback ranges
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export function isValidPushSubscription(sub: unknown): sub is {
  endpoint: string;
  keys: { p256dh: string; auth: string };
} {
  if (!sub || typeof sub !== 'object') return false;
  const candidate = sub as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof candidate.endpoint !== 'string' || candidate.endpoint.length > 2048) return false;
  if (!candidate.keys || typeof candidate.keys !== 'object') return false;
  if (typeof candidate.keys.p256dh !== 'string' || candidate.keys.p256dh.length < 16) return false;
  if (typeof candidate.keys.auth !== 'string' || candidate.keys.auth.length < 8) return false;
  try {
    const parsed = new URL(candidate.endpoint);
    if (parsed.protocol !== 'https:') return false;
    if (!parsed.hostname || isPrivateOrLoopbackHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

function loadOrCreateVapidKeys(): VapidKeyPair {
  if (cachedKeys) return cachedKeys;

  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  const envSubject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@dharmendraportal.local';

  if (envPublic && envPrivate) {
    cachedKeys = { publicKey: envPublic, privateKey: envPrivate, subject: envSubject };
    return cachedKeys;
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (fs.existsSync(VAPID_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8')) as Partial<VapidKeyPair>;
      if (parsed.publicKey && parsed.privateKey) {
        cachedKeys = {
          publicKey: parsed.publicKey,
          privateKey: parsed.privateKey,
          subject: parsed.subject || envSubject,
        };
        return cachedKeys;
      }
    } catch {
      // Regenerate below if corrupted
    }
  }

  const generated = webpush.generateVAPIDKeys();
  cachedKeys = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject: envSubject,
  };
  try {
    fs.writeFileSync(VAPID_FILE, JSON.stringify(cachedKeys, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Non-fatal in read-only env; keys stay in memory
  }
  return cachedKeys;
}

function ensureConfigured(): VapidKeyPair {
  const keys = loadOrCreateVapidKeys();
  if (!configured) {
    webpush.setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);
    configured = true;
  }
  return keys;
}

export function getVapidPublicKey(): string {
  return ensureConfigured().publicKey;
}

export interface PushSendResult {
  sent: number;
  failed: number;
  removed: number;
}

export async function sendPushToUser(
  userId: string,
  payload: Record<string, unknown>,
  options?: { TTL?: number; urgency?: 'very-low' | 'low' | 'normal' | 'high'; topic?: string }
): Promise<PushSendResult> {
  ensureConfigured();
  const subs = db.getUserPushSubscriptions(userId);
  if (subs.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const body = JSON.stringify(payload);
  let sent = 0;
  let failed = 0;
  let removed = 0;

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          body,
          {
            TTL: options?.TTL ?? 60,
            urgency: options?.urgency ?? 'high',
            ...(options?.topic ? { topic: options.topic } : {}),
          }
        );
        sent += 1;
      } catch (err) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          db.removePushSubscription(sub.endpoint);
          removed += 1;
        } else {
          failed += 1;
        }
      }
    })
  );

  if (removed > 0) {
    db.save();
  }
  return { sent, failed, removed };
}

function sanitizeTopic(raw: string): string {
  // Web Push Topic header allows max 32 base64url chars
  return crypto.createHash('sha256').update(raw).digest('base64url').slice(0, 32);
}

export async function sendIncomingCallPush(
  targetUserId: string,
  call: CallRecord
): Promise<PushSendResult> {
  const isVideo = call.callType === 'video';
  return sendPushToUser(
    targetUserId,
    {
      type: 'call:incoming',
      callId: call.id,
      callType: call.callType,
      callerId: call.callerId,
      callerName: call.callerName,
      title: `Incoming ${isVideo ? 'Video' : 'Voice'} Call`,
      body: `${call.callerName} (${call.callerId}) is calling you...`,
      tag: `dwp-call-${call.id}`,
      url: `/?incomingCall=${encodeURIComponent(call.id)}`,
      timestamp: Date.now(),
    },
    {
      TTL: 60,
      urgency: 'high',
      topic: sanitizeTopic(`call-${call.id}`),
    }
  );
}

export async function sendCallCancelPush(
  targetUserId: string,
  callId: string,
  status: 'accepted' | 'rejected' | 'missed' | 'completed' | string,
  callerName?: string
): Promise<PushSendResult> {
  return sendPushToUser(
    targetUserId,
    {
      type: 'call:cancel',
      callId,
      status,
      callerName: callerName || '',
      tag: `dwp-call-${callId}`,
    },
    {
      TTL: 30,
      urgency: 'high',
      topic: sanitizeTopic(`call-${callId}`),
    }
  );
}
