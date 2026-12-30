import crypto from 'crypto';
import type { Request } from 'express';
import type {
  DevicePlatform,
  IpLoginRecord,
  SecurityAlert,
  UserRole,
} from '../shared/types.ts';
import { db } from './db.ts';

export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  let ip = '';
  if (typeof forwarded === 'string' && forwarded.trim()) {
    ip = forwarded.split(',')[0].trim();
  } else if (Array.isArray(forwarded) && forwarded.length > 0) {
    ip = forwarded[0].trim();
  } else {
    ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
  }
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  if (ip === '::1') {
    ip = '127.0.0.1';
  }
  return ip;
}

export function parseUserAgent(uaRaw?: string): {
  deviceType: DevicePlatform;
  os: string;
  browser: string;
} {
  const ua = uaRaw || '';
  let deviceType: DevicePlatform = 'Other';
  let os = 'Unknown OS';
  let browser = 'Unknown Browser';

  if (/iPhone|iPad|iPod/i.test(ua)) {
    deviceType = 'iPhone';
    os = 'iOS';
  } else if (/Android/i.test(ua)) {
    deviceType = 'Android';
    os = 'Android';
  } else if (/Windows NT/i.test(ua)) {
    deviceType = 'Windows';
    os = 'Windows';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    deviceType = 'Other';
    os = 'macOS';
  } else if (/Linux/i.test(ua)) {
    deviceType = 'Other';
    os = 'Linux';
  }

  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Google Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Apple Safari';
  else if (/Firefox\//i.test(ua)) browser = 'Mozilla Firefox';

  return { deviceType, os, browser };
}

export function getISTDateAndTime(date = new Date()): { loginDate: string; loginTime: string } {
  const loginDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  const loginTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
  return { loginDate, loginTime };
}

export function isIpBlocked(ipAddress: string): { blocked: boolean; reason?: string } {
  const match = db.data.blockedIps.find((b) => b.ipAddress === ipAddress);
  if (match) {
    return { blocked: true, reason: match.reason };
  }
  const blockedDevice = db.data.deviceConfigs.find(
    (d) => d.configured && d.status === 'blocked' && d.ipAddress === ipAddress
  );
  if (blockedDevice) {
    return {
      blocked: true,
      reason: `Device ${blockedDevice.platform} IP configuration blocked by Admin`,
    };
  }
  return { blocked: false };
}

export function recordIpLoginAttempt(params: {
  userId: string;
  accountType: UserRole | 'unknown';
  emailAttempted: string;
  ipAddress: string;
  ua?: string;
  success: boolean;
  failureReason?: string;
  sessionStatus: 'Active' | 'Ended' | 'Blocked' | 'Suspicious';
  suspicious: boolean;
  sessionId?: string;
}): IpLoginRecord {
  const { deviceType, os, browser } = parseUserAgent(params.ua);
  const { loginDate, loginTime } = getISTDateAndTime();
  const isLocal = params.ipAddress === '127.0.0.1' || params.ipAddress.startsWith('10.') || params.ipAddress.startsWith('192.168.');

  const record: IpLoginRecord = {
    id: `LOG-${crypto.randomUUID().slice(0, 8)}`,
    userId: params.userId,
    accountType: params.accountType,
    emailAttempted: params.emailAttempted,
    ipAddress: params.ipAddress,
    loginDate,
    loginTime,
    timestamp: new Date().toISOString(),
    deviceType,
    os,
    browser,
    success: params.success,
    failureReason: params.failureReason,
    location: isLocal ? 'Local / Private Network (IST)' : 'Detected Public IP (India / Cloud)',
    sessionStatus: params.sessionStatus,
    suspicious: params.suspicious,
    sessionId: params.sessionId,
  };

  db.data.ipLoginRecords.unshift(record);
  if (db.data.ipLoginRecords.length > 2000) {
    db.data.ipLoginRecords.length = 2000;
  }
  db.save();
  return record;
}

export function detectSuspiciousLoginAndAlert(params: {
  ipAddress: string;
  targetUserId: string;
  emailAttempted: string;
  deviceType: DevicePlatform;
  success: boolean;
}): SecurityAlert | null {
  const recentWindowMs = 1000 * 60 * 60 * 24;
  const now = Date.now();
  const recentFromIp = db.data.ipLoginRecords.filter(
    (r) =>
      r.ipAddress === params.ipAddress &&
      now - new Date(r.timestamp).getTime() < recentWindowMs
  );

  const distinctAccountsFromIp = new Set(
    recentFromIp.map((r) => r.emailAttempted.toLowerCase()).filter(Boolean)
  );
  distinctAccountsFromIp.add(params.emailAttempted.toLowerCase());

  const recentFailuresFromIp = recentFromIp.filter((r) => !r.success).length;

  const isCrossAccount = distinctAccountsFromIp.size > 1;
  const isBruteOrUnauthorized = !params.success && recentFailuresFromIp >= 1;

  if (!isCrossAccount && !isBruteOrUnauthorized) {
    return null;
  }

  const alert: SecurityAlert = {
    id: `ALT-${crypto.randomUUID().slice(0, 8)}`,
    severity: isCrossAccount ? 'CRITICAL' : 'WARNING',
    title: 'WARNING – Suspicious Login Attempt',
    message: isCrossAccount
      ? `IP ${params.ipAddress} attempted access across multiple accounts (${Array.from(distinctAccountsFromIp).join(', ')}).`
      : `Unauthorized or repeated failed login attempt detected on ${params.targetUserId}.`,
    ipAddress: params.ipAddress,
    targetAccount: params.targetUserId || params.emailAttempted,
    device: params.deviceType,
    status: 'Unauthorized Attempt',
    actionRequired: 'Admin Review Required',
    source: 'login',
    acknowledged: false,
    createdAt: new Date().toISOString(),
  };

  db.data.securityAlerts.unshift(alert);
  if (db.data.securityAlerts.length > 500) {
    db.data.securityAlerts.length = 500;
  }
  db.addNotification({
    userId: 'ADM00001',
    title: alert.title,
    message: `${alert.ipAddress} targeting ${alert.targetAccount} (${alert.device})`,
    type: 'security',
  });
  db.save();
  return alert;
}

export function createRecoverySecurityAlert(params: {
  ipAddress: string;
  email: string;
  mobile: string;
  deviceType: DevicePlatform;
}): SecurityAlert {
  const alert: SecurityAlert = {
    id: `ALT-${crypto.randomUUID().slice(0, 8)}`,
    severity: 'CRITICAL',
    title: 'SECURITY WARNING',
    message: `This IP Address (${params.ipAddress}) is trying to access another account via recovery cross-check (${params.email} / ${params.mobile}).`,
    ipAddress: params.ipAddress,
    targetAccount: params.email || 'Unknown Account',
    device: params.deviceType,
    status: 'Suspicious Recovery Attempt',
    actionRequired: 'Admin Review & IP Block Option',
    source: 'recovery',
    acknowledged: false,
    createdAt: new Date().toISOString(),
  };
  db.data.securityAlerts.unshift(alert);
  db.addNotification({
    userId: 'ADM00001',
    title: 'SECURITY WARNING – Account Recovery Alert',
    message: `IP ${params.ipAddress} failed Email+Mobile cross-check repeatedly.`,
    type: 'security',
  });
  db.save();
  return alert;
}
